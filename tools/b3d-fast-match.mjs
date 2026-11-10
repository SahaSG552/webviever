// tools/b3d-fast-match.mjs — как запись фурнитуры ссылается на каталог DrillMode.
//
// Проверяем гипотезы: (1) по хешу Weight; (2) по паре (имя + параметры).
// Для несовпавших показываем, что есть в каталоге с таким именем.
//
// Запуск: node tools/b3d-fast-match.mjs <file.b3d> [сколькоПримеров]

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
const SHOW = Number(process.argv[3] || 3);

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const rootKids = tree.roots[0].kids;
const catalog = rootKids[3].kids;
const model = rootKids[4];

const isNum = (k) => k.type === 3 || k.type === 4 || k.type === 5 || k.type === 9 || k.type === 10;
const nameOf = (rec) => {
  const k = (rec.kids || []).find((x) => x.type === 6);
  return k ? String(k.v) : '';
};

/** Индексы каталога по имени. */
const byName = new Map();
catalog.forEach((k, i) => {
  const n = nameOf(k);
  if (!byName.has(n)) byName.set(n, []);
  byName.get(n).push(i);
});
/** Хеши Weight → индексы. */
const byWeight = new Map();
catalog.forEach((k, i) => {
  const w = (k.kids || []).find((f) => f.name === 'Weight' && isNum(f));
  if (w) {
    if (!byWeight.has(w.v)) byWeight.set(w.v, []);
    byWeight.get(w.v).push(i);
  }
});

/** Записи-фурнитуры модели. */
const fasts = [];
const stack = model ? [...model.kids] : [];
while (stack.length) {
  const rec = stack.pop();
  if (classCodeOf(rec) === 3001) fasts.push(rec);
  for (const k of rec.kids || []) if (k.type === 0) stack.push(k);
}

const fieldVals = (rec) => {
  const o = {};
  for (const k of rec.kids || []) {
    if (k.type === 6) o[k.name] = String(k.v);
    else if (isNum(k) && typeof k.v === 'number') o[k.name] = k.v;
  }
  return o;
};

let byW = 0; let byN = 0; let none = 0;
const examples = [];
for (const rec of fasts) {
  const v = fieldVals(rec);
  const w = v.Weight;
  const name = nameOf(rec);
  const hitW = w !== undefined && byWeight.has(w);
  const cands = byName.get(name) || [];
  if (hitW) byW++;
  else if (cands.length) {
    byN++;
    if (examples.length < SHOW) {
      const cat = catalog[cands[0]];
      const cv = fieldVals(cat);
      const diff = [];
      for (const k of Object.keys(cv)) {
        if (k === 'name') continue;
        if (String(cv[k]) !== String(v[k])) diff.push(`${k}: кат=${cv[k]} мод=${v[k]}`);
      }
      examples.push({ name, w, cands: cands.length, diff, model: v });
    }
  } else none++;
}
console.log(`фурнитуры: ${fasts.length} → по Weight ${byW}, по имени ${byN}, без совпадения ${none}`);
for (const e of examples) {
  console.log(`\n=== ${e.name} (Weight=${e.w}), записей каталога с таким именем: ${e.cands}`);
  console.log(`    модель: ${JSON.stringify(e.model)}`);
  console.log(`    отличия от 1-й записи каталога: ${e.diff.join(' | ') || 'нет'}`);
}
