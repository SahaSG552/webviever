// tools/b3d-draft-census.mjs — перепись «чертежных» сущностей .b3d.
//
// Классы: 1001 (limits: габаритная рамка, линия стыка, …), 6000 (параллельная
// линия), 9000 (размер), 8001 (линия 3D), 8100 (контур 3D), 4006 (неизвестный).
// Печатает: код → имя → число → типичные числовые поля (имя → значение).
//
// Запуск: node tools/b3d-draft-census.mjs [--dir <папка>] [--maxmb N] [--files N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const MAXFILES = Number(arg('--files', '0'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort()
  .slice(0, MAXFILES || undefined);

const DRAFT = new Set([1001, 6000, 9000, 8001, 8100, 4006, 4002, 1005, 10000, 1004]);

function classCodeGuess(rec) {
  for (const k of (rec && rec.kids) || []) {
    if (k.type !== 4 || typeof k.v !== 'number' || !Number.isInteger(k.v)) continue;
    if (k.v >= 100 && k.v <= 99999) return k.v;
  }
  return null;
}

const f = (v) => (Math.round(v * 1000) / 1000);
const groups = new Map();   // `${code}|${name}` → { n, files:Set, fields:Map, sample }

for (const file of files) {
  const base = path.basename(file, '.b3d');
  let roots;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch (e) { console.log(`!! ${base}: ${e.message}`); continue; }

  const walk = (rec) => {
    const code = classCodeGuess(rec);
    if (code !== null && DRAFT.has(code)) {
      const nameKid = (rec.kids || []).find((k) => k.type === 6);
      const name = nameKid ? String(nameKid.v) : '(без имени)';
      const key = `${code}|${name}`;
      let g = groups.get(key);
      if (!g) {
        g = { code, name, n: 0, files: new Set(), fields: new Map(), sample: null };
        groups.set(key, g);
      }
      g.n++;
      g.files.add(base);
      for (const k of rec.kids || []) {
        if (k.type === 5 || k.type === 4 || k.type === 3) {
          const st = g.fields.get(k.name) || { n: 0, sum: 0, min: Infinity, max: -Infinity, ex: k.v };
          st.n++; st.sum += k.v;
          st.min = Math.min(st.min, k.v); st.max = Math.max(st.max, k.v);
          g.fields.set(k.name, st);
        }
      }
      if (!g.sample) g.sample = (rec.kids || []).map((k) => `${k.name}:t${k.type}=${typeof k.v === 'number' ? f(k.v) : (k.type === 6 ? JSON.stringify(String(k.v).slice(0, 40)) : '')}`).join(' | ');
    }
    for (const k of rec.kids || []) if (k.type === 0) walk(k);
  };
  for (const r of roots) walk(r);
}

const rows = [...groups.values()].sort((a, b) => a.code - b.code || b.n - a.n);
for (const g of rows) {
  console.log(`\n[${g.code}] «${g.name}» — ${g.n} записей, ${g.files.size} файлов`);
  const fs2 = [...g.fields].filter(([, v]) => v.n >= Math.max(2, g.n * 0.5));
  for (const [fname, v] of fs2) {
    console.log(`    ${fname}: n=${v.n} min=${f(v.min)} max=${f(v.max)} сред=${f(v.sum / v.n)}`);
  }
  if (g.sample) console.log(`    пример: ${g.sample.slice(0, 220)}`);
}
