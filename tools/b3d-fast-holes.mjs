// tools/b3d-fast-holes.mjs — корпусная сверка FAST у отверстий.
//
// Проверяет, что в выгруженном model.xml у каждого отверстия (<h>) есть
// атрибут fast — UID крепежа, которому отверстие принадлежит (экспортёр
// Базиса: A('fast', h.Fastener.UID)). Раньше атрибут терялся при сериализации:
// 'fast' входит в список производных ключей узла (DERIVED), поэтому
// passthrough() его отбрасывал.
//
// Сверяем с эталоном model.xml: число отверстий и набор fast по панелям.
//
// Запуск:
//   node tools/b3d-fast-holes.mjs                       # весь корпус
//   node tools/b3d-fast-holes.mjs --dir <папка> --only A,B --limit N

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', p)).href;

const { parseContainer, inflatePayload } = await import(mod('b3d/container.js'));
const { parseRecords } = await import(mod('b3d/records.js'));
const { toViewerModel } = await import(mod('b3d/adapter.js'));
const { serializeModel } = await import(mod('modelxml.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const ONLY = (arg('--only', '') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const LIMIT = Number(arg('--limit', '0'));
const MAXMB = Number(arg('--maxmb', '200'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY.length ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

/** Отверстиния панелей из XML: [{fast, x, y, z}] по панелям (массив массивов). */
function holesByPanel(xml) {
  const panels = [];
  const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) {
    const holes = [];
    for (const hm of pm[2].matchAll(/<h\b([^>]*)\/>/g)) {
      const a = {};
      for (const m of hm[1].matchAll(/([\w-]+)="([^"]*)"/g)) a[m[1]] = m[2];
      holes.push(a);
    }
    panels.push(holes);
  }
  return panels;
}

/** UID крепежей файла (узлы типа fastener). */
function fastenerUids(root) {
  const out = new Set();
  const walk = (n) => {
    if (n.type === 'fastener' && n.uid !== undefined) out.add(String(n.uid));
    for (const k of n.children || []) walk(k);
  };
  walk(root);
  return out;
}

let tOurs = 0; let tRef = 0; let tNoFast = 0; let tUnknown = 0; let tPanels = 0; let tPanelsDiff = 0;
let shown = 0;
const badFiles = [];

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  let model; let xml;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    model = toViewerModel(parseRecords(payload).roots);
    xml = serializeModel(model);
  } catch (e) {
    console.log(`!! ${base}: ${e.message}`);
    continue;
  }
  const ours = holesByPanel(xml);
  const ref = holesByPanel(new TextDecoder('windows-1251').decode(fs.readFileSync(refFile)));
  const uids = fastenerUids(model.root);

  let noFast = 0; let unknown = 0; let panelsDiff = 0;
  for (const holes of ours) {
    for (const h of holes) {
      tOurs++;
      if (h.fast === undefined) { noFast++; tNoFast++; continue; }
      if (!uids.has(String(h.fast))) { unknown++; tUnknown++; }
    }
  }
  for (const holes of ref) tRef += holes.length;
  for (let i = 0; i < Math.max(ours.length, ref.length); i++) {
    const a = (ours[i] || []).map((h) => String(h.fast ?? '')).sort();
    const b = (ref[i] || []).map((h) => String(h.fast ?? '')).sort();
    if (a.join(',') !== b.join(',')) panelsDiff++;
  }
  tPanels += Math.max(ours.length, ref.length);
  tPanelsDiff += panelsDiff;
  const bad = noFast > 0;
  if (bad) badFiles.push(base);
  if (shown < LIMIT || bad) {
    shown++;
    console.log(`  ${base}: отверстий наши ${tOurs === 0 ? 0 : ours.reduce((s, h) => s + h.length, 0)} / эталон ${ref.reduce((s, h) => s + h.length, 0)}; без fast ${noFast}; fast не найден среди крепежа ${unknown}; панелей с отличием fast ${panelsDiff} ${bad ? '❌' : '✅'}`);
  }
}

console.log('\n=== ИТОГ ===');
console.log(`  файлов: ${files.length}, панелей: ${tPanels}`);
console.log(`  отверстий: наши ${tOurs}, эталон ${tRef}`);
console.log(`  БЕЗ fast (ошибка сериализации): ${tNoFast}`);
console.log(`  fast не найден среди крепежа файла: ${tUnknown}`);
console.log(`  панелей, где набор fast отличается от эталона: ${tPanelsDiff}`);
if (badFiles.length) console.log(`  файлы с отверстиями без fast: ${badFiles.join(', ')}`);
if (tNoFast) process.exitCode = 1;
