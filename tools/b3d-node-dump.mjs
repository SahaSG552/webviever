// tools/b3d-node-dump.mjs — дамп сырой записи узла модели по UID.
//
// Запуск: node tools/b3d-node-dump.mjs <file.b3d> <uid> [<uid> ...]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob, primExtent, primPathClosed } = await import(mod('geom.js'));

const argv = process.argv.slice(2);
const file = argv[0];
const uids = new Set(argv.slice(1).map(String));

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const branch = roots[0].kids[4];

const nameOf = (r) => { const k = (r.kids || []).find((x) => x.type === 6); return k ? String(k.v) : null; };

function dump(rec, ind, depth) {
  if (depth > 5) return;
  for (const k of rec.kids || []) {
    const nm = nameOf(k);
    const kids = k.kids || [];
    let extra = '';
    if (k.type === 7 && k.raw) {
      const pr = decodeBlob(k.raw);
      extra = pr && pr.length
        ? ` blob ${pr.length} прим.${primPathClosed(pr) ? ' closed' : ''} габ ${Math.round(primExtent(pr).x1 - primExtent(pr).x0)}×${Math.round(primExtent(pr).y1 - primExtent(pr).y0)}`
        : ` blob[${k.raw.length}] не-геометрия`;
    } else if (kids.length && k.type === 0) {
      extra = ' → {' + kids.map((x) => `${x.name}:${x.type}`).join(',') + '}';
    } else if (k.type !== 0) {
      extra = ' = ' + (typeof k.v === 'number' ? k.v : JSON.stringify(String(k.v).slice(0, 60)));
    }
    console.log(`${ind}${k.name}:t${k.type}${nm !== null ? ` «${String(nm).slice(0, 40)}»` : ''}${extra}`);
    if (k.type === 0 && kids.length) dump(k, ind + '  ', depth + 1);
  }
}

function findUid(rec) {
  for (const k of rec.kids || []) {
    if (k.type === 4 && uids.has(String(k.v)) && k.name !== 'Key') return k.v;
  }
  return null;
}

function walk(rec, pathStr, depth) {
  if (depth > 8) return;
  const uid = findUid(rec);
  if (uid !== null && uids.has(String(uid))) {
    console.log(`\n=== uid=${uid} name=${nameOf(rec)} path=${pathStr}`);
    dump(rec, '  ', 0);
  }
  for (const k of rec.kids || []) {
    if (k.type === 0 && (k.kids || []).length) walk(k, `${pathStr}>${k.name}`, depth + 1);
  }
}

for (const ch of branch.kids) walk(ch, `${branch.name}>${ch.name || '?'}`, 0);
