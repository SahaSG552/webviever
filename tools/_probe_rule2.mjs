// tools/_probe_rule2.mjs — структурное правило для носителя цвета.
//
// Гипотеза: носитель цвета — ЧИСЛОВОЕ поле записи, присутствующее у объектов
// РАЗНЫХ типов, значения которого ПОВТОРЯЮТСЯ (один цвет — у объектов разных
// типов). Поля «Key» (uid — уникальны) и «Edges» (код класса — привязан к типу)
// под правило не подходят.
//
// Печатает: имя-носитель по правилу и по оракулу (эталон model.xml) + долю
// совпадений цвета.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const roles = await import(mod('roles.js'));

const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d'))
  .map((f) => path.join(DIR, f)).sort();

let okFiles = 0, totalFiles = 0;

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  const buf = fs.readFileSync(file);
  let tree;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    tree = parseRecords(payload);
  } catch (e) { console.log(`!! ${base}: ${e.message}`); continue; }

  const ref = new Map();
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  for (const m of xml.matchAll(/<node\b([^>]*)>/g)) {
    const a = {};
    for (const k of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) a[k[1]] = k[2];
    if (a.uid !== undefined && a.color !== undefined) ref.set(a.uid, Number(a.color));
  }

  // по имени поля: значения → типы, где встречались
  const info = new Map();   // name → Map(value → Set(types))
  const objRows = [];       // {uid, type, fields: Map(name→value)}
  function walk(rec) {
    const uid = roles.uidOf(rec);
    const type = roles.objectType ? roles.objectType(rec) : '?';
    const fields = new Map();
    for (const k of rec.kids || []) {
      if (!k.name) continue;
      const v = typeof k.v === 'bigint' ? Number(k.v) : k.v;
      if (typeof v !== 'number') continue;
      fields.set(k.name, v);
      if (!info.has(k.name)) info.set(k.name, new Map());
      const m = info.get(k.name);
      if (!m.has(v)) m.set(v, new Set());
      m.get(v).add(type);
    }
    if (uid !== undefined && uid !== null && ref.has(String(uid))) {
      objRows.push({ uid: String(uid), type, fields, want: ref.get(String(uid)) });
    }
    for (const k of rec.kids || []) walk(k);
  }
  for (const r of tree.roots) walk(r);

  // ПРАВИЛО: значение поля встречается у объектов РАЗНЫХ типов
  const shared = new Map();
  for (const [name, m] of info) {
    let best = 0, types = new Set();
    for (const [v, ts] of m) if (ts.size > 1) { best++; types = ts; }
    if (best > 0) shared.set(name, { shared: best, types: types.size, values: m.size });
  }
  // ОРАКУЛ: имя, чьё значение совпадает с цветом у всех объектов
  const oracleHits = new Map();
  for (const row of objRows) {
    for (const [name, v] of row.fields) {
      if (v !== row.want) continue;
      const h = oracleHits.get(name) || { hit: 0, miss: 0 };
      h.hit++; oracleHits.set(name, h);
    }
  }
  const oracleName = [...oracleHits.entries()].sort((a, b) => b[1].hit - a[1].hit)[0];
  const ruleName = [...shared.entries()].sort((a, b) => b[1].shared - a[1].shared)[0];

  totalFiles++;
  const same = ruleName && oracleName && ruleName[0] === oracleName[0];
  if (same) okFiles++;
  // точность правила: доля объектов, у которых цвет = значение поля-носителя
  let hit = 0;
  if (ruleName) {
    for (const row of objRows) {
      const v = row.fields.get(ruleName[0]);
      if (v === row.want) hit++;
    }
  }
  console.log(`${base}: правило → ${ruleName ? ruleName[0] + ' (общих значений ' + ruleName[1].shared + ', типов ' + ruleName[1].types + ')' : '—'} | оракул → ${oracleName ? oracleName[0] : '—'} ${same ? '✔' : '✘'} | цвет совпал у ${hit}/${objRows.length}`);
}
console.log(`\nфайлов: ${totalFiles}, правило совпало с оракулом: ${okFiles}`);
