#!/usr/bin/env node
/* tools/b3d-holes-detail.mjs — разбор записи AxisEnd/Holes (отверстия панели в .b3d).
 *
 * Запуск: node tools/b3d-holes-detail.mjs <file.b3d> [индекс панели]
 * Печатает: структуру записи Holes — имена, типы, значения, вложенные записи.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = p => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob, primExtent, primPathClosed } = await import(mod('geom.js'));

const file = process.argv[2];
const WANT = Number(process.argv[3] || 0);
const DEPTH = Number(process.argv[4] || 4);
const ONLY = process.argv[5] || '';

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const root = tree.roots[0];
const modelBranch = root.kids[4];

const isPanel = r => (r.kids || []).some(x => (x.type === 4 || x.type === 5 || x.type === 10) && x.v === 4002);
const nameOf = r => { const k = (r.kids || []).find(x => x.type === 6); return k ? String(k.v) : null; };

const panels = [];
const collect = r => { if (isPanel(r)) panels.push(r); for (const k of r.kids || []) if (k.type === 0) collect(k); };
collect(modelBranch);
console.log('панелей в ветке модели:', panels.length);
let p = panels[WANT];
if (ONLY) {
  p = panels.find(r => String(nameOf(r) || '').toLowerCase().includes(ONLY.toLowerCase()));
  console.log('найдено по имени:', nameOf(p), '| всего панелей', panels.length);
}
if (!p) { console.log('панели нет'); process.exit(0); }
console.log('панель:', nameOf(p));

const dump = (rec, ind, depth) => {
  if (depth > DEPTH) return;
  for (const k of rec.kids || []) {
    const kids = k.kids || [];
    const vals = kids.filter(x => x.type === 4 || x.type === 5 || x.type === 10)
      .map(x => `${x.name}=${typeof x.v === 'number' ? Number(x.v.toFixed(4)) : x.v}`).join(' ');
    const strs = kids.filter(x => x.type === 6).map(x => `${x.name}«${String(x.v).slice(0, 40)}»`).join(' ');
    let blob = '';
    if (k.type === 7 && k.raw) {
      const pr = decodeBlob(k.raw);
      blob = pr && pr.length ? ` blob ${pr.length} прим.${primPathClosed(pr) ? ' closed' : ''} габ ${Math.round(primExtent(pr).x1 - primExtent(pr).x0)}×${Math.round(primExtent(pr).y1 - primExtent(pr).y0)}` : ' blob не-геометрия';
    }
    console.log(`${ind}[${k.name}:t${k.type}] ${strs} ${vals} ${blob}${kids.length ? ' kids=' + kids.length : ''}`);
    if (k.type === 0 && kids.length) dump(k, ind + '  ', depth + 1);
  }
};
dump(p, '  ', 0);
