// tools/b3d-detail-layout.mjs — раскладка полей записи детали формы по корпусу.
//
// Для каждого файла: сколько деталей и с каким числом числовых полей, каков
// тип последнего поля и его значения.
//
// Запуск: node tools/b3d-detail-layout.mjs [--dir <каталог>]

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
const global = new Map();

for (const f of files) {
  const buf = fs.readFileSync(path.join(DIR, f));
  let roots;
  try {
    const c = parseContainer(buf);
    roots = parseRecords(await inflatePayload(buf, c.payloadStart, c.payloadEnd)).roots;
  } catch (e) { console.log(`${f}: ошибка ${e.message}`); continue; }
  const branch = R.drillBranch((roots[0] && roots[0].kids) || []);
  if (!branch) { console.log(`${f}: нет ветки каталога`); continue; }
  const stat = new Map();
  for (const rec of branch.kids || []) {
    const kids = rec.kids || [];
    const scale = kids.find((k) => k.type === 0 && (k.kids || []).some((x) =>
      x.type === 0 && (x.kids || []).filter(isNum).length >= 7));
    if (!scale) continue;
    for (const e of scale.kids || []) {
      const all = (e.kids || []);
      const nums = all.filter(isNum);
      if (nums.length < 8) continue;
      const last = nums[nums.length - 1];
      const key = `n=${nums.length} последний:t${last.type}=${last.v}`;
      stat.set(key, (stat.get(key) || 0) + 1);
      global.set(key, (global.get(key) || 0) + 1);
    }
  }
  const list = [...stat.entries()].sort((a, b) => b[1] - a[1]);
  console.log(`${f}: ` + (list.map(([k, n]) => `×${n} ${k}`).join(' | ') || 'нет деталей'));
}
console.log('\n=== СВОДКА ===');
for (const [k, n] of [...global.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ×${n}  ${k}`);
