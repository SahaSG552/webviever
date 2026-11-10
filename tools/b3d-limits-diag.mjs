// tools/b3d-limits-diag.mjs — ДИАГНОСТИКА: почему габаритные рамки (limits) не растут.
//
// Для каждого блока с секущими плоскостями:
//   • сколько limits-узлов в поддереве блока;
//   • сколько из них ПЕРЕСЕКАЮТ плоскость (только такие могут расти по правилу
//     «за плоскостью едет»);
//   • сколько попало в plan.grow;
//   • где вообще лежат limits-узлы (внутри блока / снаружи).
//
// Запуск: node tools/b3d-limits-diag.mjs [папка] [--uid=N] [--axis=0] [--delta=100]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));
const { planElasticResizeModel, collectElasticModelTree, resolveAutoPlanes, limitsDimsOf } =
  await import(mod('elastic-model.js'));

const argv = process.argv.slice(2);
const DIR = argv.find((x) => !x.startsWith('--')) || 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ';
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const UID = arg('--uid', null);
const AXIS = Number(arg('--axis', '0'));
const DELTA = Number(arg('--delta', '100'));

const f3 = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);

async function load(file) {
  const buf = fs.readFileSync(file);
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  return parseRecords(payload).roots;
}

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d')).sort();

let totalBlocks = 0, blocksWithLimits = 0, totalLimits = 0, inSubtree = 0, crossing = 0, grown = 0;
const problems = [];

for (const f of files) {
  let model, roots;
  try {
    roots = await load(path.join(DIR, f));
    model = toViewerModel(roots);
  } catch (e) { console.log(`  ${f}: ОШИБКА ${e.message}`); continue; }

  const AUTO = resolveAutoPlanes(model.root);
  const blocks = [];
  (function walk(n) {
    if (n.type === 'block') blocks.push(n);
    for (const c of n.children || []) walk(c);
  })(model.root);

  // все limits-узлы модели
  const allLimits = [];
  (function walk(n) {
    if (n.type === 'limits') allLimits.push(n);
    for (const c of n.children || []) walk(c);
  })(model.root);

  for (const b of blocks) {
    if (UID && String(b.uid) !== String(UID)) continue;
    const tree = collectElasticModelTree(model.root, b.uid, { autoPlanes: AUTO });
    if (!tree) continue;
    const own = tree.nodes[0].ownPlanes || [];
    if (!own.length) continue;
    totalBlocks++;
    const lim = tree.nodes.filter((n) => n.type === 'limits');
    totalLimits += allLimits.length;
    inSubtree += lim.length;
    if (lim.length) blocksWithLimits++;
    const planes = own.filter((p) => p.axis === AXIS);
    if (!planes.length) continue;
    const P = planes[planes.length - 1].pos;
    let cr = 0;
    for (const n of lim) {
      const bb = n.bbox;
      if (bb && bb.min[AXIS] < P - 0.01 && bb.max[AXIS] > P + 0.01) cr++;
    }
    crossing += cr;
    const plan = planElasticResizeModel(model.root, { blockUid: b.uid, axis: AXIS, delta: DELTA });
    const g = plan ? plan.grow.size : 0;
    grown += g;
    if (lim.length && g < cr) {
      problems.push({
        file: f, uid: b.uid, name: b.name, lim: lim.length, cross: cr, grow: g,
        P: f3(P), axis: AXIS,
        list: lim.slice(0, 6).map((n) => ({
          uid: n.uid, type: n.type,
          min: n.bbox ? f3(n.bbox.min[AXIS]) : null,
          max: n.bbox ? f3(n.bbox.max[AXIS]) : null,
          dims: limitsDimsOf(n.node),
        })),
      });
    }
  }
}

console.log('=== limits-диагностика по корпусу ===');
console.log(`файлов: ${files.length}`);
console.log(`блоков с плоскостями по оси ${'XYZ'[AXIS]}: ${totalBlocks}; из них с limits внутри: ${blocksWithLimits}`);
console.log(`limits-узлов в модели всего: ${totalLimits}; в поддеревьях блоков: ${inSubtree}`);
console.log(`пересекают плоскость: ${crossing}; попали в plan.grow: ${grown}`);
console.log(`\nрасхождений (растут не все пересекающие): ${problems.length}`);
for (const p of problems.slice(0, 10)) {
  console.log(`\n  ${p.file}  блок uid=${p.uid} «${p.name}»  P=${p.P} (ось ${'XYZ'[p.axis]})`);
  console.log(`    limits внутри: ${p.lim}; пересекают: ${p.cross}; выросли: ${p.grow}`);
  for (const l of p.list) {
    console.log(`      uid=${l.uid} ${l.type} bbox[${p.axis}]=${l.min}..${l.max} dims=${JSON.stringify(l.dims)}`);
  }
}
if (problems.length > 10) console.log(`  … ещё ${problems.length - 10}`);
