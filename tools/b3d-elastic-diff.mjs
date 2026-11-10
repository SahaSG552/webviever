// tools/b3d-elastic-diff.mjs — ДИФФ двух версий модели после ресайза эластичного блока.
//
// Задача: по паре «было → стало» вывести, ЧТО ИМЕННО делает ресайз эластичного блока:
//   * какие блоки изменили габарит (limits) и как;
//   * как изменились секущие плоскости (axis/pos);
//   * как изменились панели: контур (bbox), позиция, толщина;
//   * как переехала фурнитура (позиции).
//
// Запуск: node tools/b3d-elastic-diff.mjs <было.b3d> <стало.b3d> [--panels] [--fast]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { classCodeOf, objectType, uidOf, childListKid, nameKid, posKid, posComponents, limitsDims, quatOf, contourBlobOf, modelRootIndex } = await import(mod('roles.js'));
const { primExtent } = await import(mod('geom.js'));
const { quatMul, quatRot } = await import(mod('xform.js'));
const { contourArea, chainElems } = await import(pathToFileURL(path.join(PROJECT, 'src', 'contour.js')).href);

const [A, B] = process.argv.slice(2).filter((x) => !x.startsWith('--'));
const has = (k) => process.argv.includes(k);
if (!A || !B) {
  console.error('usage: node tools/b3d-elastic-diff.mjs <было.b3d> <стало.b3d>');
  process.exit(1);
}

const f3 = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
const isNum = (k) => k && typeof k.v === 'number' && (k.type === 3 || k.type === 4 || k.type === 5 || k.type === 10);

async function load(file) {
  const buf = fs.readFileSync(file);
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  const roots = parseRecords(payload).roots;
  const out = new Map();

  const nameOf = (rec) => {
    const k = nameKid(rec);
    if (k) return String(k.v).replace(/\r/g, ' ').trim();
    const s = (rec.kids || []).find((x) => x.type === 6);
    return s ? String(s.v).replace(/\r/g, ' ').trim() : '';
  };
  const planesOf = (rec) => {
    const dig = (k, d) => {
      if (k.type !== 0) return null;
      if (k.name === 'Elastic') return k;
      if (d <= 0) return null;
      for (const k2 of k.kids || []) { const h = dig(k2, d - 1); if (h) return h; }
      return null;
    };
    for (const k of rec.kids || []) {
      const el = dig(k, 3);
      if (!el) continue;
      const outp = [];
      for (const a of el.kids || []) {
        if (a.type !== 0) continue;
        const f = {};
        for (const x of a.kids || []) if (isNum(x)) f[x.name] = f3(x.v);
        outp.push({ axis: f.Elem === undefined ? 'X' : (f.Elem === 1 ? 'Y' : 'Z'), pos: f.Cuts, rec: f.Recurse });
      }
      return outp;
    }
    return [];
  };
  const bboxOf = (rec) => {
    const prims = contourBlobOf(rec); // массив примитивов
    if (!prims || !prims.length) return null;
    const e = primExtent(prims);
    if (!e) return null;
    return { w: f3(e.x1 - e.x0), h: f3(e.y1 - e.y0), x0: f3(e.x0), x1: f3(e.x1), y0: f3(e.y0), y1: f3(e.y1) };
  };

  function walk(rec, parent, pW, qW) {
    const code = classCodeOf(rec);
    const uid = uidOf(rec);
    if (uid !== undefined) {
      const pk = posKid(rec);
      const pc = pk ? posComponents(pk) : null;
      const q = quatOf(rec);
      const lp = pc ? [pc.x, pc.y, pc.z] : [0, 0, 0];
      const qq = q ? [q.x, q.y, q.z, q.w] : [0, 0, 0, 1];
      const rp = quatRot(qW, lp);
      const world = [pW[0] + rp[0], pW[1] + rp[1], pW[2] + rp[2]];
      const wq = quatMul(qW, qq);
      const entry = {
        uid: String(uid), code, type: objectType(rec), name: nameOf(rec),
        pos: pc ? [f3(pc.x), f3(pc.y), f3(pc.z)] : null,
        quat: q ? [f3(q.x), f3(q.y), f3(q.z), f3(q.w)] : null,
        parent: parent ? parent.uid : null,
        limits: null, planes: null, bbox: null, thick: null,
        world: world.map(f3), wquat: wq.map(f3),
        chain: (parent && parent.chain ? parent.chain : []).concat([`${nameOf(rec)}#${uid}[${pc ? `${f3(pc.x)};${f3(pc.y)};${f3(pc.z)}` : '-'}|${q ? `${f3(q.x)},${f3(q.y)},${f3(q.z)},${f3(q.w)}` : '-'}]`]),
      };
      if (code === 1005) {
        entry.planes = planesOf(rec);
        const lk = childListKid(rec);
        for (const ch of (lk && lk.kids) || []) {
          if (classCodeOf(ch) === 1001) { entry.limits = limitsDims(ch); break; }
        }
      }
      if (code === 4002) {
        entry.bbox = bboxOf(rec);
        const prims = contourBlobOf(rec);
        entry.wbox = worldBox(prims, world, wq);
      }
      const lk = childListKid(rec);
      const kids = (lk && lk.kids) || [];
      for (const ch of kids) walk(ch, entry, world, wq);
      // лимиты панели = её собственные limits-потомки
      for (const ch of kids) {
        if (classCodeOf(ch) === 1001 && entry.limits === null) entry.limits = limitsDims(ch);
      }
      out.set(entry.uid, entry);
    } else {
      const lk = childListKid(rec);
      for (const ch of (lk && lk.kids) || []) walk(ch, parent, pW, qW);
    }
  }
  // обход ТОЛЬКО ветки модели: в корне есть журнал CuttingInfo с копиями панелей
  // (те же uid ⇒ перезаписывали бы реальные узлы, AGENTS.md §3).
  // Ветка модели = roots[0].kids[mi], её ДЕТИ — верхний уровень модели.
  const mi = modelRootIndex(roots);
  const branch = ((roots[0] && roots[0].kids) || [])[mi];
  for (const ch of (branch && branch.kids) || []) walk(ch, null, [0, 0, 0], [0, 0, 0, 1]);
  return out;
}

/** Габарит панели в МИРОВЫХ координатах (примитивы контура → точки → поворот/сдвиг). */
function worldBox(prims, pW, qW) {
  if (!prims || !prims.length) return null;
  const pts = [];
  const push = (x, y) => {
    const r = quatRot(qW, [x, y, 0]);
    pts.push([pW[0] + r[0], pW[1] + r[1], pW[2] + r[2]]);
  };
  for (const p of prims) {
    if (p.t === 'line') { push(p.x1, p.y1); push(p.x2, p.y2); }
    else if (p.t === 'circle') { for (let i = 0; i < 16; i++) push(p.cx + p.r * Math.cos(i * Math.PI / 8), p.cy + p.r * Math.sin(i * Math.PI / 8)); }
    else if (p.t === 'arc') {
      push(p.cx, p.cy); push(p.x1, p.y1); push(p.x2, p.y2);
      for (let i = 0; i < 8; i++) {
        const a = Math.atan2(p.y1 - p.cy, p.x1 - p.cx) + (i * Math.PI) / 4;
        push(p.cx + p.r * Math.cos(a), p.cy + p.r * Math.sin(a));
      }
    }
  }
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const c of pts) for (let i = 0; i < 3; i++) { if (c[i] < mn[i]) mn[i] = c[i]; if (c[i] > mx[i]) mx[i] = c[i]; }
  return { mn: mn.map(f3), mx: mx.map(f3) };
}

const ma = await load(A), mb = await load(B);
console.log(`=== ДИФФ: ${path.basename(A)} → ${path.basename(B)} ===`);
console.log(`узлов: ${ma.size} → ${mb.size}`);

if (has('--chain')) {
  const uid = process.argv.find((a) => /^--uid=/.test(a));
  const id = uid ? uid.slice(6) : '294';
  const e = ma.get(id);
  if (e) {
    console.log(`цепочка uid=${id} «${e.name}»:`);
    for (const c of e.chain || []) console.log('   ' + c);
    console.log(`   мир: ${(e.world || []).join(';')}  wquat: ${(e.wquat || []).join(';')}`);
  } else console.log(`uid ${id} не найден`);
}

const same = [];
const changed = [];
const added = [];
const removed = [];
for (const [uid, a] of ma) {
  const b = mb.get(uid);
  if (!b) { removed.push(a); continue; }
  const diffs = [];
  if (a.pos && b.pos) {
    for (let i = 0; i < 3; i++) if (Math.abs(a.pos[i] - b.pos[i]) > 0.002) diffs.push(`pos${'XYZ'[i]}: ${a.pos[i]} → ${b.pos[i]}`);
  }
  if (a.quat && b.quat) {
    for (let i = 0; i < 4; i++) if (Math.abs(a.quat[i] - b.quat[i]) > 0.0005) diffs.push(`quat: ${a.quat.join(';')} → ${b.quat.join(';')}`);
  }
  if (a.limits && b.limits) {
    for (const k of ['w', 'h', 'd']) if (Math.abs(a.limits[k] - b.limits[k]) > 0.002) diffs.push(`габарит ${k}: ${a.limits[k]} → ${b.limits[k]}`);
  }
  if (a.bbox && b.bbox) {
    for (const k of ['w', 'h', 'x0', 'x1', 'y0', 'y1']) if (Math.abs(a.bbox[k] - b.bbox[k]) > 0.002) diffs.push(`контур ${k}: ${a.bbox[k]} → ${b.bbox[k]}`);
  }
  if (a.planes && b.planes) {
    const key = (p) => `${p.axis}@${p.pos}`;
    const sa = a.planes.map(key).sort().join(' '), sb = b.planes.map(key).sort().join(' ');
    if (sa !== sb) diffs.push(`плоскости: [${sa}] → [${sb}]`);
  }
  if (a.name !== b.name) diffs.push(`имя: «${a.name}» → «${b.name}»`);
  if (diffs.length) changed.push({ a, b, diffs }); else same.push(a);
}
for (const [uid, b] of mb) if (!ma.has(uid)) added.push(b);

const byType = (list) => {
  const m = new Map();
  for (const x of list) m.set(x.type || '?', (m.get(x.type || '?') || 0) + 1);
  return [...m.entries()].map(([k, v]) => `${k}:${v}`).join(' ');
};
console.log(`\nБЕЗ ИЗМЕНЕНИЙ: ${same.length} (${byType(same)})`);
console.log(`ИЗМЕНЕНО:      ${changed.length} (${byType(changed.map((x) => x.b))})`);
console.log(`ДОБАВЛЕНО:     ${added.length}`);
console.log(`УДАЛЕНО:       ${removed.length}`);

if (removed.length) console.log('\n--- удалённые ---');
for (const r of removed.slice(0, 20)) console.log(`  ${r.type} uid=${r.uid} «${r.name}»`);

console.log('\n--- ИЗМЕНЁННЫЕ БЛОКИ (габарит/плоскости) ---');
for (const c of changed.filter((x) => x.b.type === 'block')) {
  console.log(`  «${c.b.name}» uid=${c.b.uid}`);
  for (const d of c.diffs) console.log(`      ${d}`);
}
console.log('\n--- ИЗМЕНЁННЫЕ ПАНЕЛИ ---');
for (const c of changed.filter((x) => x.b.type === 'panel')) {
  console.log(`  «${c.b.name}» uid=${c.b.uid}`);
  for (const d of c.diffs) console.log(`      ${d}`);
  if (has('--world')) {
    const wa = c.a.wbox, wb = c.b.wbox;
    if (wa && wb) {
      console.log(`      МИР X: ${wa.mn[0]}..${wa.mx[0]}  →  ${wb.mn[0]}..${wb.mx[0]}`);
      console.log(`      МИР Y: ${wa.mn[1]}..${wa.mx[1]}  →  ${wb.mn[1]}..${wb.mx[1]}`);
      console.log(`      поза: ${(c.a.pos || []).join(';')}  →  ${(c.b.pos || []).join(';')}`);
    }
  }
}
if (has('--fast')) {
  console.log('\n--- ИЗМЕНЁННАЯ ФУРНИТУРА ---');
  for (const c of changed.filter((x) => x.b.type === 'fastener')) {
    console.log(`  «${c.b.name}» uid=${c.b.uid}`);
    for (const d of c.diffs) console.log(`      ${d}`);
  }
}
