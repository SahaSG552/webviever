// tools/b3d-sizes.mjs — разбор 3D-размеров (класс 9000) в .b3d.
//
// Печатает узлы size3d: имя, позицию, size/len/val и знак len (сторона).
// Запуск: node tools/b3d-sizes.mjs <file.b3d> [--all]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));

const [B3D] = process.argv.slice(2);
if (!B3D) { console.error('usage: node tools/b3d-sizes.mjs <file.b3d>'); process.exit(1); }

const buf = fs.readFileSync(B3D);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const model = toViewerModel(roots);

const out = [];
(function walk(n) {
  if (n.type === 'size3d') out.push(n);
  for (const ch of n.children || []) walk(ch);
})(model.root);

console.log(`=== ${path.basename(B3D)}: размеров ${out.length} ===`);
const signs = { '+': 0, '-': 0, '0': 0 };
let withBody = 0;
for (const n of out) {
  const b = n.body;
  if (b) withBody++;
  if (!b) continue;
  signs[b.len > 0 ? '+' : (b.len < 0 ? '-' : '0')]++;
}
console.log(`с телом (size/len/val): ${withBody}; знак len: + ${signs['+']}, − ${signs['-']}, 0 ${signs['0']}`);
for (const n of out.slice(0, 25)) {
  const b = n.body || {};
  console.log(`  «${n.name}» pos=(${fmt(n.pos && n.pos.x)},${fmt(n.pos && n.pos.y)},${fmt(n.pos && n.pos.z)})`
    + ` size=${fmt(b.size)} len=${fmt(b.len)} val=${fmt(b.val)}`
    + ` quat=(${fmt(n.quat && n.quat.x)},${fmt(n.quat && n.quat.y)},${fmt(n.quat && n.quat.z)},${fmt(n.quat && n.quat.w)})`);
}
function fmt(v) { return v == null ? '—' : String(Math.round(v * 1000) / 1000); }
