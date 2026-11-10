// tools/b3d-holes-rule.mjs — вывод ПРАВИЛА движка сверления со стороны эталона.
//
// Идея: в эталонном XML каждое отверстие имеет атрибут fast="<UID крепежа>".
// Значит, можно пойти от эталонного отверстия к крепежу, а от крепежа —
// к детали его формы (Scale → Name[{Rx,Ry,Rz,MaxZ,MinX,MinY,Drawing,Owner}]).
// Для каждой пары «отверстие ↔ деталь» печатаем геометрию: положение детали
// в системе панели, ориентацию оси, поля детали и параметры отверстия.
//
// Дополнительно считаем, где луч сверления пересекает контур панели:
// глубина отверстия = min(Owner, расстояние до дальней границы).
//
// Запуск: node tools/b3d-holes-rule.mjs <file.b3d> [--limit N] [--dz 0] [--dump-form]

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
const {
  objectType, posKid, posComponents, quatOf, uidOf, childListKid,
  weightOf, buildPanel,
} = R;

const argv = process.argv.slice(2);
const file = argv[0];
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const LIMIT = Number((argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : 40));
const DZ = argv.includes('--dz') ? Number(argv[argv.indexOf('--dz') + 1]) : null;
const FAST = argv.includes('--fast') ? String(argv[argv.indexOf('--fast') + 1]) : null;
const PANEL = argv.includes('--panel') ? String(argv[argv.indexOf('--panel') + 1]) : null;
const DUMP_FORM = argv.includes('--dump-form');
const FASTREC = argv.includes('--fastrec') ? String(argv[argv.indexOf('--fastrec') + 1]) : null;
const DIFF_ONLY = argv.includes('--diff');
const CAND_ONLY = argv.includes('--cand');
const MATCH_ONLY = argv.includes('--match');
const CONTOUR = argv.includes('--contour') ? String(argv[argv.indexOf('--contour') + 1]) : null;

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const roots = tree.roots;
const rootKids = roots[0].kids;

/** Дерево модели с мировыми рамками. */
function walkModel() {
  const out = [];
  const branch = rootKids[4];
  const visit = (rec, parentQ, parentP) => {
    const type = objectType(rec);
    if (!type) return;
    const q = [quatOf(rec).x, quatOf(rec).y, quatOf(rec).z, quatOf(rec).w];
    const p = posComponents(posKid(rec));
    const wq = quatMul(parentQ, q);
    const wp = quatRot(parentQ, [p.x, p.y, p.z]).map((v, i) => v + parentP[i]);
    const node = { rec, type, q: wq, p: wp, uid: uidOf(rec), kids: [] };
    out.push(node);
    const lk = childListKid(rec);
    if (lk) for (const ch of lk.kids) visit(ch, wq, wp);
  };
  if (branch) for (const ch of branch.kids) visit(ch, [0, 0, 0, 1], [0, 0, 0]);
  return out;
}
const nodes = walkModel();
const byUid = new Map();
for (const n of nodes) if (n.uid !== undefined && !byUid.has(String(n.uid))) byUid.set(String(n.uid), n);

/** Полигон контура панели в локальных координатах. */
const polyCache = new Map();
function panelPoly(panel) {
  if (polyCache.has(panel)) return polyCache.get(panel);
  let poly = null;
  try {
    const built = buildPanel(panel.rec);
    if (built && built.contour) {
      const el = contourFromPrims(built.contour);
      poly = contourPolygon({ chains: chainElems(el.elems) }, contourArea);
    }
  } catch (e) { poly = null; }
  polyCache.set(panel, poly);
  return poly;
}

/** Пересечение луча (o, d) со сторонами полигона: ближайшее t > 0. */
function rayHit(poly, ox, oy, dx, dy) {
  if (!poly) return null;
  let best = null;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]; const b = poly[i];
    const ex = b.x - a.x; const ey = b.y - a.y;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a.x - ox) * ey - (a.y - oy) * ex) / den;
    const u = ((a.x - ox) * dy - (a.y - oy) * dx) / den;
    if (t > 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) {
      if (!best || t < best.t) best = { t, x: ox + dx * t, y: oy + dy * t };
    }
  }
  return best;
}

if (FASTREC !== null) {
  const node = byUid.get(FASTREC);
  if (!node) { console.log('крепёж не найден'); process.exit(0); }
  console.log(`uid=${FASTREC} type=${node.type}`);
  const dump = (n, ind, depth) => {
    if (depth > 3) return;
    const kids = n.kids || [];
    const nv = kids.filter((f) => typeof f.v === 'number');
    const head = kids.filter((f) => typeof f.v !== 'number');
    console.log(`${ind}${n.name || '(без имени)'} t=${n.type} v=${n.v !== undefined ? n.v : ''}` +
      (nv.length ? ` [числа: ${nv.map((f) => `${f.name}=${f.v}`).join(' ')}]` : ''));
    for (const h of head) dump(h, ind + '  ', depth + 1);
  };
  dump(node.rec, '', 0);
  process.exit(0);
}

if (DUMP_FORM) {
  const branch = rootKids.find((k) => k.name === 'DrillMode') || rootKids[3];
  let rec = (branch ? branch.kids : [])[0];
  if (FAST !== null) {
    const fastNode = byUid.get(FAST);
    const w = fastNode ? weightOf(fastNode.rec) : undefined;
    rec = (branch ? branch.kids : []).find((r) => weightOf(r) === w);
    console.log(`fast=${FAST} weight=${w}`);
  }
  const dump = (node, ind, depth) => {
    if (depth > 4) return;
    const kids = node.kids || [];
    const nv = kids.filter((f) => typeof f.v === 'number');
    const head = kids.filter((f) => typeof f.v !== 'number');
    console.log(`${ind}${node.name || '(без имени)'} t=${node.type} v=${node.v !== undefined ? node.v : ''}` +
      (nv.length ? ` [числа: ${nv.map((f) => `${f.name}=${f.v}`).join(' ')}]` : ''));
    for (const h of head) dump(h, ind + '  ', depth + 1);
  };
  dump(rec, '', 0);
  process.exit(0);
}

/** Каталог форм: общий из ролей (хеш-ссылка + имя). */
const catalog = new Map();
{
  const { fastenerCatalog, formPartsOf } = await import(mod('roles.js'));
  const shared = fastenerCatalog(roots);
  for (const [k, parts] of shared) {
    catalog.set(k, parts.map((p) => ({
      x: p.x, y: p.y, z: p.z, side: p.side, minx: p.minx, miny: p.miny, r: p.r, depth: p.depth,
    })));
  }
  globalThis.__formPartsOf = (rec) => formPartsOf(shared, rec);
}

// --- эталон ---
const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(path.join(DIR, path.basename(file, '.b3d') + '.model.xml')));
const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)].map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
const refPanels = [];
const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
let pm;
while ((pm = panelRe.exec(xml))) {
  let par = null;
  for (const n of nodeTags) if (n.at < pm.index && !n.self) par = n.a;
  const holes = [...pm[2].matchAll(/<h\b([^>]*)\/>/g)].map((h) => attrsOf(h[1]));
  if (holes.length) refPanels.push({ uid: par && par.uid, holes, attrs: attrsOf(pm[1]) });
}

let shown = 0;
let total = 0; let matched = 0; let noFast = 0; let noPart = 0;
const agg = new Map();
const agg2 = new Map();
const agg3 = new Map();

if (CONTOUR !== null) {
  for (const n of nodes) {
    if (n.type !== 'panel' || String(n.uid) !== CONTOUR) continue;
    const built = buildPanel(n.rec);
    const el = contourFromPrims(built.contour);
    console.log(`panel ${n.uid}, контур (локальные координаты), th=${built.thickness}`);
    for (const e of el.elems) {
      if (e.t === 'line') console.log(`  line (${e.p1.x},${e.p1.y}) → (${e.p2.x},${e.p2.y})`);
      else if (e.t === 'arc') console.log(`  arc c=(${e.c.x},${e.c.y}) r=${e.r} (${e.p1.x},${e.p1.y}) → (${e.p2.x},${e.p2.y}) dir=${e.dir}`);
      else console.log(`  circle c=(${e.c.x},${e.c.y}) r=${e.r}`);
    }
  }
  process.exit(0);
}
for (const rp of refPanels) {
  const panel = byUid.get(String(rp.uid));
  if (!panel) continue;
  const th = Number(rp.attrs.thickness) || 16;
  const inv = quatConj(panel.q);
  const poly = panelPoly(panel);
  for (const h of rp.holes) {
    total++;
    const dzRef = Number(h.dz);
    if (DZ !== null && dzRef !== DZ) continue;
    if (FAST !== null && String(h.fast) !== FAST) continue;
    if (PANEL !== null && String(rp.uid) !== PANEL) continue;
    const fast = byUid.get(String(h.fast));
    if (!fast) { noFast++; continue; }
    const parts = globalThis.__formPartsOf(fast.rec) || [];
    if (!parts.length) { noPart++; continue; }
    const world = quatRot(panel.q, [Number(h.x), Number(h.y), Number(h.z)]).map((v, i) => v + panel.p[i]);
    let best = null;
    for (const part of parts) {
      const wp = quatRot(fast.q, [part.x, part.y, part.z]).map((v, i) => v + fast.p[i]);
      const d = Math.hypot(wp[0] - world[0], wp[1] - world[1], wp[2] - world[2]);
      if (!best || d < best.d) best = { part, wp, d };
    }
    if (!best) { noPart++; continue; }
    matched++;
    const rel = quatRot(inv, best.wp.map((v, i) => v - panel.p[i]));
    const axis = quatRot(inv, quatRot(fast.q, [1, 0, 0]));
    const hDir = [Number(h.dx), Number(h.dy), Number(h.dz)];
    const along = Math.abs(h.dz) < 0.5;
    const DIFF = Math.abs(Number(h.depth) - Math.abs(best.part.depth)) > 1e-6;
    if (DIFF_ONLY && !DIFF) continue;
    // Сопоставление: какая деталь формы даёт именно эту глубину и этот диаметр.
    let match = null;
    const cands = [];
    for (const part of parts) {
      const wp = quatRot(fast.q, [part.x, part.y, part.z]).map((v, i) => v + fast.p[i]);
      const rl = quatRot(inv, wp.map((v, i) => v - panel.p[i]));
      const c = {
        maxZ: part.side, minX: part.minx, minY: part.miny, owner: part.depth, r: part.r,
        relZ: rl[2], relX: rl[0], relY: rl[1],
        okR: Math.abs(part.r * 2 - Number(h.d)) < 0.01,
        okD: Math.abs(Math.abs(part.depth) - Number(h.depth)) < 0.01,
      };
      cands.push(c);
    }
    // подбор детали: сначала по диаметру, затем по глубине
    {
      const byR = cands.filter((c) => c.okR);
      const pool = byR.length ? byR : cands;
      match = pool.find((c) => c.okD) || pool[0] || null;
    }
    if (CAND_ONLY) {
      console.log(`panel=${rp.uid} fast=${h.fast} hz=${h.z} dz=${h.dz} d=${h.d} depth=${h.depth} mode=${h.mode} th=${th} :: ` +
        cands.map((c) => `[maxZ=${c.maxZ} own=${c.owner} r=${c.r} relZ=${c.relZ.toFixed(1)} okR=${c.okR} okD=${c.okD}]`).join(' '));
      continue;
    }
    const fz = quatRot(inv, quatRot(fast.q, [0, 0, 1]));
    const fy = quatRot(inv, quatRot(fast.q, [0, 1, 0]));
    const side = Math.abs(h.dz) < 0.5 ? 'side' : (Number(h.dz) > 0 ? 'up' : 'down');
    const zRel = Number(h.z) === 0 ? 'z0' : (Math.abs(Number(h.z) - th) < 0.01 ? 'zth' : 'zmid');
    const key2 = `${side}/${zRel} → деталь maxZ=${match ? match.maxZ : '?'} owner=${match ? match.owner : '?'} ` +
      `sgn(fZ·dz)=${(fz[0] * hDir[0] + fz[1] * hDir[1] + fz[2] * hDir[2]).toFixed(2)}` +
      ` n=${cands.length}${match ? '' : ' [НЕТ СОВПАДЕНИЯ]'}`;
    agg2.set(key2, (agg2.get(key2) || 0) + 1);
    if (MATCH_ONLY && match) {
      const sg = (v) => (Math.abs(v) < 0.5 ? 0 : v > 0 ? 1 : -1);
      // направление сверления В СИСТЕМЕ КРЕПЕЖА
      const dWorld = quatRot(panel.q, hDir);
      const dFast = quatRot(quatConj(fast.q), dWorld);
      // направление «деталь → отверстие» (тоже в системе крепежа)
      const vec = [Number(h.x) - match.relX, Number(h.y) - match.relY, Number(h.z) - match.relZ];
      const len = Math.hypot(vec[0], vec[1], vec[2]);
      const vFast = len > 1e-6 ? quatRot(quatConj(fast.q), vec.map((v) => v / len)) : [0, 0, 0];
      const key3 = `флаги[maxZ=${sg(match.maxZ)} minX=${sg(match.minX)} minY=${sg(match.minY)}] ` +
        `D_fast=(${sg(dFast[0])},${sg(dFast[1])},${sg(dFast[2])}) ` +
        `деталь→отв=(${sg(vFast[0])},${sg(vFast[1])},${sg(vFast[2])}) len=${len.toFixed(1)} ` +
        `side=${side} det.z=${match.relZ.toFixed(1)} th=${th}`;
      agg3.set(key3, (agg3.get(key3) || 0) + 1);
    }
    // расстояния до контура вдоль луча отверстия
    let tFwd = null; let tBack = null;
    if (along && poly) {
      const f = rayHit(poly, Number(h.x), Number(h.y), hDir[0], hDir[1]);
      const b = rayHit(poly, Number(h.x), Number(h.y), -hDir[0], -hDir[1]);
      tFwd = f ? f.t : null;
      tBack = b ? b.t : null;
    }
    const key = [
      `relZ=${rel[2].toFixed(1)}/th${th}`,
      `hz=${Number(h.z)}`,
      `hdz=${h.dz}`,
      `hdepth=${Number(h.depth)}`,
      `owner=${best.part.depth}`,
      `r=${best.part.r}`,
      `mode=${h.mode}`,
      `sgn=${(axis[0] * hDir[0] + axis[1] * hDir[1] + axis[2] * hDir[2]).toFixed(2)}`,
      `dToEdge=${tFwd === null ? '-' : tFwd.toFixed(2)}`,
    ].join(' ');
    agg.set(key, (agg.get(key) || 0) + 1);
    if (shown < LIMIT) {
      shown++;
      const m = match || { maxZ: '?', minx: '?', miny: '?', owner: '?', r: '?', relZ: '?', relX: '?', relY: '?' };
      console.log(
        `panel=${rp.uid} fast=${h.fast} | деталь rel=(${m.relX},${m.relY},${m.relZ})` +
        ` maxZ=${m.maxZ} minX=${m.minX} minY=${m.minY} owner=${m.owner} r=${m.r}` +
        ` | крепёж world=(${fast.p.map((v) => v.toFixed(1)).join(',')})` +
        ` осьX_пан=(${axis.map((v) => v.toFixed(3)).join(',')})` +
        ` | дырка (${h.x},${h.y},${h.z}) d=${h.d} depth=${h.depth} mode=${h.mode} dir=(${h.dx},${h.dy},${h.dz}) th=${th}` +
        (along ? ` | до края вперёд ${tFwd === null ? '-' : tFwd.toFixed(2)}` : ''),
      );
    }
  }
}
console.log(`\nвсего отверстий эталона ${total}; с найденным крепежом ${total - noFast - noPart}; разобрано ${matched}; нет fast ${noFast}; нет формы ${noPart}`);
console.log('паттерны:');
for (const [k, n] of [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`  ×${n}  ${k}`);
console.log('\nФЛАГИ vs НАПРАВЛЕНИЕ:');
for (const [k, n] of [...agg3.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`  ×${n}  ${k}`);
console.log('\nкорреляция «сторона отверстия → деталь формы»:');
for (const [k, n] of [...agg2.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`  ×${n}  ${k}`);


