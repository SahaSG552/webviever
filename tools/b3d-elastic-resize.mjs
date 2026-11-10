// tools/b3d-elastic-resize.mjs — ПРОВЕРКА ДВИЖКА РЕСАЙЗА на эталонной паре.
//
// Применяем к исходной модели ресайз (как в Базисе) и сверяем результат с
// эталонной моделью, которую Базис сохранил после ресайза.
//
// Запуск: node tools/b3d-elastic-resize.mjs <было.b3d> <стало.b3d> [--uid=290] [--axis=0] [--delta=100]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));
const { planElasticResize, elasticBlocks } = await import(mod('elastic.js'));

const argv = process.argv.slice(2);
const [A, B] = argv.filter((x) => !x.startsWith('--'));
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
if (!A || !B) {
  console.error('usage: node tools/b3d-elastic-resize.mjs <было.b3d> <стало.b3d> [--uid=290] [--axis=0] [--delta=100]');
  process.exit(1);
}
const UID = Number(arg('--uid', '290'));
const AXIS = Number(arg('--axis', '0'));
const DELTA = Number(arg('--delta', '100'));

const f3 = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);

async function load(file) {
  const buf = fs.readFileSync(file);
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  return parseRecords(payload).roots;
}

const rootsA = await load(A);
const rootsB = await load(B);

// --- эталонные блоки с плоскостями ---
const blocks = elasticBlocks(rootsA);
console.log(`=== ${path.basename(A)} → ${path.basename(B)} ===`);
console.log(`блоков с плоскостями: ${blocks.length}`);
for (const b of blocks.slice(0, 12)) {
  console.log(`   uid=${b.uid} «${b.name}» плоскости: ${b.planes.map((p) => `${'XYZ'[p.axis]}@${f3(p.pos)}`).join(' ')}`);
}

// --- наш ресайз ---
const plan = planElasticResize(rootsA, { blockUid: UID, axis: AXIS, delta: DELTA });
if (!plan) { console.error('не удалось построить план ресайза'); process.exit(2); }
console.log(`\nресайз: блок uid=${UID}, ось ${'XYZ'[AXIS]}, Δ=${DELTA}`);
console.log(`  плоскостей сдвинуто: ${plan.planes.length}`);
console.log(`  узлов сдвинуто: ${plan.shift.size}; панелей растянуто: ${plan.scale.size}; рамок grown: ${plan.grow.size}`);

const modelA = toViewerModel(rootsA, { elastic: plan });
const modelB = toViewerModel(rootsB);

// --- сверка по uid ---
const index = (model) => {
  const m = new Map();
  (function walk(n) {
    if (n.uid !== undefined) m.set(String(n.uid), n);
    for (const c of n.children || []) walk(c);
  })(model.root);
  return m;
};
const ia = index(modelA);
const ib = index(modelB);

const boxOf = (n) => {
  if (!n) return null;
  if (n.type === 'panel' && n.panel && n.panel.contour) {
    const el = n.panel.contour.elems || [];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const ch of el) for (const e of ch.elems || []) {
      for (const p of [e.p1, e.p2]) {
        if (!p) continue;
        if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
        if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
      }
    }
    return isFinite(x0) ? { x0: f3(x0), x1: f3(x1), y0: f3(y0), y1: f3(y1) } : null;
  }
  if (n.body && n.body.w !== undefined) return { w: f3(n.body.w), h: f3(n.body.h), d: f3(n.body.d) };
  if (n.gsize) return { w: f3(n.gsize.x), h: f3(n.gsize.y), d: f3(n.gsize.z) };
  return null;
};

let same = 0, diffPos = 0, diffBox = 0, only = 0;
const report = [];
for (const [uid, a] of ia) {
  const b = ib.get(uid);
  if (!b) { only++; continue; }
  const dp = [];
  for (const k of ['x', 'y', 'z']) {
    if (a.pos && b.pos && Math.abs(a.pos[k] - b.pos[k]) > 0.002) dp.push(`pos${k}: ${f3(a.pos[k])} ≠ ${f3(b.pos[k])}`);
  }
  const ba = boxOf(a), bb = boxOf(b);
  const db = [];
  if (ba && bb) {
    for (const k of Object.keys(ba)) {
      if (bb[k] === undefined) continue;
      if (Math.abs(ba[k] - bb[k]) > 0.002) db.push(`${k}: ${ba[k]} ≠ ${bb[k]}`);
    }
  }
  if (dp.length) diffPos++;
  if (db.length) diffBox++;
  if (!dp.length && !db.length) same++; else report.push({ uid, a, b, dp, db });
}
console.log(`\n=== СВЕРКА (по uid) ===`);
console.log(`совпало: ${same}; расхождение позиции: ${diffPos}; расхождение габарита: ${diffBox}; нет в эталоне: ${only}`);
console.log(`всего узлов: наш ${ia.size}, эталон ${ib.size}`);
for (const r of report.slice(0, 40)) {
  console.log(`  ${r.a.type} uid=${r.uid} «${r.a.name}»`);
  for (const d of r.dp) console.log(`      ${d}`);
  for (const d of r.db) console.log(`      габарит ${d}`);
}
if (report.length > 40) console.log(`  … ещё ${report.length - 40}`);

// --- отладка расхождений: цепочка плоскостей и мировая точка ---
if (argv.includes('--debug')) {
  const { collectElasticTree } = await import(mod('elastic.js'));
  const tree = collectElasticTree(rootsA, UID, {});
  console.log('\n--- отладка ---');
  for (const r of report) {
    const n = tree && tree.byUid.get(String(r.uid));
    if (!n) continue;
    const pool = n.chain.concat(n.ownPlanes || []).filter((p) => p.axis === AXIS);
    console.log(`  uid=${r.uid} «${r.a.name}» мир=${n.wp.map(f3).join(';')} `
      + `bbox=${n.bbox ? `${f3(n.bbox.min[AXIS])}..${f3(n.bbox.max[AXIS])}` : '—'} `
      + `плоскости=[${pool.map((p) => f3(p.pos)).join(', ')}] сдвиг=${JSON.stringify(plan.shift.get(String(r.uid)) || null)}`);
    console.log(`      путь: ${(n.path || []).join(' → ')}`);
  }
}
