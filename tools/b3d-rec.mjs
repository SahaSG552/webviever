// tools/b3d-rec.mjs — полный дамп записей-объектов по коду класса (для ролей полей).
// Запуск: node tools/b3d-rec.mjs <file.b3d> <кодКласса> [сколько]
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
const wantCode = Number(process.argv[3]);
const LIMIT = Number(process.argv[4] || 2);

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const rootKids = tree.roots[0].kids;

const nameOf = (r) => { const k = (r.kids || []).find((x) => x.type === 6); return k ? String(k.v) : null; };
const codeOf = (r) => {
  const k = (r.kids || []).find((x) => (x.type === 4 || x.type === 5 || x.type === 10) && x.v === wantCode);
  return k ? k.v : null;
};
const isObj = (r) => nameOf(r) !== null && codeOf(r) !== null;
const listKid = (r) => (r.kids || []).find((k) => k.type === 0 && (k.kids || []).length
  && (k.kids || []).every((x) => x.type === 0) && (k.kids || []).some((x) => isObj(x)));

function dump(rec, ind, depth) {
  if (depth > 4) return;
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
      extra = ' = ' + (typeof k.v === 'number' ? k.v : JSON.stringify(String(k.v).slice(0, 40)));
    }
    console.log(`${ind}${k.name}:t${k.type}${nm !== null ? ` «${String(nm).slice(0, 30)}»` : ''}${extra}`);
    if (k.type === 0 && kids.length) dump(k, ind + '  ', depth + 1);
  }
}

let shown = 0;
const stack = [];
for (let i = rootKids[4].kids.length - 1; i >= 0; i--) stack.push({ r: rootKids[4].kids[i], path: rootKids[4].name + '>' + (rootKids[4].kids[i].name || '?') });
while (stack.length && shown < LIMIT) {
  const { r, path } = stack.pop();
  const lk = listKid(r);
  if (lk) for (let i = lk.kids.length - 1; i >= 0; i--) stack.push({ r: lk.kids[i], path: path + '>' + (lk.name || '?') + '>' + (lk.kids[i].name || '?') });
  for (const k of r.kids || []) if (k.type === 0 && k !== lk) stack.push({ r: k, path: path + '>' + (k.name || '?') });
  if (codeOf(r) !== wantCode) continue;
  console.log(`\n=== класс ${wantCode}: ${nameOf(r)}   path=${path}`);
  dump(r, '  ', 0);
  shown++;
}
