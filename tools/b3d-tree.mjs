// tools/b3d-tree.mjs — дамп структуры поддеревьев .b3d (для поиска устойчивого якоря).
// Запуск: node tools/b3d-tree.mjs <file.b3d> [макс.уровень] [макс.детей]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob, primExtent, primPathClosed } = await import(mod('geom.js'));

const file = process.argv[2];
const MAXD = Number(process.argv[3] || 3);
const MAXK = Number(process.argv[4] || 4);

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const root = tree.roots[0];
console.log(`${path.basename(file)}: записей ${tree.count}, детей корня ${root.kids.length}`);

const nameKid = (r) => (r.kids || []).find((k) => (k.name === 'name' || k.name === 'Name') && k.type === 6);
const posKid = (r) => (r.kids || []).find((k) => k.type === 0
  && (k.kids || []).some((f) => f.name === 'Rx') && (k.kids || []).some((f) => f.name === 'Ry'));
const hasCode = (r) => (r.kids || []).some((k) => (k.type === 4 || k.type === 5 || k.type === 10) && k.v === 4002);
const geoInfo = (r) => {
  let any = 0; let closed = 0;
  for (const b of r.kids || []) {
    if (b.type !== 7 || !b.raw) continue;
    const pr = decodeBlob(b.raw);
    if (!pr || !pr.length) continue;
    any++; if (primPathClosed(pr)) closed++;
  }
  return `blob:${any}/closed:${closed}`;
};
const label = (r) => {
  const nk = nameKid(r);
  const pk = posKid(r);
  const bits = [];
  if (nk) bits.push(`name="${String(nk.v).slice(0, 24)}"`);
  if (pk) bits.push('pos');
  if (hasCode(r)) bits.push('C4002');
  const g = geoInfo(r);
  if (!g.endsWith('blob:0/closed:0')) bits.push(g);
  return bits.length ? bits.join(' ') : '';
};

function dump(rec, d, prefix) {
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
  console.log(`\n--- корень → ${k.name}:t${k.type} n${(k.kids || []).length}`);
  dump(k, 1);
}
