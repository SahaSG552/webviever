/**
 * Выгрузка чертежей из файла модели — проверка движка без браузера.
 *
 *   node tools/draw-export.mjs public/samples/MEBCOM1221.model.xml --out dev/draw
 *   node tools/draw-export.mjs public/samples/MEBCOM1217.b3d --out dev/draw --paper A3 --columns 3
 *
 * Пишет: <out>/<имя>_лист1.svg … и <out>/<имя>.pdf
 */
import { DOMParser } from 'linkedom';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.DOMParser = DOMParser;

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

const { parseBazisXml } = await import('../src/parse.js');
const { readB3d } = await import('../src/b3d/readb3d.js');
const { buildDrawing, drawingFileName, renderSvg } = await import('../src/draw/index.js');
const { renderPdf } = await import('../src/draw/pdf.js');

const args = process.argv.slice(2);
const fileArg = args.find(a => !a.startsWith('--') && !/^\d+$/.test(a));
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
if (!fileArg) {
  console.error('Использование: node tools/draw-export.mjs <model.xml|model.b3d> [--out dir] [--paper A3] [--columns N] [--no-title] [--no-spec]');
  process.exit(2);
}
const file = resolve(ROOT, fileArg);
const outDir = resolve(ROOT, opt('out', 'dev/draw'));
mkdirSync(outDir, { recursive: true });

/* --- модель --- */
let model;
if (/\.b3d$/i.test(file)) {
  const buf = readFileSync(file);
  const res = await readB3d(new Uint8Array(buf));
  model = res.model;
} else {
  const bytes = readFileSync(file);
  let text;
  const head = bytes.subarray(0, 200).toString('latin1');
  if (/encoding="windows-1251"/i.test(head)) text = new TextDecoder('windows-1251').decode(bytes);
  else text = new TextDecoder('utf-8').decode(bytes);
  model = parseBazisXml(text);
}
if (!model.file) model.file = basename(file);   // .b3d не несёт <article>

/* --- настройки формата --- */
const patch = {};
if (opt('paper')) patch.paper = opt('paper');
if (opt('columns')) patch.detail = { columns: Number(opt('columns')) };
if (opt('rows')) patch.detail = Object.assign({}, patch.detail, { rows: Number(opt('rows')) });
if (args.includes('--no-title')) patch.title = { enabled: false };
if (args.includes('--no-spec')) patch.spec = { enabled: false };
if (args.includes('--no-dims')) patch.detail = Object.assign({}, patch.detail, { dims: false });
if (args.includes('--no-tables')) patch.detail = Object.assign({}, patch.detail, { holeTable: false });

/* --- сборка --- */
const t0 = Date.now();
const doc = buildDrawing(model, patch, {});
console.log(`Позиций: ${doc.doc.parts.length}, профилей: ${doc.doc.profiles.length}, фурнитуры: ${doc.doc.hardware.length}`);
console.log(`Листов: ${doc.sheets.length} (${doc.sheets.map(s => s.kind).join(', ')})`);
console.log(`Сборка: ${Date.now() - t0} мс`);

const base = drawingFileName(doc.doc);
for (const sh of doc.sheets) {
  const p = join(outDir, `${base}_${String(sh.index).padStart(2, '0')}_${sh.kind}.svg`);
  writeFileSync(p, renderSvg(sh), 'utf8');
  console.log('  ' + p);
}

/* --- PDF --- */
const fontPath = join(ROOT, 'public', 'fonts', 'Roboto_400Regular.ttf');
const boldPath = join(ROOT, 'public', 'fonts', 'Roboto_500Medium.ttf');
if (existsSync(fontPath)) {
  const font = new Uint8Array(readFileSync(fontPath));
  const fontBold = existsSync(boldPath) ? new Uint8Array(readFileSync(boldPath)) : undefined;
  const pdf = await renderPdf(doc.sheets, { font, fontBold, title: base });
  const pp = join(outDir, base + '.pdf');
  writeFileSync(pp, pdf);
  console.log('  ' + pp + ` (${Math.round(pdf.length / 1024)} КБ)`);
} else {
  console.log('  ! нет шрифта ' + fontPath + ' — PDF не собран');
}
