// tools/b3d-extrusion-cmp.mjs — сверка записей-экструзий (.b3d) с эталоном.
//
// Экструзия = профиль (TExtrusionBody, код класса 2004): сечение + протяжка.
// Печатает по каждой паре (запись .b3d ↔ узел эталонного model.xml):
// контур, длину (Operations ↔ body/@thick), позицию, кватернион, Trajectory.
//
// Запуск:
//   node tools/b3d-extrusion-cmp.mjs --only lercom1053 [--limit 3] [--full]
//   node tools/b3d-extrusion-cmp.mjs --summary [--maxmb 200]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob, primExtent } = await import(mod('geom.js'));
const { objectType, childListKid, modelRootIndex, classCodeOf } = await import(mod('roles.js'));
const { toViewerModel } = await import(mod('adapter.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const ONLY = (arg('--only', '') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const LIMIT = Number(arg('--limit', '4'));
const MAXMB = Number(arg('--maxmb', '200'));
const FULL = argv.includes('--full');
const SUMMARY = argv.includes('--summary');
const MODEL = argv.includes('--model');
let mTotal = 0; let mThick = 0; let mContour = 0; let mMat = 0; let mNoBody = 0;

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY.length ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

/** Узлы модели в порядке обхода адаптера. */
function modelNodes(roots) {
  const kids = (roots && roots[0] && roots[0].kids) || [];
  const mi = modelRootIndex(roots, {});
  const branch = mi >= 0 ? kids[mi] : null;
  const out = [];
  const visit = (rec) => {
    const t = objectType(rec);
    if (t) out.push({ rec, type: t });
    const lk = childListKid(rec);
    if (lk) for (const ch of lk.kids) visit(ch);
  };
  if (branch) for (const ch of branch.kids || []) visit(ch);
  return out;
}

/** Запись экструзии: поля, контур, позиция, траектория. */
function readExtr(rec) {
  const kids = rec.kids || [];
  const num = (name) => {
    const k = kids.find((x) => x.name === name);
    return k && typeof k.v === 'number' ? k.v : undefined;
  };
  const str = (name) => {
    const k = kids.find((x) => x.name === name);
    return k && typeof k.v === 'string' ? k.v : undefined;
  };
  const blobs = [];
  for (const k of kids) {
    if (k.type !== 7 || !k.raw) continue;
    const pr = decodeBlob(k.raw);
    if (pr && pr.length) blobs.push({ field: k.name, prims: pr, ext: primExtent(pr) });
  }
  // контур сечения: замкнутый blob максимального габарита
  let prof = null;
  for (const b of blobs) {
    const closed = b.prims.length > 2;
    if (!closed) continue;
    if (!prof || (b.ext.x1 - b.ext.x0) * (b.ext.y1 - b.ext.y0) > (prof.ext.x1 - prof.ext.x0) * (prof.ext.y1 - prof.ext.y0)) prof = b;
  }
  if (!prof && blobs.length) prof = blobs[0];
  const trajKid = kids.find((x) => x.type === 0 && (x.kids || []).some((y) => y.type === 0 && (y.kids || []).length >= 4));
  const traj = trajKid
    ? (trajKid.kids || []).map((p) => {
      const g = (p.kids || []).find((y) => y.name === 'Art');
      return g && typeof g.v === 'number' ? g.v : null;
    }).filter((v) => v !== null)
    : [];
  return {
    class: classCodeOf(rec),
    name: str('Depth') ?? str('name'),
    art: str('Radius'),
    desig: str('Code'),
    uid: num('Obj'),
    length: num('Operations'),
    grid: num('GridSize'),
    floats: kids.filter((x) => (x.type === 5 || x.type === 10) && typeof x.v === 'number')
      .map((x) => ({ name: x.name, v: x.v, idx: kids.indexOf(x) })),
    prof,
    profIdx: prof ? prof.idx : -1,
    prof,
    blobs: blobs.map((b) => `${b.field}:${b.prims.length}`),
    traj,
    posKid: kids.find((x) => x.type === 0 && (x.kids || []).some((y) => y.name === 'Rx')),
  };
}

/** Эталонные узлы type="extrusion" в порядке документа. */
function refExtrusions(xml) {
  const out = [];
  for (const m of xml.matchAll(/<node type="extrusion"([^>]*)>([\s\S]*?)<\/node>/g)) {
    const attrs = {};
    for (const a of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    const body = /<body\b([^>]*)>/.exec(m[2]);
    const battrs = {};
    if (body) for (const a of body[1].matchAll(/([\w-]+)="([^"]*)"/g)) battrs[a[1]] = a[2];
    const cm = /<contour\b[^>]*>([\s\S]*?)<\/contour>/.exec(m[2]);
    const elems = cm ? [...cm[1].matchAll(/<e\b([^>]*)\/>/g)].map((e) => {
      const o = {};
      for (const a of e[1].matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
      return o;
    }) : [];
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const e of elems) {
      const pt = (s) => (s ? s.split(';').map(Number) : null);
      const p1 = pt(e.p1); const p2 = pt(e.p2); const c = pt(e.c); const r = Number(e.r || 0);
      if (e.t === 'circle') {
        if (c) { x0 = Math.min(x0, c[0] - r); x1 = Math.max(x1, c[0] + r); y0 = Math.min(y0, c[1] - r); y1 = Math.max(y1, c[1] + r); }
        continue;
      }
      if (p1) { x0 = Math.min(x0, p1[0]); x1 = Math.max(x1, p1[0]); y0 = Math.min(y0, p1[1]); y1 = Math.max(y1, p1[1]); }
      if (p2) { x0 = Math.min(x0, p2[0]); x1 = Math.max(x1, p2[0]); y0 = Math.min(y0, p2[1]); y1 = Math.max(y1, p2[1]); }
      if (c && r) { x0 = Math.min(x0, c[0] - r); x1 = Math.max(x1, c[0] + r); y0 = Math.min(y0, c[1] - r); y1 = Math.max(y1, c[1] + r); }
    }
    out.push({ attrs, thick: battrs.thick, mat: battrs.mat, elems: elems.length, bb: isFinite(x0) ? { x0, y0, x1, y1 } : null });
  }
  return out;
}

/** Габарит контура модели вьюера ({ccw, elems}) — дуги так же, как у Базиса: c±r. */
function modelBB(contour) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  const put = (x, y) => {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  };
  for (const e of (contour && contour.elems) || []) {
    if (e.t === 'line' || e.t === 'arc') { put(e.p1.x, e.p1.y); put(e.p2.x, e.p2.y); }
    if (e.t === 'arc' && e.c && e.r) { put(e.c.x - e.r, e.c.y - e.r); put(e.c.x + e.r, e.c.y + e.r); }
    if (e.t === 'circle') { put(e.c.x - e.r, e.c.y - e.r); put(e.c.x + e.r, e.c.y + e.r); }
  }
  if (!isFinite(x0)) return null;
  return { x0, y0, x1, y1 };
}

/** Экструзии СОБРАННОЙ модели вьюера (adapter) — в порядке дерева. */
function modelExtrusions(roots) {
  const model = toViewerModel(roots).root;
  const out = [];
  const walk = (n) => {
    if (n.type === 'extrusion') out.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(model);
  return out;
}

const f = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
let printed = 0;
let total = 0;
let thickEq = 0;
let profEq = 0;
const thickKinds = new Map();
const floatHit = new Map();
const floatMiss = new Map();
const deltaMap = new Map();

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  let nodes;
  let roots;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
    nodes = modelNodes(roots);
  } catch (e) { console.log(`!! ${base}: ${e.message}`); continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const refs = refExtrusions(xml);
  // режим --model: сверяем СОБРАННУЮ модель вьюера с эталоном
  if (MODEL) {
    const mdl = modelExtrusions(roots);
    let n = 0; let tOk = 0; let cOk = 0; let noBody = 0; let matOk = 0;
    for (let i = 0; i < Math.min(mdl.length, refs.length); i++) {
      n++;
      const e = mdl[i];
      const b = refs[i];
      if (!e.body) { noBody++; continue; }
      if (Math.abs(Number(e.body.thick) - Number(b.thick)) < 0.01) tOk++;
      const bb = modelBB(e.body.contour);
      if (bb && b.bb) {
        const dx = Math.abs((bb.x1 - bb.x0) - (b.bb.x1 - b.bb.x0));
        const dy = Math.abs((bb.y1 - bb.y0) - (b.bb.y1 - b.bb.y0));
        const ox = Math.abs(bb.x0 - b.bb.x0);
        const oy = Math.abs(bb.y0 - b.bb.y0);
        if (dx < 0.01 && dy < 0.01 && ox < 0.01 && oy < 0.01) cOk++;
      }
      if ((e.body.mat || '') === (b.mat || '')) matOk++;
    }
    console.log(`  ${base}: наших ${mdl.length}, эталон ${refs.length} | тело ${n - noBody}/${n}, длина ${tOk}, контур ${cOk}, материал ${matOk}`);
    mTotal += n; mThick += tOk; mContour += cOk; mMat += matOk; mNoBody += noBody;
    continue;
  }
  const ours = nodes.filter((n) => n.type === 'extrusion').map((n) => readExtr(n.rec));
  if (SUMMARY) {
    console.log(`  ${base}: наши ${ours.length}, эталон ${refs.length}`);
    for (let i = 0; i < Math.min(ours.length, refs.length); i++) {
      total++;
      const a = ours[i]; const b = refs[i];
      if (Number(a.length) === Number(b.thick)) thickEq++;
      else {
        const k = `Operations=${a.length} vs thick=${b.thick}`;
        thickKinds.set(k, (thickKinds.get(k) || 0) + 1);
      }
      // какое float-поле записи равно эталонной длине
      const hit = a.floats.filter((x) => Math.abs(x.v - Number(b.thick)) < 0.01);
      for (const h of hit) {
        const key = `поле ${h.name}`;
        const st = floatHit.get(key) || { total: 0, eq: 0 };
        st.total++; st.eq++; floatHit.set(key, st);
        // позиция поля относительно blob'а сечения
        const d = h.idx - a.profIdx;
        deltaMap.set(d, (deltaMap.get(d) || 0) + 1);
      }
      if (!hit.length) {
        const key = `НЕТ совпадающего float-поля (поля: ${a.floats.map((x) => `${x.name}=${x.v}`).join(',')})`;
        floatMiss.set(key, (floatMiss.get(key) || 0) + 1);
      }
      if (a.prof && b.bb) {
        const dx = Math.abs((a.prof.ext.x1 - a.prof.ext.x0) - (b.bb.x1 - b.bb.x0));
        const dy = Math.abs((a.prof.ext.y1 - a.prof.ext.y0) - (b.bb.y1 - b.bb.y0));
        if (dx < 0.01 && dy < 0.01) profEq++;
      }
    }
    continue;
  }
  console.log(`\n=== ${base}: наших ${ours.length}, эталон ${refs.length} ===`);
  for (let i = 0; i < Math.min(ours.length, refs.length) && printed < LIMIT; i++) {
    const a = ours[i]; const b = refs[i];
    printed++;
    console.log(`\n-- узел #${i}: ${JSON.stringify(a.name)} art=${JSON.stringify(a.art)} uid=${a.uid}`);
    console.log(`   .b3d : Operations=${f(a.length)} GridSize=${f(a.grid)} blobs=${a.blobs.join(',')} prof=${a.prof ? `${f(a.prof.ext.x0)}..${f(a.prof.ext.x1)}/${f(a.prof.ext.y0)}..${f(a.prof.ext.y1)} (${a.prof.prims.length} прим.)` : '—'}`);
    console.log(`   Trajectory: ${JSON.stringify(a.traj)}`);
    console.log(`   эталон: thick=${b.thick} mat=${JSON.stringify((b.mat || '').slice(0, 40))} контур ${b.elems} эл. bbox=${b.bb ? `${f(b.bb.x0)}..${f(b.bb.x1)}/${f(b.bb.y0)}..${f(b.bb.y1)}` : '—'}`);
    console.log(`   эталон узла: pos=${b.attrs.pos} quat=${b.attrs.quat} gmin=${b.attrs.gmin} gmax=${b.attrs.gmax} gsize=${b.attrs.gsize}`);
    if (FULL) {
      for (const p of a.prof ? a.prof.prims : []) {
        console.log(`     ${p.t} (${f(p.x1)},${f(p.y1)}) → (${f(p.x2)},${f(p.y2)})`);
      }
    }
  }
}

if (MODEL) {
  console.log(`\n=== модель вьюера vs эталон ===`);
  console.log(`экструзий: ${mTotal}; с телом: ${mTotal - mNoBody}; длина совпала: ${mThick}; контур совпал: ${mContour}; материал совпал: ${mMat}`);
} else if (SUMMARY) {
  console.log(`\nсверено экструзий: ${total}; Operations == body/@thick: ${thickEq}; контур совпал: ${profEq}`);
  console.log('=== какое float-поле записи равно эталонной длине ===');
  for (const [k, v] of [...floatHit].sort((a, b) => b[1].eq - a[1].eq)) console.log(`  ${k}: ${v.eq}/${v.total}`);
  console.log('=== позиция поля-толщины относительно blob\'а сечения (idx поля − idx сечения) ===');
  for (const [k, v] of [...deltaMap].sort((a, b) => a[0] - b[0])) console.log(`  ${k > 0 ? '+' : ''}${k}: ${v}`);
  if (floatMiss.size) {
    console.log('=== случаи без совпадающего float-поля (первые 12) ===');
    for (const [k, v] of [...floatMiss].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  ×${v}  ${k}`);
  }
  if (thickKinds.size) {
    console.log('=== расхождения Operations vs thick (первые 15) ===');
    for (const [k, v] of [...thickKinds].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  ×${v}  ${k}`);
  }
}
