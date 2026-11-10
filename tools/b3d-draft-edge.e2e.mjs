/**
 * E2E: интеракт с РЁБРАМИ в инструменте построений 3D (пункт 1 партии 2026-10-30).
 *
 *   node tools/b3d-draft-edge.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-draft-edge.e2e.mjs
 *
 * Проверяет:
 *   • наведение на ребро панели подсвечивает его (маркер-ломаная в сцене);
 *   • при наведении рисуется ПУНКТИРНАЯ бесконечная прямая, КОЛЛИНЕАРНАЯ ребру;
 *   • клик по ребру подтверждает выбор (шаг «смещение»);
 *   • отступ от ребра ПЕРПЕНДИКУЛЯРЕН ребру и направлен «в сторону согласно виду»;
 *   • результат — условно бесконечная линия (line3d, infinite = true) длиной
 *     INFINITE_LENGTH (длину нельзя править — только смещать/удалять).
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE = process.env.SAMPLE || 'Test.b3d';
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
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const fail = (msg) => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = (msg) => console.log('✓ ' + msg);

const HELPERS = `
window.__e = {
  /** Экранная точка на РЕБРЕ панели (середина нижнего ребра контура) + её узел. */
  edgeScreenPoint() {
    const g = window.__viewer.modelGroup;
    const cam = window.__viewer.activeCam || window.__viewer.camera;
    let best = null;
    g.updateMatrixWorld(true);
    g.traverse(o => {
      if (best || !o.isMesh) return;
      const nd = o.userData && o.userData.node;
      if (!nd || nd.type !== 'panel' || !nd.panel || !nd.panel.contour) return;
      if (!o.visible || !o.geometry) return;
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox;
      const V3 = o.position.constructor;
      // середина нижнего ребра контура (z = нижняя грань тела)
      const mid = new V3((bb.min.x + bb.max.x) / 2, bb.min.y, bb.min.z);
      const w = o.localToWorld(mid.clone());
      const s = w.clone().project(cam);
      const x = (s.x + 1) / 2 * innerWidth, y = (1 - s.y) / 2 * innerHeight;
      if (x < 200 || x > innerWidth - 40 || y < 80 || y > innerHeight - 60) return;
      best = { x, y, uid: String(nd.uid), name: nd.name, world: { x: w.x, y: w.y, z: w.z } };
    });
    return best;
  },
  /** Подсветка ребра в сцене (маркер-ломаная цвета 0x62d996). */
  edgeMarker() {
    let found = null;
    window.__viewer.scene.traverse(o => {
      if (found) return;
      if (!o.isLineSegments || !o.material || !o.material.color) return;
      if (o.material.color.getHex() !== 0x62d996) return;
      const p = o.geometry.getAttribute('position');
      found = { points: p.count, renderOrder: o.renderOrder };
    });
    return found;
  },
  /** Пунктирный предпросмотр (линии инструмента в сцене). */
  dashLines() {
    const out = [];
    window.__viewer.scene.traverse(o => {
      if (!o.isLine || !o.material || !o.material.isLineDashedMaterial) return;
      const p = o.geometry.getAttribute('position');
      const a = { x: p.getX(0), y: p.getY(0), z: p.getZ(0) };
      const b = { x: p.getX(1), y: p.getY(1), z: p.getZ(1) };
      out.push({ a, b });
    });
    return out;
  },
  /** Узлы line3d в модели. */
  line3d() {
    const out = [];
    const walk = (n) => {
      if (n.type === 'line3d') out.push({
        uid: String(n.uid), name: n.name,
        infinite: !!(n.line3d && n.line3d.infinite),
        line: n.body && n.body.line ? { p1: n.body.line.p1, p2: n.body.line.p2 } : null,
        pos: n.pos,
      });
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
// ждём нужную модель (по умолчанию приложение грузит свой образец)
await page.waitForFunction(() => {
  let n = 0;
  const walk = (x) => { if (x.type === 'panel') n++; for (const c of x.children || []) walk(c); };
  walk(window.__viewer.model.root);
  return n >= 4;
}, { timeout: 60000 });
console.log('· модель загружена:', SAMPLE);
await page.evaluate(() => { document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; }); });
await page.waitForTimeout(300);

// ── включаем инструмент «параллельная линия» ─────────────────────────────────
await page.evaluate(() => window.__viewer.draft3d.start('parallel'));
await page.waitForTimeout(300);
let st = await page.evaluate(() => window.__e.tool());
console.log('· инструмент:', JSON.stringify({ mode: st.mode, step: st.step, need: st.need }));

// ── ищем ребро на экране ─────────────────────────────────────────────────────
const ep = await page.evaluate(() => window.__e.edgeScreenPoint());
if (!ep) { console.error('✗ не нашли ребро панели на экране'); await browser.close(); process.exit(1); }
console.log('· ребро панели', ep.name, 'uid', ep.uid, 'в точке', Math.round(ep.x), Math.round(ep.y));

// ── наведение: подсветка ребра + пунктирный предпросмотр ─────────────────────
await page.mouse.move(ep.x, ep.y);
await page.waitForTimeout(400);
st = await page.evaluate(() => window.__e.tool());
console.log('· hover:', st.hoverKind, '| шаг:', st.step);
if (st.hoverKind !== 'edge') fail('наведение не распознало ребро (hoverKind=' + st.hoverKind + ')');
else ok('наведение распознало ребро');

const marker = await page.evaluate(() => window.__e.edgeMarker());
if (!marker) fail('подсветка ребра в сцене не появилась');
else ok('ребро подсвечено в сцене (' + marker.points + ' точек)');

// ── пунктирный предпросмотр: коллинеарно ребру ──────────────────────────────
const dash = await page.evaluate(() => window.__e.dashLines());
console.log('· пунктирных прямых в предпросмотре:', dash.length);
if (!dash.length) fail('пунктирный предпросмотр не построен');
else {
  const h = st.hover || {};
  const ed = h.dir || { x: 1, y: 0, z: 0 };
  const hp = h.point || { x: 0, y: 0, z: 0 };
  // ближайшая к ребру пунктирная прямая
  let best = null;
  for (const d of dash) {
    const dx = d.b.x - d.a.x, dy = d.b.y - d.a.y, dz = d.b.z - d.a.z;
    const L = Math.hypot(dx, dy, dz) || 1;
    const u = { x: dx / L, y: dy / L, z: dz / L };
    const cos = Math.abs(u.x * ed.x + u.y * ed.y + u.z * ed.z);
    const dist = Math.abs((hp.x - d.a.x) * ed.x + (hp.y - d.a.y) * ed.y + (hp.z - d.a.z) * ed.z);
    if (!best || cos > best.cos) best = { cos, dist, L };
  }
  console.log('· коллинеарность (cos):', best.cos.toFixed(4), '| длина:', best.L.toFixed(0));
  if (best.cos < 0.999) fail('пунктир не коллинеарен ребру (cos=' + best.cos.toFixed(3) + ')');
  else ok('пунктирный предпросмотр коллинеарен ребру');
}

// ── клик по ребру → шаг «смещение» ────────────────────────────────────────────
await page.mouse.click(ep.x, ep.y);
await page.waitForTimeout(300);
st = await page.evaluate(() => window.__e.tool());
console.log('· после клика:', JSON.stringify({ sub: st.sub, edges: st.edges, offsetDriven: st.offsetDriven }));
if (st.sub !== 'offset' || !st.edges) fail('клик по ребру не подтвердил выбор (sub=' + st.sub + ')');
else ok('ребро выбрано, шаг смещения');
const edgeSt = st;
// точка клика на ребре (в мире) — база для проверки перпендикулярности отступа
const clickWorld = await page.evaluate(({ x, y }) => {
  const h = window.__viewer.pickPoint(x, y);
  return h ? { x: h.point.x, y: h.point.y, z: h.point.z } : null;
}, { x: ep.x, y: ep.y });

// ── ведём курсором вбок от ребра (отступ) ───────────────────────────────────
await page.mouse.move(ep.x + 60, ep.y - 40, { steps: 6 });
await page.waitForTimeout(300);
st = await page.evaluate(() => window.__e.tool());
console.log('· отступ курсором:', st.offset);

// ── вводим отступ числом и подтверждаем ──────────────────────────────────────
await page.evaluate(() => window.__viewer.draft3d.setParams({ offset: 120 }));
await page.waitForTimeout(200);
await page.keyboard.press('Enter');
await page.waitForTimeout(800);
const lines = await page.evaluate(() => window.__e.line3d());
console.log('· узлы line3d:', JSON.stringify(lines));
const ln = lines[lines.length - 1];
if (!ln) fail('бесконечная линия не создана');
else {
  if (!ln.infinite) fail('линия не помечена как бесконечная');
  else ok('линия создана как условно бесконечная');
  const len = Math.hypot(ln.line.p2.x - ln.line.p1.x, ln.line.p2.y - ln.line.p1.y, ln.line.p2.z - ln.line.p1.z);
  console.log('· длина линии:', len.toFixed(0), 'мм');
  if (len < 10000) fail('линия не максимально длинная (' + len.toFixed(0) + ' мм)');
  else ok('линия максимально длинная (' + len.toFixed(0) + ' мм)');
  // линия ПАРАЛЛЕЛЬНА ребру: ребро — вдоль локальной оси X панели (нижнее ребро)
  const d = { x: ln.line.p2.x - ln.line.p1.x, y: ln.line.p2.y - ln.line.p1.y, z: ln.line.p2.z - ln.line.p1.z };
  const nrm = Math.hypot(d.x, d.y, d.z) || 1;
  const dir = { x: d.x / nrm, y: d.y / nrm, z: d.z / nrm };
  console.log('· направление линии:', JSON.stringify(dir));
  // смещение перпендикулярно ребру: вектор «линия − точка ребра» ⟂ направлению ребра
  const anchor = ln.pos || { x: 0, y: 0, z: 0 };
  const edge = edgeSt.edge || null;
  const base = edge ? edge.point : (clickWorld || ep.world);
  const ov = { x: anchor.x - base.x, y: anchor.y - base.y, z: anchor.z - base.z };
  const olen = Math.hypot(ov.x, ov.y, ov.z);
  const cos = Math.abs((ov.x * dir.x + ov.y * dir.y + ov.z * dir.z) / (olen || 1));
  console.log('· опорная точка:', JSON.stringify(anchor), '| точка ребра:', JSON.stringify(base));
  console.log('· отступ:', olen.toFixed(1), 'мм, неперпендикулярность cos =', cos.toFixed(3));
  if (Math.abs(olen - 120) > 5) fail('отступ не равен заданному 120 мм (' + olen.toFixed(1) + ')');
  else ok('отступ от ребра = 120 мм');
  if (cos > 0.15) fail('отступ не перпендикулярен ребру (cos=' + cos.toFixed(3) + ')');
  else ok('отступ перпендикулярен ребру');
}

if (errors.length) { console.log('ошибки страницы:'); for (const e of errors.slice(0, 5)) console.log('  ' + e); }
await browser.close();
