// tools/b3d-fast-compare.mjs — какие крепёжи сверлят панели, а какие нет.
//
// Для каждого крепежа файла собираем форму и её детали и сверяем с эталоном:
// есть ли у этого fast-uid отверстия src="engine" (сверление в панель).
// Выводим признак, который различает сверлящие и несверляющие формы.
//
// Запуск: node tools/b3d-fast-compare.mjs <file.b3d> [--limit N]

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
const file = argv[0];
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const LIMIT = Number((argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : 25));

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const rootKids = roots[0].kids;

// каталог форм: сырые детали + признаки записи формы
const forms = new Map();
{
  const branch = R.drillBranch(rootKids);
  if (!branch) { console.log('каталог не найден'); process.exit(0); }
  for (const rec of branch.kids || []) {
    const scale = (rec.kids || []).find((k) => k.type === 0 && (k.kids || []).some((x) =>
      x.type === 0 && (x.kids || []).filter((f) => typeof f.v === 'number').length >= 7));
    if (!scale) continue;
    const details = [];
    for (const e of scale.kids || []) {
      const nums = (e.kids || []).filter((x) => typeof x.v === 'number');
      if (nums.length < 7) continue;
      details.push({ nums, rec: e });
    }
    if (!details.length) continue;
    const keys = [];
    for (const f of rec.kids || []) if (typeof f.v === 'number' && Math.abs(f.v) > 1000) keys.push(f.v);
    const nm = R.formNameOf(rec);
    if (nm !== undefined) { keys.push(nm); keys.push(String(nm).replace(/[\r\n].*$/s, '').trim()); }
    for (const k of keys) if (!forms.has(k)) forms.set(k, { details, name: nm, rec, scale });
  }
}
// каталог для formPartsOf: ключ → массив деталей
const catalogForFast = new Map();
for (const [k, v] of forms) if (!catalogForFast.has(k)) catalogForFast.set(k, v.details);

// крепёжи дерева модели
const fasts = [];
{
  const branch = rootKids[4];
  const visit = (rec) => {
    const type = R.objectType(rec);
    if (type === 'fastener') {
      const uid = R.uidOf(rec);
      const parts = R.formPartsOf(catalogForFast, rec);
      let raw = null;
      if (parts) for (const [, v] of forms) if (v.details === parts) { raw = v; break; }
      fasts.push({ uid: uid === undefined ? null : String(uid), rec, raw });
    }
    const lk = R.childListKid(rec);
    if (lk) for (const ch of lk.kids) visit(ch);
  };
  if (branch) for (const ch of branch.kids) visit(ch);
}

// эталон: engine-отверстия по fast-uid
const xml = new TextDecoder('windows-1251').decode(
  fs.readFileSync(path.join(DIR, path.basename(file, '.b3d') + '.model.xml')));
const engineFasts = new Map();
for (const m of xml.matchAll(/<h\b([^>]*)\/>/g)) {
  const s = m[1];
  if (!/src="engine"/.test(s)) continue;
  const fm = /fast="([^"]*)"/.exec(s);
  if (!fm) continue;
  engineFasts.set(fm[1], (engineFasts.get(fm[1]) || 0) + 1);
}
// furn-отверстия (собственные отверстия фурнитуры) — по блокам <fast>
const furnCount = (xml.match(/src="furn"/g) || []).length;

console.log(`файл ${path.basename(file)}: крепежей ${fasts.length}, ` +
  `uid с engine-отверстиями ${engineFasts.size}, furn-отверстий ${furnCount}`);
const rows = [];
for (const f of fasts) {
  if (f.uid === null || !f.raw) continue;
  const n = engineFasts.get(f.uid) || 0;
  const d = f.raw.details;
  const flags = d.map((x) => x.nums.slice(3, 6).map((v) => (Math.abs(v.v) > 0.5 ? (v.v > 0 ? '+' : '-') : '.')).join(''));
  const rs = [...new Set(d.map((x) => x.nums[6].v))].sort((a, b) => a - b);
  const ds = [...new Set(d.map((x) => x.nums[7].v))].sort((a, b) => a - b);
  rows.push({ uid: f.uid, name: String(f.raw.name || '').split('\n')[0], n, d: d.length, flags, rs, ds });
}
console.log('\n--- НЕ сверлят (нет engine-отверстий) ---');
let shown = 0;
for (const r of rows.filter((x) => x.n === 0)) {
  if (shown++ >= LIMIT) break;
  console.log(`  uid=${r.uid} «${r.name}» деталей=${r.d} флаги=${r.flags.join('|')} r=${r.rs.join(',')} depth=${r.ds.join(',')}`);
}
console.log('\n--- сверлят ---');
shown = 0;
for (const r of rows.filter((x) => x.n > 0)) {
  if (shown++ >= LIMIT) break;
  console.log(`  uid=${r.uid} «${r.name}» деталей=${r.d} флаги=${r.flags.join('|')} r=${r.rs.join(',')} depth=${r.ds.join(',')} отв=${r.n}`);
}
