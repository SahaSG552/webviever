// tools/b3d-fast-dir.mjs — рамка крепежа и направления сверления его деталей.
//
// Для указанного файла и крепежа печатает: мировую позицию и кватернион узла
// крепежа, детали формы (локальная позиция, флаги, r/owner/режим), мировую
// позицию детали и — для каждой панели, в которую попадает деталь —
// позицию и направление сверления в системе панели.
//
// Запуск: node tools/b3d-fast-dir.mjs <file.b3d> <fastUid>

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { collectModel, drillDirOf } = await import(mod('adapter.js'));
const { quatRot, quatConj, contourPolygon, pointInPolygon } = await import(mod('xform.js'));
const { chainElems, contourArea } = await import(pathToFileURL(path.join(PROJECT, 'src', 'contour.js')).href);

const argv = process.argv.slice(2);
const file = argv[0];
const want = argv[1];

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const { panelList, fastParts } = collectModel(roots);

const mine = fastParts.filter((f) => String(f.uid) === String(want));
if (!mine.length) { console.log('крепёж не найден'); process.exit(0); }
const f0 = mine[0];
console.log(`крепёж uid=${want}: начало СК (мир) = ${f0.p0.map((v) => v.toFixed(2)).join(', ')}`);
console.log(`кватернион узла = ${f0.q.map((v) => v.toFixed(4)).join(', ')}`);
console.log('детали формы:');
const seen = new Set();
for (const fp of mine) {
  const p = fp.part;
  const k = `${p.x},${p.y},${p.z},${p.flags},${p.r},${p.depth}`;
  if (seen.has(k)) continue;
  seen.add(k);
  console.log(`  локально=(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`
    + ` флаги=[${p.flags.map((v) => (Math.abs(v) < 1e-9 ? 0 : v.toFixed(2))).join(', ')}]`
    + ` r=${p.r} owner=${p.depth} mode=${p.mode ?? 0}`
    + ` мир=(${fp.p.map((v) => v.toFixed(2)).join(', ')})`);
}

// для каждой детали — в какие панели она попадает и куда смотрит
for (const fp of mine) {
  const p = fp.part;
  const k = `${p.x},${p.y},${p.z},${p.flags},${p.r},${p.depth}`;
  for (const pl of panelList) {
    const th = Math.abs(pl.node.panel.thickness || 16);
    const inv = quatConj(pl.q);
    const rel = quatRot(inv, fp.p.map((v, i) => v - pl.p[i]));
    if (rel[2] < -1 || rel[2] > th + 1) continue;
    const dir = drillDirOf(fp, inv);
    const elems = (pl.node.panel.contour && pl.node.panel.contour.elems) || [];
    const poly = contourPolygon({ chains: chainElems(elems) }, contourArea);
    const inside = poly ? pointInPolygon(poly, rel[0], rel[1]) : null;
    console.log(`  деталь (${p.x},${p.y},${p.z}) флаги=[${p.flags.join(',')}] r=${p.r} own=${p.depth}`
      + ` → панель uid=${pl.node.uid} "${pl.node.name}" th=${th}`
      + ` rel=(${rel.map((v) => v.toFixed(2)).join(', ')}) dir=(${dir.map((v) => v.toFixed(3)).join(', ')}) inside=${inside}`);
  }
}
