// tools/b3d-mode-match.mjs — попарная сверка «деталь формы ↔ отверстие эталона».
//
// Сверло — ПРЯМАЯ: деталь задаёт ось (x,y,z в СК крепежа) и направление.
// Отверстие лежит на этой оси. Поэтому сопоставляем по РАССТОЯНИЮ от отверстия
// до оси детали (в СК панели), а не по совпадению точек.
//
// Запуск: node tools/b3d-mode-match.mjs [--dir <каталог>] [--limit N]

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
const LIMIT = Number(argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : 20);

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

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d')).sort();
const joint = new Map();
let matched = 0; let unmatched = 0;
const examples = [];

/** Панель-владелец узла <h> (предок node type="panel") → узел .b3d с рамкой. */
function panelOf(hNode, byUid) {
  for (let i = ancestors(hNode).length - 1; i >= 0; i--) {
    const a = ancestors(hNode)[i];
    if (a.tag === 'node' && a.attrs.type === 'panel' && a.attrs.uid !== undefined) {
      return byUid.get(String(a.attrs.uid)) || null;
    }
  }
  return null;
}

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
      const lk = R.childListKid(rec);
      if (lk) for (const ch of lk.kids) visit(ch, q, p);
    };
    if (branch) for (const ch of branch.kids) visit(ch, [0, 0, 0, 1], [0, 0, 0]);
  }

  const tree = parseTree(readCp1251(xmlPath));
  for (const n of allNodes(tree)) {
    if (n.tag !== 'h' || n.attrs.src !== 'engine') continue;
    if (n.attrs.fast === undefined) continue;
    const fast = byUid.get(String(n.attrs.fast));
    if (!fast) { unmatched++; continue; }
    const det = R.formPartsOf(cat, fast.rec);
    if (!det || !det.length) { unmatched++; continue; }
    // панель: предок узла <h>
    const panel = panelOf(n, byUid);
    if (!panel) { unmatched++; continue; }
    const inv = quatConj(panel.q);
    const hx = Number(n.attrs.x); const hy = Number(n.attrs.y); const hz = Number(n.attrs.z);
    const hdx = Number(n.attrs.dx); const hdy = Number(n.attrs.dy); const hdz = Number(n.attrs.dz);
    const d = Number(n.attrs.d) / 2;
    let best = null; let bestD = Infinity; let bestDir = null;
    for (const p of det) {
      // позиция детали в СК панели
      const wp = quatRot(fast.q, [p.x, p.y, p.z]).map((v, i) => v + fast.p[i]);
      const dp = quatRot(inv, wp.map((v, i) => v - panel.p[i]));
      // направление сверла детали в СК панели
      const fl = p.flags;
      let ax = -1; let sign = 1;
      for (let i = 0; i < 3; i++) if (Math.abs(fl[i]) > 0.5) { ax = i; sign = fl[i] > 0 ? 1 : -1; break; }
      if (ax < 0) continue;
      const axis = [ax === 0 ? 1 : 0, ax === 1 ? 1 : 0, ax === 2 ? 1 : 0];
      const dir = quatRot(inv, quatRot(fast.q, axis)).map((v) => v * sign);
      // расстояние от точки отверстия до оси детали (в плоскости панели)
      const vx = hx - dp[0]; const vy = hy - dp[1];
      let dist;
      if (Math.abs(dir[2]) > 0.9) {
        dist = Math.hypot(vx, vy);
      } else {
        const len = Math.hypot(dir[0], dir[1]) || 1;
        dist = Math.abs(vx * (dir[1] / len) - vy * (dir[0] / len));
      }
      if (dist < bestD && Math.abs(p.r - d) < 0.6) { bestD = dist; best = p; bestDir = dir; }
    }
    if (!best || bestD > 1.0) { unmatched++; continue; }
    matched++;
    const key = `mode=${best.mode} n=${best.nfields} → hole.mode=${n.attrs.mode ?? '?'}`;
    joint.set(key, (joint.get(key) || 0) + 1);
    if (examples.length < LIMIT && best.mode !== Number(n.attrs.mode ?? 0)) {
      examples.push(`${f} fast=${n.attrs.fast} деталь[mode=${best.mode} n=${best.nfields} r=${best.r} depth=${best.depth}] ↔ отверстие[mode=${n.attrs.mode} d=${n.attrs.d} depth=${n.attrs.depth} dz=${n.attrs.dz}]`);
    }
  }
}

console.log(`сопоставлено ${matched}, не сопоставлено ${unmatched}\n`);
console.log('=== режим детали → режим отверстия ===');
for (const [k, n] of [...joint.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(38)} ×${n}`);
if (examples.length) {
  console.log('\n=== примеры расхождения режимов ===');
  for (const e of examples) console.log('  ' + e);
}
