// draw-callout-check.mjs — проверка раскладки выносок на титульном листе.
//
// Считает, сколько пар выносок (лидеров) пересекаются, и печатает худшие
// случаи. Использование:
//   node tools/draw-callout-check.mjs [файл модели ...]

import { DOMParser } from 'linkedom';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

globalThis.DOMParser = DOMParser;

const { collectDrawing, collectBlocks } = await import('../src/draw/collect.js');
const { wireView, layoutCallouts, layoutCalloutsLocal } = await import('../src/draw/wire.js');
const { mergeFormat, DEFAULT_FORMAT } = await import('../src/draw/format.js');

async function loadModel(file) {
  if (/\.b3d$/i.test(file)) {
    const { readB3d } = await import('../src/b3d/readb3d.js');
    const buf = readFileSync(file);
    const { model } = await readB3d(new Uint8Array(buf));
    model.file = file;
    return model;
  }
  const { parseBazisXml } = await import('../src/parse.js');
  return parseBazisXml(readFileSync(file, 'utf8'));
}

/** Пересекаются ли отрезки AB и CD (с точностью eps)? */
function segIntersect(a, b, c, d) {
  const cross = (ox, oy, ax, ay, bx, by) => (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);
  const d1 = cross(c.x, c.y, a.x, a.y, b.x, b.y);
  const d2 = cross(d.x, d.y, a.x, a.y, b.x, b.y);
  const d3 = cross(a.x, a.y, c.x, c.y, d.x, d.y);
  const d4 = cross(b.x, b.y, c.x, c.y, d.x, d.y);
  const eps = 1e-9;
  if (((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) &&
      ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))) return true;
  return false;
}

const files = process.argv.slice(2);
const list = files.length ? files : [
  'public/samples/MEBCOM1217.b3d',
  'public/samples/MEBCOM1221.model.xml'
];

let totalBad = 0;
for (const file of list) {
  const model = await loadModel(resolve(file));
  const format = mergeFormat(DEFAULT_FORMAT, {});
  const doc = collectDrawing(model);
  // область листа как в title.js (без таблицы позиций — весь кадр)
  const paper = format.paper === 'A4' ? { w: 297, h: 210 } : { w: 420, h: 297 };
  const viewArea = { x: 12, y: 26, w: paper.w - 24, h: paper.h - 26 - 15 - 4 };
  const wire = wireView(model, viewArea, { margin: 7 });
  const byUid = new Map(doc.parts.map(p => [String(p.node.uid), p]));
  const items = [];
  for (const l of wire.labels) {
    const p = byUid.get(String(l.node.uid));
    if (p) items.push({ pos: p.pos, center: l.center, box: l.box });
  }
  const co = layoutCallouts(items, wire.rect, viewArea, { pad: 4.2, step: 4.6 });
  const coL = layoutCalloutsLocal(items, wire.rect, viewArea, { r: 2.0 });
  const count = (list) => {
    const segs = list.map(c => ({ a: c.center, b: { x: c.x, y: c.y }, pos: c.pos }));
    let bad = 0; const worst = [];
    for (let i = 0; i < segs.length; i++) {
      for (let j = i + 1; j < segs.length; j++) {
        if (segIntersect(segs[i].a, segs[i].b, segs[j].a, segs[j].b)) {
          bad++;
          if (worst.length < 6) worst.push(`${segs[i].pos}×${segs[j].pos}`);
        }
      }
    }
    return { bad, worst };
  };
  const ring = count(co);
  const loc = count(coL);
  let minGap = Infinity;
  for (let i = 0; i < co.length; i++) {
    const a = co[i], b = co[(i + 1) % co.length];
    minGap = Math.min(minGap, Math.hypot(a.x - b.x, a.y - b.y));
  }
  console.log(`${file}: позиций=${items.length}`);
  console.log(`   кольцо: пересечений=${ring.bad} мин.зазор=${minGap.toFixed(2)} мм ${ring.worst.join(', ')}`);
  console.log(`   местная: пересечений=${loc.bad} ${loc.worst.join(', ')}`);
  totalBad += Math.min(ring.bad, loc.bad);

  // выноски блоков на общем виде (кольцевая раскладка)
  const blocks = collectBlocks(model, doc, { depth: 'auto' });
  if (blocks.length) {
    const byUid = new Map(wire.labels.map(l => [String(l.node.uid), l]));
    const bItems = [];
    for (const b of blocks) {
      const pts = [];
      let cx = 0, cy = 0, n = 0;
      const collect = node => {
        const l = byUid.get(String(node.uid));
        if (l) { for (const p of l.pts) pts.push(p); cx += l.center.x; cy += l.center.y; n++; }
        for (const c of node.children || []) collect(c);
      };
      collect(b.node);
      if (n) bItems.push({ pos: b.pos, center: { x: cx / n, y: cy / n }, pts });
    }
    const bc = layoutCalloutsLocal(bItems, wire.rect, viewArea, { r: 2.2 });
    const res = count(bc);
    console.log(`   блоков: ${blocks.length} выносок=${bc.length} пересечений=${res.bad} ${res.worst.join(', ')}`);
    totalBad += res.bad;
  }
}
console.log(totalBad === 0 ? '✓ выноски не пересекаются' : `✗ пересечений суммарно (минимум из двух раскладок): ${totalBad}`);
process.exit(totalBad === 0 ? 0 : 1);
