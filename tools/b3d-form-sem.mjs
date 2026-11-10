// tools/b3d-form-sem.mjs — СЕМАНТИКА полей записи детали формы крепежа.
//
// Вопрос: на каких ПОЗИЦИЯХ в записи детали лежат
//   (1) позиция детали в системе крепежа,
//   (2) флаги направления (ось X, Y, Z),
//   (3) радиус отверстия,
//   (4) глубина отверстия?
// Имена полей плящут по файлам, поэтому проверяем позиции.
//
// Сопоставление отверстия с деталью — ТОЛЬКО по мировой позиции (без
// использования радиуса/глубины), чтобы проверка не была круговой.
//
// Запуск: node tools/b3d-form-sem.mjs <file.b3d> [--limit N]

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
const { objectType, posKid, posComponents, quatOf, uidOf, childListKid } = R;

const argv = process.argv.slice(2);
const file = argv[0];
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const LIMIT = Number((argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : 20));

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const rootKids = roots[0].kids;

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

// каталог форм: сырые записи деталей
const catalog = new Map();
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
        details.push({ rec: e, nums });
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

// эталон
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
    if (holes.length) refPanels.push({ uid: par && par.uid, holes });
  }
}

const sg = (v) => (Math.abs(v) < 0.5 ? 0 : v > 0 ? 1 : -1);
const aggR = new Map();   // позиция радиуса → счётчик
const aggD = new Map();   // позиция глубины → счётчик
const aggF = new Map();   // позиция флага оси → счётчик
const aggP = new Map();   // позиция координаты → счётчик
let shown = 0; let tot = 0; let nFast = 0;

for (const rp of refPanels) {
  const panel = byUid.get(String(rp.uid));
  if (!panel) continue;
  for (const h of rp.holes) {
    tot++;
    const fast = byUid.get(String(h.fast));
    if (!fast) { nFast++; continue; }
    const details = rawPartsOf(fast.rec);
    if (!details || !details.length) continue;
    const world = quatRot(panel.q, [Number(h.x), Number(h.y), Number(h.z)]).map((v, i) => v + panel.p[i]);
    // сопоставление ТОЛЬКО по мировой позиции: берём ближайшую деталь формы
    let best = null;
    for (const d of details) {
      const n = d.nums;
      const wp = quatRot(fast.q, [n[0].v, n[1].v, n[2].v]).map((v, i) => v + fast.p[i]);
      const dist = Math.hypot(wp[0] - world[0], wp[1] - world[1], wp[2] - world[2]);
      if (!best || dist < best.dist) best = { d, wp, dist };
    }
    if (!best) continue;
    const n = best.d.nums;
    // позиции, где значение совпадает с радиусом (d/2) и глубиной
    const dHalf = Number(h.d) / 2;
    for (let i = 0; i < n.length; i++) {
      if (Math.abs(n[i].v - dHalf) < 0.01) aggR.set(i, (aggR.get(i) || 0) + 1);
      if (Math.abs(Math.abs(n[i].v) - Math.abs(Number(h.depth))) < 0.01) aggD.set(i, (aggD.get(i) || 0) + 1);
    }
    // какой позиционный флаг соответствует фактической оси сверления
    const hDir = [Number(h.dx) || 0, Number(h.dy) || 0, Number(h.dz) || 0];
    const dWorld = quatRot(panel.q, hDir);
    const dFast = quatRot(quatConj(fast.q), dWorld);
    const ax = sg(dFast[0]) ? 0 : (sg(dFast[1]) ? 1 : (sg(dFast[2]) ? 2 : -1));
    const sgn = ax >= 0 ? sg(dFast[ax]) : 0;
    for (let i = 3; i < Math.min(6, n.length); i++) {
      if (sg(n[i].v) !== 0) {
        aggF.set(`${i}→ось${ax}Знак${sgn === sg(n[i].v) ? '✓' : '✗'}`, (aggF.get(`${i}→ось${ax}Знак${sgn === sg(n[i].v) ? '✓' : '✗'}`) || 0) + 1);
      }
    }
    if (shown < LIMIT) {
      shown++;
      console.log(`panel=${rp.uid} fast=${h.fast} d=${h.d} depth=${h.depth} dir=(${hDir.join(',')}) dist=${best.dist.toFixed(3)}`);
      console.log(`   деталь: ${n.map((f, i) => `[${i}]${f.name}=${f.v}`).join(' ')}`);
    }
  }
}
console.log(`\nвсего ${tot}; нет fast ${nFast}`);
console.log('позиция РАДИУСА (значение == d/2):', [...aggR.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join('  '));
console.log('позиция ГЛУБИНЫ (значение == depth):', [...aggD.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join('  '));
console.log('ФЛАГИ (позиция → ось/знак):');
for (const [k, v] of [...aggF.entries()].sort((a, b) => b[1] - a[1])) console.log(`   ${k}  ×${v}`);
