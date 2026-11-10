// tools/b3d-materials-scan.mjs — ветка БАЗЫ МАТЕРИАЛОВ в .b3d.
//
// В корне файла есть служебные ветки; часть из них — база материалов/текстур.
// Ищем ветки с «материало-» именами и печатаем их содержимое.
//
// Запуск: node tools/b3d-materials-scan.mjs [--maxmb N] [--show N] [--names materials,texdir]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { classCodeOf } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const SHOW = Number(arg('--show', '3'));
const NAMES = (arg('--names', 'materials,material,texdir,tex,texture,textures') || '').split(',').map((s) => s.trim().toLowerCase());

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

const f3 = (v) => (Math.round(v * 1000) / 1000);
function dumpRec(rec, ind, depth) {
  for (const k of rec.kids || []) {
    let extra = '';
    if (k.type === 7 && k.raw) extra = ` blob[${k.raw.length}]`;
    else if (k.type === 6) extra = ` = ${JSON.stringify(String(k.v).slice(0, 70))}`;
    else if (k.type === 0) extra = ` → {${(k.kids || []).map((x) => `${x.name}:t${x.type}`).join(',')}}`;
    else if (k.v !== null && k.v !== undefined) extra = ` = ${typeof k.v === 'number' ? f3(k.v) : JSON.stringify(String(k.v).slice(0, 40))}`;
    console.log(`${ind}${k.name}:t${k.type}${extra}`);
    if (depth < 2 && k.type === 0) dumpRec(k, ind + '  ', depth + 1);
  }
}

const branchStat = new Map();
let shown = 0;

for (const file of files) {
  const base = path.basename(file, '.b3d');
  let roots;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch (e) { continue; }
  const rootKids = (roots[0] && roots[0].kids) || [];
  for (const br of rootKids) {
    const nm = String(br.name || '').toLowerCase();
    if (!NAMES.includes(nm)) continue;
    const key = nm || '(без имени)';
    if (!branchStat.has(key)) branchStat.set(key, { n: 0, files: new Set(), ex: '' });
    const s = branchStat.get(key);
    s.n += (br.kids || []).length;
    s.files.add(base);
    if (!s.ex) s.ex = base;
    if (shown < SHOW && (br.kids || []).length) {
      shown++;
      console.log(`\n===== ${base}: ветка «${br.name}» — детей ${(br.kids || []).length} =====`);
      for (const kid of (br.kids || []).slice(0, 2)) {
        console.log(`  запись (класс ${classCodeOf(kid)}):`);
        dumpRec(kid, '    ', 0);
      }
    }
  }
}

console.log('\n=== ветки базы материалов по корпусу ===');
for (const [k, v] of [...branchStat].sort()) {
  console.log(`  «${k}»: записей ${v.n}, в ${v.files.size} файлах (пример ${v.ex})`);
}
