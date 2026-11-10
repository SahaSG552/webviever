// tools/b3d-cat-names.mjs — имена полей деталей формы по каталогу (флаги направления).
//
// Печатает по каждому файлу корпуса: какие имена полей встречаются в слотах
// 3/4/5 (флаги направления) деталей формы и как часто.
//
// Запуск: node tools/b3d-cat-names.mjs [--dir DIR] [--maxmb N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { drillBranch } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (name, dflt) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : dflt);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

const isNum = (f) => f && typeof f.v === 'number' && f.type !== 6;

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const buf = fs.readFileSync(file);
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  const roots = parseRecords(payload).roots;
  const branch = drillBranch((roots[0] && roots[0].kids) || []);
  if (!branch) { console.log(`${base}: нет ветки каталога`); continue; }
  const slots = [new Map(), new Map(), new Map()];
  const counts = new Map();
  for (const rec of branch.kids || []) {
    const kids = (rec && rec.kids) || [];
    const scale = kids.find((k) => k.type === 0 && (k.kids || []).some((x) =>
      x.type === 0 && (x.kids || []).filter((f) => isNum(f)).length >= 7));
    if (!scale) continue;
    for (const e of scale.kids || []) {
      const f = (e.kids || []).filter((x) => isNum(x));
      if (f.length < 8) continue;
      for (let s = 0; s < 3; s++) {
        const nm = f[3 + s].name || '?';
        slots[s].set(nm, (slots[s].get(nm) || 0) + 1);
      }
      const key = f.slice(3, 6).map((x) => x.name || '?').join('|');
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
    .map(([k, v]) => `${k} ×${v}`).join('  |  ');
  console.log(`${base}: ${top}`);
}
