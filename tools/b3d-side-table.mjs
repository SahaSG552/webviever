// tools/b3d-side-table.mjs — сводная таблица боковых деталей (dz = 0) по корпусу.
//
// Для каждой детали формы с осью сверла В ПЛОСКОСТИ панели печатает CSV:
//   file, panel, form, r, owner, mode, x, y, z, th, dx, dy,
//   inside, dEdge, reach, refAtDetail, refAtEntry, entryDist
// где
//   inside      — деталь внутри контура панели (0/1)
//   dEdge       — расстояние от детали до контура, мм
//   reach       — owner − расстояние до ближайшего входа в материал
//   refAtDetail — есть ли эталонное отверстие (dz=0) В ТОЧКЕ ДЕТАЛИ
//   refAtEntry  — есть ли эталонное отверстие (dz=0) В ТОЧКЕ ВХОДА
//
// Запуск: node tools/b3d-side-table.mjs [--dir DIR] [--maxmb N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { collectModel, drillDirOf } = await import(mod('adapter.js'));
const { quatRot, quatConj, contourPolygon, pointInPolygon, linePolygon, distToPolygon } = await import(mod('xform.js'));
const { chainElems, contourArea } = await import(pathToFileURL(path.join(PROJECT, 'src', 'contour.js')).href);

const argv = process.argv.slice(2);
const arg = (name, dflt) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : dflt);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const r1 = (v) => Math.round(v * 100) / 100;

const rows = [];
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

    const refSide = ref.holes.filter((h) => Math.abs(Number(h.dz)) < 0.01);
    const at = (x, y, d) => refSide.some((h) =>
      Math.abs(Number(h.x) - x) <= 0.6 && Math.abs(Number(h.y) - y) <= 0.6
      && Math.abs(Number(h.d) - d) <= 0.15);
    const atAny = (x, y) => refSide.find((h) =>
      Math.abs(Number(h.x) - x) <= 0.6 && Math.abs(Number(h.y) - y) <= 0.6);

    // все детали формы (включая перпендикулярные) — для поиска «зеркала»
    const byForm = new Map();
    for (const fp of fastParts) {
      const rel = quatRot(inv, fp.p.map((v, k) => v - pl.p[k]));
      const dir = drillDirOf(fp, inv);
      if (!dir) continue;
      if (!byForm.has(fp.uid)) byForm.set(fp.uid, []);
      byForm.get(fp.uid).push({ fp, rel, dir });
    }

    for (const fp of fastParts) {
      const rel = quatRot(inv, fp.p.map((v, k) => v - pl.p[k]));
      const dir = drillDirOf(fp, inv);
      if (!dir || Math.abs(dir[2]) > 0.1) continue;
      const p = fp.part;
      if (!(p.r > 0) || !(Math.abs(p.depth) > 0)) continue;
      if (rel[2] < -0.5 || rel[2] > th + 0.5) continue;

      // «собратья» по форме: ось/знак/r/owner/расстояние
      const sibs = (byForm.get(fp.uid) || []).filter((s) => s.fp !== fp).map((s) => {
        const sp = s.fp.part;
        const sdir = drillDirOf(s.fp, inv);
        const axis = sp.flags.findIndex((v) => Math.abs(v) > 0.5);
        const d = Math.hypot(s.rel[0] - rel[0], s.rel[1] - rel[1], s.rel[2] - rel[2]);
        return `ax${axis}${sp.flags[axis] > 0 ? '+' : '-'}r${sp.r}o${Math.round(Math.abs(sp.depth))}d${Math.round(d)}`;
      }).join(' ');

      const inside = pointInPolygon(poly, rel[0], rel[1]);
      const dEdge = distToPolygon(poly, rel[0], rel[1]);
      // интервалы материала вдоль оси сверла
      const hits = linePolygon(poly, rel[0], rel[1], dir[0], dir[1]);
      const EPS = 0.05;
      const ivals = [];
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
      // первый вход в материал по ходу сверла
      let entry = null;
      for (const h of hits) {
        const before = pointInPolygon(poly, h.x - EPS * dir[0], h.y - EPS * dir[1]);
        const after = pointInPolygon(poly, h.x + EPS * dir[0], h.y + EPS * dir[1]);
        if (!before && after) { entry = h; break; }
      }
      const ahead = ivals.find((v) => v.t0 >= -1e-6 && v.t1 > 1e-6);
      const behindIv = ivals.find((v) => v.t0 <= 1e-6 && v.t1 > 1e-6);
      const owner = Math.abs(p.depth);
      // расстояние до входа в материал по ходу сверла (0 — уже внутри)
      const toEntry = inside ? 0 : (entry ? entry.t : null);
      const reach = toEntry === null ? null : Math.max(0, owner - toEntry);
      const zFace = Math.abs(rel[2]) <= 0.5 || Math.abs(rel[2] - th) <= 0.5 ? 1 : 0;

      rows.push([
        base, ref.uid, fp.uid, p.r, r1(owner), p.mode ?? 0,
        r1(rel[0]), r1(rel[1]), r1(rel[2]), th,
        r1(dir[0]), r1(dir[1]),
        inside ? 1 : 0, r1(dEdge), reach === null ? '' : r1(reach),
        at(rel[0], rel[1], p.r * 2) ? 1 : 0,
        entry ? (at(entry.x, entry.y, p.r * 2) ? 1 : 0) : '',
        entry ? r1(entry.t) : '',
        ahead ? r1(ahead.t1 - ahead.t0) : '',
        behindIv ? r1(behindIv.t1 - behindIv.t0) : '',
        zFace,
        sibs,
        (() => { const h = atAny(rel[0], rel[1]); return h ? `${h.d}:${h.depth}` : ''; })(),
      ].join(';'));
    }
  }
}

console.log('file;panel;form;r;owner;mode;x;y;z;th;dx;dy;inside;dEdge;reach;refAtDetail;refAtEntry;entryT;aheadLen;behindLen;zFace;sibs;refAny');
console.log(rows.join('\n'));
