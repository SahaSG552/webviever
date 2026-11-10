// tools/scripts.dxf-spec.mjs — Ф1: приёмка панельной информации.
//
// Спецификация (СПЕЦИФИКАЦИЯ.csv) — это ровно то, что скрипт Базиса выгружает
// из данных панелей: обозначение (№Б), тип (T), габариты (H/W), количество (Q),
// толщина/материал (M), вид обработки (D), обкатка, заказчик. Эталон — такая же
// выгрузка, сделанная Базисом.
//
// Приёмка Ф1: buildPanelInfo (панель.ArtPos/Name/Material/ContourWidth/
// ContourHeight/Thickness/FrontFace/TextureOrientation/Cuts) даёт те же
// габариты, материалы и обозначения, что дашборд в Базисе.
//
// Запуск: node tools/scripts.dxf-spec.mjs [--only <подстрока>]
// Нужен прогон tools/scripts.dxf-matrix.mjs (он и создаёт выгрузку).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const ONLY = arg('--only', '');

const DATA = 'E:/Работа/YandexDisk/ДАНАТА/DXF';
const RUN = path.join(PROJECT, 'tmp', 'dxf-matrix');
const MODELS = [
  { key: '__268', name: 'АР268', dir: '- АР268' },
  { key: '__269', name: 'АР269', dir: '- АР269' },
  { key: '__270-1', name: 'АР270-1', dir: '- АР270-1' },
  { key: '__270-2', name: 'АР270-2', dir: '- АР270-2' },
  { key: 'MEBKOM1238fas', name: 'MEBKOM1238fas', dir: '- MEBKOM1238fas' },
  { key: 'AKAN019fas', name: 'AKAN019fas', dir: '- AKAN019fas' },
  { key: 'AKAN021fas', name: 'AKAN021fas', dir: '- AKAN021fas' },
];
const VERS = ['прод', 'выгрузка'];

const read = (f) => fs.readFileSync(f, 'utf8').replace(/^﻿/, '').split(/\r?\n/);

let ok = 0, bad = 0, miss = 0;
for (const m of MODELS) {
  if (ONLY && !m.name.includes(ONLY)) continue;
  for (const v of VERS) {
    const ours = path.join(RUN, m.key, v, 'run', 'files', m.dir, 'СПЕЦИФИКАЦИЯ.csv');
    const ref = path.join(DATA, m.dir, 'СПЕЦИФИКАЦИЯ.csv');
    if (!fs.existsSync(ours)) { console.log(`  ${m.name} [${v}]: НЕТ НАШЕЙ СПЕЦИФИКАЦИИ (прогон dx-matrix)`); miss++; continue; }
    if (!fs.existsSync(ref)) { console.log(`  ${m.name} [${v}]: нет эталона`); miss++; continue; }
    const a = read(ours), b = read(ref);
    const diffs = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] !== b[i]) diffs.push(`строка ${i + 1}: наш «${a[i]}» ≠ эталон «${b[i]}»`);
    }
    if (diffs.length) {
      console.log(`  ${m.name} [${v}]: РАСХОЖДЕНИЙ ${diffs.length}`);
      for (const d of diffs.slice(0, 5)) console.log('    ' + d);
      bad++;
    } else {
      console.log(`  ${m.name} [${v}]: ✅ идентично (${a.length} строк)`);
      ok++;
    }
  }
}
console.log(`\nИТОГО: идентично ${ok}, с расхождениями ${bad}, без данных ${miss}`);
if (bad || miss) process.exitCode = 1;
