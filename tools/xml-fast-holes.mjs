// tools/xml-fast-holes.mjs — структурный разбор эталонного model.xml:
// для каждого узла-креппежа показывает СОБСТВЕННЫЕ отверстия (<fast><holes>,
// src="furn") и число присадочных отверстий в панелях (src="engine", fast=uid).
//
// Запуск: node tools/xml-fast-holes.mjs <file.model.xml> [--only-uid N] [--only-nofurn]

import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const file = argv[0];
const ONLY_UID = argv.includes('--only-uid') ? String(argv[argv.indexOf('--only-uid') + 1]) : null;
const ONLY_NOFURN = argv.includes('--only-nofurn');

const buf = fs.readFileSync(file);
const xml = new TextDecoder('windows-1251').decode(buf);

/** Разбор XML в дерево тегов (только открывающие/закрывающие + текст). */
function parseTree(s) {
  const root = { tag: '#root', attrs: {}, kids: [], text: '' };
  const stack = [root];
  const re = /<(\/?)([\w-]+)((?:\s+[\w-]+="[^"]*")*)\s*(\/?)>/g;
  let m;
  while ((m = re.exec(s))) {
    const [, close, tag, attrStr, selfClose] = m;
    if (close) { if (stack.length > 1) stack.pop(); continue; }
    const attrs = {};
    for (const a of attrStr.matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    const node = { tag, attrs, kids: [], text: '' };
    stack[stack.length - 1].kids.push(node);
    if (!selfClose) stack.push(node);
  }
  return root;
}

const tree = parseTree(xml);
const all = [];
(function walk(n) { for (const k of n.kids) { all.push(k); walk(k); } })(tree);

const fasteners = all.filter((n) => n.tag === 'node' && n.attrs.type === 'fastener');
const panels = all.filter((n) => n.tag === 'panel');

/** engine-отверстия по крепежам */
const engineByFast = new Map();
for (const p of panels) {
  const holes = [];
  (function collect(n) {
    if (n.tag === 'h') holes.push(n.attrs);
    for (const k of n.kids) collect(k);
  })(p);
  for (const h of holes) {
    if (h.src === 'engine' && h.fast !== undefined) {
      if (!engineByFast.has(h.fast)) engineByFast.set(h.fast, []);
      engineByFast.get(h.fast).push(h);
    }
  }
}

/** Собственные отверстия крепежа: <fast><holes> внутри его node */
function ownHoles(node) {
  const out = [];
  (function collect(n) {
    if (n.tag === 'h') out.push(n.attrs);
    for (const k of n.kids) collect(k);
  })(node);
  return out;
}

for (const f of fasteners) {
  const uid = f.attrs.uid;
  if (ONLY_UID !== null && uid !== ONLY_UID) continue;
  const own = ownHoles(f);
  const eng = engineByFast.get(uid) || [];
  if (ONLY_NOFURN && own.length) continue;
  console.log(`fast uid=${uid} "${f.attrs.name}"  собственных=${own.length} engine=${eng.length}`);
  for (const h of own) {
    console.log(`   furn x=${h.x} y=${h.y} z=${h.z} d=${h.d} depth=${h.depth} dir=(${h.dx},${h.dy},${h.dz}) mode=${h.mode ?? ''}`);
  }
  for (const h of eng) {
    console.log(`   eng  x=${h.x} y=${h.y} z=${h.z} d=${h.d} depth=${h.depth} dir=(${h.dx},${h.dy},${h.dz}) mode=${h.mode ?? ''}`);
  }
}
console.log(`\nвсего крепежей ${fasteners.length}, из них с engine-отверстиями ${engineByFast.size}`);
