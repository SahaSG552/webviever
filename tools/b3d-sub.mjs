// tools/b3d-sub.mjs — дамп одного поддерева по имени поля корня.
// Запуск: node tools/b3d-sub.mjs <file.b3d> <имяПоля> [макс.уровень] [макс.детей]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob, primPathClosed } = await import(mod('geom.js'));

const file = process.argv[2];
const want = process.argv[3];
const MAXD = Number(process.argv[4] || 6);
const MAXK = Number(process.argv[5] || 3);

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const root = tree.roots[0];

const nameKid = (r) => (r.kids || []).find((k) => (k.name === 'name' || k.name === 'Name') && k.type === 6);
const posKid = (r) => (r.kids || []).find((k) => k.type === 0
  && (k.kids || []).some((f) => f.name === 'Rx') && (k.kids || []).some((f) => f.name === 'Ry'));
const hasCode = (r) => (r.kids || []).some((k) => (k.type === 4 || k.type === 5 || k.type === 10) && k.v === 4002);
const label = (r) => {
  const nk = nameKid(r);
  const bits = [];
  if (nk) bits.push(`name=«${String(nk.v).slice(0, 26)}»`);
  if (posKid(r)) bits.push('pos');
  if (hasCode(r)) bits.push('C4002');
  const blobs = (r.kids || []).filter((b) => b.type === 7);
  if (blobs.length) {
    const closed = blobs.filter((b) => { const pr = decodeBlob(b.raw); return pr && primPathClosed(pr); }).length;
    bits.push(`blob[${blobs.length}]/closed[${closed}]`);
  }
  return bits.join(' ');
};
function dump(rec, d) {
  if (d > MAXD) return;
  const kids = rec.kids || [];
  for (let i = 0; i < Math.min(kids.length, MAXK); i++) {
    const k = kids[i];
    console.log(`${'  '.repeat(d)}[${d}] ${k.name}:t${k.type} n${(k.kids || []).length} ${label(k)}`);
    dump(k, d + 1);
  }
  if (kids.length > MAXK) console.log(`${'  '.repeat(d)}… ещё ${kids.length - MAXK}`);
}
for (const k of root.kids) {
  if (k.name !== want) continue;
  console.log(`--- ${path.basename(file)}: ${k.name}:t${k.type} n${(k.kids || []).length}`);
  dump(k, 1);
}
