// tools/b3d-dbg.mjs — отладка: панели без числового поля после имени (uid не найден).
// Запуск: node tools/b3d-dbg.mjs <file.b3d>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { nameKid, objectType, classCodeOf, posKid, posComponents } = await import(mod('roles.js'));

const buf = new Uint8Array(fs.readFileSync(process.argv[2]));
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);

const stack = [tree.roots[0].kids[4]];
let n = 0;
let shown = 0;
while (stack.length) {
  const r = stack.pop();
  for (const k of r.kids || []) stack.push(k);
  if (objectType(r) !== 'panel') continue;
  n++;
  const kids = r.kids || [];
  const nk = nameKid(r);
  const ni = nk ? kids.indexOf(nk) : -1;
  let hasNum = false;
  for (let i = ni + 1; i < kids.length; i++) {
    const k = kids[i];
    if (k.type === 0) continue;
    if ((k.type === 3 || k.type === 4 || k.type === 5 || k.type === 10) && typeof k.v === 'number') { hasNum = true; break; }
  }
  if (hasNum) continue;
  const p = posComponents(posKid(r));
  console.log(`панель «${nk ? String(nk.v).slice(0, 30) : '?'}» pos=${p.x};${p.y};${p.z} класс=${classCodeOf(r)}`);
  console.log('  поля: ' + kids.map((k) => `${k.name}:${k.type}${k.type === 6 ? `=«${String(k.v).slice(0, 24)}»` : `=${k.v}`}`).join(', '));
  shown++;
  if (shown >= 3) break;
}
console.log(`панелей всего ${n}, без числового uid-поля: показано ${shown}`);
