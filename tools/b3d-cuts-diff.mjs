// tools/b3d-cuts-diff.mjs — построчная сверка ПАЗОВ импорта с эталоном model.xml.
//
// Печатает по каждой панели: атрибуты пазов эталона (<cut ...>) и наши пазы
// (имя, знак, габарит профиля/траектории), чтобы видеть, где расходится число
// пазов и по каким признакам их различать.
//
// Запуск:
//   node tools/b3d-cuts-diff.mjs                      # весь корпус
//   node tools/b3d-cuts-diff.mjs --only lercom1055    # один файл
//   node tools/b3d-cuts-diff.mjs --limit 20           # сколько панелей печатать
//   node tools/b3d-cuts-diff.mjs --summary            # только сводка по файлам

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { decodeEntities } from './refcmp.mjs';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const ONLY = (arg('--only', '') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const LIMIT = Number(arg('--limit', '10'));
const SUMMARY = argv.includes('--summary');
const MAXMB = Number(arg('--maxmb', '200'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY.length ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

/** Панели эталона: плоский список {uid, name, attrs, cuts[]} в порядке XML. */
function refPanels(xml) {
  const out = [];
  const attrsOf = (s) => {
    const o = {};
    for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
    return o;
  };
  const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) {
    const attrs = attrsOf(pm[1]);
    const inner = pm[2];
    const cuts = [];
    const cutRe = /<cut\b([^>]*)>([\s\S]*?)<\/cut>/g;
    let cm;
    while ((cm = cutRe.exec(inner))) {
      const o = attrsOf(cm[1]);
      const body = cm[2];
      for (const tag of ['traj', 'prof']) {
        const seg = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`).exec(body);
        o[tag] = seg ? [...seg[1].matchAll(/<e\b([^>]*)\/?>/g)].map((e) => attrsOf(e[1])) : null;
      }
      cuts.push(o);
    }
    out.push({ uid: attrs.uid || '', name: attrs.name || '', attrs, cuts });
  }
  return out;
}

function ourPanels(node, acc = []) {
  if (node.panel) acc.push(node);
  for (const c of node.children || []) ourPanels(c, acc);
  return acc;
}

/** Габарит контура вьюера ({ccw, elems}): {x0,y0,x1,y1}. */
function bb(elems) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  const put = (x, y) => {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  };
  for (const e of elems || []) {
    if (e.t === 'line' || e.t === 'arc') {
      put(e.p1.x, e.p1.y);
      put(e.p2.x, e.p2.y);
    } else if (e.t === 'circle') {
      put(e.c.x - e.r, e.c.y - e.r);
      put(e.c.x + e.r, e.c.y + e.r);
    }
  }
  if (!isFinite(x0)) return null;
  return { x0, y0, x1, y1 };
}
const fmt = (v) => (v === undefined || v === null || v === '' ? '—' : v);
const bbs = (c) => {
  const p = bb(c.prof && c.prof.elems);
  const t = bb(c.traj && c.traj.elems);
  const f = (b) => (b ? `${b.x0.toFixed(1)}..${b.x1.toFixed(1)}/${b.y0.toFixed(1)}..${b.y1.toFixed(1)}` : '—');
  return `prof[${f(p)}] traj[${f(t)}]`;
};

/** Габарит элементов эталона: {x0,y0,x1,y1}. */
function refBB(elems) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  const put = (x, y) => {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  };
  const pt = (s) => (s ? s.split(';').map(Number) : null);
  for (const e of elems || []) {
    if (e.t === 'line' || e.t === 'arc') {
      const p1 = pt(e.p1); const p2 = pt(e.p2);
      if (p1) put(p1[0], p1[1]);
      if (p2) put(p2[0], p2[1]);
    } else if (e.t === 'circle') {
      const c = pt(e.c); const r = Number(e.r || 0);
      if (c) { put(c[0] - r, c[1] - r); put(c[0] + r, c[1] + r); }
    }
  }
  if (!isFinite(x0)) return null;
  return { x0, y0, x1, y1 };
}
const refBBs = (elems) => {
  const b = refBB(elems);
  return b ? `${b.x0.toFixed(1)}..${b.x1.toFixed(1)}/${b.y0.toFixed(1)}..${b.y1.toFixed(1)}` : '—';
};
/** Габарит контура вьюера → строка. */
const ourBBs = (cont) => {
  const b = bb(cont && cont.elems);
  return b ? `${b.x0.toFixed(1)}..${b.x1.toFixed(1)}/${b.y0.toFixed(1)}..${b.y1.toFixed(1)}` : '—';
};
const nearB = (a, b) => {
  if (!a || !b) return a === b || (!a && !b);
  return Math.abs(a.x0 - b.x0) <= 0.05 && Math.abs(a.y0 - b.y0) <= 0.05 &&
         Math.abs(a.x1 - b.x1) <= 0.05 && Math.abs(a.y1 - b.y1) <= 0.05;
};
const lossy = (s) => String(s ?? '').replace(/[^\x20-\x7E]/g, '?');

let printed = 0;
const fileRows = [];
const kinds = new Map();
const tally = { name: 0, sign: 0, traj: 0, prof: 0, type: 0, front: 0, thick: 0, panels: 0, cuts: 0, w: 0, d: 0, withP: 0, ptype: 0, ang: 0, r: 0, off: 0, off2: 0, pname: 0, psign: 0, signformula: 0, frag: 0, extra: 0 };

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  let ours;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    const tree = parseRecords(payload);
    ours = ourPanels(toViewerModel(tree.roots).root);
  } catch (e) {
    console.log(`!! ${base}: ${e.message}`);
    continue;
  }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const refs = refPanels(xml);
  let bad = 0;
  let refTotal = 0;
  let ourTotal = 0;
  for (let i = 0; i < Math.min(ours.length, refs.length); i++) {
    const a = ours[i];
    const b = refs[i];
    const ourCuts = a.panel.cuts || [];
    const refCuts = b.cuts || [];
    refTotal += refCuts.length;
    ourTotal += ourCuts.length;
    tally.cuts += refCuts.length;
    if (ourCuts.length !== refCuts.length) bad++;
    // содержательная сверка (по порядку пазов)
    const n = Math.min(ourCuts.length, refCuts.length);
    const diffs = [];
    for (let j = 0; j < n; j++) {
      const x = ourCuts[j];
      const y = refCuts[j];
      if (lossy(x.name) !== lossy(y.name || '')) { tally.name++; diffs.push(`  [${j}] имя: наше ${JSON.stringify(x.name)} / эталон ${JSON.stringify(y.name || '')}`); }
      if (lossy(x.sign) !== lossy(y.sign || '')) { tally.sign++; diffs.push(`  [${j}] знак: наше ${JSON.stringify(x.sign)} / эталон ${JSON.stringify(y.sign || '')}`); }
      const hasTraj = !!(x.traj && (x.traj.elems || []).length);
      const refHasTraj = !!(y.traj && y.traj.length);
      if (hasTraj !== refHasTraj) { tally.traj++; diffs.push(`  [${j}] траектория: наше ${hasTraj ? 'есть' : 'нет'} / эталон ${refHasTraj ? 'есть' : 'нет'}`); }
      if (!nearB(bb(x.prof && x.prof.elems), refBB(y.prof))) {
        tally.prof++;
        diffs.push(`  [${j}] профиль: наше ${ourBBs(x.prof)} / эталон ${refBBs(y.prof)}`);
      }
      const ourType = String(x.type ?? '0');
      if (ourType !== String(y.type ?? '0')) { tally.type++; diffs.push(`  [${j}] type: наше ${ourType} / эталон ${y.type ?? '0'}`); }
      if (String(x.front ?? '') !== String(y.front ?? '')) { tally.front++; diffs.push(`  [${j}] front: наше ${x.front} / эталон ${y.front ?? ''}`); }
      if (Math.abs(Number(x.thick ?? 0) - Number(y.thick ?? 0)) > 0.01) { tally.thick++; diffs.push(`  [${j}] thick: наше ${x.thick} / эталон ${y.thick ?? ''}`); }
      if (y.w !== undefined) {
        if (Math.abs(Number(x.w) - Number(y.w)) > 0.01) { tally.w++; diffs.push(`  [${j}] w: наше ${x.w} / эталон ${y.w}`); }
        if (Math.abs(Number(x.d) - Number(y.d)) > 0.01) { tally.d++; diffs.push(`  [${j}] d: наше ${x.d} / эталон ${y.d}`); }
        tally.withP++;
      }
      // ПАРАМЕТРЫ паза (pr.* экспортёра): пишутся только при наличии Params
      if (y.ptype !== undefined) {
        if (String(x.ptype) !== String(y.ptype)) { tally.ptype++; diffs.push(`  [${j}] ptype: наше ${x.ptype} / эталон ${y.ptype}`); }
      } else if (x.ptype !== undefined) {
        tally.ptype++; diffs.push(`  [${j}] ptype: наше ${x.ptype} / эталон — нет`);
      }
      for (const k of ['ang', 'r', 'off', 'off2']) {
        if (y[k] !== undefined) {
          if (Math.abs(Number(x[k]) - Number(y[k])) > 0.01) { tally[k]++; diffs.push(`  [${j}] ${k}: наше ${x[k]} / эталон ${y[k]}`); }
        } else if (x[k] !== undefined) {
          tally.extra++; diffs.push(`  [${j}] лишний ${k}: наше ${x[k]} / эталон — нет`);
        }
      }
      for (const k of ['pname', 'psign', 'signformula', 'frag']) {
        const rv = y[k] !== undefined ? decodeEntities(y[k]) : undefined;
        const ov = x[k] !== undefined && x[k] !== '' ? String(x[k]) : undefined;
        if (rv !== undefined) {
          if (lossy(ov || '') !== lossy(rv)) { tally[k]++; diffs.push(`  [${j}] ${k}: наше ${JSON.stringify(ov)} / эталон ${JSON.stringify(rv)}`); }
        } else if (ov !== undefined) {
          tally.extra++; diffs.push(`  [${j}] лишний ${k}: наше ${JSON.stringify(ov)} / эталон — нет`);
        }
      }
    }
    if (!diffs.length) continue;
    tally.panels++;
    if (SUMMARY || printed >= LIMIT) continue;
    printed++;
    console.log(`\n--- ${base} uid=${b.uid} name=${JSON.stringify(b.name)}  пазы: наши ${ourCuts.length}, эталон ${refCuts.length}`);
    for (const d of diffs.slice(0, 12)) console.log(d);
    if (diffs.length > 12) console.log(`  … ещё ${diffs.length - 12} расхождений`);
  }
  if (bad) fileRows.push(`  ${base}: панелей с расхождением ЧИСЛА ${bad}; всего пазов наши ${ourTotal} / эталон ${refTotal}`);
}

console.log('\n=== сводка по файлам (расхождения числа) ===');
for (const r of fileRows) console.log(r);
if (!fileRows.length) console.log('  нет');
console.log('\n=== содержательная сверка ===');
console.log(`  пазов в эталоне: ${tally.cuts}; панелей с расхождениями: ${tally.panels}`);
console.log(`  имя: ${tally.name}  знак: ${tally.sign}  траектория: ${tally.traj}  профиль: ${tally.prof}`);
console.log(`  type: ${tally.type}  front: ${tally.front}  thick: ${tally.thick}`);
console.log(`  w/d (у пазов с ptype, ${tally.withP}): w ${tally.w}, d ${tally.d}`);
console.log(`  ptype: ${tally.ptype}  ang: ${tally.ang}  r: ${tally.r}  off: ${tally.off}  off2: ${tally.off2}`);
console.log(`  pname: ${tally.pname}  psign: ${tally.psign}  signformula: ${tally.signformula}  frag: ${tally.frag}`);
console.log(`  лишние параметры (эталон их не пишет): ${tally.extra}`);
