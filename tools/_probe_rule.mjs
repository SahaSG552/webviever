// tools/_probe_rule.mjs — ищем СТРУКТУРНОЕ правило для носителя цвета.
//
// Оракул (по эталону model.xml): имя поля, значение которого совпадает с
// цветом из выгрузки Базиса. Кандидат (без эталона): имя поля, все значения
// которого — «цветоподобные» (0x1FFFFFFF либо ≤ 0xFFFFFF), причём поле
// встречается в записях РАЗНЫХ типов объектов.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const roles = await import(mod('roles.js'));

const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const DEFAULT_COLOR = 536870911;      // 0x1FFFFFFF — цвет по умолчанию в Базисе
const colorLike = (v) => v === DEFAULT_COLOR || (v >= 0 && v <= 0xffffff && Number.isInteger(v));

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d'))
  .map((f) => path.join(DIR, f)).sort();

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

  // оракул: имя поля, совпадающего с цветом эталона
  const oracle = new Map();       // имя → {hit, miss}
  const typesOfName = new Map();  // имя → Set типов
  const valuesOfName = new Map(); // имя → Set значений
  function walk(rec) {
    const uid = roles.uidOf(rec);
    const type = roles.objectType ? roles.objectType(rec) : '?';
    const want = uid !== undefined && uid !== null ? ref.get(String(uid)) : undefined;
    for (const k of rec.kids || []) {
      if (!k.name) continue;
      const v = typeof k.v === 'bigint' ? Number(k.v) : k.v;
      if (typeof v !== 'number') continue;
      if (!typesOfName.has(k.name)) { typesOfName.set(k.name, new Set()); valuesOfName.set(k.name, new Set()); }
      typesOfName.get(k.name).add(type);
      valuesOfName.get(k.name).add(v);
      if (want !== undefined && v === want) {
        const o = oracle.get(k.name) || { hit: 0, miss: 0 };
        o.hit++; oracle.set(k.name, o);
      }
    }
    for (const k of rec.kids || []) walk(k);
  }
  for (const r of tree.roots) walk(r);

  const oracleName = [...oracle.entries()].sort((a, b) => b[1].hit - a[1].hit)[0];
  // кандидаты: значения «цветоподобные», поле встречается у ≥2 типов
  const cands = [...valuesOfName.entries()]
    .filter(([name, vals]) => [...vals].every(colorLike)
      && typesOfName.get(name).size >= 2)
    .map(([name, vals]) => {
      const def = [...vals].filter((v) => v === DEFAULT_COLOR).length;
      return `${name}[${vals.size}знач,деф=${def}]`;
    })
    .sort();
  console.log(`\n${base}: оракул → ${oracleName ? oracleName[0] + ' (совпало ' + oracleName[1].hit + ')' : '—'}`);
  console.log(`   кандидаты: ${cands.join(' | ') || 'нет'}`);
}
