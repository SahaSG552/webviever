// tools/b3d-paths.mjs — пути и поля записей-панелей в .b3d (поиск устойчивых маркеров).
// Запуск: node tools/b3d-paths.mjs <file.b3d> [сколько]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob, primPathClosed } = await import(mod('geom.js'));

const file = process.argv[2];
const LIMIT = Number(process.argv[3] || 6);

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const root = tree.roots[0];

const nameKid = (r) => (r.kids || []).find((k) => (k.name === 'name' || k.name === 'Name') && k.type === 6)
  || (r.kids || []).find((k) => k.type === 6);
const posKid = (r) => (r.kids || []).find((k) => k.type === 0
  && (k.kids || []).some((f) => f.name === 'Rx') && (k.kids || []).some((f) => f.name === 'Ry'));
const hasCode = (r) => (r.kids || []).some((k) => (k.type === 4 || k.type === 5 || k.type === 10) && k.v === 4002);
const hasGeo = (r) => (r.kids || []).some((b) => b.type === 7 && b.raw && decodeBlob(b.raw));

/** Все поля записи (кратко). */
function fields(r) {
  return (r.kids || []).map((k) => {
    if (k.type === 6) return `${k.name}=«${String(k.v).slice(0, 18)}»`;
    if (k.type === 7) return `${k.name}=blob[${k.raw ? k.raw.length : 0}]`;
    if (k.type === 0) return `${k.name}={${(k.kids || []).map((x) => x.name).join(',')}}`;
    return `${k.name}=${k.v}`;
  }).join(' ');
}

let shown = 0;
const stack = [];
for (let i = root.kids.length - 1; i >= 0; i--) stack.push({ r: root.kids[i], path: root.kids[i].name || '?', top: i });
while (stack.length && shown < LIMIT) {
  const { r, path, top } = stack.pop();
  for (let i = r.kids.length - 1; i >= 0; i--) stack.push({ r: r.kids[i], path: path + ' > ' + (r.kids[i].name || '?'), top });
  if (!nameKid(r) || !posKid(r)) continue;
  if (!hasCode(r)) continue;
  if (!hasGeo(r)) continue;
  console.log(`\n[top=${top}] ${path}`);
  console.log('   поля: ' + fields(r));
  shown++;
}
// Сводка: у каких записей в дереве есть name+pos+code+geo — сгруппировать по top
const agg = new Map();
const st2 = [];
for (let i = root.kids.length - 1; i >= 0; i--) st2.push({ r: root.kids[i], top: i });
while (st2.length) {
  const { r, top } = st2.pop();
  for (const k of r.kids || []) st2.push({ r: k, top });
  if (!nameKid(r) || !posKid(r) || !hasCode(r) || !hasGeo(r)) continue;
  const key = `${top}:${root.kids[top].name}`;
  agg.set(key, (agg.get(key) || 0) + 1);
}
console.log('\n=== код 4002 + геометрия, по поддеревьям корня ===');
for (const [k, v] of agg) console.log(`  ${k}: ${v}`);
