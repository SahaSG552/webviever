// tools/b3d-unknown-scan.mjs — журнал неизвестных сущностей по корпусу .b3d.
//
// Прогоняет readB3dSync (тот же ридер, что у вьюера) по папке и собирает
// журнал неизвестного: коды классов вне CLASS_TYPES, корневые ветки вне
// NON_MODEL_ROOTS, нативные типы без маппинга, необычные поля def FurnList.
// Итог — вход для исследования и внедрения новых сущностей (read-only).
//
// Запуск: node tools/b3d-unknown-scan.mjs [--dir <папка>] [--out report.json]
//         [--maxmb N] [--native-only]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;

const { readB3dSync } = await import(mod('readb3d.js'));
const { createUnknownLog, mergeUnknownLog, unknownLine } = await import(mod('unknowns.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);

const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const OUT = arg('--out', '');
const MAXMB = Number(arg('--maxmb', '80'));
const NATIVE_ONLY = has('--native-only');

/** Рекурсивный обход папки: все .b3d. */
function listB3d(dir, acc = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) listB3d(p, acc);
    else if (e.isFile() && e.name.toLowerCase().endsWith('.b3d')) acc.push(p);
  }
  return acc;
}

const files = listB3d(DIR).sort();
const log = createUnknownLog();
let opened = 0, failed = 0, skipped = 0;
const failures = [];

for (const f of files) {
  const rel = path.relative(DIR, f);
  const sizeMb = fs.statSync(f).size / (1024 * 1024);
  if (sizeMb > MAXMB) { skipped++; continue; }
  try {
    const buf = fs.readFileSync(f);
    const res = readB3dSync(buf, { fileName: rel });
    if (res.unknown && res.unknown.length) mergeUnknownLog(log, res.unknown, rel);
    opened++;
  } catch (e) {
    failed++;
    failures.push({ file: rel, error: String(e && e.message || e) });
  }
}

const entries = log.summarize();

// --- отчёт ---
console.log(`Файлов .b3d: ${files.length}, открыто: ${opened}, ошибок: ${failed}, пропущено (> ${MAXMB} МБ): ${skipped}`);
if (!entries.length) {
  console.log('Неизвестных сущностей не найдено — ридер покрыл весь корпус.');
} else {
  console.log('\nНЕИЗВЕСТНЫЕ СУЩНОСТИ (по убыванию частоты внутри вида):\n');
  let lastKind = '';
  for (const e of entries) {
    if (e.kind !== lastKind) {
      console.log(`--- ${e.kind} ---`);
      lastKind = e.kind;
    }
    const s0 = e.samples[0] || {};
    const ctx = [s0.name ? `«${s0.name}»` : '', s0.parent ? `в ${s0.parent}` : '']
      .filter(Boolean).join(' ');
    console.log(`  [${e.key}] ×${e.count} в ${e.fileCount} файл. ${ctx}${e.files && e.fileCount <= 3 ? ' · ' + e.files.join(', ') : ''}`);
  }
}
if (failures.length) {
  console.log('\nОШИБКИ ОТКРЫТИЯ:');
  for (const f of failures) console.log(`  ${f.file}: ${f.error}`);
}

if (OUT) {
  fs.writeFileSync(OUT, JSON.stringify({
    dir: DIR,
    scannedAt: new Date().toISOString(),
    files: files.length, opened, failed, skipped,
    unknown: entries,
    failures,
  }, null, 2), 'utf8');
  console.log(`\nОтчёт: ${OUT}`);
}
