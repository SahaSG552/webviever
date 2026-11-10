// tools/scripts.dxf-e2e.mjs — Ф5: сквозной прогон настоящего DXF_to_CNC.js.
//
// Что делает инструмент:
//
//   1. берёт модель — .b3d (импорт) ИЛИ эталонный model.xml (выгрузка Базиса);
//   2. поднимает движок скриптов (realm + GUI-слой) и кладёт в виртуальную ФС
//      НАСТОЯЩИЙ продакшн-файл `Sudden/DXF_to_CNC.js` и его конфиг
//      (`outDir` переопределён на папку прогона);
//   3. запускает скрипт целиком — тот сам открывает дашборд выгрузки;
//   4. жмёт «▶ Выгрузить отмеченные» — скрипт пишет DXF (R12/AC1009) в ФС;
//   5. выкладывает файлы на диск и печатает сводку: слои, сущности, размер.
//
// Два режима сравнения:
//
//   --both   прогнать и .b3d, и model.xml, затем сравнить результаты побайтово
//            (это проверка «импорт ⇒ тот же DXF», независимая от Базиса);
//   --ref <папка>  сравнить наши файлы с файлами из папки — там, где лежит
//            выгрузка Базиса (побайтовое сравнение с эталоном).
//
// Запуск:
//   node tools/scripts.dxf-e2e.mjs --model <file.b3d|file.model.xml> [--out <dir>]
//   node tools/scripts.dxf-e2e.mjs --model <file.b3d> --both
//   node tools/scripts.dxf-e2e.mjs --model <file.b3d> --ref <папка с DXF Базиса>

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { parseHTML, DOMParser } from 'linkedom';

// src/parse.js (разбор model.xml) работает через DOMParser — в node его нет.
globalThis.DOMParser = DOMParser;

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = (rel) => pathToFileURL(path.join(PROJECT, rel)).href;

const { parseContainer, inflatePayload } = await import(url('src/b3d/container.js'));
const { parseRecords } = await import(url('src/b3d/records.js'));
const { toViewerModel } = await import(url('src/b3d/adapter.js'));
const { parseBazisXml } = await import(url('src/parse.js'));
const { createScriptRuntime } = await import(url('src/scripts/runtime.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);

const SUDDEN = process.env.SUDDEN_DIR || 'E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden';
const SCRIPT_PATH = process.env.DXF_TO_CNC_JS || `${SUDDEN}/DXF_to_CNC.js`;
const CONFIG_PATH = process.env.DXF_CONFIG_PATH || `${SUDDEN}/DXF_to_CNC_config.json`;
const MODEL = arg('--model', '');
const OUT = arg('--out', path.join(PROJECT, 'tmp', 'dxf-e2e'));
const REF = arg('--ref', '');
const BOTH = has('--both');
// Имя заказа: в .b3d его нет (в Базисе — из статьи модели), поэтому при
// сверке с эталоном его надо задать руками: `--article АР268`.
const ARTICLE = arg('--article', '');

/* ------------------------------------------------------------------ */
/* Загрузка модели                                                    */
/* ------------------------------------------------------------------ */

/** Дерево из .b3d (импорт) — тот же путь, что у вьюера. */
async function b3dRoot(file) {
  const buf = new Uint8Array(fs.readFileSync(file));
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  const tree = parseRecords(payload);
  return toViewerModel(tree.roots).root;
}

/** Эталонный model.xml (файл Базиса): {file, article, stats, root}. */
function xmlModel(file) {
  const text = new TextDecoder('windows-1251').decode(fs.readFileSync(file));
  return parseBazisXml(text);
}

async function loadModel(file) {
  if (/\.xml$/i.test(file)) {
    const m = xmlModel(file);
    return { root: m.root, article: m.article || {} };
  }
  return { root: await b3dRoot(file), article: null };
}

/* ------------------------------------------------------------------ */
/* Прогон скрипта                                                    */
/* ------------------------------------------------------------------ */

/**
 * Прогон настоящего DXF_to_CNC.js над моделью.
 * @returns {ok, files: [{name, bytes, text}], logs, error}
 */
async function runScript(root, { file, article, outDir }) {
  const { document, window } = parseHTML('<!doctype html><html><head></head><body></body></html>');
  const ctx = vm.createContext({});
  const realm = {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename: filename || 'script.js' }); },
    get: (name) => ctx[name],
    set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx,
    delete: (name) => { delete ctx[name]; },
    global: () => ctx,
    dispose() { /* контекст живёт до конца прогона */ },
  };

  const rt = createScriptRuntime({ realm, document, scriptDir: SUDDEN });

  // Конфиг — с подменённым outDir: DXF пишутся в папку прогона, а не в ДАНАТА.
  const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
  if (cfg.postprocessors && cfg.postprocessors.dxf) cfg.postprocessors.dxf.outDir = outDir;
  // в ВФС конфиг ложится под каноническим именем — скрипт читает SCRIPT_DIR + 'DXF_to_CNC_config.json'
  rt.addFile(`${SUDDEN}/DXF_to_CNC_config.json`, JSON.stringify(cfg, null, 2));

  // Настоящий продакшн-файл — как есть, ничего не вырезаем.
  rt.addScriptFile('DXF_to_CNC.js', fs.readFileSync(SCRIPT_PATH, 'utf-8'), SUDDEN);

  // Выделения нет ⇒ скрипт сам отмечает ВСЕ панели (snapshotFromInfos).
  rt.setModel({ root, file, article, selected: [] });

  const res = rt.run('DXF_to_CNC.js');
  if (!res.ok) {
    return { ok: false, error: res.error, logs: rt.lines(), files: [] };
  }

  rt.ui.syncNow();

  // Путь человека: отметить всё → «▶ Выгрузить отмеченные».
  const buttonsOf = () => Array.from(document.querySelectorAll('[data-bv-ui="button"]'));
  const markAll = buttonsOf().find((b) => /Отметить всё/.test(b.textContent));
  if (markAll) {
    markAll.dispatchEvent(new window.Event('click', { bubbles: true }));
    rt.ui.syncNow();
  }

  // Кнопка «▶ Выгрузить отмеченные» — тот же путь, что у человека.
  const btn = buttonsOf().find((b) => /Выгрузить/.test(b.textContent));
  if (!btn) {
    return { ok: false, error: { message: 'в дашборде нет кнопки «Выгрузить»' }, logs: rt.lines(), files: [], buttons: buttonsOf().map((b) => b.textContent.trim()) };
  }
  btn.dispatchEvent(new window.Event('click', { bubbles: true }));
  rt.ui.syncNow();

  const errs = rt.lines().filter((l) => l.kind === 'error' || l.kind === 'warn');
  // диагностика состояния скрипта: DXF_DEBUG_GLOBALS=LayerReg,CFG.colors
  for (const g of (process.env.DXF_DEBUG_GLOBALS || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    try { console.error(`[debug] ${g} = ${JSON.stringify(ctx[g])}`); } catch (e) { console.error(`[debug] ${g}: ${e.message}`); }
  }
  const buttons = Array.from(document.querySelectorAll('[data-bv-ui="button"]')).map((b) => b.textContent.trim());
  const files = rt.outputs().map((f) => ({
    path: f.path,
    name: path.basename(f.path),
    bytes: f.bytes,
    text: new TextDecoder('utf-8').decode(f.bytes),
  }));

  return {
    ok: errs.length === 0,
    error: errs.length ? { message: errs.map((e) => e.text).join(' | ') } : null,
    logs: rt.lines(), files, buttons,
  };
}

/* ------------------------------------------------------------------ */
/* Разбор DXF (R12)                                                   */
/* ------------------------------------------------------------------ */

/** Сводка по DXF: версия, слои, сущности. */
function dxfSummary(text) {
  const lines = text.split(/\r?\n/);
  const layers = [];
  const ents = {};
  let acad = '';
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim();
    const value = (lines[i + 1] || '').trim();
    if (code === '9' && value === '$ACADVER') {
      // следующая пара: 1 / AC1009
      const c = (lines[i + 2] || '').trim();
      if (c === '1') acad = (lines[i + 3] || '').trim();
    }
    if (code === '0' && value === 'LAYER') {
      // следующая пара: 2 / имя
      const c = (lines[i + 2] || '').trim();
      if (c === '2') layers.push((lines[i + 3] || '').trim());
    }
    if (code === '0' && ['LINE', 'ARC', 'CIRCLE', 'POLYLINE', 'TEXT'].includes(value)) {
      ents[value] = (ents[value] || 0) + 1;
    }
  }
  const total = Object.values(ents).reduce((a, b) => a + b, 0);
  return { acad, layers, ents, total };
}

/* ------------------------------------------------------------------ */
/* Сравнение                                                          */
/* ------------------------------------------------------------------ */

/** Побайтовое сравнение двух наборов файлов (ключ — имя файла или путь). */
function compareSets(a, b, key = 'name') {
  const keyOf = (f) => (key === 'base' ? path.basename(f.name) : f.name);
  const mapA = new Map(a.map((f) => [keyOf(f), f]));
  const mapB = new Map(b.map((f) => [keyOf(f), f]));
  const names = [...new Set([...mapA.keys(), ...mapB.keys()])].sort();
  const diff = [];
  const stats = { same: 0, differ: 0, onlyA: 0, onlyB: 0 };
  for (const n of names) {
    const fa = mapA.get(n);
    const fb = mapB.get(n);
    if (!fa) { diff.push(`${n}: нет в первом наборе`); stats.onlyB++; continue; }
    if (!fb) { diff.push(`${n}: нет во втором наборе`); stats.onlyA++; continue; }
    if (Buffer.compare(Buffer.from(fa.bytes), Buffer.from(fb.bytes)) !== 0) {
      diff.push(`${n}: байты различаются (${fa.bytes.length} против ${fb.bytes.length})`);
      stats.differ++;
    } else stats.same++;
  }
  return { diff, stats };
}

/* ------------------------------------------------------------------ */
/* Main                                                               */
/* ------------------------------------------------------------------ */

if (!MODEL) {
  console.error('нужен --model <file.b3d|file.model.xml>');
  process.exit(2);
}
if (!fs.existsSync(SCRIPT_PATH)) {
  console.error(`нет продакшн-файла: ${SCRIPT_PATH}`);
  process.exit(2);
}

const article = ARTICLE
  ? { name: ARTICLE, order: ARTICLE }
  : { name: path.basename(MODEL).replace(/\.[^.]+$/, ''), code: '', order: '', shortSign: '' };

/** Один прогон: модель → файлы в папке `dir`. */
async function oneRun(modelFile, dir, label, sharedArticle) {
  const { root, article: art } = await loadModel(modelFile);
  const outDir = path.join(dir, 'dxf');
  const res = await runScript(root, { file: modelFile, article: sharedArticle || art || article, outDir });
  const outFiles = [];
  const outside = [];
  for (const f of res.files) {
    const rel = path.relative(outDir, f.path);
    if (rel.startsWith('..')) { outside.push(f.path); continue; }   // напр. перезапись конфига
    const dest = path.join(dir, 'files', rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, Buffer.from(f.bytes));
    outFiles.push({ name: rel, bytes: f.bytes, text: f.text });
  }
  console.log(`\n=== ${label}: ${modelFile}`);
  if (!res.ok) {
    console.log(`  ОШИБКА: ${res.error && res.error.message}`);
    for (const l of res.logs.filter((x) => x.kind === 'error' || x.kind === 'warn')) console.log(`  ! ${l.text}`);
    console.log('  --- хвост журнала ---');
    for (const l of res.logs.slice(-20)) console.log(`  · ${l.kind}: ${String(l.text).slice(0, 200)}`);
  }
  console.log(`  файлов: ${outFiles.length}`);
  if (outside.length) console.log(`  вне папки выгрузки: ${outside.join(', ')}`);
  for (const f of outFiles) {
    if (!/\.dxf$/i.test(f.name)) { console.log(`  ${f.name} — ${f.bytes.length} Б (не DXF)`); continue; }
    const s = dxfSummary(f.text);
    console.log(`  ${f.name} — ${f.bytes.length} Б — ${s.acad || '?'} — слоёв ${s.layers.length} — сущностей ${s.total}` +
      (Object.keys(s.ents).length ? ` (${Object.entries(s.ents).map(([k, v]) => `${k}:${v}`).join(', ')})` : ''));
  }
  // диагностика журнала скрипта: DXF_LOG_FILTER=<регулярное выражение>
  const logFilter = process.env.DXF_LOG_FILTER;
  if (logFilter) {
    const re = new RegExp(logFilter);
    for (const l of res.logs) if (re.test(l.text)) console.log(`  · ${l.kind}: ${l.text}`);
  }
  return { ok: res.ok, files: outFiles, logs: res.logs };
}

fs.mkdirSync(OUT, { recursive: true });

// Эталонный model.xml лежит рядом с .b3d (тот же basename + .model.xml).
const base = MODEL.replace(/\.[^.]+$/, '');
const XML = fs.existsSync(base + '.model.xml') ? base + '.model.xml'
  : fs.existsSync(base + '.xml') ? base + '.xml' : '';

// Статья заказа: в .b3d её нет (в Базисе — из статьи модели). Для честного
// сравнения папок/имён нужна одна и та же статья ⇒ берём из эталонного
// model.xml, а `--article` переопределяет её вручную.
let sharedArticle = null;
if (ARTICLE) sharedArticle = { name: ARTICLE, order: ARTICLE };
else if (BOTH && XML) sharedArticle = xmlModel(XML).article || null;

const runA = await oneRun(MODEL, path.join(OUT, 'run'), 'наш DXF', sharedArticle);

let exitCode = runA.ok ? 0 : 1;

if (BOTH) {
  if (!XML) {
    console.log(`\n! рядом с ${MODEL} нет model.xml — сравнение b3d↔xml пропущено`);
  } else {
    const runB = await oneRun(XML, path.join(OUT, 'run-xml'), 'эталонный model.xml', sharedArticle);
    const { diff, stats } = compareSets(runA.files, runB.files);
    console.log(`\n=== сравнение b3d ↔ model.xml: ${diff.length ? 'РАСХОЖДЕНИЯ' : 'побайтово идентично'}`);
    console.log(`  совпало ${stats.same}, различается ${stats.differ}, нет в b3d ${stats.onlyA}, нет в xml ${stats.onlyB}`);
    for (const d of diff.slice(0, 20)) console.log(`  ${d}`);
    if (diff.length) exitCode = 1;
  }
}

if (REF) {
  if (!fs.existsSync(REF)) {
    console.log(`\n! папка эталона не найдена: ${REF}`);
    exitCode = 1;
  } else {
    const refFiles = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else {
          refFiles.push({ name: e.name, bytes: new Uint8Array(fs.readFileSync(p)) });
        }
      }
    };
    walk(REF);
    const { diff, stats } = compareSets(runA.files, refFiles, 'base');
    console.log(`\n=== сравнение с выгрузкой Базиса (${REF}): ${diff.length ? 'РАСХОЖДЕНИЯ' : 'побайтово идентично'}`);
    console.log(`  наших файлов: ${runA.files.length}, эталонных: ${refFiles.length}`);
    console.log(`  совпало ${stats.same}, различается ${stats.differ}, нет у нас ${stats.onlyB}, нет в эталоне ${stats.onlyA}`);
    for (const d of diff.slice(0, 20)) console.log(`  ${d}`);
    if (diff.length) exitCode = 1;
  }
}

console.log(`\nфайлы прогона: ${path.join(OUT, 'run')}`);
process.exit(exitCode);
