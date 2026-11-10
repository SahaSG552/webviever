// tools/b3d-draft-verify.mjs — сверка ЧЕРТЁЖНЫХ сущностей импорта (.b3d) с эталоном.
//
// Проверяется PRODUCTION-код (toViewerModel → node.body), а не копия правил:
//   • limits     → w/h/d (габаритная рамка / линия стыка);
//   • size3d     → size/len/val (размер);
//   • line3d     → p1/p2 (отрезок);
//   • contour3d  → контур (текст);
//   • visible    → признак видимости.
//
// Запуск: node tools/b3d-draft-verify.mjs [--maxmb N] [--only A,B]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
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

/** Узлы дерева модели нужного типа (в порядке обхода). */
function pick(node, type, out = []) {
  if (!node) return out;
  if (node.type === type) out.push(node);
  for (const c of node.children || []) pick(c, type, out);
  return out;
}

/** Эталонные узлы типа (атрибуты node + body). */
function refNodes(xml, type) {
  const out = [];
  const re = new RegExp(`<node type="${type}"([^>]*)>`, 'g');
  let m;
  while ((m = re.exec(xml))) {
    const attrs = {};
    for (const a of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    const tail = xml.slice(m.index + m[0].length, m.index + m[0].length + 800);
    const bm = /<body\b([^>]*)>/.exec(tail);
    const body = {};
    if (bm) for (const a of bm[1].matchAll(/([\w-]+)="([^"]*)"/g)) body[a[1]] = a[2];
    const lm = /<line p1="([^"]*)" p2="([^"]*)"/.exec(tail);
    out.push({ attrs, body, line: lm ? { p1: lm[1], p2: lm[2] } : null });
  }
  return out;
}

const near = (a, b) => Math.abs(a - b) < 0.02;
const stat = { limits: 0, limitsBad: 0, size: 0, sizeBad: 0, line: 0, lineBad: 0, cont: 0, contBad: 0, vis: 0, visBad: 0 };
const badEx = [];

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  let model;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    model = toViewerModel(parseRecords(payload).roots);
  } catch (e) { console.log(`${base}: ОШИБКА ${e.message}`); continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));

  // --- limits ---
  const ourL = pick(model.root, 'limits');
  const refL = refNodes(xml, 'limits');
  for (let i = 0; i < Math.min(ourL.length, refL.length); i++) {
    stat.limits++;
    const b = ourL[i].body || {};
    const r = refL[i].body;
    if (!near(b.w, Number(r.w)) || !near(b.h, Number(r.h)) || !near(b.d, Number(r.d))) {
      stat.limitsBad++;
      if (badEx.length < 10) badEx.push(`${base} limits #${i}: наши ${b.w}×${b.h}×${b.d}, эталон ${r.w}×${r.h}×${r.d}`);
    }
    // видимость
    stat.vis++;
    const rv = refL[i].attrs.visible || '1';
    if ((ourL[i].visible || '1') !== rv) {
      stat.visBad++;
      if (badEx.length < 10) badEx.push(`${base} limits #${i} visible: наш ${ourL[i].visible}, эталон ${rv}`);
    }
  }

  // --- size3d ---
  const ourS = pick(model.root, 'size3d');
  const refS = refNodes(xml, 'size3d');
  for (let i = 0; i < Math.min(ourS.length, refS.length); i++) {
    stat.size++;
    const b = ourS[i].body || {};
    const r = refS[i].body;
    if (!near(b.size, Number(r.size)) || !near(b.len, Number(r.len)) || !near(b.val, Number(r.val))) {
      stat.sizeBad++;
      if (badEx.length < 10) badEx.push(`${base} size3d #${i}: наши ${b.size}/${b.len}/${b.val}, эталон ${r.size}/${r.len}/${r.val}`);
    }
  }

  // --- line3d ---
  const ourL3 = pick(model.root, 'line3d');
  const refL3 = refNodes(xml, 'line3d');
  for (let i = 0; i < Math.min(ourL3.length, refL3.length); i++) {
    if (!refL3[i].line) continue;
    stat.line++;
    const ln = (ourL3[i].body || {}).line;
    if (!ln) { stat.lineBad++; continue; }
    const p1 = refL3[i].line.p1.split(';').map(Number);
    const p2 = refL3[i].line.p2.split(';').map(Number);
    const ok = near(ln.p1.x, p1[0]) && near(ln.p1.y, p1[1]) && near(ln.p1.z, p1[2])
      && near(ln.p2.x, p2[0]) && near(ln.p2.y, p2[1]) && near(ln.p2.z, p2[2]);
    if (!ok) {
      stat.lineBad++;
      if (badEx.length < 10) badEx.push(`${base} line3d #${i}: наши ${JSON.stringify(ln)}, эталон ${refL3[i].line.p1} → ${refL3[i].line.p2}`);
    }
  }

  // --- contour3d ---
  const ourC = pick(model.root, 'contour3d');
  const refC = refNodes(xml, 'contour3d');
  for (let i = 0; i < Math.min(ourC.length, refC.length); i++) {
    stat.cont++;
    const c = (ourC[i].body || {}).contour;
    const elems = (c && c.elems) || [];
    const lines = elems.filter((e) => e.t === 'line').length;
    if (!lines) { stat.contBad++; }
  }
}

const P = (a, b) => `${a}/${b} (${b ? ((a / b) * 100).toFixed(1) : '—'} %)`;
console.log('=== сверка чертёжных сущностей (production-код) ===');
console.log(`  limits    w/h/d:  ${P(stat.limits - stat.limitsBad, stat.limits)}`);
console.log(`  limits    visible:${P(stat.vis - stat.visBad, stat.vis)}`);
console.log(`  size3d    s/l/v:  ${P(stat.size - stat.sizeBad, stat.size)}`);
console.log(`  line3d    p1/p2:  ${P(stat.line - stat.lineBad, stat.line)}`);
console.log(`  contour3d контур: ${P(stat.cont - stat.contBad, stat.cont)}`);
if (badEx.length) {
  console.log('\n--- расхождения ---');
  for (const b of badEx) console.log('  ' + b);
}
