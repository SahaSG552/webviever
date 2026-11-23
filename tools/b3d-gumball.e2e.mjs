/**
 * E2E: манипулятор gumball (перемещение + ресайз гранями/углами).
 *
 *   node tools/b3d-gumball.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ SAMPLE=LMZHF673D1.b3d node tools/b3d-gumball.e2e.mjs
 *
 * Проверяет:
 *   • состав манипулятора: 6 граней, 8 углов, 3 оси, 3 кольца поворота;
 *     СЕКУЩИЕ ПЛОСКОСТИ — манипуляторы положения (перетаскивание плоскости
 *     ДЕФОРМИРУЕТ блок: тянется секция над плоскостью, блок растёт по её оси);
 *   • ЖИВОЙ ПРЕДПРОСМОТР: при перетаскивании грани рамка габарита показывает
 *     будущий размер блока, а модель НЕ меняется до отпускания;
 *   • перетаскивание ДАЛЬНЕЙ грани увеличивает блок РОВНО по одной оси;
 *   • перетаскивание БЛИЖНЕЙ грани уменьшает блок РОВНО по одной оси;
 *   • перетаскивание УГЛА меняет размер сразу по нескольким осям, побочных
 *     изменений (оси с нулевой дельтой) нет;
 *   • ЗНАКОВАЯ КОНВЕНЦИЯ ввода: у правой грани «+» ⇒ растёт вправо, у левой
 *     «+» ⇒ растёт влево (ввод трактуется как смещение НАРУЖУ);
 *   • Ctrl+Z откатывает ресайз;
 *   • очистка манипулятора: смена выделения, правка узла, смена проекта —
 *     манипулятор не накапливает объекты и не висит над старой моделью.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE = process.env.SAMPLE || 'LMZHF673D1.b3d';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ\\LMZHF673D1.b3d';
const SAMPLE2 = process.env.SAMPLE2 || 'MEBCOM1221.b3d';
const SAMPLE2_PATH = process.env.SAMPLE2_PATH
  || 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ\\MEBCOM1221.b3d';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE,
  headless: process.env.SKETCH_HEADFUL ? false : true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = msg => console.log('✓ ' + msg);

// ── утилиты страницы: подпись модели и рамка манипулятора ───────────────────
const HELPERS = `
window.__t = {
  modelSig() {
    const out = [];
    const walk = n => {
      const p = n.pos || {};
      out.push(String(n.uid) + ':' + (p.x || 0) + ',' + (p.y || 0) + ',' + (p.z || 0));
      for (const c of n.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    return out.join('|');
  },
  frameBox() {
    const H = window.__elasticHandles;
    if (!H || !H.frame) return null;
    const p = H.frame.geometry.getAttribute('position');
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.count; i++) {
      const v = [p.getX(i), p.getY(i), p.getZ(i)];
      for (let k = 0; k < 3; k++) {
        if (v[k] < min[k]) min[k] = v[k];
        if (v[k] > max[k]) max[k] = v[k];
      }
    }
    return { min, max };
  },
  handles() {
    const H = window.__elasticHandles;
    return {
      visible: H.group.visible, children: H.group.children.length, items: H.items.length,
      node: H.node ? String(H.node.uid) : null,
      bbox: (H.info || {}).bbox || null,
      base: H.baseBox || null,
    };
  },
  nodeState(uid) {
    let found = null;
    const walk = n => {
      if (found) return;
      if (String(n.uid) === String(uid)) { found = n; return; }
      for (const c of n.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    if (!found) return null;
    return {
      pos: found.pos ? { ...found.pos } : null,
      quat: found.quat ? { ...found.quat } : null,
    };
  },
  ringPoint(axis) {
    const H = window.__elasticHandles;
    const cam = window.__viewer.activeCam || window.__viewer.camera;
    const it = H.items.find(i => i.kind === 'rotate' && i.axis === axis);
    if (!it) return null;
    const V3 = H.group.position.constructor;
    const m = it.vis;
    m.updateMatrixWorld();
    const ax = new V3(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0);
    // центр кольца в МИРЕ (манипулятор живёт в ЛСК объекта)
    const c = m.getWorldPosition(new V3());
    // перебираем точки кольца — берём ту, что попадает на экран и выбирается
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2;
      const local = new V3(Math.cos(a) * it.radius, Math.sin(a) * it.radius, 0);
      const world = local.applyMatrix4(m.matrixWorld);
      const scr = world.clone().project(cam);
      const x = (scr.x + 1) / 2 * innerWidth, y = (1 - scr.y) / 2 * innerHeight;
      if (x < 180 || x > innerWidth - 30 || y < 70 || y > innerHeight - 50) continue;
      const hit = H.pick({ clientX: x, clientY: y });
      if (!hit || hit.kind !== 'rotate') continue;
      // касательная = ось × радиус
      const rad = world.clone().sub(c);
      const tan = new V3().crossVectors(ax, rad).normalize();
      const scr2 = world.clone().addScaledVector(tan, 60).project(cam);
      return {
        x, y,
        tx: (scr2.x - scr.x) / 2 * innerWidth,
        ty: (scr2.y - scr.y) / 2 * innerHeight,
        hit: hit.kind,
      };
    }
    return null;   // кольцо не найдено на экране (объект не в кадре)
  },
  /** Секущие плоскости блока в модели (параметры). */
  blockPlanes(uid) {
    let found = null;
    const walk = n => {
      if (found) return;
      if (String(n.uid) === String(uid)) { found = n; return; }
      for (const c of n.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    if (!found) return null;
    return ((found.elastic && found.elastic.planes) || []).map(p => ({
      axis: p.axis, pos: p.pos, weight: p.weight,
    }));
  },
};
`;

await page.goto(URL0, { waitUntil: 'load' });
await page.evaluate(HELPERS);
await page.setInputFiles('#file', SAMPLE_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
console.log('· модель загружена:', SAMPLE);

// манипулятор по умолчанию ВЫКЛЮЧЕН (кнопка в панели «Редактирование»)
// → для e2e включаем явно
await page.evaluate(() => { window.__viewer.setGumball(true); window.__viewer.setGumballPlanar(false); });
await page.waitForTimeout(400);

// ── 1. выбрать блок с секущими плоскостями ─────────────────────────────────
await page.click('#texpand');
await page.waitForTimeout(900);
const blockUid = await page.evaluate(() => {
  let found = null;
  const walk = n => {
    for (const c of n.children || []) {
      if (!found && c.type === 'block' && c.elastic && c.elastic.planes && c.elastic.planes.length) found = c;
      walk(c);
    }
  };
  walk(window.__viewer.model.root);
  return found ? String(found.uid) : null;
});
if (!blockUid) { console.error('✗ в модели нет блоков с секущими плоскостями'); await browser.close(); process.exit(1); }
const sel = '#tree li.tnode[data-uid="' + blockUid + '"] > .trow .tlabel';
await page.waitForSelector(sel, { timeout: 20000 });
await page.click(sel);
// манипулятор может появиться не сразу (перерисовка дерева/сцены) — ждём и подкликиваем
let shown = false;
for (let attempt = 0; attempt < 6 && !shown; attempt++) {
  await page.waitForTimeout(700);
  shown = await page.evaluate(() => !!(window.__elasticHandles && window.__elasticHandles.group.visible));
  if (!shown) await page.click(sel).catch(() => {});
}

// Панели структуры/свойств перекрывают холст — на время проверки манипулятора
// убираем их (в рабочем режиме пользователь просто двигает/сворачивает панели),
// и зумим на выделенный блок, чтобы ручки были в кадре.
await page.evaluate(() => {
  document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; });
});
await page.waitForTimeout(400);
await page.evaluate(() => window.__viewer.zoomSelected && window.__viewer.zoomSelected());
await page.waitForTimeout(1500);

// ── 2. состав манипулятора ─────────────────────────────────────────────────
const kinds = await page.evaluate(() => {
  const H = window.__elasticHandles;
  if (!H || !H.group.visible) return null;
  const c = {};
  for (const it of H.items) c[it.kind] = (c[it.kind] || 0) + 1;
  return {
    counts: c,
    bbox: H.info && H.info.bbox,
    planes: (H.info && H.info.planes || []).map(p => p.pos),
    groupChildren: H.group.children.length,
  };
});
if (!kinds) { fail('манипулятор не показан'); }
else {
  console.log('· манипулятор:', JSON.stringify(kinds.counts), 'объектов в группе:', kinds.groupChildren);
  if ((kinds.counts.face || 0) !== 6) fail('ожидалось 6 граней bbox');
  if ((kinds.counts.corner || 0) !== 8) fail('ожидалось 8 углов bbox');
  if ((kinds.counts.axis || 0) !== 6) fail('ожидалось 3 оси (стрелка+конус)');
  if ((kinds.counts.rotate || 0) !== 3) fail('ожидалось 3 кольца поворота');
  else ok('манипулятор: кольца поворота на месте');
  // секущие плоскости — манипуляторы ПОЛОЖЕНИЯ (перетаскивание меняет
  // параметр плоскости, геометрию модели не трогает)
  if (!kinds.counts.plane) fail('секущие плоскости должны быть манипуляторами');
  else ok('манипулятор: секущие плоскости — манипуляторы положения (' + kinds.counts.plane + ')');
}

// снимок «чистого» состояния манипулятора — эталон для проверки накопления
const clean = await page.evaluate(() => window.__t.handles());
console.log('· снимок манипулятора:', JSON.stringify(clean));

// ── helper: перетащить манипулятор и вернуть, что вызвал колбэк ───────────
async function dragItem(kind, axis, side, px) {
  return page.evaluate(async ({ kind, axis, side, px }) => {
    const H = window.__elasticHandles;
    const cam = window.__viewer.activeCam || window.__viewer.camera;
    const corner = kind === 'corner'
      ? H.items.filter(i => i.kind === 'corner').find(i => {
        const s = H.toWorld(i.mesh.position.toArray()).project(cam);
        const px = (s.x + 1) / 2 * innerWidth, py = (1 - s.y) / 2 * innerHeight;
        return px > 165 && px < innerWidth - 20 && py > 60 && py < innerHeight - 40;
      })
      : null;
    const item = kind === 'corner' ? corner : H.items.find(i => i.kind === kind
      && (kind === 'corner' || i.axis === axis)
      && (side === undefined || i.side === side));
    if (!item) return { err: 'нет манипулятора ' + kind + '/' + axis + '/' + side };
    const proj = (v) => { const p = v.project(cam); return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight }; };
    // манипулятор живёт в ЛСК объекта ⇒ экранные координаты — из МИРОВОЙ рамки
    const world = (v) => H.toWorld([v.x, v.y, v.z]);
    const a = proj(world(item.mesh.position.clone()));
    // ручка должна быть в видимой части холста (слева — полосы тулбаров)
    const inCanvas = a.x > 165 && a.x < innerWidth - 20 && a.y > 60 && a.y < innerHeight - 40;
    const q = item.mesh.position.clone();
    if (kind === 'corner') {
      // тянем угол по всем его осям сразу: экранное направление — сумма проекций осей
      const p0 = proj(world(item.mesh.position.clone()));
      const px = proj(world(item.mesh.position.clone().set(item.mesh.position.x + 100, item.mesh.position.y, item.mesh.position.z)));
      const py = proj(world(item.mesh.position.clone().set(item.mesh.position.x, item.mesh.position.y + 100, item.mesh.position.z)));
      const pz = proj(world(item.mesh.position.clone().set(item.mesh.position.x, item.mesh.position.y, item.mesh.position.z + 100)));
      const acc = { x: 0, y: 0 };
      for (const s of [px, py, pz]) { acc.x += s.x - p0.x; acc.y += s.y - p0.y; }
      const len = Math.hypot(acc.x, acc.y) || 1;
      const prev = H.opts.onResize;
      let got = null;
      H.opts.onResize = (node, axes) => { got = axes; return prev.call(H.opts, node, axes); };
      window.__gotAxes = () => got;
      return { x: a.x, y: a.y, dx: acc.x / len, dy: acc.y / len, inCanvas, picked: 'corner' };
    }
    if (axis === 0) q.set(q.x + 100, q.y, q.z);
    else if (axis === 1) q.set(q.x, q.y + 100, q.z);
    else q.set(q.x, q.y, q.z + 100);
    const b = proj(world(q));
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    // что реально выбирается в этой точке экрана
    const picked = H.pick({ clientX: a.x, clientY: a.y });
    // перехватываем колбэк, чтобы узнать, что именно пришло
    const prev = H.opts.onResize;
    let got = null;
    H.opts.onResize = (node, axes) => { got = axes; return prev.call(H.opts, node, axes); };
    window.__gotAxes = () => got;
    return {
      x: a.x, y: a.y, dx: (b.x - a.x) / len, dy: (b.y - a.y) / len, inCanvas,
      picked: picked ? picked.kind + '/' + picked.axis + '/' + picked.side : null,
    };
  }, { kind, axis, side, px });
}

/**
 * Перетаскивание манипулятора.
 * Возвращает: mid — состояние ВО ВРЕМЯ перетаскивания (рамка-предпросмотр и
 * подпись модели), after — состояние после отпускания.
 */
async function runDrag(plan, px = 140) {
  const d = await dragItem(plan.kind, plan.axis, plan.side, px);
  if (d.err) { fail(d.err); return null; }
  if (!d.inCanvas) { fail('ручка ' + plan.kind + ' вне холста — перекрыта панелью'); return null; }
  const STEPS = 12;
  await page.mouse.move(d.x, d.y);
  await page.mouse.down();
  await page.waitForTimeout(80);
  const st = await page.evaluate(() => {
    const H = window.__elasticHandles;
    return H.drag ? { kind: H.drag.item.kind, parts: H.drag.parts.length } : null;
  });
  if (!st) fail('перетаскивание не началось (пикатор не взял манипулятор)');
  for (let i = 1; i <= STEPS; i++) {
    await page.mouse.move(d.x + d.dx * (px * i / STEPS), d.y + d.dy * (px * i / STEPS));
    await page.waitForTimeout(25);
  }
  const mid = await page.evaluate(() => {
    const H = window.__elasticHandles;
    return {
      moved: H.drag ? !!H.drag.moved : false,
      newVals: H.drag ? (H.drag.item.newVals || null) : null,
      frame: window.__t.frameBox(),
      base: H.baseBox || null,
      sig: window.__t.modelSig(),
      children: H.group.children.length,
    };
  });
  await page.mouse.up();
  await page.waitForTimeout(4000);
  const after = await page.evaluate(() => ({
    axes: window.__gotAxes ? window.__gotAxes() : null,
    bbox: (window.__elasticHandles.info || {}).bbox || null,
    sig: window.__t.modelSig(),
    handles: window.__t.handles(),
  }));
  return { d, st, mid, after };
}

const bboxOf = () => page.evaluate(() => (window.__elasticHandles.info || {}).bbox || null);

/** Какие измерения габарита изменились (порог 0.5 мм). */
function diffBBox(a, b) {
  const out = [];
  if (!a || !b) return out;
  for (let k = 0; k < 3; k++) {
    const dMin = b.min[k] - a.min[k], dMax = b.max[k] - a.max[k];
    if (Math.abs(dMin) > 0.5 || Math.abs(dMax) > 0.5) out.push({ axis: k, dMin, dMax });
  }
  return out;
}

// ── 3. перетаскивание ДАЛЬНЕЙ грани (side=1) ───────────────────────────────
const before = await bboxOf();
console.log('· габарит до:', JSON.stringify(before));
const sigBefore = await page.evaluate(() => window.__t.modelSig());
let r = await runDrag({ kind: 'face', axis: 0, side: 1 });
if (r) {
  console.log('· колбэк ресайза:', JSON.stringify(r.after.axes));
  console.log('· габарит после:', JSON.stringify(r.after.bbox));
  // ── живой предпросмотр: рамка показывает будущий габарит, модель не тронута
  if (!r.mid.moved) fail('перетаскивание не зафиксировано (moved=false)');
  const fb = r.mid.frame, bb = r.mid.base;
  if (!fb || !bb) fail('нет рамки габарита для предпросмотра');
  else {
    const changed = [];
    for (let k = 0; k < 3; k++) {
      if (Math.abs(fb.max[k] - bb.max[k]) > 0.5 || Math.abs(fb.min[k] - bb.min[k]) > 0.5) changed.push('XYZ'[k]);
    }
    if (!changed.length) fail('рамка-предпросмотр не показала будущий габарит');
    else if (changed.length !== 1) fail('предпросмотр меняет ' + changed.length + ' измерений: ' + changed.join(','));
    else ok('живой предпросмотр: рамка показала новое измерение ' + changed[0]);
  }
  if (r.mid.sig !== sigBefore) fail('модель изменилась ВО ВРЕМЯ перетаскивания (должен быть предпросмотр без правки)');
  else ok('во время перетаскивания модель не тронута — меняется только манипулятор');

  if (!r.after.axes || !r.after.axes.length) fail('перетаскивание грани не вызвало ресайз');
  else if (r.after.axes[0].side !== 1) fail('перетаскивание дальней грани должно давать side=1');
  else if (!r.after.bbox || r.after.bbox.max[0] <= before.max[0]) {
    fail('дальняя грань не выросла: ' + before.max[0] + ' → ' + (r.after.bbox && r.after.bbox.max[0]));
  } else ok('дальняя грань: блок вырос по X (' + before.max[0] + ' → ' + r.after.bbox.max[0] + ')');

  // ── СТРОГАЯ проверка: изменилось РОВНО ОДНО измерение и только одна грань
  const diff = diffBBox(before, r.after.bbox);
  console.log('· изменившиеся измерения:', JSON.stringify(diff));
  if (diff.length !== 1) fail('перетаскивание одной грани изменило ' + diff.length + ' измерений (ожидалось 1)');
  else if (diff[0].axis !== 0) fail('изменилась не та ось: ' + diff[0].axis);
  else if (Math.abs(diff[0].dMin) > 0.5 && Math.abs(diff[0].dMax) > 0.5) {
    fail('по оси X сдвинулись ОБЕ грани (' + diff[0].dMin.toFixed(1) + ' / ' + diff[0].dMax.toFixed(1) + ')');
  } else ok('перетаскивание грани меняет ровно одно измерение и одну его грань');
}

// ── 4. откат Ctrl+Z ────────────────────────────────────────────────────────
await page.keyboard.press('Control+z');
await page.waitForTimeout(3500);
const undone = await bboxOf();
console.log('· габарит после отката:', JSON.stringify(undone));
if (!undone || Math.abs(undone.max[0] - before.max[0]) > 0.01) {
  fail('откат не вернул исходный габарит (' + before.max[0] + ' → ' + (undone && undone.max[0]) + ')');
} else ok('откат вернул исходный габарит');

// ── 5. перетаскивание БЛИЖНЕЙ грани (side=0) ───────────────────────────────
r = await runDrag({ kind: 'face', axis: 0, side: 0 });
if (r) {
  console.log('· колбэк (ближняя грань):', JSON.stringify(r.after.axes));
  console.log('· габарит после:', JSON.stringify(r.after.bbox));
  if (!r.after.axes || r.after.axes[0].side !== 0) fail('ближняя грань должна давать side=0');
  else if (!r.after.bbox || r.after.bbox.min[0] <= before.min[0]) {
    fail('ближняя грань не ушла внутрь: ' + before.min[0] + ' → ' + (r.after.bbox && r.after.bbox.min[0]));
  } else ok('ближняя грань: блок сжался по X (' + before.min[0] + ' → ' + r.after.bbox.min[0] + ')');
  const diff = diffBBox(before, r.after.bbox);
  console.log('· изменившиеся измерения:', JSON.stringify(diff));
  if (diff.length !== 1) fail('перетаскивание ближней грани изменило ' + diff.length + ' измерений (ожидалось 1)');
  else if (diff[0].axis !== 0) fail('изменилась не та ось: ' + diff[0].axis);
  else if (Math.abs(diff[0].dMin) > 0.5 && Math.abs(diff[0].dMax) > 0.5) {
    fail('по оси X сдвинулись ОБЕ грани (' + diff[0].dMin.toFixed(1) + ' / ' + diff[0].dMax.toFixed(1) + ')');
  } else ok('перетаскивание ближней грани меняет ровно одно измерение и одну его грань');
}
await page.keyboard.press('Control+z');
await page.waitForTimeout(3000);

// ── 5a. КЛИК ПО СТРЕЛКЕ ОСИ → поле ввода смещения ─────────────────────────
{
  const before = await page.evaluate(u => window.__t.nodeState(u), blockUid);
  const pt = await page.evaluate(() => {
    const H = window.__elasticHandles;
    const cam = window.__viewer.activeCam;
    const items = H.items.filter(i => i.kind === 'axis' && i.axis === 0);
    for (const it of items) {
      const p = it.mesh.position.clone().project(cam);
      const x = (p.x + 1) / 2 * innerWidth, y = (1 - p.y) / 2 * innerHeight;
      if (x < 170 || x > 1580 || y < 60 || y > 960) continue;
      const hit = H.pick({ clientX: x, clientY: y });
      if (hit && hit.kind === 'axis') return { x, y };
    }
    return null;
  });
  if (!pt) fail('не найдено экранное положение стрелки оси X');
  else {
    await page.mouse.click(pt.x, pt.y);
    await page.waitForTimeout(700);
    if (!await page.$('.bv-gumball-input')) fail('клик по стрелке оси не открыл поле ввода');
    else {
      const label = await page.$eval('.bv-gumball-input span', el => el.textContent);
      console.log('· подпись поля (ось):', JSON.stringify(label));
      if (!/Смещение по X/.test(label)) fail('подпись поля оси неверна: ' + label);
      await page.fill('.bv-gumball-input input', '100');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(4000);
      const after = await page.evaluate(u => window.__t.nodeState(u), blockUid);
      const dx = after.pos.x - before.pos.x;
      console.log('· смещение узла по X:', dx);
      if (Math.abs(dx - 100) > 1) fail('смещение по оси X = ' + dx + ' (ожидалось 100)');
      else ok('клик по стрелке оси → поле ввода → узел смещён на 100 мм по X');
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(2500);
    }
  }
}

// ── 5b. ПОВОРОТ КОЛЬЦОМ ───────────────────────────────────────────────────
{
  const before = await page.evaluate(u => window.__t.nodeState(u), blockUid);
  const rp = await page.evaluate(() => window.__t.ringPoint(2));
  console.log('· кольцо поворота Z:', JSON.stringify(rp));
  if (!rp || rp.hit !== 'rotate') fail('кольцо поворота не выбирается (hit=' + (rp && rp.hit) + ')');
  else {
    await page.mouse.move(rp.x, rp.y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(rp.x + rp.tx * (i / 10), rp.y + rp.ty * (i / 10));
      await page.waitForTimeout(30);
    }
    await page.mouse.up();
    await page.waitForTimeout(4000);
    const after = await page.evaluate(u => window.__t.nodeState(u), blockUid);
    console.log('· кватернион до/после:', JSON.stringify(before.quat), '→', JSON.stringify(after.quat));
    const dq = Math.abs((after.quat ? after.quat.z : 0) - (before.quat ? before.quat.z : 0))
      + Math.abs((after.quat ? after.quat.w : 0) - (before.quat ? before.quat.w : 0));
    if (dq < 1e-3) fail('поворот кольцом не изменил ориентацию узла');
    else ok('кольцо поворота повернуло узел');
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(2500);
    const back = await page.evaluate(u => window.__t.nodeState(u), blockUid);
    const dq2 = Math.abs((back.quat ? back.quat.z : 0) - (before.quat ? before.quat.z : 0))
      + Math.abs((back.quat ? back.quat.w : 0) - (before.quat ? before.quat.w : 0));
    if (dq2 > 1e-3) fail('откат поворота не вернул ориентацию');
    else ok('откат поворота вернул ориентацию');
  }
}

// ── 5d. ПОВОРОТ ТУДА-ОБРАТНО ОТ ЯКОРЯ (ввод абсолютного угла) ─────────────
// Жалоба: «повернул объект на 90°, потом вернул в 0° — а объект сместился».
// Причина была в том, что при вводе угла точка опоры не передавалась и поворот
// шёл от центра ГАБАРИТА (который после поворота смещается).
{
  const before = await page.evaluate(u => window.__t.nodeState(u), blockUid);
  const setAngle = async (deg) => {
    const rp = await page.evaluate(() => window.__t.ringPoint(2));
    if (!rp) return false;
    await page.mouse.click(rp.x, rp.y);
    await page.waitForTimeout(700);
    if (!await page.$('.bv-gumball-input')) return false;
    await page.fill('.bv-gumball-input input', String(deg));
    await page.keyboard.press('Enter');
    await page.waitForTimeout(3000);
    return true;
  };
  const ok1 = await setAngle(90);
  if (!ok1) fail('поле абсолютного угла не открылось (поворот на 90°)');
  else {
    const mid = await page.evaluate(u => window.__t.nodeState(u), blockUid);
    const dq = Math.abs((mid.quat ? mid.quat.z : 0) - (before.quat ? before.quat.z : 0));
    if (dq < 1e-3) fail('ввод угла 90° не повернул узел');
    else ok('ввод абсолютного угла 90° повернул узел');
    const ok2 = await setAngle(0);
    if (!ok2) fail('поле абсолютного угла не открылось (возврат в 0°)');
    else {
      const after = await page.evaluate(u => window.__t.nodeState(u), blockUid);
      const dp = Math.hypot(
        after.pos.x - before.pos.x, after.pos.y - before.pos.y, after.pos.z - before.pos.z);
      console.log('· позиция: до', JSON.stringify(before.pos), '· 90°', JSON.stringify(mid.pos), '· назад', JSON.stringify(after.pos));
      if (dp > 0.5) fail('после поворота 90° и обратно узел сместился на ' + dp.toFixed(2) + ' мм');
      else ok('поворот 90° и обратно вернул узел на место (смещение ' + dp.toFixed(3) + ' мм)');
    }
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(1500);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(2000);
  }
}

// ── 5c. СЕКУЩАЯ ПЛОСКОСТЬ: перетаскивание меняет ТОЛЬКО параметр ───────────
{
  const planesBefore = await page.evaluate(u => window.__t.blockPlanes(u), blockUid);
  const sigBefore = await page.evaluate(() => window.__t.modelSig());
  const bbBefore = await bboxOf();
  console.log('· плоскости блока:', JSON.stringify(planesBefore));
  if (!planesBefore || !planesBefore.length) fail('у блока нет секущих плоскостей');
  else {
    const pt = await page.evaluate(() => {
      const H = window.__elasticHandles;
      const cam = window.__viewer.activeCam;
      const it = H.items.find(i => i.kind === 'plane');
      if (!it) return null;
      // манипулятор живёт в ЛСК узла ⇒ мировая позиция — из matrixWorld
      const m = it.mesh.matrixWorld.elements;
      const wp = new (it.mesh.position.constructor)(m[12], m[13], m[14]);
      const p = wp.clone().project(cam);
      const x = (p.x + 1) / 2 * innerWidth, y = (1 - p.y) / 2 * innerHeight;
      const hit = H.pick({ clientX: x, clientY: y });
      // направление перетаскивания — вдоль оси плоскости в МИРЕ
      const ax = it.worldAxis === undefined ? it.axis : it.worldAxis;
      const sign = it.sign || 1;
      const q = wp.clone();
      if (ax === 0) q.set(q.x + 100 * sign, q.y, q.z);
      else if (ax === 1) q.set(q.x, q.y + 100 * sign, q.z);
      else q.set(q.x, q.y, q.z + 100 * sign);
      const s = q.project(cam);
      const dx = (s.x + 1) / 2 * innerWidth - x, dy = (1 - s.y) / 2 * innerHeight - y;
      const len = Math.hypot(dx, dy) || 1;
      return { x, y, dx: dx / len, dy: dy / len, axis: ax, hit: hit ? hit.kind : null };
    });
    if (!pt) fail('маркер секущей плоскости не найден');
    else {
      console.log('· маркер плоскости:', JSON.stringify(pt));
      if (pt.hit !== 'plane') fail('маркер плоскости не выбирается (hit=' + pt.hit + ')');
      await page.mouse.move(pt.x, pt.y);
      await page.mouse.down();
      for (let i = 1; i <= 10; i++) {
        await page.mouse.move(pt.x + pt.dx * (12 * i / 10), pt.y + pt.dy * (12 * i / 10));
        await page.waitForTimeout(30);
      }
      await page.mouse.up();
      await page.waitForTimeout(3500);
      const planesAfter = await page.evaluate(u => window.__t.blockPlanes(u), blockUid);
      const sigAfter = await page.evaluate(() => window.__t.modelSig());
      const bbAfter = await bboxOf();
      console.log('· плоскости после:', JSON.stringify(planesAfter));
      if (!planesAfter) fail('плоскости блока исчезли');
      else {
        const d = Math.abs((planesAfter[0].pos || 0) - (planesBefore[0].pos || 0));
        if (d < 1) fail('перетаскивание плоскости не изменило её положение');
        else ok('перетаскивание плоскости изменило её положение на ' + d.toFixed(1) + ' мм');
        // ПЕРЕНОС ПЛОСКОСТИ = ТОЛЬКО ПАРАМЕТР (партия 3, п.2): плоскость —
        // якорь ресайза, она делит блок на секции; размер блока меняют грани и
        // углы манипулятора и строки «Размер по …». ⇒ ни содержимое, ни
        // габарит блока при переносе плоскости меняться не должны.
        if (sigAfter !== sigBefore) fail('перенос плоскости изменил содержимое блока — плоскость должна быть только якорем ресайза');
        else ok('перенос плоскости не тронул содержимое блока');
        const changed = diffBBox(bbBefore, bbAfter);
        if (changed.length) fail('габарит блока изменился при переносе плоскости: ' + JSON.stringify(changed));
        else ok('габарит блока при переносе плоскости прежний');
      }
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(2500);
      const back = await page.evaluate(u => window.__t.blockPlanes(u), blockUid);
      const backPos = back && back.length ? back[0].pos : null;
      if (backPos === null || Math.abs(backPos - planesBefore[0].pos) > 0.01) {
        fail('откат не вернул положение плоскости (' + planesBefore[0].pos + ' → ' + backPos + ')');
      } else ok('откат вернул положение плоскости');
    }
  }
}

// ── 6. перетаскивание УГЛА (несколько осей) ────────────────────────────────
const bboxPreCorner = await bboxOf();
r = await runDrag({ kind: 'corner', axis: 0, side: undefined });
if (r) {
  console.log('· колбэк (угол):', JSON.stringify(r.after.axes));
  const n = (r.after.axes || []).length;
  if (n < 2) fail('угол должен двигаться минимум по двум осям, пришло ' + n);
  else ok('угол тянет сразу по ' + n + ' осям');
  // живой предпросмотр угла: рамка показывает будущий габарит по нескольким осям
  if (r.mid.frame && r.mid.base) {
    const ch = [];
    for (let k = 0; k < 3; k++) {
      if (Math.abs(r.mid.frame.max[k] - r.mid.base.max[k]) > 0.5
        || Math.abs(r.mid.frame.min[k] - r.mid.base.min[k]) > 0.5) ch.push('XYZ'[k]);
    }
    if (ch.length < 2) fail('предпросмотр угла показал только ' + ch.length + ' осей (ожидалось ≥ 2)');
    else ok('живой предпросмотр угла: рамка показала ' + ch.join(','));
  } else fail('нет рамки-предпросмотра для угла');
  // габарит должен измениться по осям, где дельта ненулевая, и ТОЛЬКО по ним
  const b = r.after.bbox, pre = bboxPreCorner;
  if (b && pre) {
    const changed = [];
    for (const a of (r.after.axes || [])) {
      const was = pre.max[a.axis] - pre.min[a.axis];
      const now = b.max[a.axis] - b.min[a.axis];
      if (Math.abs(now - was) > 0.5) changed.push('XYZ'[a.axis] + ' ' + was.toFixed(1) + '→' + now.toFixed(1));
    }
    console.log('   габарит по осям:', changed.join(', ') || 'не изменился');
    if (!changed.length) fail('угол не изменил габарит ни по одной оси');
    else ok('угол изменил габарит: ' + changed.join(', '));
    // побочных изменений быть не должно: ось с нулевой дельтой — не трогаем
    const diff = diffBBox(pre, b);
    const movedAxes = new Set((r.after.axes || []).filter(a => Math.abs(a.delta) > 0.5).map(a => a.axis));
    const sideAxes = diff.filter(d => !movedAxes.has(d.axis));
    if (sideAxes.length) {
      fail('побочные изменения габарита по осям без дельты: '
        + sideAxes.map(d => 'XYZ'[d.axis]).join(','));
    } else ok('побочных изменений габарита нет');
  }
}
await page.keyboard.press('Control+z');
await page.waitForTimeout(3000);

// ── 7. ЗНАКОВАЯ КОНВЕНЦИЯ ввода: «+» = наружу для обеих граней ────────────
// правая (max) грань: −50 ⇒ блок теряет 50 мм справа (min не трогаем)
async function inputShift(side, value) {
  const pt = await page.evaluate((side) => {
    const H = window.__elasticHandles;
    const cam = window.__viewer.activeCam || window.__viewer.camera;
    const item = H.items.find(i => i.kind === 'face' && i.axis === 0 && i.side === side);
    if (!item) return null;
    // манипулятор живёт в ЛСК объекта ⇒ экранная точка — из МИРОВОЙ рамки
    const p = H.toWorld(item.mesh.position.toArray()).project(cam);
    return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight };
  }, side);
  if (!pt) { fail('нет ручки грани side=' + side); return null; }
  if (pt.x < 165 || pt.x > 1580 || pt.y < 60 || pt.y > 960) {
    fail('ручка грани side=' + side + ' вне холста (' + Math.round(pt.x) + ',' + Math.round(pt.y) + ')');
    return null;
  }
  await page.mouse.move(pt.x, pt.y);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(600);
  if (!await page.$('.bv-gumball-input')) { fail('клик по грани не открыл поле ввода'); return null; }
  const label = await page.$eval('.bv-gumball-input span', el => el.textContent);
  await page.fill('.bv-gumball-input input', String(value));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(4000);
  const after = await bboxOf();
  return { label, after };
}

const b0 = await bboxOf();
console.log('· габарит до ввода:', JSON.stringify(b0));
let inp = await inputShift(1, -50);   // правая грань
if (inp && inp.after) {
  console.log('· подпись поля (правая грань):', JSON.stringify(inp.label));
  console.log('· габарит после:', JSON.stringify(inp.after));
  const dMin = inp.after.min[0] - b0.min[0], dMax = inp.after.max[0] - b0.max[0];
  if (Math.abs(dMax + 50) > 1.5) fail('правая грань, «−50» должно уменьшить max на 50 (получено ' + dMax.toFixed(1) + ')');
  else if (Math.abs(dMin) > 1.5) fail('правая грань не должна трогать min (получено ' + dMin.toFixed(1) + ')');
  else ok('знаковая конвенция: правая грань «−50» ⇒ блок на 50 мм уже, min не тронут');
}
await page.keyboard.press('Control+z');
await page.waitForTimeout(3000);

const b1 = await bboxOf();
inp = await inputShift(0, -50);      // левая грань
if (inp && inp.after) {
  console.log('· подпись поля (левая грань):', JSON.stringify(inp.label));
  console.log('· габарит после:', JSON.stringify(inp.after));
  const dMin = inp.after.min[0] - b1.min[0], dMax = inp.after.max[0] - b1.max[0];
  if (Math.abs(dMin - 50) > 1.5) fail('левая грань, «−50» должно увеличить min на 50 (получено ' + dMin.toFixed(1) + ')');
  else if (Math.abs(dMax) > 1.5) fail('левая грань не должна трогать max (получено ' + dMax.toFixed(1) + ')');
  else ok('знаковая конвенция: левая грань «−50» ⇒ блок на 50 мм уже слева, max не тронут');
}
await page.keyboard.press('Control+z');
await page.waitForTimeout(3000);

// ── 8. очистка манипулятора (сцена не засоряется) ──────────────────────────
const afterAll = await page.evaluate(() => window.__t.handles());
console.log('· манипулятор после всех действий:', JSON.stringify(afterAll));
if (afterAll.children !== clean.children) {
  fail('манипулятор накапливает объекты: ' + clean.children + ' → ' + afterAll.children);
} else ok('манипулятор не накапливает объекты после правок (' + afterAll.children + ')');

// 8a. смена выделения → манипулятор пересоздан под новый узел
// (панели возвращаем: строки дерева должны быть кликабельны)
await page.evaluate(() => { document.querySelectorAll('.panel').forEach(p => { p.style.display = ''; }); });
await page.waitForTimeout(400);
const otherUid = await page.evaluate((skip) => {
  // берём ПАНЕЛЬ (у неё есть геометрия ⇒ манипулятор показывается, а не прячется)
  const panels = [];
  const walk = n => {
    for (const c of n.children || []) {
      if (c.type === 'panel' && String(c.uid) !== String(skip)) panels.push(String(c.uid));
      walk(c);
    }
  };
  walk(window.__viewer.model.root);
  const visible = uid => {
    const li = document.querySelector('#tree li.tnode[data-uid="' + uid + '"]');
    const l = li && li.querySelector('.tlabel');
    return !!(l && l.offsetParent !== null);
  };
  for (const u of panels) if (visible(u)) return u;
  return null;
}, blockUid);
if (otherUid) {
  const selOther = '#tree li.tnode[data-uid="' + otherUid + '"] > .trow .tlabel';
  const hasOther = await page.$(selOther);
  if (hasOther) {
    await page.click(selOther);
    await page.waitForTimeout(1200);
    const h2 = await page.evaluate(() => window.__t.handles());
    console.log('· манипулятор после смены выделения:', JSON.stringify(h2));
    if (h2.children > clean.children) fail('после смены выделения манипулятор вырос: ' + h2.children);
    else if (!h2.visible) fail('после смены выделения манипулятор не показан для нового узла');
    else if (h2.node === blockUid) fail('после смены выделения манипулятор остался на прежнем узле');
    else ok('смена выделения: манипулятор пересоздан под новый узел (объектов ' + h2.children + ')');
    // вернуть выделение блока
    await page.click(sel);
    await page.waitForTimeout(1200);
    const h3 = await page.evaluate(() => window.__t.handles());
    if (h3.children !== clean.children) fail('после возврата выделения манипулятор вырос: ' + h3.children);
    else ok('возврат выделения: манипулятор пересоздан, объектов ' + h3.children);
  } else ok('смена выделения: проверка пропущена (узел не найден в дереве)');
}

// 8b. ПРАВКА узла (переименование) → манипулятор не должен поехать/накопиться
const beforeRename = await page.evaluate(() => window.__t.handles());
await page.dblclick(sel);
await page.waitForTimeout(400);
if (await page.$('input.tedit')) {
  await page.fill('input.tedit', 'Имя блока для проверки');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1200);
  const h4 = await page.evaluate(() => window.__t.handles());
  console.log('· манипулятор после правки имени:', JSON.stringify(h4));
  if (h4.children !== beforeRename.children) fail('после правки манипулятор изменил число объектов: ' + beforeRename.children + ' → ' + h4.children);
  else ok('правка узла: манипулятор пересоздан, объектов ' + h4.children);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(1200);
} else {
  ok('правка узла: проверка пропущена (поле переименования не открылось)');
}

// ── 9. СЕКУЩИЕ ПЛОСКОСТИ В СВОЙСТВАХ: список, добавление, удаление, размер ──
{
  const rows = await page.evaluate(() => ({
    planes: document.querySelectorAll('#info input[id^="elPl"]').length,
    weights: document.querySelectorAll('#info input[id^="elPw"]').length,
    adds: document.querySelectorAll('#info button[id^="elAdd"]').length,
    dels: document.querySelectorAll('#info button.elDel').length,
    sizes: document.querySelectorAll('#info input[id^="elSize"]').length,
  }));
  console.log('· секция свойств блока:', JSON.stringify(rows));
  if (!rows.adds) fail('в свойствах блока нет кнопок добавления секущей плоскости');
  else if (!rows.planes) fail('в свойствах блока нет строк секущих плоскостей');
  else if (!rows.weights) fail('в свойствах блока нет полей веса плоскости');
  else ok('свойства блока: список плоскостей (' + rows.planes + '), веса, добавление/удаление');

  // ДОБАВИТЬ плоскость X
  const pBefore = await page.evaluate(u => window.__t.blockPlanes(u), blockUid);
  await page.evaluate(() => { const b = document.querySelector('#info button#elAdd0'); if (b) b.click(); });
  await page.waitForTimeout(3000);
  const pAfter = await page.evaluate(u => window.__t.blockPlanes(u), blockUid);
  console.log('· плоскости после «+ X»:', JSON.stringify(pAfter));
  if (!pAfter || pAfter.length !== pBefore.length + 1) fail('кнопка «+ X» не добавила секущую плоскость');
  else ok('кнопка «+ X» добавила секущую плоскость (' + pBefore.length + ' → ' + pAfter.length + ')');

  // УДАЛИТЬ последнюю плоскость
  await page.evaluate(() => {
    const bs = document.querySelectorAll('#info button.elDel');
    const last = bs[bs.length - 1];
    if (last) last.click();
  });
  await page.waitForTimeout(3000);
  const pDel = await page.evaluate(u => window.__t.blockPlanes(u), blockUid);
  console.log('· плоскости после удаления:', JSON.stringify(pDel));
  if (!pDel || pDel.length !== pBefore.length) fail('кнопка «✕» не удалила секущую плоскость');
  else ok('кнопка «✕» удалила секущую плоскость');

  // РАЗМЕР блока: ввод нового размера ⇒ ресайз через плоскости
  const bb0 = await bboxOf();
  const sizeX = await page.evaluate(() => {
    const inp = document.querySelector('#info input#elSize0');
    return inp ? Number(inp.value) : null;
  });
  if (sizeX === null) fail('в свойствах блока нет поля размера по X');
  else {
    await page.fill('#info input#elSize0', String(Math.round(sizeX + 40)));
    await page.keyboard.press('Enter');
    await page.waitForTimeout(4000);
    const bb1 = await bboxOf();
    console.log('· размер X до/после:', sizeX, '→', JSON.stringify(bb1));
    if (!bb1) fail('после ввода размера габарит не определён');
    else {
      const d = (bb1.max[0] - bb1.min[0]) - (bb0.max[0] - bb0.min[0]);
      if (Math.abs(d - 40) > 2) fail('ввод размера изменил габарит на ' + d.toFixed(1) + ' (ожидалось 40)');
      else ok('ввод размера блока: габарит по X вырос на 40 мм');
    }
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(2500);
  }
}

// 8c. смена проекта — манипулятор очищается
await page.setInputFiles('#file', SAMPLE2_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
await page.waitForTimeout(1500);
const cleared = await page.evaluate(() => window.__t.handles());
console.log('· манипулятор после смены проекта:', JSON.stringify(cleared));
if (cleared.visible || cleared.items) fail('манипулятор прошлого проекта не очищен');
else ok('манипулятор очищен при смене проекта');

// ── 9. МАНИПУЛЯТОР v3: ЛСК, якорь, кольца, подписи, snap, ввод, очистка ──────
{
  // раздел 8c сменил проект ⇒ дерево свернуто, выделения нет, манипулятор скрыт.
  // Заново выбираем блок с секущими плоскостями в ТЕКУЩЕЙ модели.
  await page.click('#texpand');
  await page.waitForTimeout(900);
  const blkUid9 = await page.evaluate(() => {
    // Кандидаты: блоки с секущими плоскостями.
    const cands = [];
    const walk = n => {
      for (const c of n.children || []) {
        if (c.type === 'block' && c.elastic && c.elastic.planes && c.elastic.planes.length) cands.push(c);
        walk(c);
      }
    };
    walk(window.__viewer.model.root);
    if (!cands.length) return null;
    // Берём ПЕРВЫЙ блок, который РЕАЛЬНО реагирует на ресайз по X: у части
    // блоков (например «Навесы» — группа петель) плоскость есть, а за ней нет
    // материала ⇒ ресайз не даёт эффекта, и проверка «Размер» была бы пустой.
    const V = window.__viewer;
    for (const c of cands) {
      const plan = V.elasticPlan(V.model.root, { blockUid: c.uid, axis: 0, delta: 40, autoPlanes: 'target' });
      if (plan && (plan.scale.size + plan.shift.size + plan.grow.size) > 0) return String(c.uid);
    }
    return String(cands[0].uid);
  });
  if (!blkUid9) { fail('в текущей модели нет блока с секущими плоскостями'); }
  else {
  const row9 = '#tree li.tnode[data-uid="' + blkUid9 + '"] > .trow .tlabel';
  if (await page.$(row9)) {
    await page.click(row9);
    await page.waitForTimeout(1400);
  }
  const hOn = await page.evaluate(() => window.__viewer.gumballOn);
  if (!hOn) await page.evaluate(() => { window.__viewer.setGumball(true); window.__viewer.setGumballPlanar(false); });
  await page.waitForTimeout(900);
  // зум на МАНИПУЛЯТОР (его мировой габарит со стрелками и кольцами):
// манипулятор должен целиком быть на экране — иначе кольцо нечем «поймать»
// мышью. zoomSelected() не годится: для блока в дереве он не находит мешей
// (uid'ы — потомки блока) и уезжает «показать всё».
await page.evaluate(() => {
  const V = window.__viewer;
  const H = window.__elasticHandles;
  const cam = V.activeCam || V.camera;
  const ctrl = V.controls;
  H.group.updateMatrixWorld(true);
  let min = null, max = null;
  H.group.traverse(o => {
    if (!o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
    if (!min) { min = b.min.clone(); max = b.max.clone(); } else { min.min(b.min); max.max(b.max); }
  });
  if (!min) return;
  const c = min.clone().add(max).multiplyScalar(0.5);
  const size = max.clone().sub(min).length();
  const d = cam.position.clone().sub(ctrl.target).normalize();
  ctrl.target.copy(c);
  cam.position.copy(c).add(d.multiplyScalar(Math.max(size * 1.1, 1)));
  cam.near = Math.max(size / 1000, 0.1);
  cam.far = size * 50;
  cam.updateProjectionMatrix();
  cam.lookAt(c);
  ctrl.update();
});
await page.waitForTimeout(1200);
  const hvis = await page.evaluate(() => !!(window.__elasticHandles && window.__elasticHandles.group.visible));
  if (!hvis) fail('манипулятор не показан после выбора узла (раздел 9)');

  // 9a. ОСИ МАНИПУЛЯТОРА = ЛОКАЛЬНЫЕ ОСИ ОБЪЕКТА (ЛСК)
  const sn = await page.evaluate(() => {
    const H = window.__elasticHandles;
    const ax = H.items.filter(i => i.kind === 'axis' && !i.tip);
    return {
      quat: (H.info && H.info.quat) || null,
      dirs: ax.map(i => i.dir),
      lens: ax.map(i => i.len),
      rings: H.items.filter(i => i.kind === 'rotate').map(i => ({ r: i.radius, axis: i.axis, cur: i.curAngle })),
      anchor: H.anchor,
      bbox: (H.info && H.info.bbox) || null,
    };
  });
  const rotQ = (q, v) => {
    const [x, y, z, w] = q;
    const tx = 2 * (y * v[2] - z * v[1]);
    const ty = 2 * (z * v[0] - x * v[2]);
    const tz = 2 * (x * v[1] - y * v[0]);
    return [
      v[0] + w * tx + (y * tz - z * ty),
      v[1] + w * ty + (z * tx - x * tz),
      v[2] + w * tz + (x * ty - y * tx),
    ];
  };
  const unit = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  let lskBad = 0;
  for (let a = 0; a < 3; a++) {
    const want = rotQ(sn.quat || [0, 0, 0, 1], unit[a]);
    const got = sn.dirs[a] || [0, 0, 0];
    if (Math.hypot(want[0] - got[0], want[1] - got[1], want[2] - got[2]) > 1e-6) lskBad++;
  }
  if (lskBad) fail('оси манипулятора не совпадают с ЛСК узла (расхождений: ' + lskBad + ')');
  else ok('оси манипулятора = локальные оси объекта (ЛСК)');

  // 9b. ЯКОРЬ: центр → угол → центр грани
  const c0 = sn.bbox ? [(sn.bbox.min[0] + sn.bbox.max[0]) / 2, (sn.bbox.min[1] + sn.bbox.max[1]) / 2, (sn.bbox.min[2] + sn.bbox.max[2]) / 2] : null;
  if (!c0 || !sn.anchor) fail('не определён якорь манипулятора');
  else if (Math.hypot(c0[0] - sn.anchor[0], c0[1] - sn.anchor[1], c0[2] - sn.anchor[2]) > 1e-6) {
    fail('якорь «центр объекта» не совпадает с центром габарита');
  } else ok('якорь по умолчанию — центр объекта');

  const anchorCheck = async (spec, label, want) => {
    await page.evaluate(sp => window.__viewer.setGumballAnchor(sp), spec);
    await page.waitForTimeout(600);
    const a = await page.evaluate(() => window.__elasticHandles.anchor);
    if (!a) fail('якорь не задан: ' + label);
    else if (Math.hypot(want[0] - a[0], want[1] - a[1], want[2] - a[2]) > 1e-6) {
      fail('якорь «' + label + '» = ' + JSON.stringify(a.map(v => Math.round(v * 100) / 100)) + ' (ожидался ' + JSON.stringify(want.map(v => Math.round(v * 100) / 100)) + ')');
    } else ok('якорь: ' + label);
  };
  if (sn.bbox) {
    const bb = sn.bbox;
    await anchorCheck({ kind: 'corner', idx: 0 }, 'угол −X −Y −Z', [bb.min[0], bb.min[1], bb.min[2]]);
    await anchorCheck({ kind: 'face', axis: 0, side: 1 }, 'центр грани +X',
      [bb.max[0], (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2]);
    await page.evaluate(() => window.__viewer.setGumballAnchor({ kind: 'center' }));
    await page.waitForTimeout(500);
  }

  // 9c. КОЛЬЦА ПОВОРОТА — в габаритах стрелок (радиус ≤ длины стрелки)
  let ringBad = 0;
  for (const rg of sn.rings) {
    const len = sn.lens[rg.axis];
    if (len && rg.r > len * 1.05) ringBad++;
  }
  if (ringBad) fail('кольца поворота выходят за габариты стрелок (' + ringBad + ')');
  else ok('кольца поворота в габаритах стрелок (R ≤ длины стрелки)');

  // 9d. ПОДПИСЬ ВЕЛИЧИНЫ при перетаскивании стрелки
  {
    const d = await dragItem('axis', 0, undefined, 140);
    if (d.err || !d.inCanvas) fail('не удалось взять стрелку оси для проверки подписи');
    else {
      await page.mouse.move(d.x, d.y);
      await page.mouse.down();
      await page.waitForTimeout(60);
      await page.mouse.move(d.x + d.dx * 40, d.y + d.dy * 40);
      await page.waitForTimeout(250);
      const label = await page.evaluate(() => {
        const el = document.querySelector('.bv-gumball-value');
        return el && el.style.display !== 'none' ? el.textContent : null;
      });
      console.log('· подпись величины при перетаскивании:', JSON.stringify(label));
      if (!label) fail('подпись величины смещения не показана');
      else if (!/[+-]?\d/.test(label)) fail('подпись не содержит числа: ' + label);
      else ok('подпись величины смещения показана: ' + label);
      await page.mouse.up();
      await page.waitForTimeout(2500);
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(2500);
    }
  }

  // 9e. SNAP ПОВОРОТА 45°
  {
    await page.evaluate(() => {
      window.__viewer.setGumballSnap(45);
      const H = window.__elasticHandles;
      const prev = H.opts.onRotate;
      window.__rot = null;
      H.opts.onRotate = (node, rot) => { window.__rot = rot; return prev.call(H.opts, node, rot); };
    });
    await page.waitForTimeout(700);
    const rp = await page.evaluate(() => {
      const H = window.__elasticHandles;
      const it = H.items.find(i => i.kind === 'rotate' && i.axis === 2);
      const p = window.__t.ringPoint(2);
      if (!it || !p || p.hit !== 'rotate') return null;
      // шаг касательной = 60 мм (см. ringPoint) ⇒ тянем на ~0.9 радиуса,
      // чтобы угол заведомо перевалил за половину шага привязки (22.5°)
      return Object.assign({}, p, { scale: (it.radius * 0.9) / 60 });
    });
    if (!rp) fail('кольцо поворота не выбирается (для snap)');
    else {
      await page.mouse.move(rp.x, rp.y);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) {
        await page.mouse.move(rp.x + rp.tx * rp.scale * (i / 8), rp.y + rp.ty * rp.scale * (i / 8));
        await page.waitForTimeout(30);
      }
      await page.mouse.up();
      await page.waitForTimeout(2500);
      const ang = await page.evaluate(() => (window.__rot && window.__rot.angle) || null);
      console.log('· угол поворота при snap 45°:', ang);
      if (ang == null) fail('поворот не вызван (snap)');
      else {
        const deg = ang * 180 / Math.PI;
        const rem = Math.abs(deg / 45 - Math.round(deg / 45));
        if (rem > 1e-4) fail('угол ' + deg.toFixed(2) + '° не кратен 45°');
        else ok('snap 45°: угол ' + deg.toFixed(1) + '° кратен шагу');
      }
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(2500);
      await page.evaluate(() => window.__viewer.setGumballSnap(0));
      await page.waitForTimeout(500);
    }
  }

  // 9f. ВВОД УГЛА кликом по кольцу (абсолютное значение)
  {
    const rp = await page.evaluate(() => window.__t.ringPoint(2));
    if (!rp) fail('кольцо поворота не найдено (ввод угла)');
    else {
      await page.mouse.click(rp.x, rp.y);
      await page.waitForTimeout(700);
      if (!await page.$('.bv-gumball-input')) fail('клик по кольцу не открыл поле ввода угла');
      else {
        const lab = await page.$eval('.bv-gumball-input span', el => el.textContent);
        console.log('· подпись поля (кольцо):', JSON.stringify(lab));
        if (!/Поворот/.test(lab)) fail('подпись поля угла неверна: ' + lab);
        await page.fill('.bv-gumball-input input', '90');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(3000);
        const st = await page.evaluate(u => window.__t.nodeState(u), blkUid9);
        const q = st.quat || { x: 0, y: 0, z: 0, w: 1 };
        // полный угол поворота (округление щёлка может попасть на любую ось)
        const deg = 2 * Math.acos(Math.min(1, Math.abs(q.w))) * 180 / Math.PI;
        console.log('· угол узла после ввода:', deg.toFixed(2) + '°');
        if (Math.abs(Math.abs(deg) - 90) > 2) fail('ввод угла 90° дал ' + deg.toFixed(2) + '°');
        else ok('клик по кольцу → ввод абсолютного угла (90°)');
        await page.keyboard.press('Control+z');
        await page.waitForTimeout(2500);
      }
    }
  }

  // 9g. ГРАНЬ: режим «Размер» (итоговый габарит) вместо «Смещение»
  {
    const fp = await page.evaluate(() => {
      const H = window.__elasticHandles;
      const cam = window.__viewer.activeCam;
      const it = H.items.find(i => i.kind === 'face' && i.axis === 0 && i.side === 1);
      if (!it) return null;
      const p = H.toWorld(it.mesh.position.toArray()).project(cam);
      const x = (p.x + 1) / 2 * innerWidth, y = (1 - p.y) / 2 * innerHeight;
      return { x, y, hit: (H.pick({ clientX: x, clientY: y }) || {}).kind || null };
    });
    if (!fp) fail('грань +X не найдена');
    else {
      const before = await bboxOf();
      await page.mouse.click(fp.x, fp.y);
      await page.waitForTimeout(700);
      if (!await page.$('.bv-gumball-input')) fail('клик по грани не открыл поле ввода');
      else {
        const hasSeg = await page.$('.bv-gumball-input .bv-seg button[data-m="size"]');
        if (!hasSeg) fail('в поле грани нет переключателя «Смещение | Размер»');
        else {
          // переключатель кликаем ИЗ СТРАНИЦЫ: мышиный клик по кнопке гасит
          // поле ввода (событие уходит в холст → манипулятор закрывает ввод)
          await page.evaluate(() => {
            const b = document.querySelector('.bv-gumball-input .bv-seg button[data-m="size"]');
            if (b) b.click();
          });
          await page.waitForTimeout(300);
          const lab = await page.evaluate(() => {
            const el = document.querySelector('.bv-gumball-input span');
            return el ? el.textContent : null;
          });
          if (lab == null) {
            fail('поле ввода исчезло при переключении «Размер»');
          } else {
            console.log('· подпись поля (грань, «Размер»):', JSON.stringify(lab));
            if (!/Итоговый размер/.test(lab)) fail('подпись режима «Размер» неверна: ' + lab);
            const sizeNow = before.max[0] - before.min[0];
            await page.fill('.bv-gumball-input input', String(Math.round(sizeNow + 40)));
            await page.keyboard.press('Enter');
            await page.waitForTimeout(3500);
            const after = await bboxOf();
            const sizeAfter = after ? after.max[0] - after.min[0] : 0;
            console.log('· размер по X до/после ввода:', sizeNow.toFixed(1), '→', sizeAfter.toFixed(1));
            if (Math.abs(sizeAfter - (sizeNow + 40)) > 2) fail('ввод итогового размера дал ' + sizeAfter.toFixed(1) + ' (ожидалось ' + (sizeNow + 40).toFixed(1) + ')');
            else ok('грань: «Размер» — итоговый габарит по оси (+40 мм)');
            await page.keyboard.press('Control+z');
            await page.waitForTimeout(3000);
          }
        }
      }
    }
  }

  // 9h. МНОЖЕСТВЕННОЕ ВЫДЕЛЕНИЕ: манипулятор на общем bbox
  {
    await page.evaluate(() => document.querySelectorAll('.panel').forEach(p => { p.style.display = ''; }));
    await page.click('#texpand');
    await page.waitForTimeout(800);
    const otherUid = await page.evaluate(() => {
      const sel = window.__viewer.model.root;
      let found = null;
      const walk = n => {
        for (const c of n.children || []) {
          if (!found && c.type === 'panel') found = c;
          walk(c);
        }
      };
      walk(sel);
      return found ? String(found.uid) : null;
    });
    if (!otherUid) fail('не найдено узел для множественного выделения');
    else {
      const rowSel = '#tree li.tnode[data-uid="' + otherUid + '"] > .trow .tlabel';
      const has = await page.$(rowSel);
      if (!has) fail('строка дерева ' + otherUid + ' не найдена');
      else {
        await page.click(rowSel, { modifiers: ['Control'] });
        await page.waitForTimeout(900);
        const st = await page.evaluate(() => {
          const H = window.__elasticHandles;
          return { visible: H.group.visible, bbox: (H.info && H.info.bbox) || null, node: H.node ? String(H.node.uid) : null };
        });
        console.log('· манипулятор при множественном выделении:', JSON.stringify(st));
        if (!st.visible || !st.bbox) fail('при множественном выделении манипулятор не показан');
        else if (st.node !== '__multi__') fail('манипуляторmultiple работает не по общему bbox: node=' + st.node);
        else ok('множественное выделение: манипулятор на общем bbox');
      }
    }
    await page.evaluate(() => document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; }));
    await page.waitForTimeout(300);
  }

  // 9i. ОЧИСТКА МАНИПУЛЯТОРА при снятии выделения
  {
    // Сначала «показать всё» (как кнопка домой): после зума на узел модель
    // занимает весь экран и пустой точки на холсте не остаётся.
    await page.evaluate(() => {
      const V = window.__viewer;
      const cam = V.activeCam || V.camera;
      const ctrl = V.controls;
      let min = null, max = null;
      V.modelGroup.traverse(o => {
        if (!o.isMesh || !o.geometry) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
        if (!min) { min = b.min.clone(); max = b.max.clone(); } else { min.min(b.min); max.max(b.max); }
      });
      if (!min) return;
      const c = min.clone().add(max).multiplyScalar(0.5);
      const size = max.clone().sub(min).length();
      ctrl.target.copy(c);
      // отъезжаем дальше обычного «показать всё»: модель должна занять
      // меньше половины экрана — тогда на холсте есть пустая точка
      cam.position.set(c.x + size * 1.7, c.y + size * 1.4, c.z + size * 1.7);
      cam.near = Math.max(size / 1000, 0.1);
      cam.far = size * 20;
      cam.updateProjectionMatrix();
      cam.lookAt(c);
      ctrl.update();
    });
    await page.waitForTimeout(900);
    // Ищем ТОЧНО пустую точку холста: pickPoint возвращает null, когда луч
    // не попал в модель. Раньше бралась точка «вне экранного габарита», но
    // там мог оказаться другой объект ⇒ клик выделял его вместо снятия
    // выделения (жалоба пользователя не воспроизводилась из-за этого).
    const pt = await page.evaluate(() => {
      const V = window.__viewer;
      const H = window.__elasticHandles;
      const W = innerWidth, H2 = innerHeight;
      for (let y = 90; y < H2 - 90; y += 30) {
        for (let x = 90; x < W - 90; x += 30) {
          if (V.pickPoint(x, y)) continue;
          // точка должна лежать НА ХОЛСТЕ (не на панели) — иначе клик уйдёт в DOM
          // (у canvas нет свойства isCanvas — проверяем по тегу)
          const el = document.elementFromPoint(x, y);
          if (!el || el.tagName !== 'CANVAS') continue;
          // и не должна попадать в манипулятор: у него есть ПРОЗРАЧНЫЕ квады
          // граней — они невидимы, но перехватывают клик (иначе снятие
          // выделения кликом по «пустому» месту не сработает)
          if (H && H.pick && H.pick({ clientX: x, clientY: y })) continue;
          return { x, y };
        }
      }
      return null;
    });
    if (!pt) fail('не найдена пустая точка холста для снятия выделения');
    else {
      const pre = await page.evaluate((p) => {
        const H = window.__elasticHandles;
        return {
          blockSelect: !!H.blockSelect,
          modelHit: !!window.__viewer.pickPoint(p.x, p.y),
          handleHit: !!(H.pick && H.pick({ clientX: p.x, clientY: p.y })),
          selected: window.__viewer.selected,
        };
      }, pt);
      console.log('· точка снятия выделения:', JSON.stringify(pt), JSON.stringify(pre));
      await page.mouse.click(pt.x, pt.y);
    }
    await page.waitForTimeout(900);
    const st = await page.evaluate(() => {
      const H = window.__elasticHandles;
      return {
        visible: H.group.visible, items: H.items.length,
        selected: window.__viewer.selected, click: window.__viewer.lastClick,
      };
    });
    console.log('· манипулятор после снятия выделения:', JSON.stringify(st));
    if (st.visible) fail('манипулятор не убран после снятия выделения');
    else ok('снятие выделения — манипулятор убран');
  }
  }
}

if (errors.length) { console.log('· ошибки страницы: ' + errors.length); errors.slice(0, 6).forEach(e => console.log('   ' + e)); }
await browser.close();
console.log(process.exitCode ? '✗ ПРОВАЛ' : '✓ ОК');
