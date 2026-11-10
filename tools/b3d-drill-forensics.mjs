// tools/b3d-drill-forensics.mjs — статистика «деталь крепежа → эталонное отверстие».
//
// Для каждой детали формы, проекция которой попадает в контур панели, и для
// каждой перпендикулярной присадки сопоставляет:
//   * положение детали относительно грани входа (d: >0 — внутри материала);
//   * досягаемость сверла reach = owner − |d|;
//   * есть ли в эталонном model.xml отверстие в той же точке с тем же
//     диаметром И тем же знаком направления.
//
// Печатает кросс-таблицы и примеры. Режим детали помечен: без 9-го поля —
// звёздочка (это АВТО, он тоже сверлится).
//
// Запуск: node tools/b3d-drill-forensics.mjs [--dir DIR] [--only A,B] [--maxmb N] [--near 12]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { collectModel, drillDirOf } = await import(mod('adapter.js'));
const { quatRot, quatConj, contourPolygon, pointInPolygon } = await import(mod('xform.js'));
const { chainElems, contourArea } = await import(pathToFileURL(path.join(PROJECT, 'src', 'contour.js')).href);

const argv = process.argv.slice(2);
const arg = (name, dflt) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : dflt);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const ONLY = arg('--only', '') ? arg('--only', '').split(',').map((s) => s.trim().toLowerCase()) : null;
const NEAR = Number(arg('--near', '12'));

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

/** Ключ ячейки кросс-таблицы. */
function bucket(d) {
  if (d < -0.25) {                       // деталь ВНЕ грани входа
    const od = -d;
    if (od <= 0.5) return 'вне ≤0.5';
    if (od <= 1) return 'вне 0.5..1';
    if (od <= 2) return 'вне 1..2';
    if (od <= 4) return 'вне 2..4';
    if (od <= 8) return 'вне 4..8';
    return 'вне 8..12';
  }
  if (d <= 0.25) return 'на грани';
  if (d <= 2) return 'внутри ≤2';
  if (d <= 6) return 'внутри 2..6';
  return 'внутри 6..12';
}

/** Ключ ячейки по «досягаемости» сверла: owner − |d|. */
function bucketReach(reach) {
  if (reach <= 0) return 'reach ≤0';
  if (reach <= 0.5) return 'reach 0..0.5';
  if (reach <= 1) return 'reach 0.5..1';
  if (reach <= 2) return 'reach 1..2';
  if (reach <= 5) return 'reach 2..5';
  if (reach <= 10) return 'reach 5..10';
  if (reach <= 20) return 'reach 10..20';
  return 'reach >20';
}

const cells = new Map();
const reachCells = new Map();
const outCells = new Map();
const ex = new Map();
let misaligned = 0;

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
      const holes = [...pm[2].matchAll(/<h\b([^>]*)\/>/g)].map((h) => attrsOf(h[1]));
      refs.push({ uid: par && par.uid, holes });
    }
  }

  for (let i = 0; i < panels.length; i++) {
    const pl = panels[i];
    const ref = refs[i];
    if (!ref) continue;
    // панель и её эталон должны совпадать по uid (порядок деревьев может расходиться)
    if (ref.uid != null && pl.node.uid != null && String(ref.uid) !== String(pl.node.uid)) {
      misaligned++;
      continue;
    }
    const th = Math.abs(pl.node.panel.thickness || 16);
    const inv = quatConj(pl.q);
    const elems = (pl.node.panel.contour && pl.node.panel.contour.elems) || [];
    const poly = contourPolygon({ chains: chainElems(elems) }, contourArea);
    if (!poly) continue;

    for (const fp of fastParts) {
      const rel = quatRot(inv, fp.p.map((v, k) => v - pl.p[k]));
      if (!pointInPolygon(poly, rel[0], rel[1])) continue;
      const dir = drillDirOf(fp, inv);
      if (!dir || Math.abs(dir[2]) <= 0.9) continue;          // только перпендикулярные
      const p = fp.part;
      if (!(p.r > 0) || !(Math.abs(p.depth) > 0)) continue;

      const z0 = dir[2] > 0 ? 0 : th;                        // грань входа
      const d = dir[2] > 0 ? rel[2] - z0 : z0 - rel[2];      // >0 — глубже грани
      if (Math.abs(d) > NEAR) continue;                       // отсечь чужие панели

      const owner = Math.abs(p.depth);
      const mode = p.mode ?? 0;

      // эталонное отверстие: та же точка, тот же диаметр, тот же знак направления
      let hit = null;
      for (const h of ref.holes) {
        if (Math.abs(Number(h.x) - rel[0]) > EPS_XY) continue;
        if (Math.abs(Number(h.y) - rel[1]) > EPS_XY) continue;
        if (Math.abs(Number(h.d) - p.r * 2) > EPS_D) continue;
        if (Math.abs(Number(h.dz) - dir[2]) > 0.01) continue;
        hit = h; break;
      }

      const key = `${bucket(d)}|mode=${mode}${p.hasMode ? '' : '*'}`;
      let cell = cells.get(key);
      if (!cell) {
        cell = { n: 0, withHole: 0, f: { 'owner−|d|': 0, 'min(owner,th)': 0, 'min(owner−|d|,th)': 0, owner: 0, th: 0 } };
        cells.set(key, cell);
        ex.set(key, []);
      }
      cell.n++;
      const reach = owner - Math.abs(d);
      const rkey = `mode=${mode}${p.hasMode ? '' : '*'} | ${bucketReach(reach)}`;
      let rcell = reachCells.get(rkey);
      if (!rcell) { rcell = { n: 0, withHole: 0 }; reachCells.set(rkey, rcell); }
      rcell.n++;
      if (hit) rcell.withHole++;
      // отдельная ось: только детали ВНЕ грани входа (там решается, сверлить ли)
      if (d < -0.25) {
        const okey = `mode=${mode}${p.hasMode ? '' : '*'} | ${bucketReach(reach)}`;
        let ocell = outCells.get(okey);
        if (!ocell) { ocell = { n: 0, withHole: 0 }; outCells.set(okey, ocell); }
        ocell.n++;
        if (hit) ocell.withHole++;
      }
      if (hit) {
        cell.withHole++;
        const rd = Number(hit.depth);
        const cands = {
          'owner': owner,
          'th': th,
          'min(owner,th)': Math.min(owner, th),
          'owner−|d|': owner - Math.abs(d),
          'min(owner−|d|,th)': Math.min(owner - Math.abs(d), th),
        };
        const matched = [];
        for (const [nm, v] of Object.entries(cands)) {
          if (Math.abs(v - rd) < 0.05) { cell.f[nm]++; matched.push(nm); }
        }
        const list = ex.get(key);
        if (list.length < 8) {
          list.push(`${base} uid=${ref.uid} d=${d.toFixed(2)} owner=${owner.toFixed(2)} th=${th} r=${p.r} mode=${mode} → depth=${rd} [${matched.join(', ') || '—'}]`);
        }
      } else {
        const list = ex.get(key);
        if (list.length < 8) {
          list.push(`${base} uid=${ref.uid} rel=(${rel.map((v) => v.toFixed(2)).join(', ')}) d=${d.toFixed(2)} owner=${owner.toFixed(2)} th=${th} r=${p.r} mode=${mode}${p.hasMode ? '' : '*'} → НЕТ отверстия`);
        }
      }
    }
  }
}

console.log(`=== ПЕРПЕНДИКУЛЯРНАЯ ПРИСАДКА (|d| ≤ ${NEAR} мм) ===`);
console.log(`(панелей с несовпавшим uid пропущено: ${misaligned})`);
console.log('ячейка               деталей  с отверстием   owner−|d|  min(owner−|d|,th)  min(owner,th)  owner  th');
const rows = [...cells.entries()].sort((a, b) => b[1].n - a[1].n);
for (const [k, c] of rows) {
  console.log(
    `${k.padEnd(19)} ${String(c.n).padStart(7)} ${String(c.withHole).padStart(12)}`
    + ` ${String(c.f['owner−|d|']).padStart(10)} ${String(c.f['min(owner−|d|,th)']).padStart(18)}`
    + ` ${String(c.f['min(owner,th)']).padStart(13)} ${String(c.f.owner).padStart(6)} ${String(c.f.th).padStart(3)}`);
}
for (const [k] of rows) {
  console.log(`\n--- ${k}`);
  for (const e of ex.get(k)) console.log('    ' + e);
}

console.log(`\n=== ДОСЯГАЕМОСТЬ СВЕРЛА (owner − |d|) ===`);
console.log('ячейка                         деталей  с отверстием   %');
for (const [k, c] of [...reachCells.entries()].sort()) {
  const pct = c.n ? ((c.withHole / c.n) * 100).toFixed(1) : '—';
  console.log(`${k.padEnd(30)} ${String(c.n).padStart(7)} ${String(c.withHole).padStart(12)}   ${pct}%`);
}
console.log(`\n=== ТОЛЬКО ДЕТАЛИ ВНЕ ГРАНИ ВХОДА (d < 0) ===`);
console.log('ячейка                         деталей  с отверстием   %');
for (const [k, c] of [...outCells.entries()].sort()) {
  const pct = c.n ? ((c.withHole / c.n) * 100).toFixed(1) : '—';
  console.log(`${k.padEnd(30)} ${String(c.n).padStart(7)} ${String(c.withHole).padStart(12)}   ${pct}%`);
}
