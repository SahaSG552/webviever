// tools/b3d-roles.mjs — разведка ролей полей по файлу: у каких записей есть позиция,
// какие у них поля и в каком поддереве они лежат. Нужен для выбора устойчивых
// структурных признаков (в .b3d имена полей пляшут от файла к файлу).
//
// Запуск: node tools/b3d-roles.mjs <file.b3d> [макс.магазинов]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob, primPathClosed, primExtent } = await import(mod('geom.js'));

const file = process.argv[2];
const MAXSIG = Number(process.argv[3] || 12);

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const root = tree.roots[0];

/** Под-объект позиции: type 0 с Rx и Ry (регистр как в базисе). */
const posKid = (r) => (r.kids || []).find((k) => k.type === 0
  && (k.kids || []).some((f) => f.name === 'Rx') && (k.kids || []).some((f) => f.name === 'Ry'));
const codeFields = (r) => (r.kids || []).filter((k) => (k.type === 4 || k.type === 5 || k.type === 10) && k.v === 4002).map((k) => k.name);
const strFields = (r) => (r.kids || []).filter((k) => k.type === 6).map((k) => ({ n: k.name, v: String(k.v).slice(0, 30) }));
const blobFields = (r) => (r.kids || []).filter((k) => k.type === 7).map((k) => {
  const pr = decodeBlob(k.raw);
  const cl = pr && primPathClosed(pr);
  const e = pr ? primExtent(pr) : null;
  return `${k.name}[${k.raw ? k.raw.length : 0}B${cl ? ' closed' : ''}${e ? ' ' + Math.round(Math.max(e.x1 - e.x0, e.y1 - e.y0)) + 'mm' : ''}]`;
});

const sig = new Map();
const stack = [];
for (let i = root.kids.length - 1; i >= 0; i--) stack.push({ r: root.kids[i], top: i, path: root.kids[i].name || '?' });
while (stack.length) {
  const { r, top, path } = stack.pop();
  for (let i = r.kids.length - 1; i >= 0; i--) stack.push({ r: r.kids[i], top, path: path + '>' + (r.kids[i].name || '?') });
  const pk = posKid(r);
  if (!pk) continue;
  const key = (r.kids || []).map((k) => `${k.name}:${k.type}`).sort().join('|');
  let e = sig.get(key);
  if (!e) { e = { n: 0, tops: new Map(), sample: null }; sig.set(key, e); }
  e.n++;
  e.tops.set(`${top}:${root.kids[top].name}`, (e.tops.get(`${top}:${root.kids[top].name}`) || 0) + 1);
  if (!e.sample) {
    e.sample = {
      path: path.length > 110 ? '…' + path.slice(-110) : path,
      code: codeFields(r),
      str: strFields(r),
      blob: blobFields(r),
      pos: pk.name,
      posKids: (pk.kids || []).map((x) => x.name).join(','),
    };
  }
}

console.log(`=== ${path.basename(file)}: записей ${tree.count}, записей с позицией ${[...sig.values()].reduce((a, b) => a + b.n, 0)}, сигнатур ${sig.size}`);
const sorted = [...sig.entries()].sort((a, b) => b[1].n - a[1].n);
for (const [key, e] of sorted.slice(0, MAXSIG)) {
  console.log(`\n×${e.n}  ${key}`);
  console.log(`   где: ${[...e.tops.entries()].map(([k, v]) => `${k}(${v})`).join(' ')}`);
  console.log(`   поз: ${e.sample.pos}[${e.sample.posKids}]  код4002: ${e.sample.code.join(',') || '—'}`);
  console.log(`   строки: ${e.sample.str.map((s) => `${s.n}=«${s.v}»`).join(' ') || '—'}`);
  console.log(`   блобы: ${e.sample.blob.join(' ') || '—'}`);
  console.log(`   путь: ${e.sample.path}`);
}
