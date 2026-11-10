// tools/b3d-catalog.mjs — разбор каталога DrillMode (формы фурнитуры).
//
// Проверяет: (1) ссылается ли запись фурнитуры на запись каталога по хешу
// поля Weight; (2) где в записи каталога хранятся отверстия.
//
// Запуск: node tools/b3d-catalog.mjs <file.b3d> [индексВетки] [сколькоЗаписей]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { classCodeOf } = await import(mod('roles.js'));

const file = process.argv[2];
const bi = Number(process.argv[3] ?? 3);
const LIMIT = Number(process.argv[4] || 3);

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const rootKids = tree.roots[0].kids;
const branch = rootKids[bi];
console.log(`${path.basename(file)}: ветка [${bi}] ${branch.name}, записей ${(branch.kids || []).length}`);

const isNum = (k) => k.type === 3 || k.type === 4 || k.type === 5 || k.type === 9 || k.type === 10;

/** Хеши Weight записей каталога → индексы. */
const byWeight = new Map();
branch.kids.forEach((k, i) => {
  const w = (k.kids || []).find((f) => f.name === 'Weight' && isNum(f));
  if (w) {
    if (!byWeight.has(w.v)) byWeight.set(w.v, []);
    byWeight.get(w.v).push(i);
  }
});

/** Записи-фурнитуры модели: их Weight и совпадение с каталогом. */
const modelBranch = rootKids[4];
const stack = modelBranch ? [...modelBranch.kids] : [];
let checked = 0; let matched = 0; const examples = [];
while (stack.length && checked < 5000) {
  const rec = stack.pop();
  if (classCodeOf(rec) === 3001) {
    checked++;
    const w = (rec.kids || []).find((f) => isNum(f) && f.v > 1e9);
    const idx = w ? byWeight.get(w.v) : null;
    if (idx) {
      matched++;
      if (examples.length < LIMIT) {
        examples.push({ w: w.v, idx, rec });
      }
    }
  }
  for (const k of rec.kids || []) if (k.type === 0) stack.push(k);
}
console.log(`фурнитуры в модели: ${checked}; совпали по Weight с каталогом: ${matched}`);

for (const ex of examples) {
  console.log(`\n=== Weight=${ex.w} → каталог[${ex.idx.join(',')}]`);
  const cat = branch.kids[ex.idx[0]];
  const show = (rec, ind, depth) => {
    if (depth > 3) return;
    for (const [j, g] of (rec.kids || []).entries()) {
      const val = typeof g.v === 'number' ? g.v : (typeof g.v === 'string' ? JSON.stringify(String(g.v).slice(0, 40)) : '');
      console.log(`${ind}[${j}] ${g.name} t${g.type} ${val} детей ${(g.kids || []).length}`);
      if (g.type === 0 && (g.kids || []).length) show(g, ind + '  ', depth + 1);
    }
  };
  console.log('  --- запись каталога:');
  show(cat, '    ', 0);
}
