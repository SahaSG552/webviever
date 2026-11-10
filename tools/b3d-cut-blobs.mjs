// tools/b3d-cut-blobs.mjs — расшифровка blob'ов записи-паза: какие blob'ы являются
// траекторией и профилем, какие — служебные.
//
// Запуск: node tools/b3d-cut-blobs.mjs <file.b3d> [panelIndex] [--all]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob, primExtent, primPathClosed } = await import(mod('geom.js'));
const { objectType, childListKid, modelRootIndex } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const file = argv[0];
const idx = Number(argv[1] || 0);
const ALL = argv.includes('--all');
const MINOPS = Number(arg('--min-ops', '0'));

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;

/** Панели МОДЕЛИ — тем же обходом, что и в адаптере. */
function modelPanels(roots) {
  const kids = (roots && roots[0] && roots[0].kids) || [];
  const mi = modelRootIndex(roots, {});
  const branch = mi >= 0 ? kids[mi] : null;
  const out = [];
  const visit = (rec) => {
    if (objectType(rec) === 'panel') out.push(rec);
    const lk = childListKid(rec);
    if (lk) for (const ch of lk.kids) visit(ch);
  };
  if (branch) for (const ch of branch.kids || []) visit(ch);
  return out;
}

const panels = modelPanels(roots);

/** Контейнер операций панели: type-0 ребёнок, у которого есть дети с blob-геометрией. */
function opsBox(rec) {
  for (const k of rec.kids || []) {
    if (k.type !== 0) continue;
    const ops = (k.kids || []).filter((g) => g.type === 0 && (g.kids || []).some((x) => x.type === 7 && decodeBlob(x.raw)));
    if (ops.length) return { name: k.name, ops };
  }
  return null;
}

const f = (v) => (Math.round(v * 1000) / 1000);

function dumpPrims(prims, indent) {
  if (!prims) { console.log(`${indent}(нет примитивов)`); return; }
  console.log(`${indent}примитивов: ${prims.length}, замкнут: ${primPathClosed(prims)}`);
  for (const p of prims.slice(0, 12)) {
    if (p.t === 'line') console.log(`${indent}  line (${f(p.x1)},${f(p.y1)}) → (${f(p.x2)},${f(p.y2)})`);
    else if (p.t === 'arc') console.log(`${indent}  arc  (${f(p.x1)},${f(p.y1)}) → (${f(p.x2)},${f(p.y2)}) центр (${f(p.cx)},${f(p.cy)})`);
    else if (p.t === 'circle') console.log(`${indent}  circle центр (${f(p.cx)},${f(p.cy)}) r=${f(p.r)}`);
    else console.log(`${indent}  ${JSON.stringify(p)}`);
  }
  if (prims.length > 12) console.log(`${indent}  … ещё ${prims.length - 12}`);
}

function dumpOp(op, indent) {
  console.log(`${indent}операция «${op.name || '?'}» (${(op.kids || []).length} полей):`);
  for (const k of op.kids || []) {
    if (k.type === 7) {
      const prims = decodeBlob(k.raw);
      const ext = primExtent(prims);
      console.log(`${indent}  [blob] ${k.name || '?'} ${k.raw.length}Б примитивов=${prims ? prims.length : 0}` +
        (ext ? ` bbox=(${f(ext.x0)},${f(ext.y0)})..(${f(ext.x1)},${f(ext.y1)})` : ''));
      if (prims) dumpPrims(prims, indent + '      ');
    } else if (k.type === 0) {
      console.log(`${indent}  [sub] ${k.name || '?'} → ${(k.kids || []).length} детей`);
      for (const g of k.kids || []) {
        console.log(`${indent}      ${g.name || '?'} type=${g.type} v=${typeof g.v === 'string' ? JSON.stringify(g.v) : g.v}`);
      }
    } else {
      console.log(`${indent}  ${k.name || '?'} type=${k.type} v=${typeof k.v === 'string' ? JSON.stringify(g0(k.v)) : k.v}`);
    }
  }
}
function g0(v) { return v.length > 40 ? v.slice(0, 40) + '…' : v; }

const targets = ALL ? panels.map((_, i) => i) : [idx];
for (const i of targets) {
  const rec = panels[i];
  if (!rec) continue;
  const box = opsBox(rec);
  if (!box) continue;
  if (box.ops.length < MINOPS) continue;
  console.log(`\n===== панель #${i} (${box.ops.length} операций) =====`);
  console.log(`контейнер «${box.name || '?'}»`);
  for (const op of box.ops) dumpOp(op, '  ');
}
