// tools/b3d-elastic-blocks.mjs — ЭЛАСТИЧНЫЙ БЛОК: где в .b3d лежат параметры.
//
// По bazis-api.d.ts:
//   elasticTransformation.LoadElasticParameters(list) → { sizeMin, sizeMax, sizeStep, planes[] }
//   ElasticPlane { axis: 'x'|'y'|'z', position, weight }
//   ObjectIsElasticBlock(obj) — проверка «это эластичный блок».
//
// Ищем в .b3d под-объект с параметрами: у блока (класс 1005) он виден как
//   Elastic → { VersionMinor, FurnList(хэш), <список> → { Elem → { имя, число } } }
// печатаем ПОДОБИЕ поддерева и считаем, у скольких объектов оно есть.
//
// Запуск: node tools/b3d-elastic-blocks.mjs [--maxmb N] [--show N] [--files N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { classCodeOf, objectType } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const SHOW = Number(arg('--show', '3'));
const FILES = Number(arg('--files', '0'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort()
  .slice(0, FILES || undefined);

const f3 = (v) => (Math.round(v * 1000) / 1000);
const isNum = (k) => k && typeof k.v === 'number' && (k.type === 3 || k.type === 4 || k.type === 5 || k.type === 10);

function dumpSub(sub, ind, depth) {
  for (const k of sub.kids || []) {
    let extra = '';
    if (k.type === 6) extra = ` = ${JSON.stringify(String(k.v).slice(0, 48))}`;
    else if (k.type === 0) extra = ` → {${(k.kids || []).map((x) => `${x.name}:t${x.type}`).join(',')}}`;
    else if (isNum(k)) extra = ` = ${f3(k.v)}`;
    console.log(`${ind}${k.name}:t${k.type}${extra}`);
    if (depth < 4 && k.type === 0) dumpSub(k, ind + '  ', depth + 1);
  }
}

/** Под-объект с параметрами эластичности: есть строка-хэш и список записей. */
function elasticKid(rec) {
  for (const k of (rec && rec.kids) || []) {
    if (k.type !== 0) continue;
    const kids = k.kids || [];
    const hasHash = kids.some((x) => x.type === 6 && /^[0-9a-f]{16,}$/i.test(String(x.v)));
    const hasList = kids.some((x) => x.type === 0 && (x.kids || []).some((y) => y.type === 0));
    if (hasHash || hasList) return k;
  }
  return null;
}

const perFile = [];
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

  let blocks = 0, withEl = 0;
  const walk = (rec) => {
    const code = classCodeOf(rec);
    if (code === 1005) {
      blocks++;
      const el = elasticKid(rec);
      if (el) {
        withEl++;
        if (shown < SHOW) {
          shown++;
          console.log(`\n===== ${base}: блок «${(rec.kids || []).find((k) => k.type === 6)?.v ?? ''}» =====`);
          dumpSub(el, '  ', 0);
        }
      }
    }
    for (const k of rec.kids || []) if (k.type === 0) walk(k);
  };
  walk(roots[0]);
  perFile.push({ base, blocks, withEl });
  if (withEl) console.log(`${base}: блоков ${blocks}, с параметрами эластичности ${withEl}`);
}

console.log('\n=== сводка ===');
const tb = perFile.reduce((a, b) => a + b.blocks, 0);
const te = perFile.reduce((a, b) => a + b.withEl, 0);
console.log(`  блоков в корпусе: ${tb}; с параметрами эластичности: ${te}`);
