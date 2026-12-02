// 统一工具面板 hub 回归：一个带文字的「工具」入口 + 分类面板（目录/书签/显示/朗读/翻页/统计）。
// 运行：node test/hub.mjs
// 覆盖：入口出现且原图标收拢 / 面板开合 / 六个分类渲染 / 跳章 / 排版设置 / 朗读调用 / SW v26+新资源在 ASSETS 不在 REUSE。
import puppeteer from 'puppeteer-core';
import http from 'http';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const fflate = require('../www/js/vendor/fflate.js');
const ROOT = path.resolve('www');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

const CH1 = '第一章 清晨的林间。' + '这是第一章的正文段落，用来撑出多页内容以便测试目录与页码显示。'.repeat(6);
const CH2 = '第二章 午后的光影。' + '这是第二章的正文段落，验证跳章功能是否正确切换章节。'.repeat(6);
const BOOK = '工具面板测试';
const files = {
  'META-INF/container.xml': `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  'OEBPS/content.opf': `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="BookId"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${BOOK}</dc:title><dc:creator>regression</dc:creator></metadata><manifest><item id="c1" href="Text/c1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="Text/c2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>`,
  'OEBPS/Text/c1.xhtml': `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><body><h1>第一章 清晨的林间</h1><p>${CH1}</p></body></html>`,
  'OEBPS/Text/c2.xhtml': `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><body><h1>第二章 午后的光影</h1><p>${CH2}</p></body></html>`,
};
const zipInput = {};
for (const [k, v] of Object.entries(files)) zipInput[k] = fflate.strToU8(v);
const tmpEpub = path.join(os.tmpdir(), 'inkreader-hub.epub');
fs.writeFileSync(tmpEpub, Buffer.from(fflate.zipSync(zipInput, { level: 0 })));

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  if (p === '/') p = '/index.html';
  const fp = path.join(ROOT, p);
  if (!fp.startsWith(ROOT) || !fs.existsSync(fp)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
  fs.createReadStream(fp).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const BASE = `http://localhost:${server.address().port}/`;

const browser = await puppeteer.launch({
  executablePath: (process.env.INK_CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe'),
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const step = (name, pass, detail) => results.push({ name, pass: !!pass, detail });
const errors = [];

// ---- 源码级 ----
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const appSrc = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
const hubSrc = fs.readFileSync(path.join(ROOT, 'js/hub.js'), 'utf8');
const hubCss = fs.readFileSync(path.join(ROOT, 'css/hub.css'), 'utf8');
const plusSrc = fs.readFileSync(path.join(ROOT, 'js/plus.js'), 'utf8');
const plusCss = fs.readFileSync(path.join(ROOT, 'css/plus.css'), 'utf8');
const styleCss = fs.readFileSync(path.join(ROOT, 'css/style.css'), 'utf8');
const assets = (sw.match(/const ASSETS = \[([\s\S]*?)\];/) || [])[1] || '';
const reuse = (sw.match(/const REUSE = \[([\s\S]*?)\]\.concat/) || [])[1] || '';
const cv = Number((sw.match(/const CACHE = 'inkreader-v(\d+)'/) || [])[1]);
step('SW≥v30', cv >= 30, { cv });
step('hub.css/hub.js 在 ASSETS', assets.includes("css/hub.css") && assets.includes("js/hub.js"));
step('hub.js 不在 REUSE', !reuse.includes("js/hub.js"));
step('app.js import mountHub 并暴露 __INK_HUB', /import \{ mountHub \}/.test(appSrc) && /window\.__INK_HUB/.test(appSrc));
// 主题必须与 app.js 的 THEMES 一致：旧版多出无效的 paper/sepia，点下去是坏按钮
{
  const idsInApp = Array.from(appSrc.match(/\{ id: '(ink|simple|night)', name:/g) || []).map((m) => m.match(/'(ink|simple|night)'/)[1]);
  const idsInHub = Array.from(hubSrc.match(/\{ id: '(ink|simple|night|paper|sepia)', label:/g) || []).map((m) => m.match(/'(ink|simple|night|paper|sepia)'/)[1]);
  step('工具箱主题与设置页一致（3 套，无 paper/sepia 无效值）',
    idsInApp.length === 3 && idsInHub.length === 3 && idsInApp.every((x) => idsInHub.includes(x)) && !idsInHub.some((x) => ['paper', 'sepia'].includes(x)),
    { idsInApp, idsInHub });
}
// 底部百分比只出现一次：plus-meta 不带 percent、progress 不带 percent、chip 保留
step('左下 plus-meta 只显示约剩时长（无重复百分比）', /约剩 \$\{core\.formatMinutes\(remain\)\}/.test(plusSrc) && !/lastPct\.toFixed\(0\).*约剩/.test(plusSrc));
step('底部 progress 不再重复百分比', /\$\('progress'\)\.textContent = `第\$\{ci \+ 1\}\/\$\{currentBook\.chapters\.length\}章 · 第\$\{pi \+ 1\}\/\$\{total\}页`/.test(appSrc));
// 面板高度稳定 + 窄屏标签自适应，切 tab 不再跳动/不被挤出滚动条
step('面板设 min-height 稳定高度', /min-height: min\(58vh, 460px\)/.test(hubCss));
step('分类标签 flex 自适应收缩（不撑出横向滚动）', /flex: 1 1 0; min-width: 0/.test(hubCss));

// 本轮修复的源码级断言
step('工具箱 showView 已接线（完整统计按钮不再只关面板）',
  /showView: \(v\) => showView\(v\)/.test(appSrc) && /h\.showView\('stats'\)/.test(hubSrc));
step('Plus 目标环读共享 checkinGoalMin（消除 10/20 分钟双口径）',
  /const goalMin = \(\) =>/.test(plusSrc) && /s && s\.checkinGoalMin/.test(plusSrc) && !/config\.dailyGoalMin\) \* 60000/.test(plusSrc));
step('Plus 目标滑块与主设置页同范围（1-60 / step 1）',
  /id="plus-goal-min" type="range" min="1" max="60" step="1"/.test(plusSrc));
step('划词按钮并入主工具条（不再双条并存遮挡）',
  /\['plus-sel-lookup', 'plus-sel-excerpt', 'plus-sel-copy'\]/.test(plusSrc) && /main\.appendChild\(b\)/.test(plusSrc) && /#plus-selbar \{[^}]*display: none !important/.test(plusCss));
step('主工具条窄屏可横向滚动（不裁掉新增按钮）',
  /\.sel-bar \{[\s\S]*?overflow-x: auto/.test(styleCss));
step('TTS 浮条垂直分层避让右下工具 chip', /#plus-ttsbar \{[^}]*bottom: 58px/.test(plusCss) && /#plus-endstop \{[^}]*bottom: 108px/.test(plusCss));
step('工具入口触控区 40px', /#hub-entry\.hub-entry \{[\s\S]*?min-height: 40px/.test(hubCss));

const ctx = await browser.createBrowserContext();
const page = await ctx.newPage();
await page.setViewport({ width: 412, height: 892 });
await page.evaluateOnNewDocument(() => {
  try {
    const s = JSON.parse(localStorage.getItem('inkreader:settings') || '{}');
    s.pageFlip = false; localStorage.setItem('inkreader:settings', JSON.stringify(s));
    sessionStorage.setItem('sw-reloaded', '1'); localStorage.setItem('inkreader:pro-guide-v1', '1');
  } catch (e) {}
  window.__ttsCalls = [];
  window.InkTools = {
    ttsStatus() { return 1; },
    speak(t, r) { window.__ttsCalls.push(t); },
    stopSpeak() {},
  };
});
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon/i.test(m.text())) errors.push('CONSOLE: ' + m.text()); });

try {
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__INK_INIT_DONE === true, { timeout: 15000 });
  const input = await page.$('#file-epub');
  await input.uploadFile(tmpEpub);
  await page.waitForFunction(() => document.querySelectorAll('.book-card').length >= 1, { timeout: 30000 });
  await page.evaluate(() => document.querySelector('.book-card').click());
  await page.waitForFunction(() => { const r = document.querySelector('#reader'); return r && !r.classList.contains('hidden'); }, { timeout: 15000 });
  await page.evaluate(() => { const ok = document.querySelector('#pro-guide-ok'); if (ok) ok.click(); });
  await wait(400);

  const entry = await page.evaluate(() => {
    const e = document.getElementById('hub-entry');
    const aa = document.getElementById('pro-aa');
    const nx = document.getElementById('nx-chip-open');
    return {
      entry: !!e,
      entryText: e ? e.textContent.trim() : '',
      aaHidden: aa ? aa.classList.contains('hub-swallowed') : null,
      nxHidden: nx ? nx.classList.contains('hub-swallowed') : null,
      panel: !!document.getElementById('hub-panel'),
    };
  });
  step('统一入口「工具」按钮出现', entry.entry && /工具/.test(entry.entryText), entry);
  step('原图标入口(Aa/能力中心✦)被收拢', entry.aaHidden === true && entry.nxHidden === true, entry);
  step('统一面板 DOM 存在', entry.panel);

  // 打开面板，检查六个分类
  await page.evaluate(() => document.getElementById('hub-entry').click());
  await wait(200);
  const tabs = await page.evaluate(() => Array.from(document.querySelectorAll('.hub-tab')).map((b) => b.textContent.trim()));
  step('六个文字分类齐全', ['目录', '书签', '显示', '朗读', '翻页', '统计'].every((t) => tabs.some((x) => x.includes(t))), tabs);
  const opened = await page.evaluate(() => document.getElementById('hub-root').classList.contains('hub-on'));
  step('点入口面板打开', opened);

  // 面板布局：6 标签一屏放下（不横向溢出），切 tab 高度稳定（不再上下跳动）
  const layout = await page.evaluate(() => {
    const row = document.querySelector('.hub-tabs');
    const panel = document.getElementById('hub-panel');
    return {
      scrollW: row ? row.scrollWidth : 0,
      clientW: row ? row.clientWidth : 0,
      h1: panel ? Math.round(panel.getBoundingClientRect().height) : 0,
    };
  });
  step('六个分类标签一屏放下（无横向溢出）', layout.scrollW <= layout.clientW + 1, layout);

  // 目录分类：两章可点
  const tocItems = await page.evaluate(() => document.querySelectorAll('#hub-panel .hub-body .hub-item').length);
  step('目录分类渲染章节', tocItems >= 2, { tocItems });
  // 跳到第二章
  await page.evaluate(() => {
    const items = Array.from(document.querySelectorAll('#hub-panel .hub-body .hub-item'));
    const second = items.find((b) => b.textContent.includes('第二章'));
    if (second) second.click();
  });
  await wait(400);
  const afterJump = await page.evaluate(() => ({
    title: (document.getElementById('chapter-title') || {}).textContent || '',
    panelOff: !document.getElementById('hub-root').classList.contains('hub-on'),
  }));
  step('点目录跳章并自动关面板', afterJump.title.includes('第二章') && afterJump.panelOff, afterJump);

  // 显示分类：字号步进器生效
  await page.evaluate(() => { document.getElementById('hub-entry').click(); });
  await wait(150);
  await page.evaluate(() => {
    const t = Array.from(document.querySelectorAll('.hub-tab')).find((b) => b.dataset.tab === 'display');
    if (t) t.click();
  });
  await wait(150);
  const fsBefore = await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--r-font-size').trim());
  await page.evaluate(() => {
    const steps = document.querySelectorAll('#hub-panel .hub-stepper button');
    if (steps[1]) steps[1].click(); // 字号 ＋
  });
  await wait(150);
  const fsAfter = await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--r-font-size').trim());
  step('显示分类字号步进器生效', fsBefore !== fsAfter, { fsBefore, fsAfter });
  const h2 = await page.evaluate(() => Math.round(document.getElementById('hub-panel').getBoundingClientRect().height));
  step('切到内容更多的「显示」分类面板高度不跳动', Math.abs(h2 - layout.h1) <= 2, { h1: layout.h1, h2 });

  // 显示分类主题按钮：必须是 3 个有效值（旧的 paper/sepia 会设成不存在的主题）
  const themeBtns = await page.evaluate(() => Array.from(document.querySelectorAll('#hub-panel .hub-seg button')).map((b) => b.textContent.trim()));
  step('主题只有 3 个且与设置页一致', themeBtns.length === 3 && themeBtns.join('|') === '墨水|简约|夜览', themeBtns);

  // 朗读分类：播放本页调原生桥 speak
  await page.evaluate(() => {
    const t = Array.from(document.querySelectorAll('.hub-tab')).find((b) => b.dataset.tab === 'read');
    if (t) t.click();
  });
  await wait(150);
  await page.evaluate(() => {
    const b = Array.from(document.querySelectorAll('#hub-panel button')).find((x) => x.textContent.includes('播放本页'));
    if (b) b.click();
  });
  await wait(200);
  const spoke = await page.evaluate(() => window.__ttsCalls.slice());
  step('朗读分类「播放本页」调用 TTS', spoke.length >= 1, spoke);

  // 统计分类：此前 stats() 直接透传原始 byBook 对象，两个指标恒为「—」
  await page.evaluate(() => {
    const t = Array.from(document.querySelectorAll('.hub-tab')).find((b) => b.dataset.tab === 'stats');
    if (t) t.click();
  });
  await wait(150);
  const statsCells = await page.evaluate(() => Array.from(document.querySelectorAll('#hub-panel .hub-stat strong')).map((n) => n.textContent.trim()));
  step('统计分类显示真实今日时长与连续天数（非「—」）',
    statsCells.length === 2 && statsCells.every((x) => x !== '—' && !!x), statsCells);

  // 翻页分类：打开时高亮当前生效模式（送审版 gaze 刻意隐藏，不在工具箱列）
  await page.evaluate(() => {
    const t = Array.from(document.querySelectorAll('.hub-tab')).find((b) => b.dataset.tab === 'flip');
    if (t) t.click();
  });
  await wait(150);
  const flipState = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('#hub-panel .hub-seg button'));
    return { active: btns.filter((b) => b.classList.contains('active')).map((b) => b.textContent.trim()), total: btns.length };
  });
  step('翻页分类高亮且仅高亮一个当前模式', flipState.active.length === 1 && flipState.total === 3, flipState);

  // 划词工具条：Plus 三个按钮应已 DOM 并入主 #sel-bar，独立壳隐藏
  const selBar = await page.evaluate(() => ({
    main: Array.from(document.querySelectorAll('#sel-bar button')).map((b) => b.id),
    plusHidden: document.getElementById('plus-selbar').classList.contains('hidden'),
  }));
  step('划词工具条只有一套（Plus 按钮已并入 #sel-bar）',
    ['plus-sel-lookup', 'plus-sel-excerpt', 'plus-sel-copy'].every((id) => selBar.main.includes(id)) && selBar.plusHidden, selBar);

  // 底部浮层互不遮挡：TTS 浮条底边高于 chip 顶边；chip 触控高度 ≥40px
  const overlap = await page.evaluate(() => {
    const bar = document.getElementById('plus-ttsbar');
    const chip = document.getElementById('pro-chip');
    bar.classList.remove('hidden');
    const a = bar.getBoundingClientRect();
    const b = chip.getBoundingClientRect();
    bar.classList.add('hidden');
    return { barBottom: Math.round(a.bottom), chipTop: Math.round(b.top), chipH: Math.round(b.height) };
  });
  step('TTS 浮条不遮挡右下工具 chip', overlap.barBottom <= overlap.chipTop + 1, overlap);
  step('工具入口触控高度 ≥40px', overlap.chipH >= 40, overlap);

  // 最后验证「查看完整统计」跳转（会离开阅读器，放在所有阅读器内测试之后）
  await page.evaluate(() => document.getElementById('hub-entry').click());
  await wait(150);
  await page.evaluate(() => {
    const t = Array.from(document.querySelectorAll('.hub-tab')).find((b) => b.dataset.tab === 'stats');
    if (t) t.click();
  });
  await wait(150);
  await page.evaluate(() => {
    const b = Array.from(document.querySelectorAll('#hub-panel button')).find((x) => x.textContent.includes('查看完整统计'));
    if (b) b.click();
  });
  await wait(300);
  const jumped = await page.evaluate(() => ({
    statsVisible: !document.getElementById('view-stats').classList.contains('hidden'),
    hubOff: !document.getElementById('hub-root').classList.contains('hub-on'),
  }));
  step('统计分类「查看完整统计」跳转统计页（showView 接线）', jumped.statsVisible && jumped.hubOff, jumped);

  step('无 JS 运行时报错', errors.length === 0, errors);
} catch (e) {
  step('测试执行未抛异常', false, String(e && e.stack || e));
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((r) => !r.pass);
for (const r of results) console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.name}${r.pass ? '' : '  ' + JSON.stringify(r.detail)}`);
console.log(`\n结果：${results.length - failed.length} passed / ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
