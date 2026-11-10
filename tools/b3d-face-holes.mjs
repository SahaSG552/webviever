// tools/b3d-face-holes.mjs — полная таблица «перпендикулярная деталь → эталонное отверстие».
//
// Для каждой детали формы, у которой ось сверла перпендикулярна панели, пишем
// строку CSV:
//   file,panelUid,fastUid,r,owner,mode,hasMode,relX,relY,relZ,th,dirDz,
//   refZ,refDz,refDepth,refMode,nRef
// где ref* — эталонное отверстие с тем же (x,y,диаметр) (может быть несколько).
//
// Файл: node tools/b3d-face-holes.mjs <out.csv> [--dir DIR] [--maxmb N]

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
const arg = (name, dflt) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : dflt);
const OUT = argv[0] && !argv[0].startsWith('--') ? argv[0] : null;
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};

const rows = [];
for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;

  const buf = fs.readFileSync(file);
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  const roots = parseRecords(payload).roots;
  const { panelList, fastParts } = collectModel(roots);
  const panels = panelList.slice().sort((a, b) => a.pre - b.pre);

  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)]
    .map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
  const refs = [];
  {
    const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
    let pm;
    while ((pm = panelRe.exec(xml))) {
      let par = null;
      for (const n of nodeTags) if (n.at < pm.index && !n.self) par = n.a;
      const holes = [...pm[2].matchAll(/<h\b([^>]*)\/>/g)].map((h) => attrsOf(h[1]));
      refs.push({ uid: par && par.uid, holes });
    }
  }

  for (let i = 0; i < panels.length; i++) {
    const pl = panels[i];
    const ref = refs[i];
    if (!ref) continue;
    const th = Math.abs(pl.node.panel.thickness || 16);
    const inv = quatConj(pl.q);
    const elems = (pl.node.panel.contour && pl.node.panel.contour.elems) || [];
    const poly = contourPolygon({ chains: chainElems(elems) }, contourArea);
    if (!poly) continue;

    for (const fp of fastParts) {
      const rel = quatRot(inv, fp.p.map((v, k) => v - pl.p[k]));
      if (!pointInPolygon(poly, rel[0], rel[1])) continue;
      const dir = drillDirOf(fp, inv);
      if (!dir || Math.abs(dir[2]) <= 0.9) continue;
      const p = fp.part;
      if (!(p.r > 0) || !(Math.abs(p.depth) > 0)) continue;

      const hits = ref.holes.filter((h) =>
        Math.abs(Number(h.x) - rel[0]) <= 0.6 &&
        Math.abs(Number(h.y) - rel[1]) <= 0.6 &&
        Math.abs(Number(h.d) - p.r * 2) <= 0.15);
      const f = (v) => (v === undefined ? '' : Number(v).toFixed(3));
      // начало СК крепежа в системе панели: на какой грани панели он «смонтирован»
      const rel0 = fp.p0 ? quatRot(inv, fp.p0.map((v, k) => v - pl.p[k])) : [0, 0, 0];
      rows.push([
        base, ref.uid, fp.uid, f(p.r), f(Math.abs(p.depth)), p.mode ?? 0, p.hasMode ? 1 : 0,
        f(rel[0]), f(rel[1]), f(rel[2]), f(th), f(dir[2]), f(rel0[0]), f(rel0[1]), f(rel0[2]),
        hits.map((h) => f(h.z)).join('|'), hits.map((h) => f(h.dz)).join('|'),
        hits.map((h) => f(h.depth)).join('|'), hits.map((h) => f(h.mode)).join('|'),
        hits.length,
      ].join(','));
    }
  }
}

const header = 'file,panelUid,fastUid,r,owner,mode,hasMode,relX,relY,relZ,th,dirDz,rel0X,rel0Y,rel0Z,refZ,refDz,refDepth,refMode,nRef';
if (OUT) {
  fs.writeFileSync(OUT, header + '\n' + rows.join('\n') + '\n', 'utf8');
  console.log(`записано ${rows.length} строк → ${OUT}`);
} else {
  console.log(header);
  console.log(rows.join('\n'));
}
