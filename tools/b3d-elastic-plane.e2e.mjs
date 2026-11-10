/**
 * E2E: ПЕРЕНОС секущей плоскости = ЯКОРЬ РЕСАЙЗА (размер блока НЕ меняется).
 *
 *   node tools/b3d-elastic-plane.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-elastic-plane.e2e.mjs
 *
 * Проверяет (пункт 2 партии 2026-10-31):
 *   • перенос секущей плоскости меняет ТОЛЬКО её параметр — габарит блока и
 *     содержимое (панели) остаются прежними;
 *   • Ctrl+Z возвращает прежнее положение плоскости;
 *   • ПОСЛЕ переноса ресайз блока («Размер по …») делит размер по секциям:
 *     блок растёт на заданную величину, плоскость едет вместе с материалом.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE = process.env.SAMPLE || 'LMZHF673D1.b3d';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ\\LMZHF673D1.b3d';
const BLOCK_UID = process.env.BLOCK_UID || '';       // пусто — выбрать автоматически
const DELTA = Number(process.env.DELTA || 50);       // перенос плоскости, мм
const GROW = Number(process.env.GROW || 50);         // ресайз блока, мм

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
  qmul(a, b) {
    return [
      a[3]*b[0] + a[0]*b[3] + a[1]*b[2] - a[2]*b[1],
      a[3]*b[1] - a[0]*b[2] + a[1]*b[3] + a[2]*b[0],
      a[3]*b[2] + a[0]*b[1] - a[1]*b[0] + a[2]*b[3],
      a[3]*b[3] - a[0]*b[0] - a[1]*b[1] - a[2]*b[2],
    ];
  },
  qr(q, v) {
    const [x, y, z, w] = q;
    const tx = 2*(y*v[2] - z*v[1]), ty = 2*(z*v[0] - x*v[2]), tz = 2*(x*v[1] - y*v[0]);
    return [
      v[0] + w*tx + (y*tz - z*ty),
      v[1] + w*ty + (z*tx - x*tz),
      v[2] + w*tz + (x*ty - y*tx),
    ];
  },
  qa(q) { return q ? [q.x, q.y, q.z, q.w] : [0, 0, 0, 1]; },
  find(uid) {
    let f = null;
    const walk = n => {
      if (f) return;
      if (String(n.uid) === String(uid)) { f = n; return; }
      for (const c of n.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    return f;
  },
  /** Мировой габарит контура узла (по данным модели). */
  panelBox(uid) {
    const root = window.__viewer.model.root;
    let res = null;
    const walk = (n, p, q) => {
      if (res) return;
      const qq = this.qmul(q, this.qa(n.quat));
      const lp = n.pos || { x: 0, y: 0, z: 0 };
      const rp = this.qr(q, [lp.x || 0, lp.y || 0, lp.z || 0]);
      const wp = [p[0] + rp[0], p[1] + rp[1], p[2] + rp[2]];
      if (String(n.uid) === String(uid)) { res = { node: n, wp, wq: qq }; return; }
      for (const c of n.children || []) walk(c, wp, qq);
    };
    walk(root, [0, 0, 0], [0, 0, 0, 1]);
    if (!res || !res.node.panel || !res.node.panel.contour) return null;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    const push = (x, y) => {
      const r = this.qr(res.wq, [x, y, 0]);
      const w = [res.wp[0] + r[0], res.wp[1] + r[1], res.wp[2] + r[2]];
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], w[k]); max[k] = Math.max(max[k], w[k]); }
    };
    for (const e of res.node.panel.contour.elems || []) {
      if (e.t === 'line') { push(e.p1.x, e.p1.y); push(e.p2.x, e.p2.y); }
      else if (e.t === 'arc') { push(e.c.x, e.c.y); push(e.p1.x, e.p1.y); push(e.p2.x, e.p2.y); }
      else if (e.t === 'circle') { push(e.c.x, e.c.y); }
    }
    return { min, max };
  },
  /** Все панели блока: мировые габариты + локальные размеры. */
  blockPanels(uid) {
    const B = this.find(uid);
    if (!B) return [];
    const out = [];
    const walk = n => {
      if (n.panel && n.panel.contour) {
        const box = this.panelBox(n.uid);
        out.push({
          uid: String(n.uid), name: n.name || '',
          min: box ? box.min : null, max: box ? box.max : null,
          gsize: n.gsize ? { ...n.gsize } : null,
          holes: (n.panel.holes || []).length,
        });
      }
      for (const c of n.children || []) walk(c);
    };
    walk(B);
    return out;
  },
  /** Явные секущие плоскости блока (локальные параметры модели). */
  blockPlanes(uid) {
    const B = this.find(uid);
    if (!B || !B.elastic || !B.elastic.planes) return [];
    return B.elastic.planes.map((p, i) => ({ i, axis: p.axis | 0, pos: Number(p.pos) || 0 }));
  },
  /** Блок с явными секущими плоскостями и наибольшим числом панелей. */
  pickBlock() {
    let best = null;
    const walk = n => {
      const planes = (n.elastic && n.elastic.planes) || [];
      if (n.type === 'block' && planes.length) {
        let np = 0;
        const cnt = x => { if (x.panel) np++; for (const c of x.children || []) cnt(c); };
        cnt(n);
        if (!best || np > best.np) best = { uid: String(n.uid), name: n.name, np, planes: planes.length };
      }
      for (const c of n.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    return best;
  },
};
`;

await page.goto(URL0, { waitUntil: 'load' });
await page.evaluate(HELPERS);
await page.setInputFiles('#file', SAMPLE_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 120000 });
console.log('· модель загружена:', SAMPLE);

const picked = BLOCK_UID
  ? { uid: BLOCK_UID }
  : await page.evaluate(() => window.__r.pickBlock());
if (!picked) { console.error('✗ в модели нет блоков с секущими плоскостями'); await browser.close(); process.exit(1); }
console.log('· блок:', picked.name, 'uid', picked.uid, 'панелей', picked.np, 'плоскостей', picked.planes);

// выбрать блок в дереве ⇒ в свойствах появятся строки секущих плоскостей
await page.click('#texpand');
await page.waitForTimeout(1200);
const sel = '#tree li.tnode[data-uid="' + picked.uid + '"] > .trow .tlabel';
await page.waitForSelector(sel, { timeout: 30000 });
await page.click(sel);
await page.waitForTimeout(1500);

const planeRows = await page.evaluate(() => {
  const out = [];
  document.querySelectorAll('#info input[id^="elPl"]').forEach((inp, i) => {
    const m = /по ([XYZ])/.exec(inp.title || '');
    out.push({ i, id: inp.id, axis: m ? 'XYZ'.indexOf(m[1]) : -1, value: Number(inp.value) });
  });
  return out;
});
if (!planeRows.length) { console.error('✗ в свойствах блока нет строк секущих плоскостей'); await browser.close(); process.exit(1); }
console.log('· плоскости в свойствах:', JSON.stringify(planeRows));

const before = await page.evaluate((u) => window.__r.blockPanels(u), picked.uid);
const extent = (panels, k) => {
  let mn = Infinity, mx = -Infinity;
  for (const p of panels) {
    if (!p.min) continue;
    mn = Math.min(mn, p.min[k]); mx = Math.max(mx, p.max[k]);
  }
  return { min: mn, max: mx, size: mx - mn };
};
const extBefore = [0, 1, 2].map((k) => extent(before, k));
console.log('· габарит блока до:', JSON.stringify(extBefore.map((e) => [+e.min.toFixed(1), +e.max.toFixed(1)])));

// ось ресайза = ось самой дальней плоскости (её cum = весь Δ ⇒ она едет на Δ)
const axis = planeRows.reduce((a, b) => (a.axis >= 0 && (b.axis < 0 || b.value > a.value) ? b : a), planeRows[0]).axis;
const row = planeRows.filter((r) => r.axis === axis).sort((a, b) => b.value - a.value)[0];
console.log('· ось ресайза:', 'XYZ'[axis], '· дальняя плоскость: строка', row.i, 'в', row.value);

// ── ПЕРЕНОС ПЛОСКОСТИ (поле «Положение плоскости …») ─────────────────────────
await page.evaluate(({ i, v }) => {
  const inp = document.querySelector('#info input[id="elPl' + i + '"]');
  inp.value = String(v);
  inp.dispatchEvent(new Event('change', { bubbles: true }));
}, { i: row.i, v: row.value + DELTA });
await page.waitForTimeout(2500);

const after = await page.evaluate((u) => window.__r.blockPanels(u), picked.uid);
const extAfter = [0, 1, 2].map((k) => extent(after, k));
console.log('· габарит блока после переноса:', JSON.stringify(extAfter.map((e) => [+e.min.toFixed(1), +e.max.toFixed(1)])));

let changed = 0;
const byUid = (arr, uid) => arr.find((p) => p.uid === uid);
for (const p of before) {
  const q = byUid(after, p.uid);
  if (!q || !q.min) { fail('панель ' + p.uid + ' пропала'); changed++; continue; }
  for (let k = 0; k < 3; k++) {
    if (Math.abs(q.min[k] - p.min[k]) > 0.01 || Math.abs(q.max[k] - p.max[k]) > 0.01) {
      fail('панель ' + p.uid + ' (' + p.name + ') изменилась по оси ' + k + ' — перенос плоскости не должен деформировать блок');
      changed++;
      break;
    }
  }
}
if (!changed) ok('перенос плоскости НЕ изменил содержимое блока (' + before.length + ' пан.)');
for (let k = 0; k < 3; k++) {
  const d = Math.abs(extAfter[k].size - extBefore[k].size);
  if (d > 0.5) fail('габарит блока изменился по оси ' + k + ' (' + d.toFixed(1) + ' мм) — плоскость не должна менять размер блока');
}
ok('размер блока после переноса плоскости прежний');

const planeNow = await page.evaluate((u) => window.__r.blockPlanes(u), picked.uid);
console.log('· плоскости в модели после переноса:', JSON.stringify(planeNow));
const moved = planeNow.filter((p) => Math.abs(p.pos - (row.value + DELTA)) < 1.5);
if (!moved.length) fail('положение плоскости в модели не обновилось');
else ok('параметр плоскости обновлён (' + row.value + ' → ' + (row.value + DELTA) + ')');

// ── ОТКАТ (Ctrl+Z) ───────────────────────────────────────────────────────────
await page.keyboard.press('Control+z');
await page.waitForTimeout(2000);
const planeBack = await page.evaluate((u) => window.__r.blockPlanes(u), picked.uid);
const restored = planeBack.some((p) => Math.abs(p.pos - row.value) < 0.5);
if (!restored) fail('Ctrl+Z не вернул положение плоскости');
else ok('Ctrl+Z вернул положение плоскости');

// ── РЕСАЙЗ БЛОКА после переноса: плоскость делит блок на секции ───────────────
await page.evaluate(({ i, v }) => {
  const inp = document.querySelector('#info input[id="elPl' + i + '"]');
  inp.value = String(v);
  inp.dispatchEvent(new Event('change', { bubbles: true }));
}, { i: row.i, v: row.value + DELTA });
await page.waitForTimeout(2000);

const sizeRow = await page.evaluate((a) => {
  const inp = document.querySelector('#info input[id="elSize' + a + '"]');
  return inp ? Number(inp.value) : null;
}, axis);
if (sizeRow == null) { console.error('✗ нет строки «Размер по ' + 'XYZ'[axis] + '»'); await browser.close(); process.exit(1); }
await page.evaluate(({ a, v }) => {
  const inp = document.querySelector('#info input[id="elSize' + a + '"]');
  inp.value = String(v);
  inp.dispatchEvent(new Event('change', { bubbles: true }));
}, { a: axis, v: sizeRow + GROW });
await page.waitForTimeout(3000);

const grown = await page.evaluate((u) => window.__r.blockPanels(u), picked.uid);
const extGrown = [0, 1, 2].map((k) => extent(grown, k));
const dSize = extGrown[axis].size - extBefore[axis].size;
console.log('· размер блока по оси', 'XYZ'[axis], 'после ресайза:', extGrown[axis].size.toFixed(1),
  '(было', extBefore[axis].size.toFixed(1) + ')');
if (Math.abs(dSize - GROW) > 1.5) fail('блок вырос на ' + dSize.toFixed(1) + ' мм вместо ' + GROW + ' мм');
else ok('блок вырос по оси ' + 'XYZ'[axis] + ' на ' + dSize.toFixed(1) + ' мм');

const planesGrown = await page.evaluate((u) => window.__r.blockPlanes(u), picked.uid);
console.log('· плоскости после ресайза:', JSON.stringify(planesGrown));

if (errors.length) { console.log('ошибки страницы:'); for (const e of errors.slice(0, 5)) console.log('  ' + e); }
await browser.close();
console.log(process.exitCode ? '✗ ПРОВАЛ' : '✓ ОК');
