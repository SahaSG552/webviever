// tools/b3d-tree-map.mjs — сверка дерева записей .b3d с эталонным деревом model.xml.
//
// Проверяем две гипотезы:
//   (A) кватернион = последние 4 поля под-объекта позиции (x,y,z,w);
//   (B) записи-объекты ветки модели = узлы дерева model.xml, тип определяется
//       кодом класса (числовое поле, значение = Edges).
//
// Запуск: node tools/b3d-tree-map.mjs <file.b3d> <file.model.xml>

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));

const b3dFile = process.argv[2];
const xmlFile = process.argv[3];

const buf = new Uint8Array(fs.readFileSync(b3dFile));
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const rootKids = tree.roots[0].kids;

const nameOf = (r) => {
  const k = (r.kids || []).find((x) => x.type === 6);
  return k ? String(k.v) : null;
};
const classOf = (r) => {
  const k = (r.kids || []).find((x) => (x.type === 4 || x.type === 5 || x.type === 10) && typeof x.v === 'number' && x.v !== 0);
  return k ? { field: k.name, code: k.v } : null;
};
const posOf = (r) => {
  const pk = (r.kids || []).find((k) => k.type === 0
    && (k.kids || []).some((f) => f.name === 'Rx') && (k.kids || []).some((f) => f.name === 'Ry'));
  if (!pk) return null;
  const f = (n) => (pk.kids || []).find((x) => x.name === n);
  const first3 = (pk.kids || []).slice(0, 3).filter((x) => typeof x.v === 'number');
  const last4 = (pk.kids || []).filter((x) => typeof x.v === 'number').slice(-4);
  return {
    field: pk.name,
    pos: first3.length === 3 ? [first3[0].v, first3[1].v, first3[2].v] : null,
    quatLast4: last4.length === 4 ? [last4[0].v, last4[1].v, last4[2].v, last4[3].v] : null,
    allFields: (pk.kids || []).map((x) => `${x.name}=${typeof x.v === 'number' ? x.v : ''}`).join(' '),
  };
};
/** Поле-список детей-объектов: type-0 kid, у которого дети — записи-объекты
 *  (есть строковое имя И код класса). Имя поля пляшет: sign / Data / … */
const isObjectRec = (r) => !!(r && r.kids && nameOf(r) !== null && classOf(r));
const listKid = (r) => (r.kids || []).find((k) => k.type === 0
  && (k.kids || []).length && (k.kids || []).every((x) => x.type === 0)
  && (k.kids || []).some((x) => isObjectRec(x)));

// --- обход ветки модели: её ДЕТИ — верхнеуровневые объекты ---
const MODEL = 4;
const stats = new Map();          // код класса → {n, names, fields}
const objects = [];               // плоский список записей-объектов
const stack = [];
for (let i = rootKids[MODEL].kids.length - 1; i >= 0; i--) stack.push({ r: rootKids[MODEL].kids[i], depth: 0, parent: null });
while (stack.length) {
  const { r, depth, parent } = stack.pop();
  const nm = nameOf(r);
  const cls = classOf(r);
  const lk = listKid(r);
  objects.push({ r, nm, cls, depth, parent, listKid: lk });
  if (cls) {
    let e = stats.get(cls.code);
    if (!e) { e = { n: 0, names: [], fields: new Set() }; stats.set(cls.code, e); }
    e.n++;
    if (nm && e.names.length < 4) e.names.push(nm);
    for (const k of r.kids || []) e.fields.add(k.name);
  }
  if (lk) {
    const kids = (lk.kids || []);
    for (let i = kids.length - 1; i >= 0; i--) stack.push({ r: kids[i], depth: depth + 1, parent: r });
  }
}

console.log(`=== ${path.basename(b3dFile)}: ветка модели «${rootKids[MODEL]?.name}»`);
console.log(`  записей-объектов в ветке: ${objects.length}`);
console.log('  коды класса в ветке модели:');
for (const [code, e] of [...stats.entries()].sort((a, b) => b[1].n - a[1].n)) {
  console.log(`    ${code}: n=${e.n}  примеры: ${e.names.join(' | ')}`);
  console.log(`        поля: ${[...e.fields].join(', ')}`);
}

// --- эталон ---
const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(xmlFile));
const nodes = [];
for (const m of xml.matchAll(/<node\b([^>]*)>/g)) {
  const a = {};
  for (const q of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) a[q[1]] = q[2];
  nodes.push(a);
}
const byType = {};
for (const n of nodes) byType[n.type] = (byType[n.type] || 0) + 1;
console.log(`\n=== ЭТАЛОН ${path.basename(xmlFile)}: узлов ${nodes.length}`);
console.log('  по типам: ' + JSON.stringify(byType));
const byName = new Map();
for (const n of nodes) if (n.name) {
  if (!byName.has(n.name)) byName.set(n.name, []);
  byName.get(n.name).push(n);
}
console.log('\n  сверка по имени (первые 12 совпадений):');
let shown = 0;
for (const o of objects) {
  if (!o.nm || shown >= 12) continue;
  const refs = byName.get(o.nm);
  if (!refs) continue;
  const ref = refs[0];
  const p = posOf(o.r);
  console.log(`  «${o.nm}» класс=${o.cls?.code} → XML type=${ref.type}`);
  console.log(`      b3d pos=${p?.pos?.join(';')} quat(last4)=${p?.quatLast4?.map((v) => (Math.round(v * 1000) / 1000)).join(';')}`);
  console.log(`      xml pos=${ref.pos} quat=${ref.quat}`);
  console.log(`      поля позиции: ${p?.allFields}`);
  shown++;
}
