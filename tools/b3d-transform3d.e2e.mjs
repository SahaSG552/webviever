/**
 * E2E: мультивыбор в 3D (align/distribute/array/mirror) + измерение 3D.
 *
 *   node tools/b3d-transform3d.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/?sample=MEBCOM1221.b3d node tools/b3d-transform3d.e2e.mjs
 *
 * Проверяет:
 *   • align Y→min: минимумы Y всех выделенных совпали; Ctrl+Z вернул;
 *   • array: 1 панель ×3 с шагом 2500 по X — копии разнесены точно;
 *   • distribute: после ручного сдвига средней копии промежутки снова равны;
 *   • mirror: копии двух панелей — габaриты зеркальны относительно центра
 *     общего габарита; откат убирает копии;
 *   • measure: две точки кликами → замер в списке, длина > 0 и близка
 *     к расстоянию между выбранными углами; выключение очищает список.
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
const approx = (a, b, tol) => Math.abs(a - b) <= tol;

await page.goto(URL0, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
console.log('· модель загружена');

// панели слева перекрывают холст — прячем (как в b3d-gumball-origin.e2e)
await page.evaluate(() => document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; }));

const panelUids = await page.evaluate(() => {
  const seen = new Set(), out = [];
  window.__viewer.modelGroup.traverse(o => {
    const n = o.userData && o.userData.node;
    if (n && n.panel && n.uid != null && !seen.has(String(n.uid))) { seen.add(String(n.uid)); out.push(String(n.uid)); }
  });
  return out;
});
if (panelUids.length < 3) { fail('нужно ≥3 панелей, найдено ' + panelUids.length); await browser.close(); process.exit(1); }
const boxOf = (uid) => page.evaluate((u) => window.__viewer.worldBox(u), uid);
const boxesOf = (uids) => page.evaluate((us) => us.map(u => window.__viewer.worldBox(u)), uids);
const select = (uids) => page.evaluate((us) => window.__viewer.selectUids(us), uids);
const undo = async () => { await page.keyboard.press('Control+z'); await page.waitForTimeout(1800); };

// ── ИЗМЕРЕНИЕ ────────────────────────────────────────────────────────────────
console.log('· измерение…');
const meas = await page.evaluate((uids) => {
  const V = window.__viewer, cam = V.activeCam;
  const scr = (p) => {
    const v = cam.position.clone();
    v.set(p[0], p[1], p[2]).project(cam);
    return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight };
  };
  const b0 = V.worldBox(uids[0]);
  const a = b0.min, b = [b0.max[0], b0.max[1], b0.min[2]];
  V.measure3d.start();
  const pa = scr(a), pb = scr(b);
  V.measure3d.clickAt(pa.x, pa.y);
  V.measure3d.clickAt(pb.x, pb.y);
  const list = V.measure3d.list();
  const on = V.measure3d.on;
  V.measure3d.stop();
  const after = V.measure3d.list().length;
  return { n: list.length, len: list[0] && list[0].len, dist: Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), on, after };
}, panelUids.slice(0, 2));
if (meas.n !== 1) fail('измерение: ожидался 1 замер, получено ' + meas.n);
else if (!(meas.len > 10)) fail('измерение: длина подозрительна (' + meas.len + ')');
else if (!approx(meas.len, meas.dist, 250)) fail('измерение: длина ' + meas.len.toFixed(1) + ' далеко от расстояния углов ' + meas.dist.toFixed(1));
else ok('измерение 3D: линия по двум точкам, длина ' + meas.len.toFixed(1) + ' мм');
if (!meas.on) fail('измерение: инструмент не включился');
if (meas.after !== 0) fail('измерение: выключение не очистило список');

// ── ALIGN ────────────────────────────────────────────────────────────────────
console.log('· align…');
const three = panelUids.slice(0, 3);
await select(three);
await page.waitForTimeout(400);
const beforeBoxes = await boxesOf(three);
const alignRes = await page.evaluate(() => window.__viewer.align3d('y', 'min'));
await page.waitForTimeout(1200);
const aligned = await boxesOf(three);
const mins = aligned.map(b => b && b.min[1]);
if (!alignRes) fail('align вернул false');
else if (mins.some(v => v == null) || !approx(Math.max(...mins), Math.min(...mins), 0.02)) {
  fail('align Y→min: минимумы не совпали: ' + JSON.stringify(mins));
} else ok('align: минимумы Y совпали (' + mins[0].toFixed(2) + ')');
await undo();
const restored = await boxesOf(three);
const backOk = restored.every((b, i) => b && approx(b.min[1], beforeBoxes[i].min[1], 0.02));
if (!backOk) fail('align: откат не вернул минимумы Y');
else ok('align: откат вернул исходное положение');

// ── ARRAY + DISTRIBUTE ───────────────────────────────────────────────────────
console.log('· array/distribute…');
await select([three[0]]);
await page.waitForTimeout(400);
const arrRes = await page.evaluate(() => window.__viewer.array3d('x', { count: 3, step: 2500 }));
await page.waitForTimeout(2000);
const copyUids = await page.evaluate(() => window.__viewer.selected);
if (!arrRes) fail('array вернул false');
else if (copyUids.length !== 2) fail('array: после команды выбрано копий ' + copyUids.length + ' (ожидалось 2)');
else ok('array: создано 2 копии, выбраны они');
const srcBox = await boxOf(three[0]);
const copyBoxes = await boxesOf(copyUids);
const sortedX = [srcBox, ...copyBoxes].filter(Boolean).sort((p, q) => p.min[0] - q.min[0]);
const steps = [sortedX[1].min[0] - sortedX[0].min[0], sortedX[2].min[0] - sortedX[1].min[0]];
if (!steps.every(s => approx(s, 2500, 0.05))) fail('array: шаги не 2500: ' + JSON.stringify(steps));
else ok('array: шаг между копиями ровно 2500 по X');

// сдвинуть первую копию на +300 по X обычным путём переноса, затем распределить
const movedOk = await page.evaluate((uid) => {
  const V = window.__viewer;
  let node = null;
  const walk = n => { if (node) return; if (String(n.uid) === uid) { node = n; return; } for (const c of n.children || []) walk(c); };
  walk(V.model.root);
  let obj = null;
  V.modelGroup.traverse(o => { if (!obj && o.userData && o.userData.node && String(o.userData.node.uid) === uid) obj = o; });
  if (!node || !obj) return false;
  const Vec = obj.position.constructor;
  return V.debugMove(node, new Vec(300, 0, 0));
}, copyUids[0]);
await page.waitForTimeout(1800);
await select([three[0], ...copyUids]);
await page.waitForTimeout(400);
const distRes = await page.evaluate(() => window.__viewer.distribute3d('x'));
await page.waitForTimeout(1200);
const distBoxes = (await boxesOf([three[0], ...copyUids])).filter(Boolean).sort((p, q) => p.min[0] - q.min[0]);
const gap1 = distBoxes[1].min[0] - distBoxes[0].max[0];
const gap2 = distBoxes[2].min[0] - distBoxes[1].max[0];
if (!distRes) fail('distribute вернул false');
else if (!approx(gap1, gap2, 0.05)) fail('distribute: промежутки неравны: ' + gap1.toFixed(2) + ' / ' + gap2.toFixed(2));
else ok('distribute: промежутки равны (' + gap1.toFixed(1) + ' мм)');
await undo(); await undo(); await undo();
const afterUndo = await page.evaluate((u) => !!window.__viewer.worldBox(u), copyUids[0]);
if (afterUndo) fail('array/distribute: откат не убрал копии');
else ok('array/distribute: три отката убрали копии и сдвиги');

// ── MIRROR ───────────────────────────────────────────────────────────────────
console.log('· mirror…');
await select(three.slice(0, 2));
await page.waitForTimeout(400);
const pairBoxes = await boxesOf(three.slice(0, 2));
const mirRes = await page.evaluate(() => window.__viewer.mirror3d('x'));
await page.waitForTimeout(2000);
const mirCopies = await page.evaluate(() => window.__viewer.selected);
if (!mirRes) fail('mirror вернул false');
else if (mirCopies.length !== 2) fail('mirror: выбрано копий ' + mirCopies.length + ' (ожидалось 2)');
else {
  const all = [...pairBoxes, ...(await boxesOf(mirCopies))].filter(Boolean);
  const c = (Math.min(...pairBoxes.map(b => b.min[0])) + Math.max(...pairBoxes.map(b => b.max[0]))) / 2;
  const mirrored = pairBoxes.map(b => ({ lo: 2 * c - b.max[0], hi: 2 * c - b.min[0] }));
  const copyRanges = (await boxesOf(mirCopies)).filter(Boolean).map(b => ({ lo: b.min[0], hi: b.max[0] }));
  const match = mirrored.every(m => copyRanges.some(r => approx(r.lo, m.lo, 0.1) && approx(r.hi, m.hi, 0.1)));
  if (!match) fail('mirror: габaриты копий не зеркальны: ' + JSON.stringify({ mirrored, copyRanges }));
  else ok('mirror: габaриты копий зеркальны относительно центра выделения');
}
await undo();
const mirGone = mirCopies.length
  ? await page.evaluate((u) => window.__viewer.worldBox(u), mirCopies[0]).then(b => b === null)
  : false;
if (!mirGone) fail('mirror: откат не убрал копии');
else ok('mirror: откат убрал копии');

if (errors.length) fail('ошибки страницы: ' + errors.slice(0, 3).join(' | '));
console.log('\n' + (failN ? '✗ провалено: ' + failN : '✓ ОК') + ' (проверок: ' + (pass + failN) + ')');
await browser.close();
process.exit(failN ? 1 : 0);
