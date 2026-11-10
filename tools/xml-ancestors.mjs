// tools/xml-ancestors.mjs — цепочка предков узла эталона по uid.
//
// Запуск: node tools/xml-ancestors.mjs <file.model.xml> <uid> [<uid> ...]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const mod = (p) => pathToFileURL(path.join(here, p)).href;
const { readCp1251, parseTree, findByUid, ancestors } = await import(mod('xmltree.mjs'));

const argv = process.argv.slice(2);
const file = argv[0];
const uids = argv.slice(1);
const tree = parseTree(readCp1251(file));

for (const uid of uids) {
  const n = findByUid(tree, uid);
  if (!n) { console.log(`uid=${uid}: не найден`); continue; }
  console.log(`\nuid=${uid} <${n.tag}>`);
  for (const a of ancestors(n)) {
    const t = a.attrs.type ? ` type=${a.attrs.type}` : '';
    console.log(`   ${'  '.repeat(Math.max(0, 2))}<${a.tag}${t} uid=${a.attrs.uid ?? '-'} name="${a.attrs.name ?? ''}"`);
  }
}
