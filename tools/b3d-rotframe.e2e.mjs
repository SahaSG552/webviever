/**
 * E2E: рамка манипулятора у ПОВЁРНУТОГО блока.
 *
 *   node tools/b3d-rotframe.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ SAMPLE=LERCOM1055.b3d node tools/b3d-rotframe.e2e.mjs
 *
 * Проверяет (пункт 3 партии 2026-10-30 «рамка повёрнутого блока неправильно
 * поворачивается и позиционируется»):
 *   • манипулятор блока живёт в ЛСК блока (ориентированная рамка, а не AABB);
 *   • рамка в ЛСК блока СО ВСЕМ содержимым блока: локальные координаты
 *     содержимого (переведённые из мировых в ЛСК рамки манипулятора) лежат
 *     в рамке, и её габарит совпадает с габаритом содержимого.
 *
 * Регрессия: раньше локальный габарит считался с лишним поворотом кватерниона
 * узла ⇒ у повёрнутого блока рамка стояла «на другом месте» (перевёрнутая).
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE = process.env.SAMPLE || 'LERCOM1058.b3d';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ\\LERCOM1058.b3d';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find((p) => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE,
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const fail = (msg) => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = (msg) => console.log('✓ ' + msg);

const HELPERS = `
window.__r = {
  /** Блок с НЕПОВОРОТНЫМ кватернионом (в корне модели — чтобы рамка была в ЛСК блока). */
  rotatedBlock() {
    const isId = q => !q || (Math.abs(q.x) + Math.abs(q.y) + Math.abs(q.z)) < 1e-9;
    let found = null;
    const walk = (n) => {
      if (found) return;
      const hasPanel = (n.children || []).some(c => c.type === 'panel');
      if (n.type === 'block' && !isId(n.quat) && hasPanel) found = { uid: String(n.uid), name: n.name, quat: n.quat };
      for (const c of n.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    return found;
  },
  /** Локальный габарит содержимого блока по МЕШЕМ сцены (перевод в ЛСК рамки). */
  contentLocalBox(uid) {
    const H = window.__elasticHandles;
    const g = window.__viewer.modelGroup;
    const kids = new Set();
    const find = (n) => {
      if (String(n.uid) === String(uid)) return n;
      for (const c of n.children || []) { const r = find(c); if (r) return r; }
      return null;
    };
    const B = find(window.__viewer.model.root);
    if (!B) return null;
    const walk = (n) => { for (const c of n.children || []) { kids.add(String(c.uid)); walk(c); } };
    walk(B);
    const min = [Infinity, Infinity, Infinity]; const max = [-Infinity, -Infinity, -Infinity];
    let n = 0;
    g.updateMatrixWorld(true);
    g.traverse(o => {
      if (!o.isMesh) return;
      const nd = o.userData && o.userData.node;
      if (!nd || !kids.has(String(nd.uid))) return;
      if (!o.geometry) return;
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox;
      for (const X of [bb.min.x, bb.max.x]) for (const Y of [bb.min.y, bb.max.y]) for (const Z of [bb.min.z, bb.max.z]) {
        const p = H.group.worldToLocal(o.localToWorld(new o.position.constructor(X, Y, Z)));
        const pc = [p.x, p.y, p.z];
        for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pc[k]); max[k] = Math.max(max[k], pc[k]); }
        n++;
      }
    });
    return { min, max, corners: n };
  },
  frame() {
    const H = window.__elasticHandles;
    if (!H || !H.frame) return null;
    return {
      localFrame: !!H.localFrame,
      base: H.baseBox,
      groupPos: H.group.position.toArray(),
      groupQuat: H.group.quaternion.toArray(),
    };
  },
};
`;

await page.goto(URL0, { waitUntil: 'load' });
await page.evaluate(HELPERS);
await page.setInputFiles('#file', SAMPLE_PATH);
// после setInputFiles приложение успевает загрузить ПРЕДЫДУЩИЙ (по умолчанию) образец —
// ждём нужный блок, а не «какую-то модель»
const EXPECT_UID = process.env.BLOCK_UID || '576';
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
if (EXPECT_UID) {
  await page.waitForFunction((uid) => {
    let hit = false;
    const walk = (n) => { if (String(n.uid) === uid) hit = true; for (const c of n.children || []) walk(c); };
    walk(window.__viewer.model.root);
    return hit;
  }, EXPECT_UID, { timeout: 90000 });
}
console.log('· модель загружена:', SAMPLE);
await page.evaluate(() => window.__viewer.setGumball(true));
await page.waitForTimeout(400);

const blk = await page.evaluate(() => window.__r.rotatedBlock());
if (!blk) { console.error('✗ в модели нет повёрнутого блока'); await browser.close(); process.exit(1); }
console.log('· повёрнутый блок:', blk.name, 'uid', blk.uid, 'quat', JSON.stringify(blk.quat));

await page.click('#texpand');
await page.waitForTimeout(900);
const sel = '#tree li.tnode[data-uid="' + blk.uid + '"] > .trow .tlabel';
await page.waitForSelector(sel, { timeout: 20000 });
await page.click(sel);
for (let i = 0; i < 6; i++) {
  await page.waitForTimeout(700);
  const vis = await page.evaluate(() => !!(window.__elasticHandles && window.__elasticHandles.group.visible));
  if (vis) break;
  await page.click(sel).catch(() => {});
}
await page.evaluate(() => { document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; }); });
await page.waitForTimeout(400);

const fr = await page.evaluate(() => window.__r.frame());
const cb = await page.evaluate((uid) => window.__r.contentLocalBox(uid), blk.uid);
if (!fr) { fail('рамка манипулятора не построена'); }
else {
  console.log('· рамка:', JSON.stringify({ localFrame: fr.localFrame, base: fr.base }));
  if (!fr.localFrame) fail('манипулятор не перешёл в ЛСК узла (рамка не ориентирована)');
  else ok('манипулятор построен в ЛСК блока (рамка ориентирована)');
  if (cb) {
    console.log('· содержимое в ЛСК:', JSON.stringify(cb.min.map(v => +v.toFixed(1))) + ' … ' + JSON.stringify(cb.max.map(v => +v.toFixed(1))));
    if (!fr.base) fail('нет локального габарита рамки');
    else {
      // расхождение по XY — строгое; по Z — допуск на толщину панели (габарит по контуру, а не по телу)
      const dx = Math.max(Math.abs(cb.min[0] - fr.base.min[0]), Math.abs(cb.max[0] - fr.base.max[0]));
      const dy = Math.max(Math.abs(cb.min[1] - fr.base.min[1]), Math.abs(cb.max[1] - fr.base.max[1]));
      const dz = Math.max(Math.abs(cb.min[2] - fr.base.min[2]), Math.abs(cb.max[2] - fr.base.max[2]));
      console.log('· расхождение рамки и содержимого: X', dx.toFixed(1), 'Y', dy.toFixed(1), 'Z', dz.toFixed(1));
      if (dx > 1 || dy > 1) fail('рамка повёрнутого блока не совпадает с содержимым по X/Y');
      else ok('рамка повёрнутого блока совпадает с содержимым по X/Y');
      if (dz > 20) fail('рамка повёрнутого блока не совпадает с содержимым по Z (' + dz.toFixed(1) + ')');
      else ok('рамка повёрнутого блока совпадает с содержимым по Z (допуск на толщину)');
    }
  } else fail('не удалось посчитать содержимое блока');
}

if (errors.length) { console.log('ошибки страницы:'); for (const e of errors.slice(0, 5)) console.log('  ' + e); }
await browser.close();
