// tools/b3d-holes.mjs — что за записи Hole лежат внутри панелей в .b3d.
//
// Запуск: node tools/b3d-holes.mjs <file.b3d> [сколько панелей]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob, primExtent, primPathClosed } = await import(mod('geom.js'));

const file = process.argv[2];
const LIMIT = Number(process.argv[3] || 3);
const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const rootKids = tree.roots[0].kids;

const nameOf = (r) => { const k = (r.kids || []).find((x) => x.type === 6); return k ? String(k.v) : null; };
const isPanel = (r) => (r.kids || []).some((x) => (x.type === 4 || x.type === 5 || x.type === 10) && x.v === 4002);
const blobInfo = (k) => {
  if (k.type !== 7 || !k.raw) return '';
  const pr = decodeBlob(k.raw);
  if (!pr || !pr.length) return `${k.name}=blob[${k.raw.length}](не геометрия)`;
  const e = primExtent(pr);
  return `${k.name}=blob[${k.raw.length}] ${pr.length} примитивов${primPathClosed(pr) ? ' closed' : ''} габарит ${Math.round(e.x1 - e.x0)}×${Math.round(e.y1 - e.y0)}`;
};
const show = (rec, ind, depth) => {
  if (depth > 3) return;
  for (const k of rec.kids || []) {
    const nm = nameOf(k);
    const info = blobInfo(k);
    const kids = (k.kids || []);
    const nums = kids.filter((x) => (x.type === 4 || x.type === 5 || x.type === 10) && typeof x.v === 'number')
      .map((x) => `${x.name}=${x.v}`).join(' ');
    console.log(`${ind}[${k.name}:t${k.type}] ${nm !== null ? `«${String(nm).slice(0, 28)}»` : ''} ${info} ${nums} ${kids.length ? 'kids=' + kids.length : ''}`);
    if (k.type === 0 && kids.length) show(k, ind + '  ', depth + 1);
  }
};

let shown = 0;
const stack = [];
for (let i = rootKids[4].kids.length - 1; i >= 0; i--) stack.push({ r: rootKids[4].kids[i], path: rootKids[4].name + '>' + (rootKids[4].kids[i].name || '?') });
while (stack.length && shown < LIMIT) {
  const { r, path } = stack.pop();
  for (const k of r.kids || []) stack.push({ r: k, path: path + '>' + (k.name || '?') });
  if (!isPanel(r)) continue;
  // ищем в панели записи, содержащие Hole
  const holeHolders = (r.kids || []).filter((k) => k.type === 0 && (k.kids || []).some((x) => x.name === 'Hole'));
  if (!holeHolders.length) continue;
  console.log(`\n=== ПАНЕЛЬ ${nameOf(r)}  path=${path}`);
  show(r, '  ', 0);
  shown++;
}
if (!shown) console.log('в ветке модели нет панелей с записями Hole');
