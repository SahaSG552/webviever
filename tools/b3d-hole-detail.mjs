// tools/b3d-hole-detail.mjs — сверка «деталь формы ↔ отверстие эталона»
// с разбором ПОЛОЖЕНИЯ детали относительно панели.
//
// Для каждого engine-отверстия эталона ищем деталь формы крепежа, из которой
// оно получено, и печатаем:
//   деталь: позиция в СК панели, флаги, Owner;
//   отверстие: позиция в СК панели, направление, глубина;
//   толщина панели.
//
// Запуск: node tools/b3d-hole-detail.mjs [--dir <каталог>] [--only-miss]
//         [--file <имя.b3d>]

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
const ONLY = argv.includes('--file') ? argv[argv.indexOf('--file') + 1] : null;
const LIMIT = Number(argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : 25);

const r2 = (v) => Math.round(v * 100) / 100;

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !ONLY || f === ONLY).sort();
const rel = new Map();      // «положение детали относительно панели» → счётчик
const rel2 = new Map();     // нормированная зона + направление + грань входа
const dbg = { panels: 0, holes: 0, noPanel: 0, noFastAttr: 0, noFast: 0, noParts: 0, noBest: 0, far: 0, ok: 0 };
let shown = 0;

for (const f of files) {
  const xmlPath = path.join(DIR, f.replace(/\.b3d$/i, '.model.xml'));
  if (!fs.existsSync(xmlPath)) continue;
  const buf = fs.readFileSync(path.join(DIR, f));
  let roots;
  try {
    const c = parseContainer(buf);
    roots = parseRecords(await inflatePayload(buf, c.payloadStart, c.payloadEnd)).roots;
  } catch (e) { continue; }

  // узлы с мировыми рамками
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
  const cat = R.fastenerCatalog(roots);

  // эталон: панели и их engine-отверстия
  const tree = parseTree(readCp1251(xmlPath));
  const panels = [];
  for (const n of allNodes(tree)) {
    if (n.tag !== 'node' || n.attrs.type !== 'panel') continue;
    const holes = [];
    (function collect(x) {
      for (const k of x.kids) { if (k.tag === 'h' && k.attrs.src === 'engine') holes.push(k.attrs); collect(k); }
    })(n);
    let th = 16;
    for (const k of n.kids) if (k.tag === 'panel' && k.attrs.thickness !== undefined) th = Number(k.attrs.thickness);
    panels.push({ node: n, uid: n.attrs.uid, holes, th });
  }

  for (const p of panels) {
    const panel = byUid.get(String(p.uid));
    if (!panel) { dbg.noPanel++; continue; }
    const inv = quatConj(panel.q);
    for (const h of p.holes) {
      if (h.fast === undefined) { dbg.noFastAttr++; continue; }
      const fast = byUid.get(String(h.fast));
      if (!fast) { dbg.noFast++; continue; }
      const parts = R.formPartsOf(cat, fast.rec);
      if (!parts || !parts.length) { dbg.noParts++; continue; }
      // позиция отверстия: панель(локальные) → мир → СК крепежа
      const world = quatRot(panel.q, [Number(h.x), Number(h.y), Number(h.z)]).map((v, i) => v + panel.p[i]);
      const relPos = quatRot(quatConj(fast.q), world);
      const d = Number(h.d) / 2;
      let best = null; let bestD = Infinity;
      for (const q of parts) {
        const dd = Math.hypot(q.x - relPos[0], q.y - relPos[1], q.z - relPos[2]);
        if (dd < bestD && Math.abs(q.r - d) < 0.6) { bestD = dd; best = q; }
      }
      if (!best) { dbg.noBest++; continue; }
      dbg.ok++;
      // позиция детали в СК панели
      const wp = quatRot(fast.q, [best.x, best.y, best.z]).map((v, i) => v + fast.p[i]);
      const dp = quatRot(inv, wp.map((v, i) => v - panel.p[i]));
      const dz = Number(h.dz);
      // положение детали: на какой грани / вне панели
      let place;
      if (Math.abs(dp[2]) <= 0.5) place = 'низ';
      else if (Math.abs(dp[2] - p.th) <= 0.5) place = 'верх';
      else if (dp[2] < -0.5) place = 'ниже панели';
      else if (dp[2] > p.th + 0.5) place = 'выше панели';
      else place = 'внутри';
      const key = `${place} → dz=${dz}`;
      rel.set(key, (rel.get(key) || 0) + 1);
      // положение детали нормируем по толщине: где она относительно панели
      const zrel = dp[2] / p.th;
      const zone = zrel < -0.05 ? 'снаружи-низ' : zrel > 1.05 ? 'снаружи-верх'
        : zrel < 0.05 ? 'грань-низ' : zrel > 0.95 ? 'грань-верх' : 'внутри';
      const key2 = `${zone} dz=${dz} вход=${Number(h.z) === 0 ? 'низ' : Number(h.z) === p.th ? 'верх' : h.z}`;
      rel2.set(key2, (rel2.get(key2) || 0) + 1);
      if (shown < LIMIT) {
        shown++;
        console.log(`${f} панель ${p.uid} (th=${p.th})\n` +
          `   деталь: pos=(${r2(dp[0])},${r2(dp[1])},${r2(dp[2])}) flags=[${best.flags.map((v) => r2(v)).join(',')}] r=${best.r} owner=${best.depth}\n` +
          `   отверстие: pos=(${h.x},${h.y},${h.z}) d=${h.d} dz=${h.dz} depth=${h.depth} mode=${h.mode}`);
      }
    }
  }
}

console.log(dbg);
console.log('\n=== положение детали → направление отверстия ===');
for (const [k, n] of [...rel.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(28)} ×${n}`);
console.log('\n=== нормированная зона детали / направление / грань входа ===');
for (const [k, n] of [...rel2.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(38)} ×${n}`);
