// tools/b3d-elastic-model.mjs — ПРОВЕРКА ДВИЖКА РЕСАЙЗА НА УРОВНЕ МОДЕЛИ.
//
// Модель .b3d (src/b3d/adapter.js) ресайзится движком src/b3d/elastic-model.js
// (тот же движок работает и для .model.xml) и сверяется с эталонной моделью,
// которую Базис сохранил после ресайза.
//
// Запуск: node tools/b3d-elastic-model.mjs <было.b3d> <стало.b3d> [--uid=290] [--axis=0] [--delta=100]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));
const { planElasticResizeModel, applyElasticPlanModel, elasticPlanesOfNode, contourBBox, modelWorldBBox, resolveAutoPlanes } =
  await import(mod('elastic-model.js'));

const argv = process.argv.slice(2);
const [A, B] = argv.filter((x) => !x.startsWith('--'));
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
if (!A || !B) {
  console.error('usage: node tools/b3d-elastic-model.mjs <было.b3d> <стало.b3d> [--uid=290] [--axis=0] [--delta=100]');
  process.exit(1);
}
const UID = arg('--uid', '290');
const AXIS = Number(arg('--axis', '0'));
const DELTA = Number(arg('--delta', '100'));

const f3 = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
const TOL = 0.002;

async function load(file) {
  const buf = fs.readFileSync(file);
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  return parseRecords(payload).roots;
}

const rootsA = await load(A);
const rootsB = await load(B);
const modelA = toViewerModel(rootsA);
const modelB = toViewerModel(rootsB);

// --- блоки с плоскостями (уровень модели) ---
console.log(`=== ${path.basename(A)} → ${path.basename(B)} ===`);
// режим авто-плоскостей: в .b3d явные плоскости есть ⇒ авто-плоскости не создаются
const AUTO = resolveAutoPlanes(modelA.root);
console.log(`режим авто-плоскостей: ${AUTO ? 'создавать' : 'не создавать'}`);
const blocks = [];
(function walk(n) {
  if (n.type === 'block') {
    const planes = elasticPlanesOfNode(n, { autoPlanes: AUTO });
    if (planes.length) blocks.push({ uid: n.uid, name: n.name, planes });
  }
  for (const c of n.children || []) walk(c);
})(modelA.root);
console.log(`блоков с плоскостями: ${blocks.length}`);
for (const b of blocks.slice(0, 12)) {
  console.log(`   uid=${b.uid} «${b.name}» плоскости: ${b.planes.map((p) => `${'XYZ'[p.axis]}@${f3(p.pos)}${p.auto ? '*' : ''}`).join(' ')}`);
}
if (AUTO) console.log('   (* — плоскость создана автоматически по габариту)');

// --- ресайз на уровне модели ---
const plan = planElasticResizeModel(modelA.root, { blockUid: UID, axis: AXIS, delta: DELTA });
if (!plan) { console.error('не удалось построить план ресайза'); process.exit(2); }
console.log(`\nресайз: блок uid=${UID}, ось ${'XYZ'[AXIS]}, Δ=${DELTA}`);
console.log(`  плоскостей сдвинуто: ${plan.planes.length}`);
console.log(`  узлов сдвинуто: ${plan.shift.size}; панелей растянуто: ${plan.scale.size}; рамок grown: ${plan.grow.size}`);
const applied = applyElasticPlanModel(modelA.root, plan, { records: rootsA });
console.log(`  применено: сдвигов ${applied.shift}, растянуто ${applied.scale}, grown ${applied.grow}, плоскостей ${applied.planes}`);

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

/** Габарит узла (как в tools/b3d-elastic-resize.mjs): gsize панели / body рамки. */
const boxOf = (n) => {
  if (!n) return null;
  if (n.type === 'panel' && n.panel && n.panel.contour) {
    const bb = contourBBox(n.panel.contour);
    return { w: f3(bb.x1 - bb.x0), h: f3(bb.y1 - bb.y0), d: f3(n.gsize ? n.gsize.z : 0) };
  }
  if (n.body && n.body.w !== undefined) return { w: f3(n.body.w), h: f3(n.body.h), d: f3(n.body.d) };
  if (n.gsize) return { w: f3(n.gsize.x), h: f3(n.gsize.y), d: f3(n.gsize.z) };
  return null;
};

/** Габарит контура панели в локальной СК (доп. сверка). */
const contourBoxOf = (n) => {
  if (!n || n.type !== 'panel' || !n.panel || !n.panel.contour) return null;
  const bb = contourBBox(n.panel.contour);
  return { x0: f3(bb.x0), y0: f3(bb.y0), x1: f3(bb.x1), y1: f3(bb.y1) };
};

let same = 0, diffPos = 0, diffBox = 0, only = 0;
let diffContour = 0, diffWorld = 0;
const report = [];
for (const [uid, a] of ia) {
  const b = ib.get(uid);
  if (!b) { only++; continue; }
  const dp = [];
  for (const k of ['x', 'y', 'z']) {
    if (a.pos && b.pos && Math.abs(a.pos[k] - b.pos[k]) > TOL) dp.push(`pos${k}: ${f3(a.pos[k])} ≠ ${f3(b.pos[k])}`);
  }
  const ba = boxOf(a), bb2 = boxOf(b);
  const db = [];
  if (ba && bb2) {
    for (const k of Object.keys(ba)) {
      if (bb2[k] === undefined) continue;
      if (Math.abs(ba[k] - bb2[k]) > TOL) db.push(`${k}: ${ba[k]} ≠ ${bb2[k]}`);
    }
  }
  // доп. сверка: контур панели в локальной СК
  const ca = contourBoxOf(a), cb = contourBoxOf(b);
  const dc = [];
  if (ca && cb) {
    for (const k of Object.keys(ca)) {
      if (Math.abs(ca[k] - cb[k]) > TOL) dc.push(`${k}: ${ca[k]} ≠ ${cb[k]}`);
    }
  }
  // доп. сверка: мировые рамки
  const wa = modelWorldBBox(modelA.root, a.uid);
  const wbb = modelWorldBBox(modelB.root, b.uid);
  const dw = [];
  if (wa && wbb) {
    for (let i = 0; i < 3; i++) {
      for (const k of ['min', 'max']) {
        if (Math.abs(wa[k][i] - wbb[k][i]) > TOL) dw.push(`${k}${i}: ${f3(wa[k][i])} ≠ ${f3(wbb[k][i])}`);
      }
    }
  }
  if (dp.length) diffPos++;
  if (db.length) diffBox++;
  if (dc.length) diffContour++;
  if (dw.length) diffWorld++;
  if (!dp.length && !db.length) same++;
  else report.push({ uid, a, b, dp, db, dc, dw });
}
console.log(`\n=== СВЕРКА (по uid) ===`);
console.log(`совпало: ${same}; расхождение позиции: ${diffPos}; расхождение габарита: ${diffBox}; нет в эталоне: ${only}`);
console.log(`всего узлов: наш ${ia.size}, эталон ${ib.size}`);
console.log(`дополнительно — контур панели (локально): расхождений ${diffContour}; мировые рамки: расхождений ${diffWorld}`);
for (const r of report.slice(0, 40)) {
  console.log(`  ${r.a.type} uid=${r.uid} «${r.a.name}»`);
  for (const d of r.dp) console.log(`      ${d}`);
  for (const d of r.db) console.log(`      габарит ${d}`);
  for (const d of r.dc) console.log(`      контур ${d}`);
  for (const d of r.dw) console.log(`      мир ${d}`);
}
if (report.length > 40) console.log(`  … ещё ${report.length - 40}`);

// --- отладка: цепочка плоскостей и мировая точка ---
if (argv.includes('--debug')) {
  console.log('\n--- отладка ---');
  for (const r of report) {
    const n = plan.tree.byUid.get(String(r.uid));
    if (!n) continue;
    const pool = n.chain.concat(n.ownPlanes || []).filter((p) => p.axis === AXIS);
    console.log(`  uid=${r.uid} «${r.a.name}» мир=${n.wp.map(f3).join(';')} `
      + `bbox=${n.bbox ? `${f3(n.bbox.min[AXIS])}..${f3(n.bbox.max[AXIS])}` : '—'} `
      + `плоскости=[${pool.map((p) => f3(p.pos)).join(', ')}] сдвиг=${JSON.stringify(plan.shift.get(String(r.uid)) || null)}`);
    console.log(`      путь: ${(n.path || []).join(' → ')}`);
  }
}
