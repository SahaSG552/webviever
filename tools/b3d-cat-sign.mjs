// tools/b3d-cat-sign.mjs — инвентарь записей каталога DrillMode по сигнатуре.
//
// Каталог фурнитуры: 8433 записи. Собираем сигнатуру (последовательность
// имён полей) и считаем, сколько записей каждого вида. Так видно, где
// лежат данные об отверстиях.
//
// Запуск: node tools/b3d-cat-sign.mjs <file.b3d> [индексВетки] [показать пример]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));

const file = process.argv[2];
const bi = Number(process.argv[3] ?? 3);
const SHOW = process.argv[4] || '';

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const branch = tree.roots[0].kids[bi];

const sig = (rec) => (rec.kids || []).map((k) => `${k.name}:t${k.type}`).join('|');
const groups = new Map();
branch.kids.forEach((k, i) => {
  const s = sig(k);
  if (!groups.has(s)) groups.set(s, []);
  groups.get(s).push(i);
});
console.log(`${path.basename(file)}: ветка ${branch.name}, записей ${branch.kids.length}, сигнатур ${groups.size}\n`);
for (const [s, idx] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`  ×${idx.length}  ${s}`);
  if (SHOW && s.includes(SHOW)) {
    console.log(`      индексы: ${idx.slice(0, 10).join(',')}`);
    const k = branch.kids[idx[0]];
    const show = (rec, ind, depth) => {
      if (depth > 3) return;
      for (const [j, g] of (rec.kids || []).entries()) {
        const val = typeof g.v === 'number' ? g.v : (typeof g.v === 'string' ? JSON.stringify(String(g.v).slice(0, 40)) : '');
        console.log(`${ind}[${j}] ${g.name} t${g.type} ${val} детей ${(g.kids || []).length}`);
        if (g.type === 0 && (g.kids || []).length) show(g, ind + '  ', depth + 1);
      }
    };
    show(k, '        ', 0);
  }
}
