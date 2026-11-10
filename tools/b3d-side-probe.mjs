// tools/b3d-side-probe.mjs — точечная проверка бокового сверления.
//
// Печатает для указанной панели: контур (габарит), список пересечений оси
// сверла с контуром, материал по обе стороны оси и эталонные отверстия.
//
// Запуск: node tools/b3d-side-probe.mjs <file.b3d> <panelUid> [x y]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { collectModel, drillDirOf } = await import(mod('adapter.js'));
const { quatRot, quatConj, contourPolygon, pointInPolygon, linePolygon } = await import(mod('xform.js'));
const { chainElems, contourArea } = await import(pathToFileURL(path.join(PROJECT, 'src', 'contour.js')).href);

const argv = process.argv.slice(2);
const file = argv[0];
const want = argv[1];
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const { panelList, fastParts } = collectModel(roots);
const panels = panelList.slice().sort((a, b) => a.pre - b.pre);

const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const xml = new TextDecoder('windows-1251').decode(
  fs.readFileSync(path.join(DIR, path.basename(file, '.b3d') + '.model.xml')));
const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)]
  .map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
const refs = [];
{
  const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) {
    let par = null;
    for (const n of nodeTags) if (n.at < pm.index && !n.self) par = n.a;
    refs.push({ uid: par && par.uid, holes: [...pm[2].matchAll(/<h\b([^>]*)\/>/g)].map((h) => attrsOf(h[1])) });
  }
}

for (let i = 0; i < panels.length; i++) {
  const pl = panels[i];
  const ref = refs[i];
  if (!ref || String(ref.uid) !== String(want)) continue;
  const th = Math.abs(pl.node.panel.thickness || 16);
  const inv = quatConj(pl.q);
  const elems = (pl.node.panel.contour && pl.node.panel.contour.elems) || [];
  const poly = contourPolygon({ chains: chainElems(elems) }, contourArea);
  console.log(`панель uid=${ref.uid} "${pl.node.name}" th=${th}`);
  console.log(`  габарит контура: x ${Math.min(...poly.map((p) => p.x)).toFixed(1)}..${Math.max(...poly.map((p) => p.x)).toFixed(1)}`
    + `  y ${Math.min(...poly.map((p) => p.y)).toFixed(1)}..${Math.max(...poly.map((p) => p.y)).toFixed(1)}`);
  console.log('  эталонные отверстия:');
  for (const h of ref.holes) console.log(`    x=${h.x} y=${h.y} z=${h.z} d=${h.d} depth=${h.depth} dz=${h.dz} fast=${h.fast}`);
  for (const fp of fastParts) {
    const rel = quatRot(inv, fp.p.map((v, k) => v - pl.p[k]));
    const dir = drillDirOf(fp, inv);
    if (!dir || Math.abs(dir[2]) > 0.1) continue;
    if (!pointInPolygon(poly, rel[0], rel[1]) && !argv.includes('--all')) continue;
    const hits = linePolygon(poly, rel[0], rel[1], dir[0], dir[1]);
    const EPS = 0.05;
    const isEntry = (h) =>
      !pointInPolygon(poly, h.x - EPS * dir[0], h.y - EPS * dir[1]) &&
      pointInPolygon(poly, h.x + EPS * dir[0], h.y + EPS * dir[1]);
    console.log(`  деталь fast=${fp.uid} r=${fp.part.r} owner=${fp.part.depth} mode=${fp.part.mode ?? 0}`);
    console.log(`    rel=(${rel.map((v) => v.toFixed(2)).join(', ')}) dir=(${dir.map((v) => v.toFixed(2)).join(', ')}) внутри=${pointInPolygon(poly, rel[0], rel[1])}`);
    console.log(`    пересечения: ${hits.map((h) => `t=${h.t.toFixed(2)}${isEntry(h) ? '(вход)' : ''}`).join(' ')}`);
  }
}
