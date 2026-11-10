// tools/fr3d-probe.mjs — разведка файла 3D-модели фурнитуры Базиса (.fr3d).
//
// ЧТО ПРОВЕРЯЕТ: читается ли .fr3d существующим кодом вьюера (src/b3d/*) без
// единой правки в src/. Используются ТОЛЬКО штатные модули:
//   src/b3d/container.js → parseContainer, inflatePayloadInfo
//   src/b3d/records.js   → parseRecords
//   src/b3d/geom.js      → decodeBlob, primExtent
//
// Запуск (Windows/PowerShell):
//   node tools/fr3d-probe.mjs "E:\...\Какой-то.fr3d"
//   node tools/fr3d-probe.mjs --json "файл.fr3d"     (машиночитаемый вывод)
//
// Печатает: размер/магию, поля уровня файла, число записей и их типы,
// имена полей верхнего уровня, строковые значения (имена деталей),
// найденную геометрию (2D-примитивы через decodeBlob; 3D-точки — прогон
// троек f64) и габариты.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseContainer, inflatePayloadInfo, isB3d } from '../src/b3d/container.js';
import { parseRecords } from '../src/b3d/records.js';
import { decodeBlob, primExtent } from '../src/b3d/geom.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
void HERE;

const argv = process.argv.slice(2);
const asJson = argv.includes('--json');
const file = argv.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('usage: node tools/fr3d-probe.mjs [--json] "path\\to\\file.fr3d"');
  process.exit(1);
}

// ---- критерий «похоже на координату»: конечное f64 в пределах ±1e6 (мм) ----
const LIMIT = 1e6;
const isCoord = (v) => Number.isFinite(v) && Math.abs(v) <= LIMIT;

/** Максимальные серии троек f64 (XYZ) внутри блоба. Факт, не догадка. */
function pointRuns(raw) {
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const runs = [];
  let o = 0;
  while (o + 24 <= raw.length) {
    if (isCoord(dv.getFloat64(o, true)) && isCoord(dv.getFloat64(o + 8, true)) && isCoord(dv.getFloat64(o + 16, true))) {
      let n = 0;
      while (o + 24 * n + 24 <= raw.length
        && isCoord(dv.getFloat64(o + 24 * n, true))
        && isCoord(dv.getFloat64(o + 24 * n + 8, true))
        && isCoord(dv.getFloat64(o + 24 * n + 16, true))) n++;
      if (n >= 3) runs.push({ off: o, pts: n });
      o += 24 * Math.max(1, n);
    } else o++;
  }
  return runs;
}

function bboxOf(raw, off, n) {
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const b = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
  for (let k = 0; k < n; k++) {
    const x = dv.getFloat64(off + 24 * k, true);
    const y = dv.getFloat64(off + 24 * k + 8, true);
    const z = dv.getFloat64(off + 24 * k + 16, true);
    if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x;
    if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
    if (z < b.z0) b.z0 = z; if (z > b.z1) b.z1 = z;
  }
  return b;
}

const buf = fs.readFileSync(file);
const out = { file, size: buf.length, magic: buf.subarray(0, 4).toString('latin1'), isB3d: isB3d(buf) };

const c = parseContainer(buf);                       // контейнер BZ85 — тот же, что у .b3d
const info = await inflatePayloadInfo(buf, c.payloadStart, c.payloadEnd);
out.payload = {
  start: c.payloadStart, end: c.payloadEnd,
  bytes: info.data.length,
  complete: info.complete, truncated: info.truncated, error: info.error || null,
};
out.fileFields = c.fileFields;

const tree = parseRecords(info.data);
out.records = { count: tree.count, maxDepth: tree.maxDepth, unparsedTail: tree.unparsedTail, truncated: tree.truncated };

// ---- типы записей и имена полей ----
const typeHist = new Map();
const nameHist = new Map();
const strings = [];
const blobs = [];
const flat = [];
(function walk(n, depth, trail) {
  flat.push({ n, depth, trail });
  for (const k of n.kids) walk(k, depth + 1, trail + '/' + (k.name ?? '#' + k.idx));
})(tree.roots[0], 0, '');

for (const { n, depth, trail } of flat) {
  typeHist.set(n.type, (typeHist.get(n.type) || 0) + 1);
  const key = n.name ?? '#' + n.idx;
  nameHist.set(key, (nameHist.get(key) || 0) + 1);
  if (n.type === 6 && n.v && String(n.v).trim()) strings.push({ depth, trail, v: String(n.v) });
  if (n.type === 7 && n.raw) blobs.push({ n, depth, trail });
}
out.typeHist = [...typeHist].sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ type: t, n }));
out.nameHist = [...nameHist].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([k, n]) => ({ name: k, n }));
out.strings = strings.slice(0, 60);

// ---- геометрия ----
const perBlob = [];
let total2d = 0, totalPts = 0;
const gb = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
for (const b of blobs) {
  const raw = b.n.raw;
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const rec = {
    name: b.n.name ?? '#' + b.n.idx, depth: b.depth, trail: b.trail, len: raw.length,
    u32: [0, 1, 2, 3].map((i) => (raw.length >= 4 * i + 4 ? dv.getUint32(4 * i, true) : null)),
  };
  const prims = decodeBlob(raw);                     // 2D-примитивы (контур/операции)
  if (prims) {
    rec.decodeBlob = { prims: prims.length, extent: primExtent(prims) };
    total2d += prims.length;
  }
  const runs = pointRuns(raw);                        // 3D-точки (XYZ)
  if (runs.length) {
    const pts = runs.reduce((s, r) => s + r.pts, 0);
    rec.pointRuns = runs.length;
    rec.points = pts;
    totalPts += pts;
    let bb = null;
    for (const r of runs) {
      const b2 = bboxOf(raw, r.off, r.pts);
      bb = bb ? {
        x0: Math.min(bb.x0, b2.x0), y0: Math.min(bb.y0, b2.y0), z0: Math.min(bb.z0, b2.z0),
        x1: Math.max(bb.x1, b2.x1), y1: Math.max(bb.y1, b2.y1), z1: Math.max(bb.z1, b2.z1),
      } : b2;
    }
    rec.pointBBox = bb;
    if (bb) {
      gb.x0 = Math.min(gb.x0, bb.x0); gb.y0 = Math.min(gb.y0, bb.y0); gb.z0 = Math.min(gb.z0, bb.z0);
      gb.x1 = Math.max(gb.x1, bb.x1); gb.y1 = Math.max(gb.y1, bb.y1); gb.z1 = Math.max(gb.z1, bb.z1);
    }
  }
  perBlob.push(rec);
}
out.blobs = perBlob;
out.geometry = {
  blobCount: perBlob.length,
  prim2d: total2d,
  points3d: totalPts,
  bbox3d: Number.isFinite(gb.x0) ? gb : null,
};

// ---- печать ----
if (asJson) {
  console.log(JSON.stringify(out, null, 1));
  process.exit(0);
}

const L = (s = '') => console.log(s);
L(`# файл: ${file}`);
L(`# размер: ${out.size} Б; магия: "${out.magic}"; isB3d(): ${out.isB3d}`);
L(`# поля уровня файла (${out.fileFields.length}): ${out.fileFields.join(' | ')}`);
L(`# zlib-payload: ${out.payload.start}..${out.payload.end} → ${out.payload.bytes} Б; complete=${out.payload.complete} truncated=${out.payload.truncated}${out.payload.error ? ' error="' + out.payload.error + '"' : ''}`);
L(`# записей: ${out.records.count}; глубина: ${out.records.maxDepth}; непрочитанный хвост: ${out.records.unparsedTail} Б; обрезан: ${out.records.truncated}`);
L(`# типы записей: ${out.typeHist.map((t) => t.type + '×' + t.n).join(', ')}`);
L(`# имён полей всего: ${out.nameHist.length} (топ-40 показаны ниже)`);
for (const h of out.nameHist) L(`#   ${String(h.name).padEnd(24)} ${h.n}`);
L(`# строковые значения (первые ${out.strings.length}):`);
for (const s of out.strings.slice(0, 25)) L(`#   [d${s.depth}] ${JSON.stringify(s.v.slice(0, 100))}`);
L('# ВНИМАНИЕ: 3D-точки — ЭВРИСТИЧЕСКИЙ СКРИНИН (серии троек f64 с |v|<=1e6), НЕ разобранный формат; габарит ниже может включать ложные срабатывания. 2D-примитивы разобраны ТОЧНО (decodeBlob).');
L(`# блобов: ${out.geometry.blobCount}; 2D-примитивов (decodeBlob): ${out.geometry.prim2d}; 3D-точек (XYZ f64): ${out.geometry.points3d}`);
if (out.geometry.bbox3d) {
  const b = out.geometry.bbox3d;
  L(`# габарит 3D-точек: X ${b.x0.toFixed(3)}..${b.x1.toFixed(3)}, Y ${b.y0.toFixed(3)}..${b.y1.toFixed(3)}, Z ${b.z0.toFixed(3)}..${b.z1.toFixed(3)}`);
}
L('# блобы:');
for (const b of out.blobs) {
  const g = [];
  if (b.decodeBlob) g.push(`2D-prims=${b.decodeBlob.prims} extent=${JSON.stringify(b.decodeBlob.extent)}`);
  if (b.points) g.push(`3D-pts=${b.points} runs=${b.pointRuns} bbox=${JSON.stringify(b.pointBBox)}`);
  L(`#   ${b.name} len=${b.len} u32=[${b.u32.join(',')}] ${g.join('  ')}`);
}
