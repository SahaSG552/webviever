// tools/b3d-tree-debug.mjs — разбор дерева: типы узлов, крепёж по панелям.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { collectModel } = await import(mod('adapter.js'));

const file = process.argv[2];
const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const { children, panelList, fastParts, counters } = collectModel(roots);

console.log('counters', counters);
console.log('children', children.length, 'panelList', panelList.length, 'fastParts', fastParts.length);

const types = new Map();
let fastNodes = 0; let fastWithUid = 0;
const visit = (n, depth) => {
  types.set(n.type, (types.get(n.type) || 0) + 1);
  if (n.type === 'fastener') { fastNodes++; if (n.uid !== undefined) fastWithUid++; }
  if (depth < 3) console.log('  '.repeat(depth), n.type, n.uid, n.name);
  for (const ch of n.children || []) visit(ch, depth + 1);
};
for (const ch of children) visit(ch, 0);
console.log('типы', [...types.entries()]);
console.log('узлов-крепёж', fastNodes, 'с uid', fastWithUid);
console.log('uid крепежей в fastParts (первые 5)', fastParts.slice(0, 5).map((f) => f.uid));
