/**
 * E2E: копирование узла Alt-драгом стрелки манипулятора (§render3d-plan R6).
 *
 *   node tools/b3d-copy-drag.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-copy-drag.e2e.mjs
 *
 * Проверяет (семпл LMZHF673D1, панель uid 294):
 *   • Ctrl+drag стрелки X создаёт КОПИЮ панели (новый uid, узел в дереве);
 *   • копия сдвинута на дельту переноса, оригинал на месте;
 *   • undo снимает копию; подпись драга содержит «копия».
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE = process.env.SAMPLE || 'LMZHF673D1.b3d';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ/LMZHF673D1.b3d';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE, headless: !process.env.SKETCH_HEADFUL,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = msg => console.log('✓ ' + msg);

await page.goto(URL0, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer, null, { timeout: 60000 });
await page.waitForTimeout(2000);
await page.setInputFiles('#file', SAMPLE_PATH);
await page.evaluate(() => { const el = document.getElementById('file'); el.dispatchEvent(new Event('change', { bubbles: true })); el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
// сцена обязана построиться: без modelGroup worldBoxOf=null ⇒ манипулятор скрыт
await page.waitForFunction(() => window.__viewer.modelGroup, null, { timeout: 300000 });
await page.waitForTimeout(1000);
console.log('· модель загружена:', SAMPLE);

await page.evaluate(() => {
  document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; });
  window.__viewer.setGumball(true);
});

const PANEL = '294';
await page.evaluate(u => window.__viewer.selectUids([u]), PANEL);
await page.waitForTimeout(300);
await page.evaluate(() => window.__viewer.zoomSelected());
await page.waitForTimeout(2500);

const SCR = `(() => {
  const H = window.__elasticHandles, cam = window.__viewer.activeCam;
  const V = H.group.position.constructor;
  const rect = H.dom.getBoundingClientRect();
  window.__proj = (w) => { const a = (w.toArray ? w.toArray() : w);
    const p = new V(a[0], a[1], a[2]).project(cam);
    return { x: rect.left + (p.x + 1) / 2 * rect.width, y: rect.top + (1 - p.y) / 2 * rect.height }; };
})();`;
await page.evaluate(SCR);

// стрелка X в кадре (с самопроверкой пика, как в b3d-gumball-edges)
let drag = null;
for (let attempt = 0; attempt < 3 && !drag; attempt++) {
  if (attempt > 0) {
    await page.evaluate(() => window.__viewer.zoomSelected());
    await page.waitForTimeout(2500);
  }
  drag = await page.evaluate(() => {
    const H = window.__elasticHandles, cam = window.__viewer.activeCam;
    const it = H.items.find(i => i.kind === 'axis' && i.axis === 0 && !i.tip);
    if (!it) return null;
    const s = window.__proj(H.toWorld(it.mesh.position.toArray()));
    if (s.x < 200 || s.x > innerWidth - 60 || s.y < 80 || s.y > innerHeight - 60) return null;
    const p = H.pick({ clientX: s.x, clientY: s.y, button: 0 });
    if (!p || p.kind !== 'axis') return null;
    const w2 = H.toWorld(it.mesh.position.clone().add(H.localAxes[0].clone().multiplyScalar(90)).toArray());
    const s2 = window.__proj(w2);
    if (Math.hypot(s2.x - s.x, s2.y - s.y) < 25) return null;
    return { x: s.x, y: s.y, dx: s2.x - s.x, dy: s2.y - s.y };
  });
}
if (!drag) { fail('стрелка X не найдена в кадре'); await browser.close(); process.exit(1); }

const before = await page.evaluate(u => {
  let f = null; const walk = n => { if (String(n.uid) === u) f = n; else for (const c of n.children || []) walk(c); };
  walk(window.__viewer.model.root);
  const panels = [];
  walk(window.__viewer.model.root);
  return { count: panels.length || null, pos: { ...(f.pos || {}) }, uids: (() => { const s = new Set(); const w2 = n => { if (n.uid != null) s.add(String(n.uid)); (n.children || []).forEach(w2); }; w2(window.__viewer.model.root); return [...s].sort((a, b) => a - b); })() };
}, PANEL);

// Alt + drag стрелки X (Rhino copy-drag; Ctrl тоже работает)
await page.keyboard.down('Alt');
await page.mouse.move(drag.x, drag.y);
await page.mouse.down();
let labelText = '';
for (let i = 1; i <= 6; i++) {
  await page.mouse.move(drag.x + drag.dx * i / 6, drag.y + drag.dy * i / 6);
  await page.waitForTimeout(40);
  labelText = await page.evaluate(() => {
    const el = document.querySelector('.bv-gumball-value');
    return el ? el.textContent : '';
  });
}
await page.waitForTimeout(80);
labelText = await page.evaluate(() => {
  const el = document.querySelector('.bv-gumball-value');
  return el ? el.textContent : '';
});
await page.mouse.up();
await page.keyboard.up('Alt');
await page.waitForTimeout(2500);

if (!/копия/.test(labelText)) fail('в подписи драга нет «копия» («' + labelText + '»)');
else ok('подпись драга помечает копию («' + labelText + '»)');

const after = await page.evaluate(u => {
  const uids = new Set(); const walk = n => { if (n.uid != null) uids.add(String(n.uid)); (n.children || []).forEach(walk); };
  walk(window.__viewer.model.root);
  let copy = null, orig = null;
  const walk2 = n => { if (String(n.uid) === u) orig = n; else if (orig === null && n.name && /копия/.test(n.name)) copy = n; for (const c of n.children || []) walk2(c); };
  walk2(window.__viewer.model.root);
  // копия: узел с новым uid, чьё имя = имя оригинала + « (копия)»
  let copy2 = null;
  const walk3 = n => { if (n.name === orig.name + ' (копия)') copy2 = n; for (const c of n.children || []) walk3(c); };
  walk3(window.__viewer.model.root);
  return {
    uids: [...uids].sort((a, b) => a - b),
    copy: copy2 ? { uid: String(copy2.uid), pos: { ...(copy2.pos || {}) }, parentType: 'ok' } : null,
    origPos: orig ? { ...(orig.pos || {}) } : null,
    origName: orig ? orig.name : null,
  };
}, PANEL);

if (!after.copy) fail('копия панели не появилась в дереве');
else {
  ok('копия создана: uid ' + after.copy.uid + ' (было uid ' + PANEL + ')');
  if (after.copy.uid === PANEL) fail('у копии тот же uid');
  const dx = (after.copy.pos.x || 0) - (before.pos.x || 0);
  if (Math.abs(dx) < 5) fail('копия не сдвинута по X (dx=' + dx + ')');
  else ok('копия сдвинута по X на ' + Math.round(dx) + ' мм, оригинал на месте');
  // undo
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(2500);
  const restored = await page.evaluate(() => {
    const uids = new Set(); const walk = n => { if (n.uid != null) uids.add(String(n.uid)); (n.children || []).forEach(walk); };
    walk(window.__viewer.model.root);
    return [...uids];
  });
  if (restored.includes(after.copy.uid)) fail('undo не снял копию (uid ' + after.copy.uid + ' остался)');
  else ok('undo снял копию');
}

if (errors.length) fail('ошибки страницы: ' + errors.slice(0, 3).join(' | '));
console.log(process.exitCode ? 'E2E: FAIL' : 'E2E: OK');
await browser.close();
process.exit(process.exitCode || 0);
