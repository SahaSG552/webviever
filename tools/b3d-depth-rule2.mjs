// tools/b3d-depth-rule2.mjs — точный измеритель ГЛУБИНЫ отверстий.
//
// Для каждого эталонного отверстия:
//   • находим деталь формы, давшую это отверстие: по диаметру (r = d/2),
//     направлению сверления (совпадение с (dx,dy,dz) в панельных СК)
//     и глубине (ближайшая);
//   • вычисляем точку входа (по правилам движка) и сравниваем эталонную
//     глубину с кандидатами:
//     A) Owner
//     B) Owner − расстояние(деталь → вход)
//     C) Owner − расстояние(деталь → вход), обрезанное по дальней грани
//
// Запуск: node --max-old-space-size=6144 tools/b3d-depth-rule2.mjs [--dir <каталог>]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { quatMul, quatRot, quatConj, contourPolygon, linePolygon, pointInPolygon } = await import(mod('xform.js'));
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

/** Точка входа бокового отверстия (правило «снаружи→внутрь»). */
function entryTrans(poly, rel, dir) {
  const hits = linePolygon(poly, rel[0], rel[1], dir[0], dir[1]);
  if (!hits.length) return null;
  const EPS = 0.05;
  const isEntry = (h) =>
    !pointInPolygon(poly, h.x - EPS * dir[0], h.y - EPS * dir[1]) &&
    pointInPolygon(poly, h.x + EPS * dir[0], h.y + EPS * dir[1]);
  for (const h of hits) if (isEntry(h)) return h;
  for (let i = hits.length - 1; i >= 0; i--) if (isEntry(hits[i])) return hits[i];
  return null;
}

const stat = { A: 0, B: 0, C: 0, none: 0 };
const byKind = new Map();
let tot = 0;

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
      if (holes.length) refPanels.push({ uid: par && par.uid, holes, attrs: attrsOf(pm[1]) });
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
    if (!poly) continue;
    const th = Number(rp.attrs.thickness) || 16;
    for (const h of rp.holes) {
      tot++;
      const fast = byUid.get(String(h.fast));
      if (!fast) continue;
      const parts = R.formPartsOf(catalog, fast.rec);
      if (!parts || !parts.length) continue;
      const hDir = [Number(h.dx) || 0, Number(h.dy) || 0, Number(h.dz) || 0];
      const dRef = Math.abs(Number(h.depth));
      const rRef = Number(h.d) / 2;
      // кандидаты-детали: тот же радиус, то же направление
      const cands = [];
      for (const part of parts) {
        if (Math.abs(part.r - rRef) > 0.01) continue;
        const wp = quatRot(fast.q, [part.x, part.y, part.z]).map((v, i) => v + fast.p[i]);
        const rel = quatRot(inv, wp.map((v, i) => v - panel.p[i]));
        const ax = part.flags.findIndex((v) => Math.abs(v) > 0.5);
        if (ax < 0) continue;
        const s = part.flags[ax] > 0 ? 1 : -1;
        const a = quatRot(inv, quatRot(fast.q, [ax === 0 ? 1 : 0, ax === 1 ? 1 : 0, ax === 2 ? 1 : 0]));
        const dir = [a[0] * s, a[1] * s, a[2] * s];
        if (Math.abs(dir[0] - hDir[0]) > 0.01 || Math.abs(dir[1] - hDir[1]) > 0.01) continue;
        if (Math.abs(dir[2] - hDir[2]) > 0.01) continue;
        cands.push({ part, rel, dir });
      }
      if (!cands.length) continue;
      // берём деталь с глубиной, ближайшей к эталонной
      cands.sort((p, q) => Math.abs(Math.abs(p.part.depth) - dRef) - Math.abs(Math.abs(q.part.depth) - dRef));
      const best = cands[0];
      const owner = Math.abs(best.part.depth);
      const vertical = Math.abs(hDir[2]) > 0.5;
      let A; let B; let C;
      if (vertical) {
        // перпендикулярно: вход через грань; глубина отсчитывается от детали
        const z0 = hDir[2] > 0 ? 0 : th;
        const dz = Math.abs(best.rel[2] - z0);
        A = owner; B = owner - dz; C = owner - dz;
      } else {
        const entry = entryTrans(poly, best.rel, best.dir);
        if (!entry) continue;
        const dist = Math.hypot(entry.x - best.rel[0], entry.y - best.rel[1]);
        A = owner;
        B = owner - dist;
        const hits = linePolygon(poly, entry.x, entry.y, best.dir[0], best.dir[1]).filter((x) => x.t > 0.01);
        const far = hits.length ? hits[hits.length - 1].t : Infinity;
        C = Math.min(B, far);
      }
      const EPS = 0.02;
      const okA = Math.abs(A - dRef) < EPS;
      const okB = Math.abs(B - dRef) < EPS;
      const okC = Math.abs(C - dRef) < EPS;
      if (okA) stat.A++;
      if (okB) stat.B++;
      if (okC) stat.C++;
      if (!(okA || okB || okC)) stat.none++;
      const kind = vertical ? 'перпендикулярно' : 'боковое';
      if (!byKind.has(kind)) byKind.set(kind, { n: 0, A: 0, B: 0, C: 0, none: 0 });
      const kk = byKind.get(kind);
      kk.n++;
      if (okA) kk.A++;
      if (okB) kk.B++;
      if (okC) kk.C++;
      if (!(okA || okB || okC)) kk.none++;
    }
  }
}
console.log(`отверстий в эталоне: ${tot}`);
console.log(`A) depth=Owner:                  ${stat.A}`);
console.log(`B) depth=Owner−до входа:         ${stat.B}`);
console.log(`C) depth=min(Owner−вход, край):  ${stat.C}`);
console.log(`не подошло ни одно:              ${stat.none}`);
for (const [k, v] of byKind) {
  console.log(`  ${k}: всего ${v.n}, A=${v.A} B=${v.B} C=${v.C} none=${v.none}`);
}
