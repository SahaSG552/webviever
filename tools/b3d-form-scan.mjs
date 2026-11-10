// tools/b3d-form-scan.mjs — инвентаризация записей деталей формы крепежа по корпусу.
//
// Для каждого файла печатает: наборы имён полей записи детали и их позиции,
// чтобы проверить, что ПОРЯДОК (Rx,Ry,Rz,<флаги×3>,<радиус>,<глубина>)
// стабилен, а ИМЕНА пляшут.
//
// Запуск: node tools/b3d-form-scan.mjs [--dir <каталог>]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const R = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const DIR = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1]
  : 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';

const isNum = (k) => typeof k.v === 'number';

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d')).sort();
const globalSets = new Map();

for (const f of files) {
  const buf = fs.readFileSync(path.join(DIR, f));
  let c; let payload; let roots;
  try {
    c = parseContainer(buf);
    payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch (e) {
    console.log(`${f}: ОШИБКА чтения (${e.message})`);
    continue;
  }
  const rootKids = roots[0].kids;
  const branch = R.drillBranch(rootKids);
  if (!branch) { console.log(`${f}: ветка каталога не найдена`); continue; }
  const sets = new Map();
  let nDetails = 0; let nForms = 0; let nMeas = 0;
  for (const rec of branch.kids || []) {
    const scale = (rec.kids || []).find((k) => k.type === 0 && (k.kids || []).some((x) =>
      x.type === 0 && (x.kids || []).filter(isNum).length >= 7));
    if (!scale) continue;
    nForms++;
    for (const e of scale.kids || []) {
      const nums = (e.kids || []).filter(isNum);
      if (nums.length < 7) continue;
      nDetails++;
      if ((e.kids || []).some((x) => x.name === 'Measure')) nMeas++;
      const key = nums.map((x) => `${x.name}`).join(',');
      sets.set(key, (sets.get(key) || 0) + 1);
      globalSets.set(key, (globalSets.get(key) || 0) + 1);
    }
  }
  const list = [...sets.entries()].sort((a, b) => b[1] - a[1]);
  console.log(`${f}: форм ${nForms}, деталей ${nDetails}${nMeas ? ` (из них Measure: ${nMeas})` : ''}`);
  for (const [k, n] of list) console.log(`    ×${n}  ${k}`);
}
console.log('\n=== СВОДКА ПО КОРПУСУ ===');
for (const [k, n] of [...globalSets.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ×${n}  ${k}`);
