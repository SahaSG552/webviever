// tools/b3d-cat-scan.mjs — где в файле лежит каталог форм крепежа.
//
// Ищет среди записей те, у которых есть поле Weight и группа Scale с
// деталями (≥7 чисел), и печатает, в какой ветке/поддереве они лежат.
//
// Запуск: node tools/b3d-cat-scan.mjs <file.b3d> [--depth N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { weightOf, catalogParts } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const file = argv[0];
const MAXD = Number((argv.includes('--depth') ? argv[argv.indexOf('--depth') + 1] : 2));

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const rootKids = roots[0].kids;

/** Считаем записи с формой в поддереве. */
function scan(node, depth, pathStr) {
  const hits = [];
  for (const rec of node.kids || []) {
    const w = weightOf(rec);
    const parts = catalogParts(rec);
    if (w !== undefined && parts.length) hits.push({ path: pathStr, w, n: parts.length, rec });
    if (depth < MAXD) hits.push(...scan(rec, depth + 1, `${pathStr}/${rec.name || '?'}`));
  }
  return hits;
}

console.log(`=== ${path.basename(file)}: корень ${rootKids.length} веток`);
for (const k of rootKids) {
  const hits = scan(k, 0, `[${rootKids.indexOf(k)}] ${k.name || '?'}`);
  const withWeight = (k.kids || []).filter((r) => weightOf(r) !== undefined).length;
  const withParts = (k.kids || []).filter((r) => catalogParts(r).length).length;
  console.log(`[${rootKids.indexOf(k)}] ${k.name || '?'} — детей ${(k.kids || []).length}, ` +
    `с Weight: ${withWeight}, с деталями: ${withParts}, форм в поддереве: ${hits.length}`);
  if (hits.length) {
    const h = hits[0];
    console.log(`     пример: путь ${h.path} weight=${h.w} деталей=${h.n}`);
    for (const p of catalogParts(h.rec).slice(0, 4)) {
      console.log(`       деталь x=${p.x} y=${p.y} z=${p.z} maxZ=${p.side} minX=${p.minx} minY=${p.miny} r=${p.r} own=${p.depth}`);
    }
    const names = new Set(hits.map((x) => x.path));
    console.log(`     ветки с формами: ${[...names].slice(0, 8).join(' | ')}`);
  }
}
