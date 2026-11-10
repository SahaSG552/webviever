// tools/scripts.panel-accept.mjs — приёмка Ф1: что СКРИПТ видит в модели.
//
// Вопрос, на который отвечает инструмент: «дашборд DXF_to_CNC показывает то же,
// что Базис?». Эталон — `model.xml`, выгруженный САМИМ Базисом (25 файлов корпуса).
//
// Две сверки:
//
//   A) API скрипта ↔ эталонный model.xml, по каждой панели:
//      uid, имя, ArtPos, Designation, материал, толщина, front, tex, габарит,
//      пазы (имя/type/thick/front/ptype/width/depth) и отверстия
//      (D/depth/dz/x/y/z) — всё, что дашборд показывает в колонках.
//
//   B) РЕАЛЬНАЯ функция `buildPanelInfo()` из продакшн-файла
//      `Sudden/DXF_to_CNC.js` (вырезается как есть) прогоняется по двум
//      моделям: .b3d-импорт и эталонный model.xml. Две таблицы дашборда
//      должны совпасть — это и есть «дашборд как в Базисе».
//
// Запуск: node tools/scripts.panel-accept.mjs [--dir <папка>] [--only A,B] [--maxmb N] [--quiet]
//
// Путь к продакшн-файлу переопределяется переменной DXF_TO_CNC_JS.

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
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const ONLY = arg('--only', '') ? arg('--only', '').split(',').map((s) => s.trim().toLowerCase()) : null;
const QUIET = argv.includes('--quiet');
const DXF_SRC = process.env.DXF_TO_CNC_JS || 'E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden/DXF_to_CNC.js';

/* ------------------------------------------------------------------ */
/* Вырезание функций из продакшн-файла — КАК ЕСТЬ                    */
/* ------------------------------------------------------------------ */

/**
 * Конец тела функции: скобочный счётчик, который не путает регулярки и строки.
 * Регулярка опознаётся по предыдущему «значащему» символу (после `(`/`=`/`,`…).
 */
function bodyEnd(src, openIdx) {
  let i = openIdx, depth = 0, inStr = null, inLine = false, inBlock = false, prevSig = '';
  const REGEX_PREV = /[(,=:[!&|?{};+\-*%^~<>]/;
  while (i < src.length) {
    const ch = src[i], nx = src[i + 1];
    if (inLine) { if (ch === '\n') { inLine = false; prevSig = '\n'; } i++; continue; }
    if (inBlock) { if (ch === '*' && nx === '/') { inBlock = false; i += 2; prevSig = 'x'; continue; } i++; continue; }
    if (inStr) {
      if (ch === '\\') { i += 2; continue; }
      if (ch === inStr) { inStr = null; prevSig = 'x'; }
      i++; continue;
    }
    if (ch === '/' && nx === '/') { inLine = true; i += 2; continue; }
    if (ch === '/' && nx === '*') { inBlock = true; i += 2; continue; }
    if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; i++; continue; }
    if (ch === '/' && REGEX_PREV.test(prevSig)) {
      i++;
      let inClass = false;
      while (i < src.length) {
        const c = src[i];
        if (c === '\\') { i += 2; continue; }
        if (c === '[') inClass = true;
        else if (c === ']') inClass = false;
        else if (c === '/' && !inClass) { i++; break; }
        else if (c === '\n') break;
        i++;
      }
      prevSig = 'x'; continue;
    }
    if (ch === '{') { depth++; i++; prevSig = '{'; continue; }
    if (ch === '}') { depth--; i++; if (depth === 0) return i; prevSig = 'x'; continue; }
    if (!/\s/.test(ch)) prevSig = ch;
    i++;
  }
  return -1;
}

/** Текст функции `name` из исходника скрипта (без изменений). */
function extractFunction(src, name) {
  const m = new RegExp('^function\\s+' + name + '\\s*\\(', 'm').exec(src);
  if (!m) return null;
  const open = src.indexOf('{', m.index);
  if (open < 0) return null;
  const end = bodyEnd(src, open);
  if (end < 0) return null;
  return src.slice(m.index, end);
}

const SCRIPT_FNS = [
  'rnd1', 'f2', 'sanitize', 'partKey', 'partKeyOf', 'panelMaterial', 'OrderName',
  'faceIsHighZ', 'ffIsSpecified', 'cutAnalysis', 'buildPanelInfo',
];

/**
 * Заглушки того, что в дашборде приходит из конфига/окружения.
 * faceMap в конфиге по умолчанию: frontHighZ=2 (лицевая Z+), frontLowZ=1.
 */
const STUBS = `
var keyOverrides = {};
function faceHighZValue() { return 2; }
function faceLowZValue() { return 1; }
function layerNameFor(cut, an, p) { return an.kind; }
var materialData = undefined;
`;

/** Код, собирающий данные ровно так, как это делает продакшн-скрипт. */
const COLLECTOR = `
var __PANEL_INFOS__ = [];
var __RAW__ = [];
(function () {
  var hd = NewHoleDrilling();
  hd.AddBodiesAndFasteners(currentFileData.model);
  hd.DrillHoles();
  var zak = sanitize(OrderName());
  Model.forEachPanel(function (p) {
    __PANEL_INFOS__.push(buildPanelInfo(p, hd, zak));
    var cuts = [];
    var cc = p.Cuts;
    for (var i = 0; i < cc.Count; i++) {
      var c = cc[i];
      var pr = c.Params || {};
      cuts.push({
        name: String(c.Name || ''), type: Number(c.CutType), thick: Number(c.Thickness),
        front: c.FrontSide ? 1 : 0, ptype: Number(pr.CutType || 0),
        w: Number(pr.Width || 0), d: Number(pr.Depth || 0)
      });
    }
    var holes = [];
    var bi = hd.Bodies.FindBodyInfo(p);
    if (bi && bi.Holes) {
      for (var j = 0; j < bi.Holes.Count; j++) {
        var h = bi.Holes.Items ? bi.Holes.Items[j] : bi.Holes[j];
        var dir = p.NToObject(h.Direction);
        var pos = p.ToObject(h.Position);
        holes.push({
          d: Number(h.Diameter), depth: Number(h.Depth), dz: Number(dir.z),
          x: Number(pos.x), y: Number(pos.y), z: Number(pos.z)
        });
      }
    }
    __RAW__.push({
      uid: String(p.UID), name: String(p.Name || ''), artPos: String(p.ArtPos || ''),
      desig: String(p.Designation || ''), mat: String(p.MaterialName || ''), th: Number(p.Thickness),
      front: p.FrontFace, tex: p.TextureOrientation,
      w: Number(p.ContourWidth), h: Number(p.ContourHeight),
      cuts: cuts, holes: holes
    });
  });
})();
`;

/* ------------------------------------------------------------------ */
/* Модели                                                             */
/* ------------------------------------------------------------------ */

/** Дерево из .b3d (импорт) — тот же путь, что у вьюера. */
async function b3dRoot(file) {
  const buf = new Uint8Array(fs.readFileSync(file));
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  const tree = parseRecords(payload);
  return toViewerModel(tree.roots).root;
}

/** Дерево из эталонного model.xml (файл Базиса). */
function xmlModel(file) {
  const text = new TextDecoder('windows-1251').decode(fs.readFileSync(file));
  return parseBazisXml(text);
}

/** Плоский список панелей дерева вьюера. */
function panelsOf(node, acc = []) {
  if (!node) return acc;
  if (node.type === 'panel' || node.panel) acc.push(node);
  for (const c of node.children || []) panelsOf(c, acc);
  return acc;
}

/**
 * Запуск реального buildPanelInfo по модели.
 * root — дерево вьюера, article — статья (одинаковая для обеих сторон сверки).
 */
function runCollector(root, article, fileName) {
  const { document } = parseHTML('<!doctype html><html><head></head><body></body></html>');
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
  const rt = createScriptRuntime({ realm, document, scriptDir: 'E:/scripts/Sudden' });
  rt.setModel({ root, file: fileName, article });
  rt.addScriptFile('collect.js', SCRIPT_SRC, rt.scriptDir);
  const res = rt.run('collect.js');
  if (!res.ok) throw new Error(`${res.error && res.error.message} (${res.error && res.error.at})`);
  return { infos: ctx.__PANEL_INFOS__, raw: ctx.__RAW__ };
}

/* ------------------------------------------------------------------ */
/* Сверка                                                             */
/* ------------------------------------------------------------------ */

const near = (a, b, eps = 0.01) => Math.abs(Number(a) - Number(b)) <= eps;
const eqStr = (a, b) => String(a ?? '') === String(b ?? '');

/** Ожидаемые значения панели из эталонного model.xml (дерево parse.js). */
function refPanel(node) {
  const p = node.panel || {};
  return {
    uid: String(node.uid ?? ''),
    name: String(node.name ?? ''),
    artPos: String(node.artPos ?? ''),
    desig: String(node.desig ?? ''),
    mat: String(p.mat ?? ''),
    th: Number(p.thickness ?? 0),
    front: p.front === undefined ? '' : p.front,
    tex: p.tex === undefined ? '' : p.tex,
    w: node.gsize ? node.gsize.x : 0,
    h: node.gsize ? node.gsize.y : 0,
    cuts: (p.cuts || []).map((c) => ({
      name: String(c.name ?? ''), type: Number(c.type ?? 0), thick: Number(c.thick ?? 0),
      front: Number(c.front ?? 0), ptype: Number(c.ptype ?? 0),
      w: Number(c.w ?? 0), d: Number(c.d ?? 0),
    })),
    holes: (p.holes || []).map((h) => ({
      d: Number(h.d ?? 0), depth: Number(h.depth ?? 0), dz: Number(h.dz ?? 0),
      x: Number(h.x ?? 0), y: Number(h.y ?? 0), z: Number(h.z ?? 0),
    })),
  };
}

/** Ключ отверстия для сравнения без учёта порядка (-0 и 0 — одно и то же). */
const numKey = (v) => { const s = Number(v).toFixed(2); return s === '-0.00' ? '0.00' : s; };
const holeKey = (h) => [h.d, h.depth, h.dz, h.x, h.y, h.z].map(numKey).join('|');

/** Сверка «наш API» ↔ «эталон». Возвращает список расхождений. */
function diffPanel(ours, ref) {
  const bad = [];
  const scalar = [
    ['uid', ours.uid, ref.uid, eqStr],
    ['имя', ours.name, ref.name, eqStr],
    ['ArtPos', ours.artPos, ref.artPos, eqStr],
    ['Designation', ours.desig, ref.desig, eqStr],
    ['материал', ours.mat, ref.mat, eqStr],
    ['толщина', ours.th, ref.th, near],
    ['front', ours.front, ref.front, (a, b) => String(a) === String(b)],
    ['tex', ours.tex, ref.tex, (a, b) => String(a) === String(b)],
    ['габарит W', ours.w, ref.w, near],
    ['габарит H', ours.h, ref.h, near],
  ];
  for (const [name, a, b, eq] of scalar) {
    if (!eq(a, b)) bad.push(`${name}: наш=${JSON.stringify(a)} эталон=${JSON.stringify(b)}`);
  }
  if (ours.cuts.length !== ref.cuts.length) {
    bad.push(`пазов: наших=${ours.cuts.length} эталон=${ref.cuts.length}`);
  } else {
    ours.cuts.forEach((c, i) => {
      const r = ref.cuts[i];
      for (const k of ['name', 'type', 'thick', 'front', 'ptype', 'w', 'd']) {
        const eq = k === 'name' ? eqStr : near;
        if (!eq(c[k], r[k])) bad.push(`паз[${i}].${k}: наш=${JSON.stringify(c[k])} эталон=${JSON.stringify(r[k])}`);
      }
    });
  }
  // Отверстия: диаметр/глубина/направление — точно, координаты — с допуском
  // 0.01 мм (эталон пишет 3 знака после запятой, наше значение — полная
  // точность; расхождение в 0.005 мм — не ошибка геометрии, а округление).
  const holeMatch = (a, b) =>
    near(a.d, b.d, 1e-6) && near(a.depth, b.depth, 1e-6) && near(a.dz, b.dz, 1e-6) &&
    near(a.x, b.x, 0.01) && near(a.y, b.y, 0.01) && near(a.z, b.z, 0.01);
  const ourH = ours.holes.slice();
  const refH = ref.holes.slice();
  if (ourH.length !== refH.length) {
    bad.push(`отверстий: наших=${ourH.length} эталон=${refH.length}`);
  }
  const used = new Set();
  const missing = [];
  for (const r of refH) {
    const idx = ourH.findIndex((o, i) => !used.has(i) && holeMatch(o, r));
    if (idx < 0) missing.push(r); else used.add(idx);
  }
  const extra = ourH.filter((_, i) => !used.has(i));
  for (const k of missing.slice(0, 3)) bad.push(`нет отверстия ${holeKey(k)}`);
  for (const k of extra.slice(0, 3)) bad.push(`лишнее отверстие ${holeKey(k)}`);
  return bad;
}

/** Сверка двух таблиц дашборда (наш .b3d против нашего же XML-эталона). */
function diffInfo(a, b) {
  const bad = [];
  const scalar = [
    ['key', a.key, b.key, eqStr], ['artPos', a.artPos, b.artPos, eqStr],
    ['name', a.name, b.name, eqStr], ['mat', a.mat, b.mat, eqStr],
    ['w', a.w, b.w, near], ['h', a.h, b.h, near], ['t', a.t, b.t, near],
    ['highZIsFront', a.highZIsFront, b.highZIsFront, (x, y) => !!x === !!y],
    ['ffSpecified', a.ffSpecified, b.ffSpecified, (x, y) => !!x === !!y],
    ['texture', a.texture, b.texture, (x, y) => String(x) === String(y)],
    ['nonrect', a.nonrect, b.nonrect, (x, y) => !!x === !!y],
    ['front', a.front, b.front, (x, y) => !!x === !!y],
    ['back', a.back, b.back, (x, y) => !!x === !!y],
    ['twoSided', a.twoSided, b.twoSided, (x, y) => !!x === !!y],
    ['tsvOnly', a.tsvOnly, b.tsvOnly, (x, y) => !!x === !!y],
    ['hasViborka', a.hasViborka, b.hasViborka, (x, y) => !!x === !!y],
    ['hasProfile', a.hasProfile, b.hasProfile, (x, y) => !!x === !!y],
    ['hasFrax', a.hasFrax, b.hasFrax, (x, y) => !!x === !!y],
    ['nFaceHoles', a.nFaceHoles, b.nFaceHoles, (x, y) => x === y],
    ['nBackHoles', a.nBackHoles, b.nBackHoles, (x, y) => x === y],
    ['nTsv', a.nTsv, b.nTsv, (x, y) => x === y],
  ];
  for (const [name, x, y, eq] of scalar) {
    if (!eq(x, y)) bad.push(`${name}: b3d=${JSON.stringify(x)} xml=${JSON.stringify(y)}`);
  }
  const cutA = a.cuts.map((c) => `${c.kind}|${c.name}|${c.depth}|${c.front}|${c.back}`).sort();
  const cutB = b.cuts.map((c) => `${c.kind}|${c.name}|${c.depth}|${c.front}|${c.back}`).sort();
  if (cutA.join(';') !== cutB.join(';')) {
    bad.push(`пазы дашборда: b3d=[${cutA.join(';')}] xml=[${cutB.join(';')}]`);
  }
  const holeA = [...(a.holes || []), ...(a.tsv || [])].sort();
  const holeB = [...(b.holes || []), ...(b.tsv || [])].sort();
  if (holeA.join(';') !== holeB.join(';')) {
    const missing = holeB.filter((h) => !holeA.includes(h));
    const extra = holeA.filter((h) => !holeB.includes(h));
    bad.push(`отверстия дашборда: лишние=[${extra.join(';')}] нет=[${missing.join(';')}]`);
  }
  return bad;
}

/* ------------------------------------------------------------------ */
/* Прогон                                                             */
/* ------------------------------------------------------------------ */

if (!fs.existsSync(DXF_SRC)) {
  console.error(`нет продакшн-файла: ${DXF_SRC}`);
  process.exit(2);
}
const scriptSrc = fs.readFileSync(DXF_SRC, 'utf-8');
const fnTexts = SCRIPT_FNS.map((n) => {
  const t = extractFunction(scriptSrc, n);
  if (!t) { console.error(`ФУНКЦИЯ НЕ НАЙДЕНА в ${DXF_SRC}: ${n}`); process.exit(2); }
  return t;
});
const SCRIPT_SRC = [STUBS, ...fnTexts, COLLECTOR].join('\n\n');

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

let tPanels = 0, tBadPanels = 0, tBadInfos = 0, tFiles = 0, tFilesBad = 0, tRows = 0;
const report = [];

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  tFiles++;
  let ours, ref, xmlm;
  try {
    const root = await b3dRoot(file);
    xmlm = xmlModel(refFile);
    const article = xmlm.article || {};
    ours = runCollector(root, article, base);
    ref = runCollector(xmlm.root, article, base);
  } catch (e) {
    tFilesBad++;
    report.push(`${base}: ОШИБКА ${e.message}`);
    continue;
  }
  const refPanels = panelsOf(xmlm.root);
  let badPanels = 0;
  const n = Math.min(ours.raw.length, refPanels.length);
  if (ours.raw.length !== refPanels.length) {
    report.push(`${base}: панелей наш=${ours.raw.length} эталон=${refPanels.length}`);
    badPanels++;
  }
  for (let i = 0; i < n; i++) {
    const bad = diffPanel(ours.raw[i], refPanel(refPanels[i]));
    if (bad.length) {
      badPanels++;
      if (report.length < 400) {
        report.push(`${base} панель[${i}] uid=${ours.raw[i].uid}: ${bad.slice(0, 6).join('; ')}`);
      }
    }
  }
  let badInfos = 0;
  const m = Math.min(ours.infos.length, ref.infos.length);
  if (ours.infos.length !== ref.infos.length) {
    report.push(`${base}: строк дашборда наш=${ours.infos.length} эталон=${ref.infos.length}`);
    badInfos++;
  }
  for (let i = 0; i < m; i++) {
    const bad = diffInfo(ours.infos[i], ref.infos[i]);
    if (bad.length) {
      badInfos++;
      if (report.length < 400) report.push(`${base} дашборд[${i}]: ${bad.slice(0, 5).join('; ')}`);
    }
  }
  tPanels += n;
  tRows += m;
  tBadPanels += badPanels;
  tBadInfos += badInfos;
  if (badPanels || badInfos) tFilesBad++;
  if (!QUIET) {
    console.log(`${badPanels || badInfos ? '!!' : 'ok'} ${base}: панелей=${n}, расхождений API=${badPanels}, дашборд=${badInfos}`);
  }
}

console.log('\n=== ИТОГ ===');
console.log(`файлов: ${tFiles}, с расхождениями: ${tFilesBad}`);
console.log(`панелей сверено: ${tPanels}, расхождений API↔эталон: ${tBadPanels}`);
console.log(`строк дашборда сверено: ${tRows}, расхождений дашборд(b3d↔xml): ${tBadInfos}`);
if (report.length) {
  console.log('\n--- расхождения (первые 60) ---');
  for (const r of report.slice(0, 60)) console.log(r);
}
process.exit(tFilesBad ? 1 : 0);
