// tools/b3d-missing-forensics.mjs — откуда берутся ПРОПУЩЕННЫЕ отверстия.
//
// Для каждого эталонного отверстия, которого нет в нашей модели, ищутся
// породившие его детали крепежа (по XY и диаметру) и печатаются их параметры:
// положение относительно плиты, длина сверла, режим, направление.
//
// Запуск: node tools/b3d-missing-forensics.mjs <file.b3d> [--limit N] [--only UID]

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
const LIMIT = Number(argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : 20);
const ONLY = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : '';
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
let totalMiss = 0;
for (let i = 0; i < Math.min(ourPanels.length, refPanels.length); i++) {
  if (ONLY && String(refPanels[i].uid) !== ONLY) continue;
  const ourH = new Set((ourPanels[i].panel.holes || []).map(hkey));
  const missing = refPanels[i].holes.filter((h) => !ourH.has(hkey(h)));
  if (!missing.length) continue;
  totalMiss += missing.length;
  const pl = panels[i];
  const th = Math.abs(pl.node.panel.thickness || 16);
  const inv = quatConj(pl.q);
  const elems = (pl.node.panel.contour && pl.node.panel.contour.elems) || [];
  const poly = contourPolygon({ chains: chainElems(elems) }, contourArea);

  for (const h of missing) {
    if (printed >= LIMIT) break;
    const cands = [];
    for (const fp of fastParts) {
      const rel = quatRot(inv, fp.p.map((v, k) => v - pl.p[k]));
      if (Math.abs(rel[0] - Number(h.x)) > 0.6 || Math.abs(rel[1] - Number(h.y)) > 0.6) continue;
      const dir = drillDirOf(fp, inv);
      if (!dir) continue;
      const p = fp.part;
      const owner = Math.abs(p.depth);
      const dz = dir[2] > 0 ? 1 : -1;
      const end = rel[2] + dz * owner;
      const lo = Math.max(0, Math.min(rel[2], end));
      const hi = Math.min(th, Math.max(rel[2], end));
      cands.push({
        uid: fp.uid, r: p.r, owner, mode: p.mode, hasMode: p.hasMode,
        rel, dz, len: hi - lo, dz0: dz,
        off: fp.p0 ? rel.map((v, k) => v - quatRot(inv, fp.p0.map((w, j) => w - pl.p[j]))[k]) : [0, 0, 0],
        flags: p.flags,
      });
    }
    const fit = cands.filter((c) => Math.abs(c.r * 2 - Number(h.d)) < 0.15);
    const pick = fit.length ? fit : cands;
    console.log(`ПРОПУЩЕНО ${path.basename(file)} uid=${refPanels[i].uid} x=${h.x} y=${h.y} d=${h.d} z=${h.z} dz=${h.dz} depth=${h.depth} mode=${h.mode}`);
    for (const cc of pick) {
      console.log(`    деталь uid=${cc.uid} r=${cc.r} owner=${cc.owner} mode=${cc.mode}${cc.hasMode ? '' : '*'} relZ=${cc.rel[2].toFixed(2)} dz=${cc.dz} вПлиту=${cc.len.toFixed(2)}`);
      console.log(`        смещение от начала крепежа: (${cc.off.map((v) => v.toFixed(2)).join(', ')})  флаги=[${cc.flags.join(', ')}]`);
    }
    if (!pick.length) console.log('    (деталь не найдена)');
    printed++;
  }
  if (printed >= LIMIT) break;
}
console.log(`\nпропущено всего: ${totalMiss}; напечатано: ${printed}`);
