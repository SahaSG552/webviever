// tools/b3d-cuts-scan.mjs — статистика по контейнерам операций (пазов) в корпусе.
//
// Проверяет правило «паз = любой ребёнок контейнера операций с blob-геометрией,
// имя необязательно»: сколько в панели контейнеров-кандидатов, сколько в них
// операций, есть ли у операций имя.
//
// Запуск: node tools/b3d-cuts-scan.mjs [--dir <папка>] [--only A,B] [--maxmb N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { objectType, childListKid, modelRootIndex, nameKid } = await import(mod('roles.js'));
const { decodeBlob } = await import(mod('geom.js'));

/** Панели МОДЕЛИ — тем же обходом, что и в адаптере (collectModel). */
function modelPanelRecs(roots) {
  const kids = (roots && roots[0] && roots[0].kids) || [];
  const mi = modelRootIndex(roots, {});
  const branch = mi >= 0 ? kids[mi] : null;
  const out = [];
  const visit = (rec) => {
    if (objectType(rec) === 'panel') out.push(rec);
    const lk = childListKid(rec);
    if (lk) for (const c of lk.kids) visit(c);
  };
  if (branch) for (const c of branch.kids || []) visit(c);
  return out;
}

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

/** Blob'ы с примитивами среди прямых детей записи. */
function blobsOf(rec) {
  const out = [];
  for (const k of (rec && rec.kids) || []) {
    if (k.type !== 7 || !k.raw) continue;
    const prims = decodeBlob(k.raw);
    if (prims && prims.length) out.push({ field: k.name, n: prims.length });
  }
  return out;
}

const contCount = new Map();   // «сколько контейнеров с геометрией» → панелей
const opStats = new Map();     // «имя есть/нет × примитивов» → штук
const multi = [];
const perFile = [];
let panels = 0;
let withGeo = 0;

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const buf = fs.readFileSync(file);
  let recs;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    recs = modelPanelRecs(parseRecords(payload).roots);
  } catch (e) {
    console.log(`!! ${base}: ${e.message}`);
    continue;
  }
  let fileOps = 0;
  let filePanelsWithOps = 0;
  for (const rec of recs) {
    panels++;
    const cands = [];
    for (const k of (rec.kids || [])) {
      if (k.type !== 0) continue;
      const ops = (k.kids || []).filter((g) => g.type === 0 && blobsOf(g).length);
      if (ops.length) cands.push({ name: k.name, ops });
    }
    if (!cands.length) continue;
    withGeo++;
    filePanelsWithOps++;
    contCount.set(cands.length, (contCount.get(cands.length) || 0) + 1);
    if (cands.length > 1) {
      multi.push(`${base}: ${cands.map((c) => `${c.name}[${c.ops.length}]`).join(', ')}`);
    }
    for (const c of cands) {
      fileOps += c.ops.length;
      for (const op of c.ops) {
        const named = nameKid(op) ? 'с именем' : 'БЕЗ имени';
        const bl = blobsOf(op);
        const key = `${named}: blob'ов ${bl.length} (${bl.map((b) => `${b.field}:${b.n}`).join(',')})`;
        opStats.set(key, (opStats.get(key) || 0) + 1);
      }
    }
  }
  // эталон (если есть): число <cut>
  const refFile = path.join(DIR, base + '.model.xml');
  let refCuts = null;
  if (fs.existsSync(refFile)) {
    const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
    refCuts = [...xml.matchAll(/<cut\s[^>]*>/g)].length;
  }
  perFile.push(`  ${base}: панелей ${recs.length}, с пазами ${filePanelsWithOps}, операций ${fileOps}` +
    (refCuts === null ? '' : ` | эталон пазов ${refCuts}${refCuts === fileOps ? '' : '  ← РАСХОЖДЕНИЕ'}`));
}

console.log(`панелей в корпусе: ${panels}; с контейнером операций (по геометрии): ${withGeo}`);
console.log('\n=== по файлам ===');
for (const r of perFile) console.log(r);
console.log('\n=== число контейнеров-кандидатов в панели ===');
for (const [k, v] of [...contCount].sort((a, b) => a[0] - b[0])) console.log(`  ×${v}  контейнеров ${k}`);
if (multi.length) {
  console.log('\n=== панели с несколькими контейнерами (первые 20) ===');
  for (const m of multi.slice(0, 20)) console.log('  ' + m);
  console.log(`  всего таких панелей: ${multi.length}`);
}
console.log('\n=== операции: имя / состав blob\'ов ===');
for (const [k, v] of [...opStats].sort((a, b) => b[1] - a[1])) console.log(`  ×${v}  ${k}`);
