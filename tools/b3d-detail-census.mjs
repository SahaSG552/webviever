// tools/b3d-detail-census.mjs — перепись деталей формы: какие Базис сверлит,
// а какие нет, с полным набором свойств детали.
//
// Для каждой детали формы крепежа ищем в эталоне engine-отверстие, лежащее
// на оси этой детали (расстояние до прямой < 1 мм, радиус совпадает).
// Печатаем сводку по свойствам → «сверлено / не сверлено».
//
// Запуск: node tools/b3d-detail-census.mjs [--dir <каталог>] [--examples N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { quatMul, quatRot, quatConj, quatArr } = await import(mod('xform.js'));
const R = await import(mod('roles.js'));
const { readCp1251, parseTree, allNodes, ancestors } = await import(pathToFileURL(path.join(PROJECT, 'tools', 'xmltree.mjs')).href);

const argv = process.argv.slice(2);
const DIR = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1]
  : 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const EX = Number(argv.includes('--examples') ? argv[argv.indexOf('--examples') + 1] : 12);

const isNum = (k) => typeof k.v === 'number';

function rawDetails(rec) {
  const kids = (rec && rec.kids) || [];
  const scale = kids.find((k) => k.type === 0 && (k.kids || []).some((x) =>
    x.type === 0 && (x.kids || []).filter(isNum).length >= 7));
  if (!scale) return [];
  const out = [];
  for (const e of scale.kids || []) {
    const f = (e.kids || []).filter(isNum);
    if (f.length < 8) continue;
    out.push({
      x: f[0].v, y: f[1].v, z: f[2].v,
      flags: [f[3].v, f[4].v, f[5].v],
      r: f[6].v, depth: f[7].v,
      mode: f.length >= 9 ? f[8].v : 0,
      nfields: f.length,
    });
  }
  return out;
}

function rawCatalog(roots) {
  const map = new Map();
  const branch = R.drillBranch((roots[0] && roots[0].kids) || []);
  if (!branch) return map;
  for (const rec of branch.kids || []) {
    const det = rawDetails(rec);
    if (!det.length) continue;
    for (const f of rec.kids || []) {
      if (typeof f.v === 'number' && Math.abs(f.v) > 1000 && !map.has(f.v)) map.set(f.v, det);
    }
    const nm = R.formNameOf(rec);
    if (nm !== undefined) {
      if (!map.has(nm)) map.set(nm, det);
      const short = String(nm).replace(/[\r\n].*$/s, '').replace(/\s+$/, '');
      if (short && !map.has(short)) map.set(short, det);
    }
  }
  return map;
}

/** Расстояние от точки до прямой (p0, d) + параметр вдоль прямой. */
function distToLine(px, py, pz, q0, qd) {
  const vx = px - q0[0]; const vy = py - q0[1]; const vz = pz - q0[2];
  const len = Math.hypot(qd[0], qd[1], qd[2]) || 1;
  const t = (vx * qd[0] + vy * qd[1] + vz * qd[2]) / len;
  const cx = q0[0] + qd[0] * t; const cy = q0[1] + qd[1] * t; const cz = q0[2] + qd[2] * t;
  return { d: Math.hypot(px - cx, py - cy, pz - cz), t };
}

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d')).sort();
const census = new Map();   // ключ свойств → {d, n, exD, exN}
const examples = [];

for (const f of files) {
  const xmlPath = path.join(DIR, f.replace(/\.b3d$/i, '.model.xml'));
  if (!fs.existsSync(xmlPath)) continue;
  const buf = fs.readFileSync(path.join(DIR, f));
  let roots; let cat;
  try {
    const c = parseContainer(buf);
    roots = parseRecords(await inflatePayload(buf, c.payloadStart, c.payloadEnd)).roots;
    cat = rawCatalog(roots);
  } catch (e) { continue; }

  const byUid = new Map();
  const panels = [];
  {
    const branch = (roots[0].kids || [])[4];
    const visit = (rec, parentQ, parentP) => {
      const type = R.objectType(rec);
      if (!type) return;
      const q = quatMul(parentQ, quatArr(R.quatOf(rec)));
      const pp = R.posComponents(R.posKid(rec));
      const p = quatRot(parentQ, [pp.x, pp.y, pp.z]).map((v, i) => v + parentP[i]);
      const node = { rec, type, q, p, uid: R.uidOf(rec) };
      if (node.uid !== undefined && !byUid.has(String(node.uid))) byUid.set(String(node.uid), node);
      if (type === 'panel') {
        let th = 16;
        try { th = Math.abs(R.buildPanel(rec).thickness) || 16; } catch (e) { th = 16; }
        panels.push({ q, p, th, uid: node.uid });
      }
      const lk = R.childListKid(rec);
      if (lk) for (const ch of lk.kids) visit(ch, q, p);
    };
    if (branch) for (const ch of branch.kids) visit(ch, [0, 0, 0, 1], [0, 0, 0]);
  }

  // эталон: engine-отверстия в мировых координатах, сгруппированные по fast
  const tree = parseTree(readCp1251(xmlPath));
  const holesByFast = new Map();
  for (const n of allNodes(tree)) {
    if (n.tag !== 'h' || n.attrs.src !== 'engine' || n.attrs.fast === undefined) continue;
    let pnode = null;
    for (const a of ancestors(n)) if (a.tag === 'node' && a.attrs.type === 'panel') { pnode = a; break; }
    if (!pnode) continue;
    const panel = byUid.get(String(pnode.attrs.uid));
    if (!panel) continue;
    const pos = quatRot(panel.q, [Number(n.attrs.x), Number(n.attrs.y), Number(n.attrs.z)])
      .map((v, i) => v + panel.p[i]);
    const dir = quatRot(panel.q, [Number(n.attrs.dx), Number(n.attrs.dy), Number(n.attrs.dz)]);
    const th = 16;
    if (!holesByFast.has(String(n.attrs.fast))) holesByFast.set(String(n.attrs.fast), []);
    holesByFast.get(String(n.attrs.fast)).push({ pos, dir, d: Number(n.attrs.d) / 2, depth: Number(n.attrs.depth), mode: Number(n.attrs.mode ?? 0) });
  }

  // детали всех крепежей: для каждой — во всех панелях ли она сверлена
  for (const [uid, rec] of byUid) {
    if (rec.type !== 'fastener') continue;
    const det = R.formPartsOf(cat, rec.rec);
    if (!det || !det.length) continue;
    const holes = holesByFast.get(uid) || [];
    for (const p of det) {
      const fl = p.flags;
      let ax = -1; let sign = 1;
      for (let i = 0; i < 3; i++) if (Math.abs(fl[i]) > 0.5) { ax = i; sign = fl[i] > 0 ? 1 : -1; break; }
      if (ax < 0) continue;
      const axis = [ax === 0 ? 1 : 0, ax === 1 ? 1 : 0, ax === 2 ? 1 : 0];
      const p0 = quatRot(rec.q, [p.x, p.y, p.z]).map((v, i) => v + rec.p[i]);
      const pd = quatRot(rec.q, axis).map((v) => v * sign);
      let hit = null;
      for (const h of holes) {
        if (Math.abs(h.d - p.r) > 0.6) continue;
        const { d } = distToLine(h.pos[0], h.pos[1], h.pos[2], p0, pd);
        if (d < 1.0) { hit = h; break; }
      }
      // геометрия относительно панелей: зона детали и направление сверла
      for (const panel of panels) {
        const inv = quatConj(panel.q);
        const dp = quatRot(inv, p0.map((v, i) => v - panel.p[i]));
        const dd = quatRot(inv, pd);
        const th = panel.th;
        let zone;
        if (Math.abs(dp[2]) <= 0.5) zone = 'грань-низ';
        else if (Math.abs(dp[2] - th) <= 0.5) zone = 'грань-верх';
        else if (dp[2] < -0.5) zone = 'ниже';
        else if (dp[2] > th + 0.5) zone = 'выше';
        else zone = 'внутри';
        const key = `${zone} dz=${Math.abs(dd[2]) > 0.9 ? (dd[2] > 0 ? '+1' : '-1') : '0'}`;
        if (!census.has(key)) census.set(key, { d: 0, n: 0, exD: [], exN: [] });
        const s = census.get(key);
        if (hit) { s.d++; if (s.exD.length < 3) s.exD.push(`${f}:${uid}`); }
        else { s.n++; if (s.exN.length < 3) s.exN.push(`${f}:${uid}`); }
      }
    }
  }
}

console.log('=== зона детали + направление → сверлено / не сверлено ===');
for (const [k, s] of [...census.entries()].sort((a, b) => (b[1].d + b[1].n) - (a[1].d + a[1].n))) {
  const tot = s.d + s.n;
  console.log(`  ${k.padEnd(22)} сверлено ${String(s.d).padStart(6)} / не ${String(s.n).padStart(6)}  (${Math.round((s.d / tot) * 1000) / 10} %)`);
}
if (examples.length) {
  console.log('\n=== примеры несверлёных деталей ===');
  for (const e of examples) console.log('  ' + e);
}
