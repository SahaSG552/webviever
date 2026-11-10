// tools/draw-text-check.mjs — поиск пересечений текстов на листах чертежа.
//
// Считает bbox каждого текста (с учётом anchor и поворота) и ищет пары,
// которые накладываются друг на друга. Нужен для контроля качества
// разметки размеров: подписи цепочек не должны ехать друг на друга.
//
// Запуск: node tools/draw-text-check.mjs [файл модели ...] [--eps 0.15]

import { DOMParser } from 'linkedom';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

globalThis.DOMParser = DOMParser;

const { textWidth } = await import('../src/draw/scene.js');
const { collectDrawing, collectBlocks } = await import('../src/draw/collect.js');

async function loadModel(file) {
  if (/\.b3d$/i.test(file)) {
    const { readB3d } = await import('../src/b3d/readb3d.js');
    const buf = readFileSync(resolve(file));
    const { model } = await readB3d(new Uint8Array(buf));
    model.file = file;
    return model;
  }
  const { parseBazisXml } = await import('../src/parse.js');
  return parseBazisXml(readFileSync(resolve(file), 'utf8'));
}

/** BBox текста в мм листа (y — базовая линия, как в SVG). */
function bbox(it) {
  const w = textWidth(it.s, it.size);
  const h = it.size * 1.05;
  const asc = it.size * 0.8, desc = it.size * 0.25;
  if (!it.rot) {
    const x0 = it.anchor === 'middle' ? it.x - w / 2 : (it.anchor === 'end' ? it.x - w : it.x);
    return { x0, x1: x0 + w, y0: it.y - asc, y1: it.y + desc };
  }
  // поворот на 90/-90: текст идёт вертикально, базовая линия — у края
  const x0 = it.rot > 0 ? it.x - desc : it.x - asc;
  const x1 = x0 + h;
  const cy = it.y;
  return { x0, x1, y0: cy - w / 2, y1: cy + w / 2 };
}

const args = process.argv.slice(2);
const eps = Number(args[args.indexOf('--eps') + 1]) || 0.15;
const files = args.filter(a => !a.startsWith('--') && !/^\d+(\.\d+)?$/.test(a));
const list = files.length ? files : [
  'public/samples/MEBCOM1217.b3d',
  'public/samples/MEBCOM1221.model.xml'
];

const { buildDrawing } = await import('../src/draw/index.js');

let totalBad = 0;
for (const file of list) {
  const model = await loadModel(file);
  const doc = buildDrawing(model, {});
  let badSheets = 0, pairs = 0;
  const worst = [];
  for (const sh of doc.sheets) {
    if (sh.kind !== 'detail') continue;
    const texts = sh.scene.filter(it => it.t === 'text' && it.s);
    const boxes = texts.map(it => ({ it, b: bbox(it) }));
    let n = 0;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        // текст с белой подложкой перекрывает то, что под ним — это не наложение
        if (boxes[i].it.bg || boxes[j].it.bg) continue;
        const a = boxes[i].b, b = boxes[j].b;
        const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
        const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
        if (ox > eps && oy > eps) {
          n++; pairs++;
          if (worst.length < 8) {
            worst.push(`лист ${sh.index}: «${boxes[i].it.s}»(${boxes[i].it.x.toFixed(1)},${boxes[i].it.y.toFixed(1)}` +
              `)${boxes[i].it.dimTag ? '[' + boxes[i].it.dimTag + ']' : ''}` +
              `×«${boxes[j].it.s}»(${boxes[j].it.x.toFixed(1)},${boxes[j].it.y.toFixed(1)})` +
              `${boxes[j].it.dimTag ? '[' + boxes[j].it.dimTag + ']' : ''} ` +
              `(${(ox).toFixed(2)}×${(oy).toFixed(2)} мм)`);
          }
        }
      }
    }
    if (n) badSheets++;
  }
  totalBad += pairs;
  console.log(`${file}: листов с пересечением текстов = ${badSheets}, пар = ${pairs}`);
  for (const w of worst) console.log('   ' + w);
}
console.log(totalBad === 0 ? '✓ тексты не пересекаются' : `✗ пар пересечений: ${totalBad}`);
process.exit(totalBad === 0 ? 0 : 1);
