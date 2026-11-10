// tools/b3d-draft-model-census.mjs — СВОДНАЯ ПЕРЕПИСЬ сущностей: наш импорт .b3d
// против эталонного model.xml, по файлам и по типам.
//
// Для каждого файла с эталоном:
//   • наши узлы дерева модели, сгруппированные по типу (по коду класса);
//   • эталонные <node type="…"> из model.xml;
//   • расхождения по числу.
//
// Запуск: node tools/b3d-draft-model-census.mjs [--maxmb N] [--only A,B]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { objectType, childListKid, modelRootIndex } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const ONLY = (arg('--only', '') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const MAXMB = Number(arg('--maxmb', '200'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY.length ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

function modelRecords(roots) {
  const kids0 = (roots && roots[0] && roots[0].kids) || [];
  const mi = modelRootIndex(roots, {});
  const branch = mi >= 0 ? kids0[mi] : null;
  const out = [];
  const visit = (rec) => {
    const t = objectType(rec);
    if (t) out.push({ rec, type: t });
    const lk = childListKid(rec);
    if (lk) for (const c of lk.kids) visit(c);
  };
  if (branch) for (const c of branch.kids || []) visit(c);
  return out;
}

function refTypes(xml) {
  const m = new Map();
  for (const mm of xml.matchAll(/<node type="([\w]+)"/g)) m.set(mm[1], (m.get(mm[1]) || 0) + 1);
  return m;
}

const tot = { ours: new Map(), ref: new Map(), files: 0, mism: 0 };
const perFile = [];

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) { console.log(`${base}: эталон нет — пропуск`); continue; }
  let nodes;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    nodes = modelRecords(parseRecords(payload).roots);
  } catch (e) { console.log(`${base}: ОШИБКА ${e.message}`); continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const refs = refTypes(xml);
  const ours = new Map();
  for (const n of nodes) ours.set(n.type, (ours.get(n.type) || 0) + 1);

  const types = new Set([...ours.keys(), ...refs.keys()]);
  const diffs = [];
  for (const t of types) {
    const a = ours.get(t) || 0, b = refs.get(t) || 0;
    if (a !== b) diffs.push(`${t}: наши ${a} / эталон ${b}`);
    tot.ours.set(t, (tot.ours.get(t) || 0) + a);
    tot.ref.set(t, (tot.ref.get(t) || 0) + b);
  }
  tot.files++;
  if (diffs.length) tot.mism++;
  perFile.push({ base, ours, refs, diffs });
  console.log(`${base}: узлов ${nodes.length}; расхождений по типам ${diffs.length}${diffs.length ? ' → ' + diffs.join('; ') : ''}`);
}

console.log(`\n=== ИТОГ по ${tot.files} файлам (с эталоном); файлов с расхождениями: ${tot.mism} ===`);
const types = new Set([...tot.ours.keys(), ...tot.ref.keys()]);
console.log('  тип'.padEnd(12) + 'наши'.padStart(9) + 'эталон'.padStart(9) + '  Δ');
for (const t of [...types].sort()) {
  const a = tot.ours.get(t) || 0, b = tot.ref.get(t) || 0;
  console.log(`  ${t.padEnd(12)}${String(a).padStart(9)}${String(b).padStart(9)}  ${a - b === 0 ? '—' : (a - b > 0 ? '+' : '') + (a - b)}`);
}
