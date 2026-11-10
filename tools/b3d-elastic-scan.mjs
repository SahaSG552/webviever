// tools/b3d-elastic-scan.mjs — поиск носителя ПАРАМЕТРОВ ЭЛАСТИЧНОГО БЛОКА.
//
// В Базисе эластичный блок — объект с elasticTransformation:
//   LoadElasticParameters(o.AsList()) → { sizeMin, sizeMax, sizeStep, planes[{axis,position,weight}] }
// Экспортёр (export_model_xml.js) пишет <elastic min max step><plane axis pos w/>.
//
// В .b3d ищем под-объекты с такими данными: 'Elastic', 'Clip' и подобные.
//
// Запуск: node tools/b3d-elastic-scan.mjs [--maxmb N] [--names Elastic,Clip] [--show N]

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
const NAMES = (arg('--names', 'Elastic,Clip') || '').split(',').map((s) => s.trim()).filter(Boolean);
const SHOW = Number(arg('--show', '4'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

const f3 = (v) => (Math.round(v * 1000) / 1000);
const stat = new Map();     // имя под-объекта → {n, files:Set, shape:Set}
let shown = 0;

function shapeOf(sub) {
  return (sub.kids || []).map((k) => `${k.name}:t${k.type}`).join('|');
}
function dumpRec(rec, ind, depth) {
  for (const k of rec.kids || []) {
    let extra = '';
    if (k.type === 7 && k.raw) extra = ` blob[${k.raw.length}]`;
    else if (k.type === 6) extra = ` = ${JSON.stringify(String(k.v).slice(0, 60))}`;
    else if (k.type === 0) extra = ` → {${(k.kids || []).map((x) => `${x.name}:t${x.type}`).join(',')}}`;
    else if (k.v !== null && k.v !== undefined) extra = ` = ${typeof k.v === 'number' ? f3(k.v) : JSON.stringify(String(k.v).slice(0, 40))}`;
    console.log(`${ind}${k.name}:t${k.type}${extra}`);
    if (depth < 3 && k.type === 0) dumpRec(k, ind + '  ', depth + 1);
  }
}

for (const file of files) {
  const base = path.basename(file, '.b3d');
  let roots;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch (e) { continue; }

  const walk = (rec, pathStr, depth) => {
    for (const k of rec.kids || []) {
      if (k.type === 0 && NAMES.includes(k.name)) {
        const shape = shapeOf(k);
        if (!stat.has(k.name)) stat.set(k.name, { n: 0, files: new Set(), shapes: new Map() });
        const s = stat.get(k.name);
        s.n++;
        s.files.add(base);
        s.shapes.set(shape, (s.shapes.get(shape) || 0) + 1);
        if (shown < SHOW) {
          shown++;
          console.log(`\n===== ${base}: под-объект «${k.name}» в записи класса ${classCodeOf(rec)} (глубина ${depth}) =====`);
          console.log(`  запись:`);
          dumpRec(rec, '    ', 0);
        }
      }
      if (k.type === 0) walk(k, pathStr, depth + 1);
    }
  };
  walk(roots[0], '', 0);
}

console.log('\n=== сводка ===');
for (const [name, s] of stat) {
  console.log(`  «${name}»: ${s.n} шт. в ${s.files.size} файлах; форм: ${s.shapes.size}`);
  for (const [shape, n] of [...s.shapes].sort((a, b) => b[1] - a[1]).slice(0, 6)) console.log(`      ×${n}  ${shape}`);
}
