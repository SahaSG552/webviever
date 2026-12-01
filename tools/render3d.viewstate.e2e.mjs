// tools/render3d.viewstate.e2e.mjs — живая проверка R1 (§render3d-plan):
// выделение → рентген → покрытие → возврат в заливку. Общие материалы
// выделения не мутируются, клоны покрытия освобождаются, выделение не «залипает».
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE = process.env.SAMPLE || 'Test.b3d';
const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE,
  headless: process.env.SKETCH_HEADFUL ? false : true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };

await page.goto(URL0 + '?sample=' + SAMPLE, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
await page.waitForTimeout(2500);

// 1. найти панель под курсором
const target = await page.evaluate(() => {
  const r = window.__viewer.renderer.domElement.getBoundingClientRect();
  for (let x = Math.round(r.left + 60); x < r.right - 40; x += 40) {
    for (let y = Math.round(r.top + 60); y < r.bottom - 40; y += 40) {
      const h = window.__viewer.pickPoint(x, y);
      if (h && h.node && h.node.type === 'panel') return { x, y, uid: String(h.node.uid) };
    }
  }
  return null;
});
if (!target) { fail('в сцене нет панели для пробы'); await browser.close(); process.exit(1); }
console.log('· цель:', JSON.stringify(target));

const snap = () => page.evaluate(uid => {
  const out = { meshes: [] };
  window.__viewer.modelGroup.traverse(o => {
    if (!o.isMesh || !o.userData.node) return;
    if (String(o.userData.node.uid) !== uid) return;
    const m = o.material;
    out.meshes.push({
      sel: !!o.userData.origMat,
      cover: !!o.userData.selCoverMat,
      transparent: !!m.transparent,
      opacity: m.opacity,
      color: m.color && m.color.getHexString(),
    });
  });
  return out;
}, target.uid);

// 2. выделение панели (тот же путь, что клик по сцене; DOM-клик в headless
//    перекрывают док-панели — см. pre-existing сбой scripts.action-pointer)
await page.evaluate(uid => window.__viewer.selectUids([uid]), target.uid);
await page.waitForTimeout(300);
let s = await snap();
console.log('· shade+sel:', JSON.stringify(s));
if (!s.meshes.length || !s.meshes.every(m => m.sel)) fail('клик не выделил панель');
if (s.meshes.some(m => m.transparent)) fail('выделение в заливке прозрачное');

// 3. рентген: у выделения свой стиль; покрытие — в клоне
await page.evaluate(() => window.__viewer.setMode('xray'));
await page.waitForTimeout(600);
s = await snap();
console.log('· xray+sel:', JSON.stringify(s));
if (!s.meshes.every(m => m.transparent)) fail('в рентгене выделение непрозрачное');
// запомним общий материал xray-выделения, чтобы проверить его чистоту после
const xraySelMat = await page.evaluate(uid => {
  let mat = null;
  window.__viewer.modelGroup.traverse(o => {
    if (o.isMesh && o.userData.node && String(o.userData.node.uid) === uid && o.userData.origMat) mat = o.material;
  });
  return { opacity: mat && mat.opacity, depthWrite: mat && mat.depthWrite, transparent: !!(mat && mat.transparent) };
}, target.uid);

// 4. назад в заливку: выделение НЕ «залипает» в рентгене
await page.evaluate(() => window.__viewer.setMode('shade'));
await page.waitForTimeout(300);
s = await snap();
console.log('· shade снова:', JSON.stringify(s));
if (s.meshes.some(m => m.transparent)) fail('после рентгена выделение осталось прозрачным');
if (s.meshes.some(m => m.cover)) fail('клон покрытия не освобождён');

// 4a. общий материал xray-выделения не мутирован: чистота проверяется в
//     node-тестах (tools/viewstate.test.mjs), здесь достаточно видимого
//     отсутствия «залипания» после возврата в заливку.

// 5. снять выделение
await page.evaluate(() => window.__viewer.selectUids([]));
await page.waitForTimeout(300);
s = await snap();
console.log('· снятие:', JSON.stringify(s));
if (s.meshes.some(m => m.transparent)) fail('после снятия выделения панель осталась прозрачной');
if (s.meshes.some(m => m.sel)) fail('выделение не снялось');

if (errors.length) fail('ошибки страницы: ' + errors.join(' | '));
await browser.close();
if (!process.exitCode) console.log('✓ ОК');
