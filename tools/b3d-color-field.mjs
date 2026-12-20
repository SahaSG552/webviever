// tools/b3d-color-field.mjs — носитель цвета в записях .b3d: точность правила.
//
// Правило (см. src/b3d/roles.js → colorOf): цвет объекта — значение ПЕРВОГО
// числового поля после поля-uid, если оно «цветоподобное» (0; 255…0xFFFFFF;
// дефолт 0x1FFFFFFF), иначе дефолт (цвет по умолчанию XBS не сериализует).
//
// Проверка — против выгрузки Базиса (model.xml рядом с .b3d): доля объектов,
// у которых цвет совпал.
//
// Запуск: node tools/b3d-color-field.mjs [--dir <папка>]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { colorOf, DEFAULT_COLOR } = await import(mod('roles.js'));

const DIRI = process.argv.indexOf('--dir');
const DIR = DIRI >= 0 ? process.argv[DIRI + 1] : 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.existsSync(path.join(DIR, path.basename(f, '.b3d') + '.model.xml')))
  .sort();

let totHit = 0, totAll = 0, filesOk = 0, filesAll = 0;

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const buf = fs.readFileSync(file);
  let tree;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    tree = parseRecords(payload);
  } catch (e) { console.log(`!! ${base}: ${e.message}`); continue; }

  // эталон: uid → цвет
  const ref = new Map();
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(path.join(DIR, base + '.model.xml')));
  for (const m of xml.matchAll(/<node\b([^>]*)>/g)) {
    const a = {};
    for (const k of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) a[k[1]] = k[2];
    if (a.uid !== undefined && a.color !== undefined) ref.set(a.uid, Number(a.color));
  }

  let hit = 0, all = 0;
  const walk = (rec) => {
    const uid = uidOfLocal(rec);
    if (uid !== undefined && uid !== null && ref.has(String(uid))) {
      all++;
      if (colorOf(rec) === ref.get(String(uid))) hit++;
    }
    for (const k of rec.kids || []) walk(k);
  };
  for (const r of tree.roots) walk(r);
  totHit += hit; totAll += all; filesAll++;
  if (all && hit === all) filesOk++;
  console.log(`${base}: цвет совпал у ${hit}/${all}${all && hit === all ? ' ✔' : ''}`);
}
console.log(`\nИТОГО: ${totHit}/${totAll} (${(100 * totHit / (totAll || 1)).toFixed(2)} %), файлов без расхождений: ${filesOk}/${filesAll}`);

// локальная копия uidOf (роли.uidOf требует модельную ветку) — ради измерения.
function uidOfLocal(rec) {
  const kids = (rec && rec.kids) || [];
  for (const k of kids) {
    if (k.name === 'Key' || k.name === 'Mtr' || k.name === 'ID') {
      const v = typeof k.v === 'bigint' ? Number(k.v) : k.v;
      if (typeof v === 'number') return v;
    }
  }
  return undefined;
}
