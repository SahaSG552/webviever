// tools/b3d-fast-tree.mjs — где в дереве модели висят крепёж и панели.
//
// Печатает путь (цепочка родителей) для указанных uid: показывает, к какой
// панели (или блоку) крепёж привязан СТРУКТУРНО.
//
// Запуск: node tools/b3d-fast-tree.mjs <file.b3d> <uid> [<uid> ...]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { objectType, uidOf, nameKid, childListKid } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const file = argv[0];
const wants = new Set(argv.slice(1).map(String));

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;

const branch = (roots[0] && roots[0].kids && roots[0].kids[4]) || null;
if (!branch) { console.log('нет ветки модели'); process.exit(0); }

const walk = (rec, chain) => {
  const type = objectType(rec);
  const uid = uidOf(rec);
  const nm = nameKid(rec);
  const label = `${type}${uid !== undefined ? `#${uid}` : ''}${nm ? ` "${String(nm.v).slice(0, 40)}"` : ''}`;
  const next = chain.concat(label);
  if (uid !== undefined && wants.has(String(uid))) {
    console.log(`uid=${uid}  ${type}  →  ${next.join('  →  ')}`);
  }
  const lk = childListKid(rec);
  if (lk) for (const ch of lk.kids) walk(ch, next);
};

for (const ch of branch.kids || []) walk(ch, []);
