// tools/b3d-pos.mjs — сырые поля под-объекта позиции у записей-панелей.
// Запуск: node tools/b3d-pos.mjs <file.b3d> [сколько]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));

const file = process.argv[2];
const LIMIT = Number(process.argv[3] || 8);
const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const root = tree.roots[0];

const nameKid = (r) => (r.kids || []).find((k) => (k.name === 'name' || k.name === 'Name') && k.type === 6)
  || (r.kids || []).find((k) => k.type === 6);
const hasCode = (r) => (r.kids || []).some((k) => (k.type === 4 || k.type === 5 || k.type === 10) && k.v === 4002);

console.log(`=== ${path.basename(file)}`);
let shown = 0;
const stack = [];
for (let i = root.kids.length - 1; i >= 0; i--) stack.push({ r: root.kids[i], path: root.kids[i].name || '?', top: i });
while (stack.length && shown < LIMIT) {
  const { r, path, top } = stack.pop();
  for (let i = r.kids.length - 1; i >= 0; i--) stack.push({ r: r.kids[i], path: path + '>' + (r.kids[i].name || '?'), top });
  if (!hasCode(r) || !nameKid(r)) continue;
  const nk = nameKid(r);
  const subs = (r.kids || []).filter((k) => k.type === 0);
  console.log(`\n[top=${top}] ${path}  имя=«${nk.v}»`);
  for (const s of subs) {
    console.log(`   под-объект ${s.name}: ` + (s.kids || []).map((f) => `${f.name}=${typeof f.v === 'number' ? f.v : (f.type === 7 ? 'blob' : f.v)}`).join(', '));
  }
  shown++;
}
