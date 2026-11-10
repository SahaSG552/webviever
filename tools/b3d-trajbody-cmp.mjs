// tools/b3d-trajbody-cmp.mjs — сверка «Тела по траектории» (класс 2001) с эталоном.
//
// Для каждого файла корпуса с эталонным model.xml:
//   • наши узлы type="trajbody" против эталонных <node type="trajbody">;
//   • профиль (<prof>) и траектория (<traj>): состав и габариты;
//   • материал;
//   • габарит протянутого тела (наша протяжка) против gmin/gmax эталона.
//
// Запуск: node tools/b3d-trajbody-cmp.mjs [--dir DIR] [--maxmb N] [--only A,B]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));
const { sampleChain, sweep, sweepExtent } = await import(mod('sweep.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const ONLY = (arg('--only', '') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY.length ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};

const pt = (s) => {
  const [x, y] = String(s).split(';').map(Number);
  return { x, y };
};

function refTrajBodies(xml) {
  const out = [];
  const re = /<node\s+type="trajbody"([^>]*)>([\s\S]*?)<\/node>/g;
  let m;
  while ((m = re.exec(xml))) {
    const a = attrsOf(m[1]);
    const body = m[2];
    const profM = /<prof[^>]*>([\s\S]*?)<\/prof>/.exec(body);
    const trajM = /<traj[^>]*>([\s\S]*?)<\/traj>/.exec(body);
    const els = (s) => (s ? [...s.matchAll(/<e\s+t="(\w+)"([^>]*)\/>/g)].map((e) => {
      const at = attrsOf(e[2]);
      const o = { t: e[1] };
      if (at.c) o.c = pt(at.c);
      if (at.p1) o.p1 = pt(at.p1);
      if (at.p2) o.p2 = pt(at.p2);
      if (at.r !== undefined) o.r = Number(at.r);
      if (at.dir !== undefined) o.dir = at.dir === '1' || at.dir === 'true';
      return o;
    }) : []);
    const matM = /mat="([^"]*)"/.exec(body);
    out.push({
      uid: a.uid, name: a.name, gmin: a.gmin, gmax: a.gmax,
      mat: matM ? matM[1] : '', prof: els(profM && profM[1]), traj: els(trajM && trajM[1]),
    });
  }
  return out;
}

const bbox = (els) => {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const e of els) {
    const ps = [e.p1, e.p2, e.c].filter(Boolean);
    for (const p of ps) {
      if (p.x < b.x0) b.x0 = p.x;
      if (p.y < b.y0) b.y0 = p.y;
      if (p.x > b.x1) b.x1 = p.x;
      if (p.y > b.y1) b.y1 = p.y;
    }
  }
  return b;
};

const key = (e) => {
  const r = (v) => (v === undefined ? '' : Math.round(v * 100) / 100);
  if (e.t === 'circle') return `circle ${r(e.c.x)} ${r(e.c.y)} ${r(e.r)}`;
  if (e.t === 'arc') return `arc ${r(e.c.x)} ${r(e.c.y)} ${r(e.p1.x)} ${r(e.p1.y)} ${r(e.p2.x)} ${r(e.p2.y)} ${e.dir ? 1 : 0}`;
  return `line ${r(e.p1.x)} ${r(e.p1.y)} ${r(e.p2.x)} ${r(e.p2.y)}`;
};

let total = 0;
let okProf = 0;
let okTraj = 0;
let okMat = 0;
let okXY = 0;
let okZ = 0;
let okNodes = 0;

/** Диапазон y профиля — высота тела по z (профиль.y → z). */
const profY = (elems) => {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const e of elems || []) {
    for (const p of [e.p1, e.p2, e.c]) {
      if (!p) continue;
      if (p.y < y0) y0 = p.y;
      if (p.y > y1) y1 = p.y;
    }
  }
  return `${y0.toFixed(3)}..${y1.toFixed(3)}`;
};

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  const buf = new Uint8Array(fs.readFileSync(file));
  let roots;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch { continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const refs = refTrajBodies(xml);
  const model = toViewerModel(roots);
  const ours = [];
  const walk = (n) => {
    if (n.type === 'trajbody') ours.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(model.root);

  if (refs.length !== ours.length) {
    console.log(`${base}: РАСХОЖДЕНИЕ по числу узлов: наших ${ours.length}, эталонных ${refs.length}`);
  }
  for (const r of refs) {
    total++;
    const o = ours.find((x) => String(x.uid) === String(r.uid));
    if (!o || !o.body) { console.log(`${base}: узел uid=${r.uid} не найден у нас (или без тела)`); continue; }
    okNodes++;
    const ourProf = (o.body.prof && o.body.prof.elems) || [];
    const ourTraj = (o.body.traj && o.body.traj.elems) || [];
    const kp = new Set(ourProf.map(key));
    const rp = r.prof.map(key);
    const profOk = rp.length === kp.size && rp.every((k) => kp.has(k));
    if (profOk) okProf++;
    else console.log(`${base} uid=${r.uid}: профиль — наших ${ourProf.length}, эталонных ${r.prof.length}`
      + ` (совпадение ${rp.filter((k) => kp.has(k)).length})`);
    const kt = new Set(ourTraj.map(key));
    const rt = r.traj.map(key);
    const trajOk = rt.length === kt.size && rt.every((k) => kt.has(k));
    if (trajOk) okTraj++;
    else console.log(`${base} uid=${r.uid}: траектория — наших ${ourTraj.length}, эталонных ${r.traj.length}`
      + ` (совпадение ${rt.filter((k) => kt.has(k)).length})`);
    const matOk = (o.body.mat || '') === (r.mat || '');
    if (matOk) okMat++;
    else console.log(`${base} uid=${r.uid}: материал — наш «${o.body.mat}», эталон «${r.mat}»`);

    // габарит протянутого тела
    const sw = sweep(sampleChain(ourProf, { closed: true }), sampleChain(ourTraj, { closed: false }));
    const ext = sweepExtent(sw);
    const refG = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
    if (r.gmin && r.gmax) {
      const [gx0, gy0, gz0] = r.gmin.split(';').map(Number);
      const [gx1, gy1, gz1] = r.gmax.split(';').map(Number);
      Object.assign(refG, { x0: gx0, y0: gy0, z0: gz0, x1: gx1, y1: gy1, z1: gz1 });
    }
    if (ext) {
      const dxy = Math.max(
        Math.abs(ext.gmin.x - refG.x0), Math.abs(ext.gmax.x - refG.x1),
        Math.abs(ext.gmin.y - refG.y0), Math.abs(ext.gmax.y - refG.y1),
      );
      const dz = Math.max(Math.abs(ext.gmin.z - refG.z0), Math.abs(ext.gmax.z - refG.z1));
      if (dxy < 0.01) okXY++;
      else console.log(`${base} uid=${r.uid}: габарит XY — наш `
        + `[${ext.gmin.x.toFixed(2)}..${ext.gmax.x.toFixed(2)}, ${ext.gmin.y.toFixed(2)}..${ext.gmax.y.toFixed(2)}], эталон `
        + `[${refG.x0}..${refG.x1}, ${refG.y0}..${refG.y1}] (Δ=${dxy.toFixed(2)})`);
      if (dz < 0.01) okZ++;
      else console.log(`${base} uid=${r.uid}: высота Z — наша `
        + `[${ext.gmin.z.toFixed(2)}..${ext.gmax.z.toFixed(2)}], эталон `
        + `[${refG.z0}..${refG.z1}] (Δ=${dz.toFixed(2)}; профиль по y: ${profY(ourProf)})`);
    }
  }
}

console.log(`\nтело по траектории: узлов ${total} (нашли ${okNodes}); `
  + `профиль ${okProf}/${total}; траектория ${okTraj}/${total}; материал ${okMat}/${total}; `
  + `габарит XY ${okXY}/${total}; высота Z ${okZ}/${total}`);
