/**
 * E2E: инструмент «Размер 3D» цепляется за узлы (углы) деталей.
 *
 *   node tools/b3d-draft-size-node.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-draft-size-node.e2e.mjs
 *
 * Проверяет:
 *   • наведение на УГОЛ детали распознаётся как узел (не грань) и подсвечивается;
 *   • клик по углу фиксирует точку размера;
 *   • размер между двумя углами = расстояние между ними, узел size3d создан.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:\\Работа\\YandexDisk\\Bazis8\\Скрипты\\Кабанизм\\AGENTS\\webviewer\\public\\samples\\Test.b3d';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find((p) => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
const fail = (msg) => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = (msg) => console.log('✓ ' + msg);

const HELPERS = `
window.__S = {
  /** Экранные координаты двух углов контура панели (мир + экран). */
  panelCorners() {
    const g = window.__viewer.modelGroup;
    const cam = window.__viewer.activeCam || window.__viewer.camera;
    let best = null;
    g.updateMatrixWorld(true);
    g.traverse(o => {
      if (best || !o.isMesh) return;
      const nd = o.userData && o.userData.node;
      if (!nd || nd.type !== 'panel' || !o.geometry) return;
      if (!o.visible) return;
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox;
      const V3 = o.position.constructor;
      const corners = [
        new V3(bb.min.x, bb.min.y, bb.min.z),
        new V3(bb.max.x, bb.max.y, bb.min.z),
      ];
      const scr = corners.map(c => {
        const w = o.localToWorld(c.clone());
        const s = w.clone().project(cam);
        return { x: (s.x + 1) / 2 * innerWidth, y: (1 - s.y) / 2 * innerHeight, world: { x: w.x, y: w.y, z: w.z } };
      });
      if (scr.some(p => p.x < 200 || p.x > innerWidth - 40 || p.y < 80 || p.y > innerHeight - 60)) return;
      best = { uid: String(nd.uid), name: nd.name, corners: scr };
    });
    return best;
  },
  sizeNodes() {
    const out = [];
    const walk = (n) => {
      if (n.type === 'size3d') out.push({ uid: String(n.uid), size: n.body && n.body.size, pos: n.pos });
      for (const c of n.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    return out;
  },
  tool: () => window.__viewer.draft3d.state(),
};
`;

await page.goto(URL0, { waitUntil: 'load' });
await page.evaluate(HELPERS);
await page.setInputFiles('#file', SAMPLE_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
await page.waitForFunction(() => {
  let n = 0;
  const walk = (x) => { if (x.type === 'panel') n++; for (const c of x.children || []) walk(c); };
  walk(window.__viewer.model.root);
  return n >= 4;
}, { timeout: 60000 });
console.log('· модель загружена');

await page.evaluate(() => { document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; }); });
await page.waitForTimeout(300);
await page.evaluate(() => window.__viewer.draft3d.start('size'));
await page.waitForTimeout(300);

const pc = await page.evaluate(() => window.__S.panelCorners());
if (!pc) { console.error('✗ не нашли панель с углами на экране'); await browser.close(); process.exit(1); }
const [c0, c1] = pc.corners;
console.log('· панель', pc.name, 'угол 1:', Math.round(c0.x), Math.round(c0.y), '| угол 2:', Math.round(c1.x), Math.round(c1.y));

// ── наведение на угол ────────────────────────────────────────────────────────
await page.mouse.move(c0.x, c0.y);
await page.waitForTimeout(400);
let st = await page.evaluate(() => window.__S.tool());
console.log('· hover:', st.hoverKind, st.hover && st.hover.edgeKind);
if (st.hoverKind !== 'point') fail('наведение на угол не распознано как узел (hoverKind=' + st.hoverKind + ')');
else ok('угол детали распознан как узел');
const hoverKind = st.hover && st.hover.nodeKind;
if (hoverKind !== 'corner') fail('подсвечен не угловой узел: ' + hoverKind);
else ok('подсвечен угловой узел детали');

// ── клик по двум углам ───────────────────────────────────────────────────────
await page.mouse.click(c0.x, c0.y);
await page.waitForTimeout(300);
await page.mouse.move(c1.x, c1.y);
await page.waitForTimeout(300);
await page.mouse.click(c1.x, c1.y);
await page.waitForTimeout(900);

const sizes = await page.evaluate(() => window.__S.sizeNodes());
console.log('· узлы размера:', JSON.stringify(sizes));
if (!sizes.length) fail('узел размера не создан');
else {
  const expect = Math.hypot(c1.world.x - c0.world.x, c1.world.y - c0.world.y, c1.world.z - c0.world.z);
  console.log('· ожидаемая длина:', expect.toFixed(1), '| в узле:', sizes[sizes.length - 1].size);
  if (Math.abs(sizes[sizes.length - 1].size - expect) > 1) fail('длина размера не совпадает с расстоянием между углами');
  else ok('размер между углами = расстояние между ними');
}

if (errors.length) { console.log('ошибки страницы:'); for (const e of errors.slice(0, 5)) console.log('  ' + e); }
await browser.close();
