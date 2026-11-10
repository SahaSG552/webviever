// tools/b3d-panel-detail.mjs — детали крепежа, попадающие в панель.
//
// Печатает: панель (толщина, контур), эталонные отверстия и — для каждой
// детали формы, чья проекция попала в контур панели — её параметры и
// положение в СК панели. Позволяет вручную вывести правило движка сверления.
//
// Запуск: node tools/b3d-panel-detail.mjs <file.b3d> <panelUid> [--all]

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
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const { panelList, fastParts } = collectModel(roots);
const panels = panelList.slice().sort((a, b) => a.pre - b.pre);

// эталон
const xml = new TextDecoder('windows-1251').decode(
  fs.readFileSync(path.join(DIR, path.basename(file, '.b3d') + '.model.xml')));
const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)].map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
const refs = [];
{
  const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) {
    let par = null;
    for (const n of nodeTags) if (n.at < pm.index && !n.self) par = n.a;
    const holes = [...pm[2].matchAll(/<h\b([^>]*)\/>/g)].map((h) => attrsOf(h[1]));
    refs.push({ uid: par && par.uid, holes, attrs: attrsOf(pm[1]) });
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

  console.log(`панель uid=${ref.uid} "${pl.node.name}" thickness=${th} (эталон: ${ref.attrs.thickness ?? '?'})`);
  console.log(`узел: pos=${JSON.stringify(pl.node.pos)} quat=${JSON.stringify(pl.node.quat)}`);
  console.log('эталонные отверстия:');
  for (const h of ref.holes) {
    console.log(`   x=${h.x} y=${h.y} z=${h.z} d=${h.d} depth=${h.depth} dz=${h.dz} mode=${h.mode ?? '-'} src=${h.src ?? '-'} fast=${h.fast ?? '-'}`);
  }
  console.log('детали крепежа (проекция в контур):');
  for (const fp of fastParts) {
    const rel = quatRot(inv, fp.p.map((v, k) => v - pl.p[k]));
    if (poly && !pointInPolygon(poly, rel[0], rel[1])) continue;
    const rel0 = fp.p0 ? quatRot(inv, fp.p0.map((v, k) => v - pl.p[k])) : null;
    const dir = drillDirOf(fp, inv);
    const p = fp.part;
    console.log(`   fast=${fp.uid} rx=${p.x} ry=${p.y} rz=${p.z} flags=[${p.flags}] r=${p.r} owner=${p.depth} mode=${p.mode}`);
    console.log(`      rel=(${rel.map((v) => v.toFixed(2)).join(', ')})`
      + (rel0 ? ` rel0=(${rel0.map((v) => v.toFixed(2)).join(', ')})` : '')
      + ` dir=${dir ? dir.map((v) => v.toFixed(3)).join(', ') : '—'}`);
  }
}
