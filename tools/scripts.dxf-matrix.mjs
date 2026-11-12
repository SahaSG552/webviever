// tools/scripts.dxf-matrix.mjs — Ф5: побайтовое сравнение по ВСЕМ боевым моделям.
//
// Каждая строка — один запуск tools/scripts.dxf-e2e.mjs (он же печатает сводку);
// инструмент собирает сводку в таблицу «модель × версия скрипта».
//
// Версии скрипта: в Базисе выгрузку делали той версией DXF_to_CNC.js, что была
// на диске в момент выгрузки. Текущий файл Sudden/DXF_to_CNC.js отличается от
// той версии ОДНОЙ строкой (регLayer для паза: fallback на p.Thickness), и это
// меняет ИМЯ слоя паза. Поэтому сверка идёт по обеим версиям.
//
// Запуск: node tools/scripts.dxf-matrix.mjs [--only <подстрока>] [--scripts <путь1;путь2>]

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const ONLY = arg('--only', '');

const DATA = 'E:/Работа/YandexDisk/ДАНАТА';
// Папки заказов переименовывают (в папке появились пометки материала, напр.
// «- АР270 Присадка 19МДФ») ⇒ ищем модель по ИМЕНИ файла в подкаталогах AM,
// а не по точному пути. Эталон DXF остаётся по старым путям (`DXF/- <имя>`).
const AM = `${DATA}/2026/11 November/AM`;
function findModel(fileName) {
  const direct = path.join(AM, fileName);
  if (fs.existsSync(direct)) return direct;
  let dirs = [];
  try { dirs = fs.readdirSync(AM, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); }
  catch { return null; }
  for (const d of dirs) {
    const p = path.join(AM, d, fileName);
    if (fs.existsSync(p)) return p;
  }
  return null;
}
const MODELS = [
  { name: 'АР268', file: 'АР268.b3d', ref: `${DATA}/DXF/- АР268` },
  { name: 'АР269', file: 'АР269.b3d', ref: `${DATA}/DXF/- АР269` },
  { name: 'АР270-1', file: 'АР270-1.b3d', ref: `${DATA}/DXF/- АР270-1` },
  { name: 'АР270-2', file: 'АР270-2.b3d', ref: `${DATA}/DXF/- АР270-2` },
  { name: 'MEBKOM1238fas', file: 'MEBKOM1238fas.b3d', ref: `${DATA}/DXF/- MEBKOM1238fas` },
  { name: 'AKAN019fas', file: 'AKAN019fas.b3d', ref: `${DATA}/DXF/- AKAN019fas` },
  { name: 'AKAN021fas', file: 'AKAN021fas.b3d', ref: `${DATA}/DXF/- AKAN021fas` },
].map((m) => ({ ...m, model: findModel(m.file) }));

const SCRIPTS = (arg('--scripts', 'прод;выгрузка') || '').split(';');
const scriptPath = (kind) => {
  if (kind === 'прод') return 'E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden/DXF_to_CNC.js';
  if (kind === 'выгрузка') return path.join(PROJECT, 'tmp', 'dxf-script-depthraw.js');
  return kind; // произвольный путь
};

/** Сводка прогона: { наших, эталонных, совпало, различается, нетУНас, нетВЭталоне }. */
function parse(out) {
  const m = out.match(/наших файлов: (\d+), эталонных: (\d+)/);
  const s = out.match(/совпало (\d+), различается (\d+), нет у нас (\d+), нет в эталоне (\d+)/);
  if (!m || !s) return null;
  return {
    ours: +m[1], ref: +m[2], same: +s[1], differ: +s[2], onlyOurs: +s[3], onlyRef: +s[4],
  };
}

const rows = [];
for (const m of MODELS) {
  if (ONLY && !m.name.includes(ONLY)) continue;
  if (!fs.existsSync(m.model)) { console.log(`ПРОПУСК ${m.name}: нет ${m.model}`); continue; }
  const row = { name: m.name };
  for (const kind of SCRIPTS) {
    const script = scriptPath(kind);
    if (!fs.existsSync(script)) { console.log(`ПРОПУСК ${m.name}: нет скрипта ${script}`); continue; }
    const r = spawnSync(process.execPath, [
      path.join(PROJECT, 'tools', 'scripts.dxf-e2e.mjs'),
      '--model', m.model, '--article', m.name, '--ref', m.ref,
      '--out', path.join(PROJECT, 'tmp', 'dxf-matrix', m.name.replace(/[^\w.-]/g, '_'), kind),
    ], {
      encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, DXF_TO_CNC_JS: script },
    });
    const stat = parse(`${r.stdout || ''}\n${r.stderr || ''}`);
    row[kind] = stat || { error: (r.stderr || '').slice(-400) };
    const s = row[kind];
    console.log(`${m.name} [${kind}]: ${stat ? `совпало ${stat.same}, различается ${stat.differ}, нет у нас ${stat.onlyOurs}, нет в эталоне ${stat.onlyRef}` : 'ОШИБКА'}`);
  }
  rows.push(row);
}

console.log('\n=== сводка ===');
for (const row of rows) {
  for (const kind of SCRIPTS) {
    const s = row[kind];
    if (!s) continue;
    if (s.error) { console.log(`${row.name} [${kind}]: ОШИБКА ${s.error.split('\n').slice(-3).join(' ')}`); continue; }
    const verdict = s.differ === 0 && s.onlyOurs === 0 && s.onlyRef === 0 ? 'ИДЕНТИЧНО' : 'РАСХОЖДЕНИЯ';
    console.log(`${row.name.padEnd(16)} [${kind.padEnd(8)}] ${verdict}: совпало ${s.same}, различается ${s.differ}, нет у нас ${s.onlyOurs}, нет в эталоне ${s.onlyRef}`);
  }
}
