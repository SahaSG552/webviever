// tools/b3d-draft-cmp.mjs — сверка чертёжных типов (size3d/line3d/contour3d/auxline)
// с эталонным model.xml: ищем, КАКИЕ поля .b3d соответствуют эталонным данным.
//
// Запуск: node tools/b3d-draft-cmp.mjs [--maxmb N] [--only A,B]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob } = await import(mod('geom.js'));
const { objectType, childListKid, modelRootIndex, posKid, posComponents, quatOf } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const ONLY = (arg('--only', '') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const MAXMB = Number(arg('--maxmb', '200'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY.length ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

function modelRecords(roots) {
  const kids0 = (roots && roots[0] && roots[0].kids) || [];
  const mi = modelRootIndex(roots, {});
  const branch = mi >= 0 ? kids0[mi] : null;
  const out = [];
  const visit = (rec) => {
    const t = objectType(rec);
    if (t) out.push({ rec, type: t });
    const lk = childListKid(rec);
    if (lk) for (const c of lk.kids) visit(c);
  };
  if (branch) for (const c of branch.kids || []) visit(c);
  return out;
}

/** Эталонные узлы по типу: [{attrs, body, line, contour}] */
function refNodes(xml, type) {
  const out = [];
  for (const m of xml.matchAll(new RegExp(`<node type="${type}"([^>]*)>([\\s\\S]*?)</node>`, 'g'))) {
    const attrs = {};
    for (const a of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    const body = /<body\b([^>]*)>/.exec(m[2]);
    const b = {};
    if (body) for (const a of body[1].matchAll(/([\w-]+)="([^"]*)"/g)) b[a[1]] = a[2];
    const lm = /<line p1="([^"]*)" p2="([^"]*)"/.exec(m[2]);
    const cm = /<contour[^>]*>([\s\S]*?)<\/contour>/.exec(m[2]);
    let contour = null;
    if (cm) {
      contour = [];
      for (const e of cm[1].matchAll(/<e t="(\w+)"([^>]*)\/>/g)) {
        const at = {};
        for (const a of e[2].matchAll(/([\w-]+)="([^"]*)"/g)) at[a[1]] = a[2];
        contour.push({ t: e[1], ...at });
      }
    }
    out.push({ attrs, body: b, line: lm ? { p1: lm[1], p2: lm[2] } : null, contour });
  }
  return out;
}

const isNum = (k) => (k.type === 3 || k.type === 4 || k.type === 5 || k.type === 10) && typeof k.v === 'number';
const isF = (k) => (k.type === 5 || k.type === 10) && typeof k.v === 'number';
const f = (v) => (Math.round(v * 1000) / 1000);
const near = (a, b) => Math.abs(a - b) < 0.02;

/** Прямые f64-поля записи + их позиции. */
function f64s(rec) {
  const out = [];
  (rec.kids || []).forEach((k, i) => { if (isF(k)) out.push({ i, name: k.name, v: k.v }); });
  return out;
}
/** t0-под-объекты, у которых ровно 3 f64-поля (кандидаты в точки). */
function pointKids(rec) {
  const out = [];
  (rec.kids || []).forEach((k, i) => {
    if (k.type !== 0) return;
    const f3 = (k.kids || []).filter(isF);
    if (f3.length === 3) out.push({ i, name: k.name, p: f3.map((x) => x.v) });
  });
  return out;
}

const sizePos = new Map();   // роль → счётчик позиций
const linePos = new Map();
let sizeTot = 0, sizeBad = 0, lineTot = 0, lineBad = 0;
let contTot = 0, contBad = 0;
let sizeDiffShown = 0;
let visTot = 0, visOk = 0, visNoBool = 0;
const visStat = new Map();   // «boolValue|эталон» → счётчик

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  let nodes;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    nodes = modelRecords(parseRecords(payload).roots);
  } catch (e) { continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));

  // --- limits: видимость (bool-поле против эталонного visible) ---
  const refL2 = refNodes(xml, 'limits');
  const ourL2 = nodes.filter((n) => n.type === 'limits');
  for (let i = 0; i < Math.min(ourL2.length, refL2.length); i++) {
    visTot++;
    const bools = (ourL2[i].rec.kids || []).filter((k) => k.type === 1 || k.type === 2);
    const refVis = refL2[i].attrs.visible;
    if (!bools.length) { visNoBool++; const kk = `нет bool | visible=${refVis}`; visStat.set(kk, (visStat.get(kk) || 0) + 1); continue; }
    const b = bools[0];
    const val = b.type === 2 ? true : false;
    const kk = `${val ? 'true' : 'false'} | visible=${refVis}`;
    visStat.set(kk, (visStat.get(kk) || 0) + 1);
    if ((val ? '1' : '0') === refVis) visOk++;
  }

  // --- size3d ---
  const refS = refNodes(xml, 'size3d');
  const ourS = nodes.filter((n) => n.type === 'size3d');
  for (let i = 0; i < Math.min(ourS.length, refS.length); i++) {
    sizeTot++;
    const nums = f64s(ourS[i].rec);
    const b = refS[i].body;
    const want = { size: Number(b.size), val: Number(b.val), len: Number(b.len) };
    const got = {};
    for (const role of ['size', 'val', 'len']) {
      const hit = nums.filter((n) => near(n.v, want[role]));
      got[role] = hit.length ? hit.map((h) => h.i) : [];
    }
    const ok = got.size.length && got.val.length && got.len.length;
    if (!ok) { sizeBad++; continue; }
    if (!near(want.size, want.val)) {
      // size ≠ val: печатаем раскладку, чтобы увидеть слоты
      if (sizeDiffShown < 6) {
        sizeDiffShown++;
        console.log(`  ${base} size3d #${i}: эталон size=${want.size} val=${want.val} len=${want.len}`);
        console.log(`     поля: ${nums.map((n) => `#${n.i}${n.name}=${f(n.v)}`).join(' ')}`);
      }
    }
    // первое совпадение по каждой роли — запоминаем позицию
    for (const role of ['size', 'val', 'len']) {
      const key = `${role}`;
      if (!sizePos.has(key)) sizePos.set(key, new Map());
      const m = sizePos.get(key);
      const kk = String(got[role][0]);
      m.set(kk, (m.get(kk) || 0) + 1);
    }
  }

  // --- line3d ---
  const refL = refNodes(xml, 'line3d');
  const ourL = nodes.filter((n) => n.type === 'line3d');
  for (let i = 0; i < Math.min(ourL.length, refL.length); i++) {
    if (!refL[i].line) continue;
    lineTot++;
    const p1 = refL[i].line.p1.split(';').map(Number);
    const p2 = refL[i].line.p2.split(';').map(Number);
    const pk = pointKids(ourL[i].rec);
    let m1 = -1, m2 = -1;
    for (let k = 0; k < pk.length; k++) {
      if (pk[k].p.every((v, j) => near(v, p1[j]))) m1 = k;
      if (pk[k].p.every((v, j) => near(v, p2[j]))) m2 = k;
    }
    if (m1 < 0 || m2 < 0) { lineBad++; continue; }
    for (const [role, k] of [['p1', m1], ['p2', m2]]) {
      if (!linePos.has(role)) linePos.set(role, new Map());
      const m = linePos.get(role);
      const kk = `${pk[k].i}:${pk[k].name}`;
      m.set(kk, (m.get(kk) || 0) + 1);
    }
  }

  // --- contour3d: сверяем число примитивов и габарит ---
  const refC = refNodes(xml, 'contour3d');
  const ourC = nodes.filter((n) => n.type === 'contour3d');
  for (let i = 0; i < Math.min(ourC.length, refC.length); i++) {
    contTot++;
    const blobs = (ourC[i].rec.kids || []).filter((k) => k.type === 7 && k.raw);
    let prims = null;
    for (const b of blobs) { const pr = decodeBlob(b.raw); if (pr && pr.length) { prims = pr; break; } }
    const refC2 = refC[i].contour;
    if (!prims || !refC2) { contBad++; continue; }
    const refLines = refC2.filter((e) => e.t === 'line').length;
    const ourLines = prims.filter((p) => p.t === 'line').length;
    if (ourLines !== refLines) { contBad++; console.log(`  ${base} contour3d #${i}: наши line ${ourLines}, эталон ${refLines}`); }
  }
}

console.log('=== size3d: позиция поля ===');
for (const [role, m] of sizePos) {
  console.log(`  ${role}: ` + [...m].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `#${k}×${v}`).join(' '));
}
console.log(`  всего size3d ${sizeTot}, без однозначного сопоставления ${sizeBad}`);

console.log('\n=== line3d: индекс/name t0-под-объекта точки ===');
for (const [role, m] of linePos) {
  console.log(`  ${role}: ` + [...m].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k}×${v}`).join(' '));
}
console.log(`  всего line3d ${lineTot}, без пары точек ${lineBad}`);

console.log(`\n=== contour3d: всего ${contTot}, расхождений по числу линий ${contBad} ===`);

console.log(`\n=== limits: bool-поле против эталонного visible (всего ${visTot}) ===`);
for (const [k, v] of [...visStat].sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${v}`);
console.log(`  совпало ${visOk}, без bool-поля ${visNoBool}`);
