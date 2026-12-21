// tools/b3d-export-xml.mjs — прогон боевого скрипта выгрузки Базиса
// (`export_model_xml.js`) ВНУТРИ движка WebViewer над .b3d.
//
// Зачем: сверка «выгрузка из вьювера» с «выгрузкой из Базиса» (эталон —
// *.model.xml рядом с .b3d) без браузера. Тот же скрипт, тот же движок.
//
// Запуск:
//   node tools/b3d-export-xml.mjs --b3d "E:/.../MEBCOM1169.b3d" --out "E:/.../MEBCOM1169.wm.model.xml"
//   node tools/b3d-export-xml.mjs --b3d <file>            # только замер, файл не пишется

import fs from 'node:fs';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';
import { readB3d } from '../src/b3d/readb3d.js';


const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };

const B3D = arg('--b3d', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ/MEBCOM1217.b3d');
const OUT = arg('--out', '');
const SCRIPT = arg('--script', 'E:/Работа/YandexDisk/Bazis8/Скрипты/Кабанизм/AGENTS/export_model_xml.js');

const t0 = Date.now();
const { model } = await readB3d(fs.readFileSync(B3D));
const tRead = Date.now();

const ctx = vm.createContext({});
const realm = {
  kind: 'vm',
  eval(code, filename) { return vm.runInContext(code, ctx, { filename }); },
  get: (n) => ctx[n], set: (n, v) => { ctx[n] = v; },
  has: (n) => n in ctx, delete: (n) => { delete ctx[n]; },
  global: () => ctx, dispose() {},
};

// Виртуальный путь выгрузки: скрипт пишет рядом с исходным файлом.
const vfile = 'E:/out/model.b3d';

// БД материалов с диска (в Node fetch('/db/...') недоступен) — для API текстур
// (Material.Path/PathAbsolute в src/scripts/api/model.js).
const matJson = JSON.parse(fs.readFileSync(new URL('../public/db/materials.json', import.meta.url), 'utf-8'));
const matF = {};
matJson.fields.forEach((f, i) => { matF[f] = i; });
const materialDb = { F: matF, fields: matJson.fields, rows: matJson.rows || [] };

// Флаг сборочной единицы корня (asmUnit): читатель .b3d отдаёт его как
// model.rootAsmUnit (Article → ExtraInfo → Drawings в header'е), а runtime
// setModel копирует в состояние модели только article целиком — поэтому флаг
// пробрасывается в article как _rootAsmUnit (model.js → Model.IsAssemblyUnit).
const stateArticle = model.rootAsmUnit === undefined
  ? model.article
  : { ...(model.article || {}), _rootAsmUnit: model.rootAsmUnit };

const rt = createScriptRuntime({
  realm,
  scriptDir: 'E:/scripts',
  materialDb,
  getModelState: () => ({ root: model.root, file: vfile, article: stateArticle, selected: [] }),
});

rt.addScriptFile('export_model_xml.js', fs.readFileSync(SCRIPT, 'utf-8').replace(/^﻿/, ''), 'E:/scripts');

const res = rt.run('export_model_xml.js');
const tRun = Date.now();
const outPath = 'E:/out/model.model.xml';
const bytes = rt.vfs.fs.existsSync(outPath) ? rt.vfs.fs.readFileSync(outPath) : null;

console.log('файл      :', B3D);
console.log('чтение .b3d:', (tRead - t0) + ' мс');
console.log('выгрузка  :', (tRun - tRead) + ' мс');
console.log('ok        :', res.ok, res.error ? res.error.message : '');
if (bytes) {
  console.log('размер XML:', bytes.length, 'байт');
  if (OUT) {
    fs.writeFileSync(OUT, bytes);
    console.log('записан   :', OUT);
  }
}
for (const l of res.logs || []) if (l.kind === 'log') console.log('  ·', l.text);
