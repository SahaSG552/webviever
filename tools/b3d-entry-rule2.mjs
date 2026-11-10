// tools/b3d-entry-rule2.mjs — комбинированное правило точки входа.
//
// Проверяем гипотезу G:
//   деталь ВНУТРИ панели  → точка отверстия = позиция детали;
//   деталь СНАРУЖИ панели → точка отверстия = первое пересечение луча
//                          сверления с контуром по ходу сверла.
// Плюс вариант G2 — с запасным откатом на пересечение, когда деталь
// стоит ровно на границе.
//
// Запуск: node tools/b3d-entry-rule2.mjs [--dir <каталог>]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { quatMul, quatRot, quatConj, contourPolygon } = await import(mod('xform.js'));
const { contourFromPrims } = await import(mod('adapter.js'));
const { chainElems, contourArea } = await import(pathToFileURL(path.join(PROJECT, 'src', 'contour.js')).href);
const R = await import(mod('roles.js'));
const { objectType, posKid, posComponents, quatOf, uidOf, childListKid, buildPanel } = R;

const argv = process.argv.slice(2);
const DIR = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1]
  : 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';

const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const key = (x, y) => `${Number(x).toFixed(1)},${Number(y).toFixed(1)}`;

function rayAll(poly, ox, oy, dx, dy) {
  const out = [];
  if (!poly) return out;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]; const b = poly[i];
    const ex = b.x - a.x; const ey = b.y - a.y;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a.x - ox) * ey - (a.y - oy) * ex) / den;
    const u = ((a.x - ox) * dy - (a.y - oy) * dx) / den;
    if (u >= -1e-6 && u <= 1 + 1e-6) out.push({ t, x: ox + dx * t, y: oy + dy * t });
  }
  return out.sort((p, q) => p.t - q.t);
}
function pointIn(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]; const b = poly[j];
    if ((a.y > y) !== (b.y > y)) {
      const xx = ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x;
      if (x < xx) inside = !inside;
    }
  }
  return inside;
}

const stat = { G: 0, G2: 0, R1: 0, R3: 0 };
const byCls = new Map();
let tot = 0; let noPoly = 0;

for (const f of fs.readdirSync(DIR).filter((x) => x.toLowerCase().endsWith('.b3d')).sort()) {
  const xmlPath = path.join(DIR, f.replace(/\.b3d$/i, '.model.xml'));
  if (!fs.existsSync(xmlPath)) continue;
  const buf = fs.readFileSync(path.join(DIR, f));
  let roots; let rootKids;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
    rootKids = roots[0].kids;
  } catch (e) { continue; }

  const nodes = [];
  {
    const branch = rootKids[4];
    const visit = (rec, parentQ, parentP) => {
      const type = objectType(rec);
      if (!type) return;
      const q = [quatOf(rec).x, quatOf(rec).y, quatOf(rec).z, quatOf(rec).w];
      const p = posComponents(posKid(rec));
      const wq = quatMul(parentQ, q);
      const wp = quatRot(parentQ, [p.x, p.y, p.z]).map((v, i) => v + parentP[i]);
      nodes.push({ rec, type, q: wq, p: wp, uid: uidOf(rec) });
      const lk = childListKid(rec);
      if (lk) for (const ch of lk.kids) visit(ch, wq, wp);
    };
    if (branch) for (const ch of branch.kids) visit(ch, [0, 0, 0, 1], [0, 0, 0]);
  }
  const byUid = new Map();
  for (const n of nodes) if (n.uid !== undefined && !byUid.has(String(n.uid))) byUid.set(String(n.uid), n);
  const catalog = R.fastenerCatalog(roots);

  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(xmlPath));
  const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)]
    .map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
  const refPanels = [];
  {
    const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
    let pm;
    while ((pm = panelRe.exec(xml))) {
      let par = null;
      for (const n of nodeTags) if (n.at < pm.index && !n.self) par = n.a;
      const holes = [...pm[2].matchAll(/<h\b([^>]*)\/>/g)].map((h) => attrsOf(h[1]));
      if (holes.length) refPanels.push({ uid: par && par.uid, holes });
    }
  }
  const polyCache = new Map();
  const polyOf = (node) => {
    if (polyCache.has(node)) return polyCache.get(node);
    let poly = null;
    try {
      const built = buildPanel(node.rec);
      if (built && built.contour) {
        const el = contourFromPrims(built.contour);
        poly = contourPolygon({ chains: chainElems(el.elems) }, contourArea);
      }
    } catch (e) { poly = null; }
    polyCache.set(node, poly);
    return poly;
  };

  for (const rp of refPanels) {
    const panel = byUid.get(String(rp.uid));
    if (!panel) continue;
    const inv = quatConj(panel.q);
    const poly = polyOf(panel);
    if (!poly) { noPoly++; continue; }
    for (const h of rp.holes) {
      const hDir = [Number(h.dx) || 0, Number(h.dy) || 0, Number(h.dz) || 0];
      if (Math.abs(hDir[2]) > 0.5) continue;
      tot++;
      const fast = byUid.get(String(h.fast));
      if (!fast) continue;
      const parts = R.formPartsOf(catalog, fast.rec);
      if (!parts || !parts.length) continue;
      let best = null;
      for (const part of parts) {
        const wp = quatRot(fast.q, [part.x, part.y, part.z]).map((v, i) => v + fast.p[i]);
        const rel = quatRot(inv, wp.map((v, i) => v - panel.p[i]));
        const ax = part.flags.findIndex((v) => Math.abs(v) > 0.5);
        if (ax < 0) continue;
        const s = part.flags[ax] > 0 ? 1 : -1;
        const a = quatRot(inv, quatRot(fast.q, [ax === 0 ? 1 : 0, ax === 1 ? 1 : 0, ax === 2 ? 1 : 0]));
        const dir = [a[0] * s, a[1] * s, a[2] * s];
        const dDot = dir[0] * hDir[0] + dir[1] * hDir[1];
        const okR = Math.abs(part.r * 2 - Number(h.d)) < 0.01;
        const score = (okR ? 0 : 100) + (Math.abs(dDot) > 0.99 ? 0 : 50);
        if (!best || score < best.score) best = { part, rel, dir, score };
      }
      if (!best) continue;
      const hits = rayAll(poly, best.rel[0], best.rel[1], best.dir[0], best.dir[1]);
      const kRef = key(h.x, h.y);
      const inside = pointIn(poly, best.rel[0], best.rel[1]);
      // переходы «снаружи→внутрь»
      const trans = hits.filter((x) =>
        !pointIn(poly, x.x - 0.05 * best.dir[0], x.y - 0.05 * best.dir[1]) &&
        pointIn(poly, x.x + 0.05 * best.dir[0], x.y + 0.05 * best.dir[1]));
      const fwd = hits.filter((x) => x.t >= -0.5);
      const r1 = fwd.length ? key(fwd[0].x, fwd[0].y) : null;
      const r3 = key(best.rel[0], best.rel[1]);
      // G: внутри → деталь; снаружи → первое пересечение по ходу
      const g = inside ? r3 : r1;
      // G2: внутри → деталь; снаружи → переход «снаружи→внутрь» (ближайший по ходу)
      const g2 = inside ? r3 : (trans.length ? key(trans[0].x, trans[0].y) : r1);
      const ckey = inside ? 'внутри' : 'снаружи';
      if (!byCls.has(ckey)) byCls.set(ckey, { n: 0, G: 0, G2: 0 });
      const cc = byCls.get(ckey);
      cc.n++;
      if (g === kRef) { stat.G++; cc.G++; }
      if (g2 === kRef) { stat.G2++; cc.G2++; }
      if (r1 === kRef) stat.R1++;
      if (r3 === kRef) stat.R3++;
    }
  }
}
console.log(`боковых отверстий: ${tot} (без контура панели: ${noPoly})`);
console.log(`G  (внутри→деталь, снаружи→fwd[0]):        ${stat.G}`);
console.log(`G2 (внутри→деталь, снаружи→переход):      ${stat.G2}`);
console.log(`R1 (fwd[0]):                               ${stat.R1}`);
console.log(`R3 (деталь):                               ${stat.R3}`);
for (const [k, v] of byCls) console.log(`  ${k}: всего ${v.n}, G=${v.G} G2=${v.G2}`);
