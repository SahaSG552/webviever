// tools/b3d-side-group.mjs — группы деталей формы для бокового сверления (dz = 0).
//
// Для указанного файла печатает по каждой панели все детали формы, у которых ось
// сверла лежит В ПЛОСКОСТИ панели и которые попадают в толщину панели,
// сгруппированными по крепежу (uid формы). Для каждой детали — позиция,
// направление, r/owner/mode, положение относительно контура и наличие
// ЭТАЛОННОГО отверстия в той же точке.
//
// Запуск: node tools/b3d-side-group.mjs <file.b3d> [--all] [--only UID]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { collectModel, drillDirOf } = await import(mod('adapter.js'));
const { quatRot, quatConj, contourPolygon, pointInPolygon, distToPolygon } = await import(mod('xform.js'));
const { chainElems, contourArea } = await import(pathToFileURL(path.join(PROJECT, 'src', 'contour.js')).href);

const argv = process.argv.slice(2);
const file = argv[0];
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

const r1 = (v) => Math.round(v * 10) / 10;

for (let i = 0; i < panels.length; i++) {
  const pl = panels[i];
  const ref = refs[i];
  if (!ref) continue;
  const th = Math.abs(pl.node.panel.thickness || 16);
  const inv = quatConj(pl.q);
  const elems = (pl.node.panel.contour && pl.node.panel.contour.elems) || [];
  const poly = contourPolygon({ chains: chainElems(elems) }, contourArea);
  if (!poly) continue;

  const groups = new Map();
  for (const fp of fastParts) {
    const rel = quatRot(inv, fp.p.map((v, k) => v - pl.p[k]));
    const dir = drillDirOf(fp, inv);
    if (!dir || Math.abs(dir[2]) > 0.1) continue;
    const p = fp.part;
    if (!(p.r > 0) || !(Math.abs(p.depth) > 0)) continue;
    if (rel[2] < -0.5 || rel[2] > th + 0.5) continue;
    if (!groups.has(fp.uid)) groups.set(fp.uid, []);
    groups.get(fp.uid).push({ fp, rel, dir });
  }
  if (!groups.size) continue;

  const refAt = (x, y, d) => ref.holes.find((h) =>
    Math.abs(Number(h.x) - x) <= 0.6 && Math.abs(Number(h.y) - y) <= 0.6
    && Math.abs(Number(h.d) - d) <= 0.15 && Math.abs(Number(h.dz)) < 0.01);

  const out = [];
  for (const [uid, dets] of groups) {
    const rows = dets.map((d) => {
      const p = d.fp.part;
      const inside = pointInPolygon(poly, d.rel[0], d.rel[1]);
      const dEdge = distToPolygon(poly, d.rel[0], d.rel[1]);
      const rh = refAt(d.rel[0], d.rel[1], p.r * 2);
      return `    r=${p.r} owner=${Math.abs(p.depth)} mode=${p.mode ?? 0}`
        + ` pos=(${r1(d.rel[0])},${r1(d.rel[1])},${r1(d.rel[2])})`
        + ` dir=(${d.dir.map((v) => Math.round(v * 100) / 100).join(',')})`
        + ` inside=${inside ? 1 : 0} dEdge=${r1(dEdge)}`
        + (rh ? ` ЭТАЛОН d=${rh.d} depth=${rh.depth}` : ' эталон: нет');
    });
    out.push(`  форма fast=${uid}\n${rows.join('\n')}`);
  }
  console.log(`панель uid=${ref.uid} "${pl.node.name}" th=${th} контур `
    + `x ${r1(Math.min(...poly.map((p) => p.x)))}..${r1(Math.max(...poly.map((p) => p.x)))}`
    + ` y ${r1(Math.min(...poly.map((p) => p.y)))}..${r1(Math.max(...poly.map((p) => p.y)))}`);
  console.log(out.join('\n'));
}
