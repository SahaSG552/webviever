// tools/b3d-side-audit.mjs — дифференциальный аудит БОКОВЫХ отверстий (dz = 0).
//
// Для каждой панели корпуса сопоставляет наши отверстия с dz=0 и эталонные:
//   * не найденные эталонные — с ближайшей деталью формы (dz=0) той же панели;
//   * лишние наши — с ближайшей деталью формы той же панели.
// Печатает по каждому расхождению геометрию детали: позиция, направление,
// owner/r/mode, положение относительно контура (внутри/снаружи, расстояние
// до кромки), интервалы материала вдоль оси сверла.
//
// Запуск: node tools/b3d-side-audit.mjs [--dir DIR] [--only A,B] [--maxmb N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { collectModel, drillHoles, drillDirOf } = await import(mod('adapter.js'));
const { quatRot, quatConj, contourPolygon, pointInPolygon, linePolygon, distToPolygon } = await import(mod('xform.js'));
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

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

let nMiss = 0; let nExtra = 0;
const lines = [];

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;

  const buf = fs.readFileSync(file);
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  const roots = parseRecords(payload).roots;
  const { panelList, fastParts } = collectModel(roots);
  drillHoles(panelList, fastParts, {});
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

    // детали формы с осью сверла В ПЛОСКОСТИ панели
    const dets = [];
    for (const fp of fastParts) {
      const rel = quatRot(inv, fp.p.map((v, k) => v - pl.p[k]));
      const dir = drillDirOf(fp, inv);
      if (!dir || Math.abs(dir[2]) > 0.1) continue;
      const p = fp.part;
      if (!(p.r > 0) || !(Math.abs(p.depth) > 0)) continue;
      if (rel[2] < -0.5 || rel[2] > th + 0.5) continue;
      const inside = pointInPolygon(poly, rel[0], rel[1]);
      const dEdge = distToPolygon(poly, rel[0], rel[1]);
      // интервалы материала вдоль оси сверла
      const hits = linePolygon(poly, rel[0], rel[1], dir[0], dir[1]);
      const ivals = [];
      const EPS = 0.05;
      let state = pointInPolygon(poly, rel[0] - 1e4 * EPS * dir[0], rel[1] - 1e4 * EPS * dir[1]);
      let cur = null;
      for (const h of hits) {
        const after = pointInPolygon(poly, h.x + EPS * dir[0], h.y + EPS * dir[1]);
        if (after !== state) {
          if (after) cur = { t0: h.t, t1: Infinity };
          else if (cur) { cur.t1 = h.t; ivals.push(cur); cur = null; }
          state = after;
        }
      }
      if (cur) ivals.push(cur);
      dets.push({
        fp, rel, dir, inside, dEdge, ivals,
        owner: Math.abs(p.depth), r: p.r, mode: p.mode,
        uid: fp.uid, flags: p.flags,
      });
    }

    const our = (pl.node.panel.holes || []).filter((h) => Math.abs(h.dz) < 0.01);
    const refh = ref.holes.filter((h) => Math.abs(Number(h.dz)) < 0.01);

    const match = (a, b) => Math.abs(Number(a.x) - Number(b.x)) <= EPS_XY
      && Math.abs(Number(a.y) - Number(b.y)) <= EPS_XY
      && Math.abs(Number(a.d) - Number(b.d)) <= EPS_D;

    const usedOur = new Set();
    const missed = [];
    for (const rh of refh) {
      const k = our.findIndex((h, j) => !usedOur.has(j) && match(h, rh));
      if (k >= 0) usedOur.add(k);
      else missed.push(rh);
    }

    const nearest = (x, y) => {
      let best = null; let bd = Infinity;
      for (const d of dets) {
        const dist = Math.hypot(d.rel[0] - x, d.rel[1] - y);
        if (dist < bd) { bd = dist; best = d; }
      }
      return best ? { d: best, dist: bd } : null;
    };

    for (const rh of missed) {
      nMiss++;
      const nx = nearest(Number(rh.x), Number(rh.y));
      const c = nx ? nx.d : null;
      lines.push(
        `MISS ${base} panel=${ref.uid} ref=(${rh.x},${rh.y},${rh.d},depth=${rh.depth})` +
        (c
          ? ` | дет dist=${r1(nx.dist)} pos=(${r1(c.rel[0])},${r1(c.rel[1])},${r1(c.rel[2])})`
            + ` dir=(${r2(c.dir[0])},${r2(c.dir[1])},${r2(c.dir[2])})`
            + ` r=${c.r} owner=${c.owner} mode=${c.mode}`
            + ` inside=${c.inside ? 1 : 0} dEdge=${r1(c.dEdge)}`
            + ` ivals=${JSON.stringify(c.ivals.map((v) => [r1(v.t0), v.t1 === Infinity ? 'inf' : r1(v.t1)]))}`
          : ' | дет нет')
      );
    }

    const usedRef = new Set();
    for (const h of our) {
      const k = refh.findIndex((rh, j) => !usedRef.has(j) && match(h, rh));
      if (k >= 0) { usedRef.add(k); continue; }
      nExtra++;
      const nx = nearest(h.x, h.y);
      const c = nx ? nx.d : null;
      lines.push(
        `EXTRA ${base} panel=${ref.uid} our=(${h.x},${h.y},${h.d},depth=${h.depth})` +
        (c
          ? ` | дет dist=${r1(nx.dist)} pos=(${r1(c.rel[0])},${r1(c.rel[1])},${r1(c.rel[2])})`
            + ` dir=(${r2(c.dir[0])},${r2(c.dir[1])},${r2(c.dir[2])})`
            + ` r=${c.r} owner=${c.owner} mode=${c.mode}`
            + ` inside=${c.inside ? 1 : 0} dEdge=${r1(c.dEdge)}`
            + ` ivals=${JSON.stringify(c.ivals.map((v) => [r1(v.t0), v.t1 === Infinity ? 'inf' : r1(v.t1)]))}`
          : ' | дет нет')
      );
    }
  }
}

console.log(lines.join('\n'));
console.log(`\nбоковые: не найдено ${nMiss}, лишних ${nExtra}`);
