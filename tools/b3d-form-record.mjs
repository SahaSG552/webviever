// tools/b3d-form-record.mjs — полный дамп записи формы крепежа.
//
// Печатает дерево записи формы (все поля, с именами и значениями), чтобы
// найти признак, отличающий формы, которые движок сверления сверлит в
// панель, от форм с «собственными» отверстиями фурнитуры.
//
// Запуск: node tools/b3d-form-record.mjs <file.b3d> --fast <uid>

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const R = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const file = argv[0];
const FAST = argv.includes('--fast') ? String(argv[argv.indexOf('--fast') + 1]) : null;

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const rootKids = roots[0].kids;

// крепёж по uid
let fastRec = null;
{
  const branch = rootKids[4];
  const visit = (rec) => {
    if (fastRec) return;
    if (R.objectType(rec) === 'fastener' && String(R.uidOf(rec)) === FAST) { fastRec = rec; return; }
    const lk = R.childListKid(rec);
    if (lk) for (const ch of lk.kids) visit(ch);
  };
  if (branch) for (const ch of branch.kids) visit(ch);
}
if (!fastRec) { console.log('крепёж не найден'); process.exit(0); }

// форма: по каталогу ролей (ключ → детали), затем запись формы целиком
const catalog = R.fastenerCatalog(roots);
const parts = R.formPartsOf(catalog, fastRec);
if (!parts) { console.log('форма не найдена'); process.exit(0); }
const sig = (ps) => ps.map((p) => `${p.x},${p.y},${p.z},${p.flags.join('/')},${p.r},${p.depth}`).join(';');
const want = sig(parts);
let formRec = null;
const branch = R.drillBranch(rootKids);
for (const rec of (branch && branch.kids) || []) {
  const ps = R.catalogParts(rec);
  if (ps.length && sig(ps) === want) { formRec = rec; break; }
}
if (!formRec) { console.log('запись формы не найдена'); process.exit(0); }

const dump = (node, ind, depth) => {
  if (depth > 4) { console.log(`${ind}…`); return; }
  const kids = node.kids || [];
  const nums = kids.filter((k) => typeof k.v === 'number');
  const others = kids.filter((k) => typeof k.v !== 'number');
  const head = `${ind}${node.name || '(без имени)'} t=${node.type}` +
    (node.v !== undefined ? ` v=${typeof node.v === 'number' ? node.v : JSON.stringify(node.v)}` : '') +
    (nums.length ? ` [${nums.map((f) => `${f.name}=${f.v}`).join(' ')}]` : '');
  console.log(head);
  for (const h of others) dump(h, `${ind}  `, depth + 1);
};
console.log(`крепёж uid=${FAST}`);
dump(formRec, '', 0);
