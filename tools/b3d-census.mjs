#!/usr/bin/env node
/* tools/b3d-census.mjs — перепись имён записей в .b3d: где лежат отверстия.
 *
 * Запуск: node tools/b3d-census.mjs <file.b3d> [--match hole|drill|otv] [--top 30]
 * Печатает: имена записей с числом вхождений + путь до примера.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = p => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const file = argv.find(a => !a.startsWith('--') && argv[argv.indexOf(a) - 1] !== '--match' && argv[argv.indexOf(a) - 1] !== '--top');
const MATCH = new RegExp(opt('match', 'hole|drill|otv|верт'), 'i');
const TOP = Number(opt('top', 25));

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);

const counts = new Map();   // имя -> { n, path, types:Set, kids }
const walk = (rec, pathStr, depth) => {
  if (depth > 14) return;
  for (const k of rec.kids || []) {
    if (k.type !== 0) continue;
    const p = pathStr + '/' + (k.name || '?');
    const e = counts.get(k.name) || { n: 0, path: p, kids: new Set(), types: new Set() };
    e.n++;
    e.kids.add((k.kids || []).length);
    e.types.add(k.type);
    counts.set(k.name, e);
    walk(k, p, depth + 1);
  }
};
for (const root of tree.roots) walk(root, '', 0);

const all = [...counts.entries()].sort((a, b) => b[1].n - a[1].n);
console.log('== все имена (топ-' + TOP + ') ==');
for (const [name, e] of all.slice(0, TOP)) {
  console.log(`  ${String(name).padEnd(18)} n=${String(e.n).padStart(6)}  тип=${[...e.types].join(',')}  путь: ${e.path}`);
}
console.log('\n== совпадения по /' + MATCH.source + '/ ==');
for (const [name, e] of all) {
  if (!MATCH.test(name)) continue;
  console.log(`  ${String(name).padEnd(18)} n=${String(e.n).padStart(6)}  путь: ${e.path}`);
}

// --- дамп первой записи с заданным именем (--dump) -------------------------
const DUMP = opt('dump', null);
if (DUMP) {
  console.log('\n== дамп записи "' + DUMP + '" ==');
  let found = null;
  const seek = (rec, pathStr, depth) => {
    if (found || depth > 12) return;
    for (const k of rec.kids || []) {
      if (k.type !== 0) continue;
      const p = pathStr + '/' + (k.name || '?');
      if (k.name === DUMP && !found) { found = { rec: k, path: p }; return; }
      seek(k, p, depth + 1);
    }
  };
  for (const root of tree.roots) seek(root, '', 0);
  if (!found) { console.log('  не найдено'); }
  else {
    console.log('  путь:', found.path);
    const dump = (rec, ind, depth) => {
      if (depth > 7) return;
      for (const k of rec.kids || []) {
        const kids = k.kids || [];
        const vals = kids.filter(x => x.type === 4 || x.type === 5 || x.type === 10)
          .map(x => `${x.name}=${typeof x.v === 'number' ? Number(x.v.toFixed(3)) : x.v}`).join(' ');
        const strs = kids.filter(x => x.type === 6).map(x => `${x.name}«${String(x.v).slice(0, 40)}»`).join(' ');
        console.log(`${ind}[${k.name}:t${k.type}] ${strs} ${vals}${kids.length ? ' kids=' + kids.length : ''}`);
        if (k.type === 0 && kids.length) dump(k, ind + '  ', depth + 1);
      }
    };
    dump(found.rec, '  ', 0);
  }
}
