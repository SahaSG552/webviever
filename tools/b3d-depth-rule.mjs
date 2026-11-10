// tools/b3d-depth-rule.mjs — ПРАВИЛО ГЛУБИНЫ боковых отверстий (dz=0).
//
// Для каждого эталонного бокового отверстия находим деталь его формы и
// сравниваем эталонную глубину с кандидатами:
//   A) depth = Owner
//   B) depth = Owner − (расстояние от детали до точки входа)
//   C) depth = min(Owner, расстояние от точки входа до дальней грани)
//   D) depth = min(Owner − dist, до дальней грани)
// Считаем совпадения по всему корпусу.
//
// Запуск: node tools/b3d-depth-rule.mjs [--dir <каталог>]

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

/** Точка внутри полигона (алгоритм «луч вправо»). */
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

/** Пересечения луча с полигоном (все, не только ближайшее). */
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
    if (u >= -1e-6 && u <= 1 + 1e-6) out.push(t);
  }
  return out.sort((p, q) => p - q);
}

const cand = { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };
let sideTot = 0; let sideMatched = 0;
const misses = [];
const perFileSide = [];
const cls = new Map();   // класс (внутри/снаружи) → {n, A, B, E}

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

  let fileSide = 0; let fileOk = 0;
  for (const rp of refPanels) {
    const panel = byUid.get(String(rp.uid));
    if (!panel) continue;
    const inv = quatConj(panel.q);
    const poly = polyOf(panel);
    for (const h of rp.holes) {
      const hDir = [Number(h.dx) || 0, Number(h.dy) || 0, Number(h.dz) || 0];
      if (Math.abs(hDir[2]) > 0.5) continue;               // только боковые (dz=0)
      sideTot++; fileSide++;
      const fast = byUid.get(String(h.fast));
      if (!fast) continue;
      const parts = R.formPartsOf(catalog, fast.rec);
      if (!parts || !parts.length) continue;
      // деталь: по радиусу и по направлению сверления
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
        const score = (okR ? 0 : 100) + (Math.abs(dDot) > 0.99 ? 0 : 50) + Math.abs(rel[0] - Number(h.x));
        if (!best || score < best.score) best = { part, rel, dir, score, okR };
      }
      if (!best) continue;
      const owner = Math.abs(best.part.depth);
      const dRef = Math.abs(Number(h.depth));
      // все пересечения луча (деталь → сверло) с контуром
      const tsAll = rayAll(poly, best.rel[0], best.rel[1], best.dir[0], best.dir[1]);
      const fwd = tsAll.filter((t) => t >= -0.5);
      if (!fwd.length) continue;
      const tEntry = fwd[0];
      const distToEntry = Math.abs(tEntry);
      const far = fwd.length > 1 ? fwd[fwd.length - 1] - tEntry : Infinity;
      // «деталь снаружи панели» — сверло входит в материал спереди
      const inside = poly && pointIn(poly, best.rel[0], best.rel[1]);
      sideMatched++;
      const EPS = 0.01;
      const okA = Math.abs(owner - dRef) < EPS;
      const okB = Math.abs((owner - distToEntry) - dRef) < EPS;
      const okC = Math.abs(Math.min(owner, far) - dRef) < EPS;
      const okD = Math.abs(Math.min(owner - distToEntry, far) - dRef) < EPS;
      // E) глубина отсчитывается ОТ ТОЧКИ ВХОДА, т.е. вход = пересечение,
      //    а сверло идёт вглубь от детали: depth = Owner (то же, что A), но
      //    вход ищется со стороны, где материал (обратный луч);
      // F) depth = min(Owner, |fwd[last]|) — до дальней грани от детали.
      const back = tsAll.filter((t) => t <= 0.5);
      const tBack = back.length ? back[back.length - 1] : null;
      const okE = tBack !== null && Math.abs(Math.min(owner, Math.abs(tBack))) - dRef < EPS;
      const okF = Math.abs(Math.min(owner, fwd[fwd.length - 1]) - dRef) < EPS;
      if (okA) cand.A++;
      if (okB) cand.B++;
      if (okC) cand.C++;
      if (okD) cand.D++;
      if (okE) cand.E++;
      if (okF) cand.F++;
      const ckey = inside ? 'деталь ВНУТРИ панели' : 'деталь СНАРУЖИ панели';
      if (!cls.has(ckey)) cls.set(ckey, { n: 0, A: 0, B: 0, C: 0, F: 0 });
      const cc = cls.get(ckey);
      cc.n++;
      if (okA) cc.A++;
      if (okB) cc.B++;
      if (okC) cc.C++;
      if (okF) cc.F++;
      if (!(okA || okB || okC || okD)) {
        if (misses.length < 30) {
          misses.push(`${f} panel=${rp.uid} owner=${owner} depthRef=${dRef} distToEntry=${distToEntry.toFixed(2)} far=${far === Infinity ? '∞' : far.toFixed(2)} inside=${inside ? 1 : 0} dir=(${best.dir.map((v) => v.toFixed(2)).join(',')}) rel=(${best.rel.map((v) => v.toFixed(1)).join(',')})`);
        }
      }
    }
  }
  perFileSide.push(`${f}: боковых ${fileSide}`);
}
console.log(`боковых отверстий в эталоне: ${sideTot}; разобрано деталью: ${sideMatched}`);
console.log(`A) depth=Owner:                 ${cand.A}`);
console.log(`B) depth=Owner−до входа:        ${cand.B}`);
console.log(`C) depth=min(Owner, до грани):  ${cand.C}`);
console.log(`D) depth=min(Owner−вход, грань): ${cand.D}`);
console.log(`E) depth=min(Owner, назад):     ${cand.E}`);
console.log(`F) depth=min(Owner, fwd[last]): ${cand.F}`);
console.log('\nпо классам (деталь внутри/снаружи панели):');
for (const [k, v] of cls) console.log(`  ${k}: всего ${v.n}, A=${v.A} B=${v.B} C=${v.C} F=${v.F}`);
console.log('\nне подошло ни одна формула (примеры):');
for (const m of misses) console.log('  ' + m);
