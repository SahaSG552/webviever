// tools/b3d-extrusion-fields.mjs — правило распознавания полей записи экструзии.
//
// Проверяет гипотезы по корпусу:
//   H1: длина тела = float-поле, стоящее НЕПОСРЕДСТВЕННО перед blob'ом сечения;
//   H2: сечение = последний blob записи;
//   H3: материал = строковое поле с «\r» (марка\рАрт).
//
// Запуск: node tools/b3d-extrusion-fields.mjs [--only A,B] [--maxmb N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob, primExtent } = await import(mod('geom.js'));
const { objectType, childListKid, modelRootIndex } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const ONLY = (arg('--only', '') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const MAXMB = Number(arg('--maxmb', '200'));
const SHOW = Number(arg('--show', '0'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY.length ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

function modelNodes(roots) {
  const kids = (roots && roots[0] && roots[0].kids) || [];
  const mi = modelRootIndex(roots, {});
  const branch = mi >= 0 ? kids[mi] : null;
  const out = [];
  const visit = (rec) => {
    const t = objectType(rec);
    if (t) out.push({ rec, type: t });
    const lk = childListKid(rec);
    if (lk) for (const ch of lk.kids) visit(ch);
  };
  if (branch) for (const ch of branch.kids || []) visit(ch);
  return out;
}

/** Эталон: узлы extrusion в порядке документа → thick и bbox контура. */
function refExtrusions(xml) {
  const out = [];
  for (const m of xml.matchAll(/<node type="extrusion"([^>]*)>([\s\S]*?)<\/node>/g)) {
    const attrs = {};
    for (const a of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    const body = /<body\b([^>]*)>/.exec(m[2]);
    const battrs = {};
    if (body) for (const a of body[1].matchAll(/([\w-]+)="([^"]*)"/g)) battrs[a[1]] = a[2];
    const cm = /<contour\b[^>]*>([\s\S]*?)<\/contour>/.exec(m[2]);
    const elems = cm ? [...cm[1].matchAll(/<e\b([^>]*)\/>/g)].map((e) => {
      const o = {};
      for (const a of e[1].matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
      return o;
    }) : [];
    out.push({ thick: battrs.thick, mat: battrs.mat, elems: elems.length, attrs });
  }
  return out;
}

const tally = { total: 0, h1: 0, h2: 0, h3: 0, noBlob: 0, multiBlob: 0 };
let shown = 0;

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  let nodes;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    nodes = modelNodes(parseRecords(payload).roots);
  } catch (e) { continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const refs = refExtrusions(xml);
  const ours = nodes.filter((n) => n.type === 'extrusion');
  let h1 = 0; let h2 = 0; let h3 = 0;
  for (let i = 0; i < Math.min(ours.length, refs.length); i++) {
    const kids = ours[i].rec.kids || [];
    const b = refs[i];
    const refThick = Number(b.thick);
    tally.total++;
    // H2: сечение = последний blob
    let lastBlob = -1;
    let blobCount = 0;
    for (let k = 0; k < kids.length; k++) {
      if (kids[k].type !== 7 || !kids[k].raw) continue;
      blobCount++;
      lastBlob = k;
    }
    if (!blobCount) { tally.noBlob++; continue; }
    if (blobCount > 1) tally.multiBlob++;
    // H1: float непосредственно перед последним blob'ом
    let prev = lastBlob - 1;
    while (prev >= 0 && kids[prev].type !== 5 && kids[prev].type !== 10) prev--;
    const cand = prev >= 0 ? kids[prev].v : undefined;
    if (typeof cand === 'number' && Math.abs(cand - refThick) < 0.01) { h1++; tally.h1++; }
    // H2: контур последнего blob'а против эталонного числа элементов
    const pr = decodeBlob(kids[lastBlob].raw);
    if (pr && pr.length === b.elems) { h2++; tally.h2++; }
    // H3: материал — строка с «\r»
    const matStr = kids.find((k) => k.type === 6 && typeof k.v === 'string' && k.v.includes('\r'));
    if (matStr) { h3++; tally.h3++; }
    if (shown < SHOW) {
      shown++;
      console.log(`  ${base} #${i}: длина-кандидат ${cand} / эталон ${refThick}; blob'ов ${blobCount} (последний idx ${lastBlob}), примитивов ${pr ? pr.length : 0} / эталон ${b.elems}`);
    }
  }
  if (ours.length) console.log(`  ${base}: ${ours.length} экструзий, H1 ${h1}, H2 ${h2}, H3 ${h3}`);
}

console.log(`\nвсего ${tally.total}: H1 (float перед blob) ${tally.h1}, H2 (последний blob = сечение) ${tally.h2}, H3 (материал со \\r) ${tally.h3}`);
console.log(`записей без blob: ${tally.noBlob}, с несколькими blob: ${tally.multiBlob}`);
