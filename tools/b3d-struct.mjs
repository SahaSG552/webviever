// tools/b3d-struct.mjs — сырая структура ветки модели: как устроены записи.
//
// Печатает прямых детей ветки модели (тип, имя, первые поля) и их первых
// детей — чтобы понять, где лежат поля записи, а где — вложенные записи.
//
// Запуск: node tools/b3d-struct.mjs <file.b3d> [индексВетки] [сколько]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));

const file = process.argv[2];
const bi = Number(process.argv[3] ?? 4);
const LIMIT = Number(process.argv[4] || 3);

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const rootKids = tree.roots[0].kids;

console.log(`${path.basename(file)}: корень ${rootKids.length} веток`);
rootKids.forEach((k, i) => console.log(`  [${i}] ${k.name} t${k.type} детей ${(k.kids || []).length}`));

const branch = rootKids[bi];
if (!branch) process.exit(1);
console.log(`\n--- ветка [${bi}] ${branch.name}: детей ${(branch.kids || []).length}`);
const DEEP = Number(process.env.B3D_DUMP_DEPTH || 1);
const show = (rec, ind, depth) => {
  if (depth > DEEP) return;
  for (const [j, g] of (rec.kids || []).entries()) {
    const val = typeof g.v === 'number' ? g.v : (typeof g.v === 'string' ? JSON.stringify(String(g.v).slice(0, 40)) : '');
    console.log(`${ind}[${j}] ${g.name} t${g.type} ${val} детей ${(g.kids || []).length}`);
    if (g.type === 0 && (g.kids || []).length) show(g, ind + '  ', depth + 1);
  }
};
for (const [i, k] of (branch.kids || []).slice(0, LIMIT).entries()) {
  console.log(`\n  kid[${i}] ${k.name} t${k.type} v=${typeof k.v === 'object' ? '' : k.v} детей ${(k.kids || []).length}`);
  show(k, '      ', 0);
}
