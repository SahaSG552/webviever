// tools/b3d-branches.mjs — инвентарь записей по веткам корня и кодам классов.
//
// Показывает, где лежат записи с каждым кодом класса: в ветке модели (ребёнок
// корня № 4) или в служебных ветках (каталог фурнитуры, журнал, копии).
//
// Запуск: node tools/b3d-branches.mjs <file.b3d> [кодКласса,…]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { CLASS_TYPES } = await import(mod('roles.js'));

const file = process.argv[2];
const only = process.argv[3] ? new Set(process.argv[3].split(',').map(Number)) : null;

const isNum = (k) => k.type === 3 || k.type === 4 || k.type === 5 || k.type === 9 || k.type === 10;

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const rootKids = tree.roots[0].kids;

function firstCode(rec) {
  for (const k of rec.kids || []) {
    if (!isNum(k) || typeof k.v !== 'number' || !Number.isInteger(k.v)) continue;
    return k.v >= 100 ? k.v : null;
  }
  return null;
}

console.log(`=== ${path.basename(file)}  корень: ${rootKids.length} веток`);
rootKids.forEach((k, i) => {
  const n = (k.kids || []).length;
  console.log(`  [${i}] ${k.name} — детей ${n}`);
});

const byBranch = new Map();
for (let bi = 0; bi < rootKids.length; bi++) {
  const counts = new Map();
  const stack = [rootKids[bi]];
  let total = 0;
  while (stack.length) {
    const r = stack.pop();
    total++;
    const code = firstCode(r);
    if (code !== null) counts.set(code, (counts.get(code) || 0) + 1);
    for (const k of r.kids || []) stack.push(k);
  }
  byBranch.set(bi, { counts, total });
}

console.log('\n--- коды классов по веткам ---');
for (const [bi, { counts, total }] of byBranch) {
  if (!counts.size) continue;
  const list = [...counts.entries()]
    .filter(([code]) => !only || only.has(code))
    .sort((a, b) => b[1] - a[1])
    .map(([code, n]) => `${code}(${CLASS_TYPES[code] || '?'})×${n}`);
  console.log(`  [${bi}] ${rootKids[bi].name} — записей ${total}: ${list.join(', ')}`);
}

// Точечно: где именно лежат записи заданных кодов (путь по полям).
if (only) {
  console.log('\n--- пути записей заданных кодов ---');
  for (let bi = 0; bi < rootKids.length; bi++) {
    const stack = [{ r: rootKids[bi], p: `[${bi}]${rootKids[bi].name}` }];
    while (stack.length) {
      const { r, p } = stack.pop();
      const code = firstCode(r);
      if (code !== null && only.has(code)) {
        const str = (r.kids || []).find((k) => k.type === 6);
        console.log(`  код ${code} (${CLASS_TYPES[code] || '?'}) имя=${JSON.stringify(str ? String(str.v).slice(0, 30) : '')}  путь=${p}`);
      }
      for (const k of r.kids || []) {
        if (k.type === 0) stack.push({ r: k, p: p + '/' + (k.name || '?') });
      }
    }
  }
}
