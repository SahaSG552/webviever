/**
 * E2E: свободный перенос манипулятором в плоскости вида (origin-ball).
 *
 *   node tools/b3d-gumball-origin.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/?sample=MEBCOM1221.b3d node tools/b3d-gumball-origin.e2e.mjs
 *
 * Проверяет:
 *   • у манипулятора есть шар центра и он ВЫБИРАЕТСЯ как `origin`;
 *   • перетаскивание шара двигает узел (операция «Переместить»), readout в мм;
 *   • Ctrl+Z возвращает узел на место;
 *   • Esc во время перетаскивания отменяет перенос (модель не меняется).
 *
 * Нужен запущенный dev-сервер (npm run dev) и playwright-core + Chrome/Edge.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/?sample=MEBCOM1221.b3d';

const EXE = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean).find(p => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE,
  headless: process.env.SKETCH_HEADFUL ? false : true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));

let pass = 0, failN = 0;
const ok = m => { pass++; console.log('✓ ' + m); };
const fail = m => { failN++; console.error('✗ ' + m); };

await page.goto(URL0, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
console.log('· модель загружена');

// панель → выделение → манипулятор
const uid = await page.evaluate(() => {
  let u = null;
  window.__viewer.modelGroup.traverse(o => {
    if (!u && o.userData && o.userData.node && o.userData.node.panel) u = String(o.userData.node.uid);
  });
  return u;
});
if (!uid) { fail('в модели нет панелей'); await browser.close(); process.exit(1); }
await page.evaluate((u) => {
  const V = window.__viewer;
  V.setGumball(true);
  V.setGumballPlanar(false);
  V.selectUids([u]);
}, uid);
await page.waitForTimeout(600);

// панели слева перекрывают холст — прячем и кадрируем камеру на якорь
// (zoomSelected из __viewer не ставит controls.target — кадрируем руками)
await page.evaluate(() => document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; }));
await page.evaluate(() => {
  const V = window.__viewer, H = window.__elasticHandles, cam = V.activeCam, ctl = V.controls;
  const a = H.anchor;
  ctl.target.set(a[0], a[1], a[2]);
  cam.position.set(a[0] + 900, a[1] + 650, a[2] + 900);
  cam.near = 1; cam.far = 20000; cam.updateProjectionMatrix();
  cam.lookAt(a[0], a[1], a[2]);
  ctl.update();
});
await page.waitForTimeout(1500);

const ballPt = () => page.evaluate(() => {
  const H = window.__elasticHandles;
  const cam = window.__viewer.activeCam || window.__viewer.camera;
  if (!H || !H.group.visible) return null;
  const it = H.items.find(i => i.kind === 'origin');
  if (!it) return null;
  const p = H.toWorld(it.center).project(cam);
  const x = (p.x + 1) / 2 * innerWidth;
  const y = (1 - p.y) / 2 * innerHeight;
  const hit = H.pick({ clientX: x, clientY: y });
  return { x, y, hit: hit ? hit.kind : null, count: H.items.filter(i => i.kind === 'origin').length };
});

const nodePos = () => page.evaluate((u) => {
  let n = null;
  const walk = x => { if (n) return; if (String(x.uid) === u) { n = x; return; } for (const c of x.children || []) walk(c); };
  walk(window.__viewer.model.root);
  return n && n.pos ? { ...n.pos } : null;
}, uid);

// ── 1. шар центра есть и выбирается ────────────────────────────────────────
let pt = await ballPt();
console.log('· шар:', JSON.stringify(pt));
if (!pt) fail('шар центра не найден в манипуляторе');
else {
  if (pt.count !== 1) fail('ожидался ровно один шар центра (найдено ' + pt.count + ')');
  else ok('свободный перенос: шар центра в манипуляторе');
  if (pt.hit !== 'origin') fail('в центре манипулятора выбирается «' + pt.hit + '», а не origin');
  else ok('шар центра выбирается курсором (origin)');
}

const inCanvas = p => p && p.x > 170 && p.x < 1580 && p.y > 70 && p.y < 950;
if (pt && pt.hit === 'origin') {
  if (!inCanvas(pt)) fail('шар вне холста — перекрыт панелью');
  // ── 2. перетаскивание: узел едет, readout в мм ───────────────────────────
  const before = await nodePos();
  await page.mouse.move(pt.x, pt.y);
  await page.mouse.down();
  await page.waitForTimeout(80);
  let readout = '';
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(pt.x + 12 * i, pt.y + 5 * i);
    await page.waitForTimeout(25);
  }
  readout = await page.evaluate(() => {
    const el = document.querySelector('.bv-gumball-value');
    return el && el.style.display !== 'none' ? el.textContent : '';
  });
  await page.mouse.up();
  await page.waitForTimeout(2500);
  const after = await nodePos();
  console.log('· readout:', JSON.stringify(readout));
  console.log('· позиция:', JSON.stringify(before), '→', JSON.stringify(after));
  if (!before || !after) fail('узел не найден в модели');
  else {
    const d = Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z);
    if (d < 2) fail('перетаскивание шара не сдвинуло узел (' + d.toFixed(2) + ' мм)');
    else ok('свободный перенос: узел сдвинут на ' + d.toFixed(1) + ' мм');
    if (!/мм/.test(readout)) fail('нет readout в мм во время перетаскивания');
    else ok('readout во время перетаскивания: ' + readout.trim());
    // ── 3. откат ──────────────────────────────────────────────────────────
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(2500);
    const back = await nodePos();
    const dBack = Math.hypot(back.x - before.x, back.y - before.y, back.z - before.z);
    if (dBack > 0.5) fail('откат не вернул узел (остаток ' + dBack.toFixed(2) + ' мм)');
    else ok('откат вернул узел на место');
  }
}

// ── 4. Esc отменяет перетаскивание ────────────────────────────────────────
pt = await ballPt();
if (pt && pt.hit === 'origin' && inCanvas(pt)) {
  const before = await nodePos();
  await page.mouse.move(pt.x, pt.y);
  await page.mouse.down();
  await page.waitForTimeout(80);
  for (let i = 1; i <= 6; i++) {
    await page.mouse.move(pt.x + 14 * i, pt.y + 6 * i);
    await page.waitForTimeout(25);
  }
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.waitForTimeout(1500);
  const after = await nodePos();
  const d = Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z);
  if (d > 0.01) fail('Esc не отменил перенос (узел сдвинут на ' + d.toFixed(2) + ' мм)');
  else ok('Esc отменяет свободный перенос');
} else fail('шар пропал после отката');

if (errors.length) fail('ошибки страницы: ' + errors.slice(0, 3).join(' | '));
console.log('\n' + (failN ? '✗ провалено: ' + failN : '✓ ОК') + ' (проверок: ' + (pass + failN) + ')');
await browser.close();
process.exit(failN ? 1 : 0);
