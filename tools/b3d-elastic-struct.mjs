// tools/b3d-elastic-struct.mjs — ПОИСК структуры эластичного блока в .b3d.
//
// Что ищем (по экспортёру export_model_xml.js, ветка elasticTransformation):
//   <elastic min="x;y;z" max="x;y;z" step="x;y;z">
//     <plane axis="…" pos="…" w="…"/>
//   </elastic>
// т.е. под-объект с тремя векторами (min/max/step) и/или список плоскостей
// (ось, положение, вес).
//
// Имена полей в .b3d случайны ⇒ ищем ПО ФОРМЕ:
//   (a) под-объект из 9 чисел (три вектора, развёрнуты);
//   (b) под-объект с тремя детьми-векторами по 3 числа;
//   (c) под-объект с ≥2 детьми по 3 числа, где первое — целое 0..2 (ось).
//
// Запуск: node tools/b3d-elastic-struct.mjs [--maxmb N] [--show N]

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
const SHOW = Number(arg('--show', '6'));
const ONLY = (arg('--only', '') || '').split(',').map((s) => s.trim()).filter(Boolean);
const on = (k) => !ONLY.length || ONLY.includes(k);

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

const isNum = (k) => k && typeof k.v === 'number' && (k.type === 3 || k.type === 4 || k.type === 5 || k.type === 10);
const f3 = (v) => (Math.round(v * 1000) / 1000);

const hits = { a: new Map(), b: new Map(), c: new Map() };
let shown = 0;

function describe(sub) {
  return (sub.kids || []).map((k) => `${k.name}:t${k.type}${k.type === 6 ? `="${String(k.v).slice(0, 20)}"` : isNum(k) ? `=${f3(k.v)}` : ''}`).join(' ');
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

  const walk = (rec, depth) => {
    for (const k of rec.kids || []) {
      if (k.type !== 0) continue;
      const kids = k.kids || [];
      const nums = kids.filter(isNum);
      const subs = kids.filter((x) => x.type === 0);

      // (a) девять чисел подряд
      if (on('a') && nums.length === 9 && nums.every((x, i) => i === 0 || kids.indexOf(x) === kids.indexOf(nums[i - 1]) + 1)) {
        hits.a.set(base, (hits.a.get(base) || 0) + 1);
        if (shown < SHOW) {
          shown++;
          console.log(`\n(a) ${base}: класс ${classCodeOf(rec)} — под-объект «${k.name}» = 9 чисел`);
          console.log(`    ${describe(k)}`);
        }
      }
      // (b) три ребёнка-вектора по 3 числа
      if (on('b') && subs.length === 3 && subs.every((s) => (s.kids || []).filter(isNum).length === 3)) {
        hits.b.set(base, (hits.b.get(base) || 0) + 1);
        if (shown < SHOW) {
          shown++;
          console.log(`\n(b) ${base}: класс ${classCodeOf(rec)} — под-объект «${k.name}» = три вектора`);
          for (const s of subs) console.log(`    ${s.name}: ${describe(s)}`);
        }
      }
      // (c) плоскости: ≥2 детей по 3 числа, первое — целое 0..2
      const planes = subs.filter((s) => {
        const n = (s.kids || []).filter(isNum);
        return n.length === 3 && Number.isInteger(n[0].v) && n[0].v >= 0 && n[0].v <= 2;
      });
      if (on('c') && planes.length >= 2) {
        hits.c.set(base, (hits.c.get(base) || 0) + 1);
        if (shown < SHOW) {
          shown++;
          console.log(`\n(c) ${base}: класс ${classCodeOf(rec)} — под-объект «${k.name}» = ${planes.length} плоскостей`);
          for (const s of planes) console.log(`    ${s.name}: ${describe(s)}`);
        }
      }
      walk(k, depth + 1);
    }
  };
  walk(roots[0], 0);
}

const sum = (m) => [...m].map(([k, v]) => `${k}×${v}`).join(' ');
console.log('\n=== (a) 9 чисел ===\n  ' + (sum(hits.a) || 'нет'));
console.log('=== (b) три вектора ===\n  ' + (sum(hits.b) || 'нет'));
console.log('=== (c) плоскости (ось 0..2) ===\n  ' + (sum(hits.c) || 'нет'));
