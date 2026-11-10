// tools/b3d-drill-debug.mjs — пошаговая трассировка движка сверления.
//
// Для заданного крепежа печатает: детали формы, их позиции в панели,
// направление сверления, найденную точку входа, глубину и итоговые отверстия
// по панелям — плюс то, что есть в эталоне для этого крепежа.
//
// Запуск: node tools/b3d-drill-debug.mjs <file.b3d> --fast <uid>

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));

const argv = process.argv.slice(2);
const file = argv[0];
const FAST = argv.includes('--fast') ? String(argv[argv.indexOf('--fast') + 1]) : null;
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;

const model = toViewerModel(roots);
function panels(node, out = []) {
  if (!node) return out;
  if (node.type === 'panel') out.push(node);
  for (const ch of node.children || []) panels(ch, out);
  return out;
}
const ps = panels(model.root);
console.log('=== наши отверстия с указанным fast ===');
let count = 0;
for (const p of ps) {
  for (const h of (p.panel.holes || [])) {
    if (FAST !== null && String(h.fast) !== FAST) continue;
    count++;
    if (count <= 20) {
      console.log(`  панель uid=${p.uid} x=${h.x} y=${h.y} z=${h.z} d=${h.d} depth=${h.depth} ` +
        `dir=(${h.dx},${h.dy},${h.dz}) mode=${h.mode}`);
    }
  }
}
console.log(`  всего ${count}`);

const xml = new TextDecoder('windows-1251').decode(
  fs.readFileSync(path.join(DIR, path.basename(file, '.b3d') + '.model.xml')));
const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)]
  .map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
console.log('\n=== эталонные отверстия с указанным fast ===');
const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
let pm;
let n = 0;
while ((pm = panelRe.exec(xml))) {
  let par = null;
  for (const t of nodeTags) if (t.at < pm.index && !t.self) par = t.a;
  const holes = [...pm[2].matchAll(/<h\b([^>]*)\/>/g)].map((h) => attrsOf(h[1]));
  for (const h of holes) {
    if (FAST !== null && String(h.fast) !== FAST) continue;
    n++;
    if (n <= 20) console.log(`  панель uid=${par && par.uid} ${JSON.stringify(h)}`);
  }
}
console.log(`  всего ${n}`);
