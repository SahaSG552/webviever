// tools/b3d-drill-hyp.mjs — проверка гипотез о кодировании направления сверления.
//
// Вопрос: как в записи детали формы кодируется ось и знак сверления?
// Деталь формы: Rx,Ry,Rz + три флага + радиус + глубина.
// Имена флагов ПЛЯЩУТ по файлам (MEBCOM1217: MaxZ/MinX/MinY; LRAYF914:
// MinX/MinY/MinZ), поэтому проверяем две гипотезы одновременно:
//   H-позиция:  флаги = по позиции (3-й,4-й,5-й числа) → оси X,Y,Z;
//   H-имя:      флаги = по именам MaxZ/MinX/MinY → оси X,Y,Z (как сейчас).
//
// Для каждого эталонного отверстия находим его деталь формы и печатаем:
//   - фактическое направление сверления В СИСТЕМЕ КРЕПЕЖА (D_fast);
//   - вектор «деталь → отверстие» в системе крепежа (vFast);
//   - флаги детали (позиционные и именные).
//
// Запуск: node tools/b3d-drill-hyp.mjs <file.b3d> [--limit N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { quatMul, quatRot, quatConj } = await import(mod('xform.js'));
const R = await import(mod('roles.js'));
const {
  objectType, posKid, posComponents, quatOf, uidOf, childListKid, buildPanel,
} = R;

const argv = process.argv.slice(2);
const file = argv[0];
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const LIMIT = Number((argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : 40));

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const roots = tree.roots;
const rootKids = roots[0].kids;

/** Дерево модели с мировыми рамками. */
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

/** Каталог форм: сырые детали (нумерованные поля + имена). */
const catalog = new Map();   // ключ → [{rec, nums:[{name,v}], kids}]
{
  const branch = R.drillBranch(rootKids);
  if (branch) {
    for (const rec of branch.kids || []) {
      const scale = (rec.kids || []).find((k) => k.type === 0 && (k.kids || []).some((x) =>
        x.type === 0 && (x.kids || []).filter((f) => typeof f.v === 'number').length >= 7));
      if (!scale) continue;
      const details = [];
      for (const e of scale.kids || []) {
        const nums = (e.kids || []).filter((x) => typeof x.v === 'number');
        if (nums.length < 7) continue;
        details.push({ rec: e, nums, hasMeasure: (e.kids || []).some((x) => x.name === 'Measure') });
      }
      if (!details.length) continue;
      const keys = [];
      for (const f of rec.kids || []) if (typeof f.v === 'number' && Math.abs(f.v) > 1000) keys.push(f.v);
      const nm = R.formNameOf(rec);
      if (nm !== undefined) {
        keys.push(nm);
        keys.push(String(nm).replace(/[\r\n].*$/s, '').replace(/\s+$/, ''));
      }
      for (const k of keys) if (!catalog.has(k)) catalog.set(k, details);
    }
  }
}

/** Детали формы для записи крепежа (сырые). */
function rawPartsOf(rec) {
  const kids = rec.kids || [];
  for (const name of ['Weight', 'Contour']) {
    const f = kids.find((k) => k.name === name && typeof k.v === 'number');
    if (f && catalog.has(f.v)) return catalog.get(f.v);
  }
  const nk = R.nameKid(rec);
  if (nk) {
    const s = String(nk.v);
    if (catalog.has(s)) return catalog.get(s);
    const short = s.replace(/[\r\n].*$/s, '').replace(/\s+$/, '');
    if (catalog.has(short)) return catalog.get(short);
  }
  for (const f of kids) {
    if (typeof f.v === 'number' && Math.abs(f.v) > 1000 && catalog.has(f.v)) return catalog.get(f.v);
  }
  return null;
}

// --- эталон ---
const xml = new TextDecoder('windows-1251').decode(
  fs.readFileSync(path.join(DIR, path.basename(file, '.b3d') + '.model.xml')));
const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)].map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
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

const sg = (v) => (Math.abs(v) < 0.5 ? 0 : v > 0 ? 1 : -1);
const AX = ['X', 'Y', 'Z'];

let shown = 0;
const agg = new Map();
let total = 0; let noFast = 0; let noPart = 0;

for (const rp of refPanels) {
  const panel = byUid.get(String(rp.uid));
  if (!panel) continue;
  const inv = quatConj(panel.q);
  for (const h of rp.holes) {
    total++;
    const fast = byUid.get(String(h.fast));
    if (!fast) { noFast++; continue; }
    const details = rawPartsOf(fast.rec);
    if (!details || !details.length) { noPart++; continue; }
    const hDir = [Number(h.dx) || 0, Number(h.dy) || 0, Number(h.dz) || 0];
    const world = quatRot(panel.q, [Number(h.x), Number(h.y), Number(h.z)]).map((v, i) => v + panel.p[i]);
    const dWorld = quatRot(panel.q, hDir);
    const dFast = quatRot(quatConj(fast.q), dWorld);           // направление в системе крепежа
    // подбор детали: по радиусу, затем по глубине, затем по близости позиции
    let best = null;
    for (const d of details) {
      const nums = d.nums;
      const pos = [nums[0].v, nums[1].v, nums[2].v];
      const r = nums[6].v;
      const dep = nums[7].v;
      const wp = quatRot(fast.q, pos).map((v, i) => v + fast.p[i]);
      const dist = Math.hypot(wp[0] - world[0], wp[1] - world[1], wp[2] - world[2]);
      const okR = Math.abs(r * 2 - Number(h.d)) < 0.01;
      const okD = Math.abs(Math.abs(dep) - Number(h.depth)) < 0.01;
      const score = (okR ? 0 : 100) + (okD ? 0 : 10) + dist;
      if (!best || score < best.score) best = { d, score, okR, okD, dist };
    }
    if (!best) { noPart++; continue; }
    const nums = best.d.nums;
    // флаги: позиционно (3,4,5) и по именам
    const pos3 = nums.slice(3, 6).map((f) => sg(f.v));
    const byName = {};
    for (const f of nums) if (['MaxZ', 'MinX', 'MinY', 'MaxX', 'MaxY', 'MinZ'].includes(f.name)) byName[f.name] = sg(f.v);
    // вектор деталь → отверстие в системе крепежа
    const wp = quatRot(fast.q, [nums[0].v, nums[1].v, nums[2].v]).map((v, i) => v + fast.p[i]);
    const vec = [world[0] - wp[0], world[1] - wp[1], world[2] - wp[2]];
    const vFast = quatRot(quatConj(fast.q), vec);
    const dAxis = sg(dFast[0]) ? AX[sg(dFast[0]) === 1 ? 0 : 0] : (sg(dFast[1]) ? 'Y' : (sg(dFast[2]) ? 'Z' : '?'));
    const dSign = sg(dFast[0]) ? sg(dFast[0]) : (sg(dFast[1]) ? sg(dFast[1]) : sg(dFast[2]));
    const dAxName = sg(dFast[0]) ? 'X' : (sg(dFast[1]) ? 'Y' : (sg(dFast[2]) ? 'Z' : '?'));
    const key = `D_fast=${dAxName}${dSign > 0 ? '+' : dSign < 0 ? '-' : '0'}` +
      ` | поз-флаги=(${pos3.join(',')})` +
      ` | имена=${Object.entries(byName).map(([k, v]) => `${k}:${v}`).join(' ')}` +
      ` | okR=${best.okR ? 1 : 0} okD=${best.okD ? 1 : 0} meas=${best.d.hasMeasure ? 1 : 0}`;
    agg.set(key, (agg.get(key) || 0) + 1);
    if (shown < LIMIT) {
      shown++;
      console.log(`panel=${rp.uid} fast=${h.fast} d=${h.d} depth=${h.depth} dir=(${hDir.join(',')})`);
      console.log(`   деталь nums: ${nums.map((f) => `${f.name}=${f.v}`).join(' ')}`);
      console.log(`   D_fast=(${dFast.map((v) => v.toFixed(2)).join(',')}) → ${dAxName}${dSign}` +
        ` | vFast=(${vFast.map((v) => v.toFixed(2)).join(',')}) | okR=${best.okR} okD=${best.okD} meas=${best.d.hasMeasure}`);
    }
  }
}
console.log(`\nвсего ${total}; нет fast ${noFast}; нет формы ${noPart}`);
console.log('паттерны (флаги → фактическое направление):');
for (const [k, n] of [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`  ×${n}  ${k}`);
