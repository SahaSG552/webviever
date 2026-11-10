// tools/b3d-side-forensics.mjs — форензика БОКОВЫХ отверстий (сверло вдоль панели).
//
// Для каждой детали формы, у которой ось сверла лежит В ПЛОСКОСТИ панели:
//   * строим интервалы материала вдоль оси сверла (вход/выход по контуру);
//   * если деталь внутри материала — считаем, насколько «позади» начинается
//     материал (т.е. где сверло вошло в панель);
//   * ищем эталонное отверстие в точке САМОЙ ДЕТАЛИ (x,y,диаметр,dz=0).
//
// Печатает кросс-таблицу «материал позади детали × есть отверстие».
//
// Запуск: node tools/b3d-side-forensics.mjs [--dir DIR] [--only A,B] [--maxmb N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { collectModel, drillDirOf } = await import(mod('adapter.js'));
const { quatRot, quatConj, contourPolygon, pointInPolygon, linePolygon } = await import(mod('xform.js'));
const { chainElems, contourArea } = await import(pathToFileURL(path.join(PROJECT, 'src', 'contour.js')).href);

const argv = process.argv.slice(2);
const arg = (name, dflt) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : dflt);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const ONLY = arg('--only', '') ? arg('--only', '').split(',').map((s) => s.trim().toLowerCase()) : null;

const EPS_XY = 0.6;
const EPS_D = 0.15;

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};

const bucket = (v) => {
  if (v === null) return 'нет пересечения';
  if (v <= 0.25) return '≤0.25';
  if (v <= 1) return '0.25..1';
  if (v <= 3) return '1..3';
  if (v <= 10) return '3..10';
  if (v <= 30) return '10..30';
  if (v <= 100) return '30..100';
  return '>100';
};

const cells = new Map();
let total = 0; let hit = 0; let miss = 0;

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;

  const buf = fs.readFileSync(file);
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  const roots = parseRecords(payload).roots;
  const { panelList, fastParts } = collectModel(roots);
  const panels = panelList.slice().sort((a, b) => a.pre - b.pre);

  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)]
    .map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
  const refs = [];
  {
    const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
    let pm;
    while ((pm = panelRe.exec(xml))) {
      let par = null;
      for (const n of nodeTags) if (n.at < pm.index && !n.self) par = n.a;
      refs.push({ uid: par && par.uid, holes: [...pm[2].matchAll(/<h\b([^>]*)\/>/g)].map((h) => attrsOf(h[1])) });
    }
  }

  for (let i = 0; i < panels.length; i++) {
    const pl = panels[i];
    const ref = refs[i];
    if (!ref) continue;
    const th = Math.abs(pl.node.panel.thickness || 16);
    const inv = quatConj(pl.q);
    const elems = (pl.node.panel.contour && pl.node.panel.contour.elems) || [];
    const poly = contourPolygon({ chains: chainElems(elems) }, contourArea);
    if (!poly) continue;

    for (const fp of fastParts) {
      const rel = quatRot(inv, fp.p.map((v, k) => v - pl.p[k]));
      const dir = drillDirOf(fp, inv);
      if (!dir || Math.abs(dir[2]) > 0.1) continue;
      const p = fp.part;
      if (!(p.r > 0) || !(Math.abs(p.depth) > 0)) continue;
      if (rel[2] < -0.5 || rel[2] > th + 0.5) continue;

      const dx = dir[0]; const dy = dir[1];
      const hits = linePolygon(poly, rel[0], rel[1], dx, dy);
      // интервалы материала вдоль оси
      const ivals = [];
      let cur = null;
      const EPS = 0.05;
      let state = pointInPolygon(poly, rel[0] - EPS * 1e4 * dx, rel[1] - EPS * 1e4 * dy);
      for (const h of hits) {
        const after = pointInPolygon(poly, h.x + EPS * dx, h.y + EPS * dy);
        if (after !== state) {
          if (after) cur = { t0: h.t, t1: Infinity };
          else if (cur) { cur.t1 = h.t; ivals.push(cur); cur = null; }
          state = after;
        }
      }
      if (cur) ivals.push(cur);
      const iv = ivals.find((v) => v.t0 <= 1e-6 && v.t1 > 1e-6) || null;
      const behind = iv ? -iv.t0 : null;           // сколько материала «позади» детали

      // эталонное отверстие: в точке детали или в точке входа (начало интервала)
      const at = (x, y) => ref.holes.find((h) =>
        Math.abs(Number(h.x) - x) <= EPS_XY && Math.abs(Number(h.y) - y) <= EPS_XY &&
        Math.abs(Number(h.d) - p.r * 2) <= EPS_D && Math.abs(Number(h.dz)) <= 0.01);
      const hDetail = at(rel[0], rel[1]);
      const hEntry = iv ? at(rel[0] + dx * iv.t0, rel[1] + dy * iv.t0) : null;
      const has = !!(hDetail || hEntry);
      const where = hDetail ? 'деталь' : hEntry ? 'вход' : 'нет';

      total++;
      if (has) hit++; else miss++;
      const bk = behind === null ? 'нет' : behind <= 0.25 ? '≤0.25' : behind <= 1 ? '0.25..1'
        : behind <= 3 ? '1..3' : behind <= 10 ? '3..10' : behind <= 30 ? '10..30'
        : behind <= 100 ? '30..100' : '>100';
      const ow = p.depth < 3 ? '<3' : p.depth < 8 ? '3..8' : p.depth < 15 ? '8..15'
        : p.depth < 25 ? '15..25' : '>25';
      const key = `позади ${bk} | owner ${ow}`;
      let cell = cells.get(key);
      if (!cell) { cell = { n: 0, det: 0, ent: 0, none: 0 }; cells.set(key, cell); }
      cell.n++;
      if (hDetail) cell.det++;
      else if (hEntry) cell.ent++;
      else cell.none++;
    }
  }
}

console.log(`боковых деталей в толще панели: ${total}; с эталонным отверстием: ${hit} (${(100 * hit / total).toFixed(1)}%)`);
console.log('\nматериал позади детали | owner | деталей | отверстие у детали | у входа | нет');
for (const [k, c] of [...cells.entries()].sort()) {
  console.log(`${k.padEnd(38)} ${String(c.n).padStart(7)} ${String(c.det).padStart(16)} ${String(c.ent).padStart(8)} ${String(c.none).padStart(5)}`);
}
