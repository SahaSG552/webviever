// tools/b3d-fast-form.mjs — сырые детали формы конкретного крепежа.
//
// Печатает: имя крепежа, его мировую позицию и ВСЕ детали формы
// (позиция в СК крепежа, флаги направления, радиус, глубина сверления, режим).
// Нужен, чтобы сравнить формы «присадочного» отверстия и «своего» отверстия
// фурнитуры.
//
// Запуск: node tools/b3d-fast-form.mjs <file.b3d> <fastUid|имя>

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { collectModel } = await import(mod('adapter.js'));
const { quatRot } = await import(mod('xform.js'));

const argv = process.argv.slice(2);
const file = argv[0];
const want = argv[1];

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const { fastParts } = collectModel(roots);

// группируем детали по крепежу
const byUid = new Map();
for (const fp of fastParts) {
  if (!byUid.has(fp.uid)) byUid.set(fp.uid, []);
  byUid.get(fp.uid).push(fp);
}
let shown = 0;
for (const [uid, list] of byUid) {
  if (String(uid) !== String(want)) continue;
  shown++;
  if (shown > 2) break;
  console.log(`\n=== крепёж uid=${uid}, деталей ${list.length}`);
  console.log(`    начало СК крепежа (мир): ${list[0].p0.map((v) => v.toFixed(2)).join(', ')}`);
  console.log('    детали (смещение от начала СК | флаги | r | owner | режим):');
  const seen = new Set();
  for (const fp of list) {
    const p = fp.part;
    const k = `${p.x},${p.y},${p.z},${p.flags},${p.r},${p.depth}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const off = [p.x, p.y, p.z].map((v, i) => v - [0, 0, 0][i]);
    console.log(`      (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`
      + `  флаги=[${p.flags.map((v) => (Math.abs(v) < 1e-9 ? 0 : v.toFixed(2))).join(', ')}]`
      + `  r=${p.r} owner=${p.depth} mode=${p.mode ?? 0}${p.hasMode ? '' : ' (авто)'}`);
  }
  console.log(`    уникальных деталей: ${seen.size}`);
}
if (!shown) console.log('не найдено');
