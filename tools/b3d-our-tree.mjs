// tools/b3d-our-tree.mjs — дамп ТОГО дерева, которое строит импорт (adapter.js).
// Показывает, как вьюер видит модель: тип, имя, uid, позицию, число детей.
//
// Запуск: node tools/b3d-our-tree.mjs <file.b3d> [макс.уровень] [макс.детей]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));

const file = process.argv[2];
const MAXD = Number(process.argv[3] || 3);
const MAXK = Number(process.argv[4] || 5);
const PATH = process.argv[5] || '';      // «32/6» — спуск по индексам детей

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const { root, extras } = toViewerModel(tree.roots);

console.log(`${path.basename(file)}: импорт → ${extras.nodes} узлов, панелей ${extras.panels}, кромок ${extras.butts}, пазов ${extras.cuts}`);
console.log(`корень: type=${root.type} name=${JSON.stringify(root.name)} uid=${root.uid}`);

let base = root;
for (const part of PATH.split('/').filter(Boolean)) {
  const idx = Number(part);
  const kid = (base.children || [])[idx];
  if (!kid) { console.log(`нет узла по индексу ${part}`); process.exit(1); }
  console.log(`→ ${part}: ${kid.type} name=${JSON.stringify(String(kid.name || '').slice(0, 40))} uid=${kid.uid}`);
  base = kid;
}

function dump(n, d) {
  if (d > MAXD) return;
  const kids = n.children || [];
  for (let i = 0; i < Math.min(kids.length, MAXK); i++) {
    const k = kids[i];
    const p = k.pos ? `${k.pos.x},${k.pos.y},${k.pos.z}` : '';
    const extra = k.panel ? ` [panel t=${k.panel.thickness} cut=${(k.panel.cuts || []).length} butt=${(k.panel.butts || []).length}]` : '';
    console.log(`${'  '.repeat(d)}[${d}] ${k.type} name=${JSON.stringify(String(k.name || '').slice(0, 28))} uid=${k.uid} pos=${p}${extra}`);
    dump(k, d + 1);
  }
  if (kids.length > MAXK) console.log(`${'  '.repeat(d)}… ещё ${kids.length - MAXK}`);
}
dump(base, 1);
