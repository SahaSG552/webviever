// tools/_probe_rule7.mjs — носитель цвета (структурно):
//   * значения поля — «цветоподобные»: 0 (чёрный), ≥255 и ≤0xFFFFFF, либо дефолт 0x1FFFFFFF;
//   * поле встречается у объектов ≥3 типов;
//   * какое-то значение поля встречается у объектов РАЗНЫХ типов (признак не «по типу»).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const roles = await import(mod('roles.js'));

const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const DEF = 536870911;
const colorLike = (v) => v === DEF || v === 0 || (v >= 255 && v <= 0xffffff && Number.isInteger(v));

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d'))
  .map((f) => path.join(DIR, f)).sort();

let filesOk = 0, filesAll = 0, totHit = 0, totAll = 0;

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

  const info = new Map();   // name → Map(value → Set(types))
  const typeCount = new Map();
  const rows = [];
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
      typeCount.set(k.name, (typeCount.get(k.name) || new Set()).add(type));
    }
    if (uid !== undefined && uid !== null && ref.has(String(uid))) {
      rows.push({ uid: String(uid), type, fields, want: ref.get(String(uid)) });
    }
    for (const k of rec.kids || []) walk(k);
  }
  for (const r of tree.roots) walk(r);

  const cands = [];
  for (const [name, m] of info) {
    if ((typeCount.get(name) || new Set()).size < 3) continue;
    if (![...m.keys()].every(colorLike)) continue;
    if (![...m.values()].some((ts) => ts.size > 1)) continue;
    cands.push(name);
  }
  const hits = new Map();
  for (const row of rows) for (const [name, v] of row.fields) if (v === row.want) hits.set(name, (hits.get(name) || 0) + 1);
  const oracleName = [...hits.entries()].sort((a, b) => b[1] - a[1])[0];
  const ruleName = cands.sort((a, b) => (hits.get(b) || 0) - (hits.get(a) || 0))[0];

  let hit = 0;
  for (const row of rows) {
    const v = ruleName ? row.fields.get(ruleName) : undefined;
    if (v === row.want) hit++;
    else if (v === undefined && row.want === DEF) hit++;
  }
  totHit += hit; totAll += rows.length; filesAll++;
  const same = ruleName && oracleName && ruleName === oracleName[0];
  if (same) filesOk++;
  console.log(`${base}: правило → ${ruleName || '—'} | оракул → ${oracleName ? oracleName[0] : '—'} ${same ? '✔' : '✘'} | ${hit}/${rows.length} | кандидаты: ${cands.join(',') || '—'}`);
}
console.log(`\nфайлов: ${filesAll}, правило = оракул: ${filesOk}; цвета: ${totHit}/${totAll}`);
