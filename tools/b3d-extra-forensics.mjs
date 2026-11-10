// tools/b3d-extra-forensics.mjs — откуда берутся ЛИШНИЕ отверстия.
//
// Для каждого отверстия, которое строит наш движок, но которого нет в эталоне,
// ищутся породившие его детали крепежа и печатаются их параметры:
// положение относительно грани входа (d), досягаемость (reach), режим (mode),
// длина сверла (owner), радиус.
//
// Запуск: node tools/b3d-extra-forensics.mjs <file.b3d> [--limit N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { collectModel, drillDirOf, toViewerModel } = await import(mod('adapter.js'));
const { quatRot, quatConj, contourPolygon, pointInPolygon } = await import(mod('xform.js'));
const { chainElems, contourArea } = await import(pathToFileURL(path.join(PROJECT, 'src', 'contour.js')).href);

const argv = process.argv.slice(2);
const file = argv[0];
const LIMIT = Number(argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : 40);
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';

const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const { panelList, fastParts } = collectModel(roots);
const panels = panelList.slice().sort((a, b) => a.pre - b.pre);

const model = toViewerModel(roots).root;
const ourPanels = [];
(function walk(n) { if (n.panel) ourPanels.push(n); for (const k of n.children || []) walk(k); })(model);

const xml = new TextDecoder('windows-1251').decode(
  fs.readFileSync(path.join(DIR, path.basename(file, '.b3d') + '.model.xml')));
const refPanels = [];
{
  const parentNodeAt = (pos) => {
    let best = null;
    const re = /<node\b([^>]*?)(\/?)>/g;
    let m;
    while ((m = re.exec(xml)) && m.index < pos) { if (m[2] === '/') continue; best = attrsOf(m[1]); }
    return best || {};
  };
  const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) {
    const inner = pm[2];
    refPanels.push({
      uid: parentNodeAt(pm.index).uid || '',
      holes: [...inner.matchAll(/<h\b([^>]*)\/>/g)].map((b) => attrsOf(b[1])),
    });
  }
}

const hkey = (h) => `${Number(h.x).toFixed(1)},${Number(h.y).toFixed(1)},${Number(h.d).toFixed(1)}`;

let printed = 0;
for (let i = 0; i < Math.min(ourPanels.length, refPanels.length); i++) {
  const refH = new Set(refPanels[i].holes.map(hkey));
  const extras = (ourPanels[i].panel.holes || []).filter((h) => !refH.has(hkey(h)));
  if (!extras.length) continue;
  const pl = panels[i];
  const th = Math.abs(pl.node.panel.thickness || 16);
  const inv = quatConj(pl.q);
  const elems = (pl.node.panel.contour && pl.node.panel.contour.elems) || [];
  const poly = contourPolygon({ chains: chainElems(elems) }, contourArea);

  for (const h of extras) {
    if (printed >= LIMIT) break;
    // детали, породившие это отверстие
    const cands = [];
    for (const fp of fastParts) {
      const rel = quatRot(inv, fp.p.map((v, k) => v - pl.p[k]));
      if (Math.abs(rel[0] - h.x) > 0.6 || Math.abs(rel[1] - h.y) > 0.6) continue;
      const dir = drillDirOf(fp, inv);
      if (!dir) continue;
      const p = fp.part;
      const owner = Math.abs(p.depth);
      const dz = dir[2] > 0 ? 1 : -1;
      const z0 = dz > 0 ? 0 : th;
      const d = dz > 0 ? rel[2] - z0 : z0 - rel[2];
      const toFace = Math.max(0, -d);
      cands.push({ uid: fp.uid, r: p.r, owner, mode: p.mode, hasMode: p.hasMode, d, reach: owner - toFace, dir });
    }
    const near = cands.filter((c) => Math.abs(c.r * 2 - h.d) < 0.15);
    const pick = near.length ? near : cands;
    console.log(`ЛИШНЕЕ ${path.basename(file)} uid=${refPanels[i].uid} x=${h.x} y=${h.y} d=${h.d} dz=${h.dz} depth=${h.depth}`);
    for (const cc of pick) {
      console.log(`    деталь uid=${cc.uid} r=${cc.r} owner=${cc.owner} mode=${cc.mode}${cc.hasMode ? '' : '*'} d=${cc.d.toFixed(2)} reach=${cc.reach.toFixed(2)} dz=${cc.dir[2] > 0 ? 1 : -1}`);
    }
    if (!pick.length) console.log('    (деталь не найдена)');
    printed++;
  }
  if (printed >= LIMIT) break;
}
console.log(`\nлишних напечатано: ${printed}`);
