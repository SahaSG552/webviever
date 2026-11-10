// tools/b3d-panels-cmp.mjs — сверка СОДЕРЖИМОГО панелей импорта с эталоном.
//
// Дерево сверено отдельно (b3d-corpus-tree.mjs). Здесь — то, что внутри
// <panel>: толщина, front/tex, материал, контур, кромки (<butt>), пазы
// (<cut>) и отверстия (<h src="engine|furn|own">).
//
// Запуск: node tools/b3d-panels-cmp.mjs [--dir <папка>] [--only A,B] [--maxmb N] [--deep]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { refTree, cp1251Lossy } from './refcmp.mjs';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const ONLY = arg('--only', '') ? arg('--only', '').split(',').map((s) => s.trim().toLowerCase()) : null;

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

/** Панели эталона: плоский список {uid, name, attrs, butts[], cuts[], holes[]} в порядке XML. */
function refPanels(xml) {
  const out = [];
  const attrsOf = (s) => {
    const o = {};
    for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
    return o;
  };
  // Ближайший открывающий <node …> перед позицией (self-closing пропускаем).
  const parentNodeAt = (pos) => {
    let best = null;
    const re = /<node\b([^>]*?)(\/?)>/g;
    let m;
    while ((m = re.exec(xml)) && m.index < pos) {
      if (m[2] === '/') continue;                 // <node …/> — детей нет
      best = attrsOf(m[1]);
    }
    return best || {};
  };
  const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) {
    const attrs = attrsOf(pm[1]);
    const inner = pm[2];
    // «голова» панели — до первого вложенного раздела (butts/cuts/plastics/holes)
    const head = inner.split(/<(butts|cuts|plastics|holes|elastic)\b/)[0];
    const cm = /<contour\b([^>]*)>([\s\S]*?)<\/contour>/.exec(head);
    const elems = cm ? [...cm[2].matchAll(/<e\b([^>]*)\/>/g)].map((e) => attrsOf(e[1])) : [];
    const butts = [...inner.matchAll(/<butt\b([^>]*)\/>/g)].map((b) => attrsOf(b[1]));
    const cuts = [...inner.matchAll(/<cut\b([^>]*)>/g)].map((b) => attrsOf(b[1]));
    const holes = [...inner.matchAll(/<h\b([^>]*)\/>/g)].map((b) => attrsOf(b[1]));
    const par = parentNodeAt(pm.index);
    out.push({
      uid: par.uid || '', name: par.name || '', attrs, butts, cuts, holes, elems,
    });
  }
  return out;
}

/** Плоский список панелей нашего дерева (в порядке дерева). */
function ourPanels(node, acc = []) {
  if (node.panel) acc.push(node);
  for (const c of node.children || []) ourPanels(c, acc);
  return acc;
}

const tally = {};
const bump = (k, n = 1) => { tally[k] = (tally[k] || 0) + n; };
const near = (a, b, eps = 0.01) => Math.abs(Number(a) - Number(b)) <= eps;

let tPanels = 0; let tButts = 0; let tCuts = 0; let tHoles = 0;
let tOurHoles = 0; let tHitH = 0; let tMissH = 0; let tSpurH = 0;
const missList = []; const spurList = [];
const missKinds = new Map(); const spurKinds = new Map();
let DETAIL = 0;
const filesBad = [];

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  const buf = new Uint8Array(fs.readFileSync(file));
  let ours;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    const tree = parseRecords(payload);
    ours = ourPanels(toViewerModel(tree.roots).root);
  } catch (e) { console.log(`!! ${base}: ${e.message}`); continue; }
  const fHit0 = tHitH; const fMiss0 = tMissH; const fSpur0 = tSpurH; const fRef0 = tHoles;
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const refs = refPanels(xml);
  tPanels += refs.length;

  // сопоставление панелей по порядку (дерево сверено отдельно — порядок совпадает)
  const n = Math.min(ours.length, refs.length);
  if (ours.length !== refs.length) { bump('панелей: всего'); filesBad.push(`${base}(${ours.length}≠${refs.length})`); }
  for (let i = 0; i < n; i++) {
    const a = ours[i]; const b = refs[i];
    const A = a.panel; const B = b.attrs;
    if (!near(A.thickness, B.thickness ?? 0)) bump('толщина');
    if (String(A.front ?? '') !== String(B.front ?? '')) bump('front');
    if (String(A.tex ?? '') !== String(B.tex ?? '')) bump('tex');
    if (cp1251Lossy(A.mat ?? '') !== cp1251Lossy(B.mat ?? '')) bump('материал');
    const ourElems = (A.contour && A.contour.elems) || [];
    if (ourElems.length !== b.elems.length) bump('контур: число элементов');
    const ourButts = A.butts || [];
    if (ourButts.length !== b.butts.length) bump('кромки: число');
    tButts += b.butts.length;
    for (let i = 0; i < Math.min(ourButts.length, b.butts.length); i++) {
      const x = ourButts[i]; const y = b.butts[i];
      if (cp1251Lossy(x.mat || '') !== cp1251Lossy(y.mat || '')) bump('кромка: марка');
      if (String(x.matArt ?? '') !== String(y.matArt ?? '')) bump('кромка: арт');
      if (String(x.sign ?? '') !== String(y.sign ?? '')) bump('кромка: знак');
      if (!near(x.thick, y.thick ?? 0)) bump('кромка: толщина');
      if (!near(x.width, y.width ?? 0)) bump('кромка: ширина');
      if (!near(x.elem, y.elem ?? 0)) bump('кромка: элемент');
      if (!near(x.allow, y.allow ?? 0)) bump('кромка: допуск');
      if (!near(x.over, y.over ?? 0)) bump('кромка: напуск');
      if (!!x.clip !== (y.clip === '1')) bump('кромка: clip');
      if (x.len !== undefined && !near(x.len, y.len ?? 0)) bump('кромка: длина');
    }
    const ourCuts = A.cuts || [];
    if (ourCuts.length !== b.cuts.length) bump('пазы: число');
    tCuts += b.cuts.length;
    const ourHoles = A.holes || [];
    tHoles += b.holes.length;
    const bySrc = { engine: 0, furn: 0, own: 0 };
    for (const h of b.holes) bySrc[h.src] = (bySrc[h.src] || 0) + 1;
    bump('отверстия: engine', bySrc.engine);
    bump('отверстия: furn', bySrc.furn);
    bump('отверстия: own', bySrc.own);
    if (ourHoles.length !== b.holes.length) bump('отверстия: число');
    // сверка отверстий по (x,y,диаметр)
    const hkey = (h) => `${Number(h.x).toFixed(1)},${Number(h.y).toFixed(1)},${Number(h.d).toFixed(1)}`;
    const refH = new Map();
    for (const h of b.holes) refH.set(hkey(h), h);
    const ourH = new Set(ourHoles.map(hkey));
    tOurHoles += ourHoles.length;
    for (const k of ourH) if (refH.has(k)) tHitH++; else {
      tSpurH++;
      const h = ourHoles.find((x) => hkey(x) === k);
      const sk = `d=${h.d} dz=${h.dz} depth=${h.depth} mode=${h.mode}`;
      spurKinds.set(sk, (spurKinds.get(sk) || 0) + 1);
      if (has('--full') || spurList.length < 12) spurList.push(`${base} uid=${b.uid} ${k} dz=${h.dz} depth=${h.depth} fast=${h.fast}`);
    }
    for (const k of refH.keys()) if (!ourH.has(k)) {
      tMissH++;
      const h = refH.get(k);
      const mk = `d=${h.d} dz=${h.dz} depth=${h.depth} mode=${h.mode}`;
      missKinds.set(mk, (missKinds.get(mk) || 0) + 1);
      if (has('--full') || missList.length < 12) missList.push(`${base} uid=${b.uid} ${k} mode=${h.mode} depth=${h.depth} dz=${h.dz} fast=${h.fast}`);
    }
    if (has('--detail')) {
      const lim = Number(arg('--detail', '3'));
      if (DETAIL < lim) {
        DETAIL++;
        console.log(`\n--- ${base} uid=${b.uid} name=${JSON.stringify(b.name)}`);
        console.log(`    XML panel: ${JSON.stringify(B)}`);
        console.log(`    наш panel: thickness=${A.thickness} front=${A.front} tex=${A.tex} mat=${JSON.stringify(A.mat)}`);
        console.log(`    контур XML (${b.elems.length}): ${b.elems.slice(0, 4).map((e) => JSON.stringify(e)).join(' ')}`);
        console.log(`    контур наш (${ourElems.length}): ${ourElems.slice(0, 4).map((e) => JSON.stringify(e)).join(' ')}`);
        console.log(`    кромки XML (${b.butts.length}): ${b.butts.slice(0, 2).map((e) => JSON.stringify(e)).join(' ')}`);
        console.log(`    кромки наш (${ourButts.length}): ${ourButts.slice(0, 2).map((e) => JSON.stringify(e)).join(' ')}`);
        console.log(`    пазы XML (${b.cuts.length}): ${b.cuts.slice(0, 2).map((e) => JSON.stringify(e)).join(' ')}`);
        console.log(`    пазы наш (${ourCuts.length}): ${ourCuts.slice(0, 2).map((e) => JSON.stringify(e)).join(' ')}`);
      }
    }
  }
  const fRef = tHoles - fRef0;
  const fHit = tHitH - fHit0;
  const fMiss = tMissH - fMiss0;
  const fSpur = tSpurH - fSpur0;
  if (fRef) {
    console.log(`  ${base}: отверстий ${fRef} → совпало ${fHit}, нет ${fMiss}, лишних ${fSpur} ` +
      `(полнота ${Math.round((fHit / fRef) * 1000) / 10} %, точность ${fHit + fSpur ? Math.round((fHit / (fHit + fSpur)) * 1000) / 10 : 100} %)`);
  }
}

console.log('=== Сверка содержимого панелей с эталоном');
console.log(`панелей в эталоне: ${tPanels}, кромок ${tButts}, пазов ${tCuts}, отверстий ${tHoles}`);
console.log(`наши отверстия: ${tOurHoles} → совпало ${tHitH}, не найдено ${tMissH}, лишних ${tSpurH} ` +
  `(полнота ${tHoles ? Math.round((tHitH / tHoles) * 1000) / 10 : 0} %, точность ${tHitH + tSpurH ? Math.round((tHitH / (tHitH + tSpurH)) * 1000) / 10 : 0} %)`);
console.log('\nрасхождения (накопительно):');
for (const [k, v] of Object.entries(tally).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${v}`);
if (missList.length) { console.log('\nне найдены (эталон → нет в импорте):'); for (const m of missList) console.log('  ' + m); }
if (spurList.length) { console.log('\nлишние (импорт → нет в эталоне):'); for (const s of spurList) console.log('  ' + s); }
if (spurKinds.size) {
  console.log('\nлишние по признакам:');
  for (const [k, n] of [...spurKinds.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  ×${n}  ${k}`);
}
if (missKinds.size) {
  console.log('\nне найденные по признакам:');
  for (const [k, n] of [...missKinds.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  ×${n}  ${k}`);
}
if (filesBad.length) console.log(`\nразное число панелей: ${filesBad.join(', ')}`);
