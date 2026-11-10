// tools/b3d-ldistance.mjs — поле LDistance.Max в записях форм каталога.
//
// Печатает по файлам корпуса: сколько записей формы имеют поле LDistance.Max
// и какие значения у них.
//
// Запуск: node tools/b3d-ldistance.mjs [--dir DIR] [--maxmb N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { drillBranch, catalogParts, formNameOf } = await import(mod('roles.js'));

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

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const buf = fs.readFileSync(file);
  let roots;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch { continue; }
  const branch = drillBranch((roots[0] && roots[0].kids) || []);
  if (!branch) continue;
  const vals = new Map();
  let n = 0;
  for (const rec of branch.kids || []) {
    if (!catalogParts(rec).length) continue;
    for (const f of rec.kids || []) {
      if (typeof f.v === 'number' && /LDistance/i.test(String(f.name || ''))) {
        n++;
        const k = `${f.name}=${f.v}`;
        vals.set(k, (vals.get(k) || 0) + 1);
      }
    }
  }
  if (n) {
    const top = [...vals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
      .map(([k, v]) => `${k} ×${v}`).join('  ');
    console.log(`${base}: записей с LDistance ${n} → ${top}`);
  }
}
