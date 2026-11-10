// tools/b3d-codes.mjs — все коды классов в ветке модели по корпусу + примеры имён.
// Нужно, чтобы закрыть пробел в карте «код класса → тип узла».
//
// Запуск: node tools/b3d-codes.mjs [--dir <папка>] [--maxmb N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { CLASS_TYPES, nameKid, classCodeOf, childListKid } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '60'));

const nameOf = (r) => { const k = nameKid(r); return k ? String(k.v).replace(/[\r\n].*/, '') : null; };

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

const seen = new Map();   // код → {n, names:Set, files:Set}
for (const file of files) {
  const buf = new Uint8Array(fs.readFileSync(file));
  let tree;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    tree = parseRecords(payload);
  } catch { continue; }
  const branch = tree.roots[0].kids[4];
  if (!branch) continue;
  // обход ТОЛЬКО объектов дерева (как в адаптере): ветка → списки детей
  const stack = [...branch.kids];
  while (stack.length) {
    const r = stack.pop();
    const code = classCodeOf(r);
    if (code === null) continue;
    let e = seen.get(code);
    if (!e) { e = { n: 0, names: new Set(), files: new Set() }; seen.set(code, e); }
    e.n++;
    e.files.add(path.basename(file, '.b3d'));
    const nm = nameOf(r);
    if (nm && e.names.size < 5) e.names.add(nm.slice(0, 40));
    const lk = childListKid(r);
    if (lk) for (const c of lk.kids) stack.push(c);
  }
}

console.log('код    тип-xml        записей  файлов  примеры имён');
for (const [code, e] of [...seen.entries()].sort((a, b) => b[1].n - a[1].n)) {
  const t = CLASS_TYPES[code] || '???';
  console.log(`${String(code).padEnd(6)} ${t.padEnd(13)} ${String(e.n).padStart(8)} ${String(e.files.size).padStart(7)}  ${[...e.names].join(' | ')}`);
}
