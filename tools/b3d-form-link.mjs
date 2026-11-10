// tools/b3d-form-link.mjs — как крепёж связан с записью формы каталога.
//
// Печатает компактную сводку по файлу: сколько крепежей находят форму по
// ХЕШУ (числовое поле записи), сколько — только по ИМЕНИ, и совпадают ли
// детали формы при этих двух способах.
//
// Запуск: node tools/b3d-form-link.mjs <file.b3d> [--diff N] [--all]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const R = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const file = argv[0];
const DIFF = argv.includes('--diff') ? Number(argv[argv.indexOf('--diff') + 1]) : 10;

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const rootKids = roots[0].kids;

const branch = R.drillBranch(rootKids);
const forms = [];
for (const rec of (branch && branch.kids) || []) {
  const parts = R.catalogParts(rec);
  if (!parts.length) continue;
  const name = R.formNameOf(rec);
  const hashes = [];
  for (const f of rec.kids || []) {
    if (typeof f.v === 'number' && Math.abs(f.v) > 1000) hashes.push({ name: f.name || '?', v: f.v });
  }
  forms.push({ rec, name, hashes, parts });
}
const hashIndex = new Map();
for (const f of forms) for (const h of f.hashes) {
  if (!hashIndex.has(h.v)) hashIndex.set(h.v, []);
  hashIndex.get(h.v).push(f);
}
const nameIndex = new Map();
for (const f of forms) {
  if (f.name === undefined) continue;
  for (const n of [String(f.name), String(f.name).replace(/[\r\n].*$/s, '').replace(/\s+$/, '')]) {
    if (!nameIndex.has(n)) nameIndex.set(n, []);
    nameIndex.get(n).push(f);
  }
}

const sig = (parts) => parts.map((p) => `(${p.x},${p.y},${p.z})[${p.flags.join('/')}]r${p.r}o${p.depth}m${p.mode}`).join(' ');

let total = 0; let byHash = 0; let byHashOnly = 0; let diff = 0; let noHash = 0; let ambiguous = 0;
let shown = 0;
const visit = (rec) => {
  if (R.objectType(rec) === 'fastener') {
    total++;
    const kids = rec.kids || [];
    const nameKid = R.nameKid(rec);
    const nm = nameKid ? String(nameKid.v) : null;
    const short = nm ? nm.replace(/[\r\n].*$/s, '').replace(/\s+$/, '') : null;
    const nmForms = (nm && nameIndex.get(nm)) || (short && nameIndex.get(short)) || [];
    const hashHits = [];
    for (const f of kids) {
      if (typeof f.v !== 'number' || Math.abs(f.v) <= 1000) continue;
      const hit = hashIndex.get(f.v);
      if (hit) for (const h of hit) if (!hashHits.includes(h)) hashHits.push(h);
    }
    if (hashHits.length) byHash++;
    else noHash++;
    if (hashHits.length > 1) ambiguous++;
    const h0 = hashHits[0];
    const n0 = nmForms[0];
    if (h0 && n0 && sig(h0.parts) !== sig(n0.parts)) {
      diff++;
      if (shown < DIFF) {
        shown++;
        console.log(`крепёж uid=${R.uidOf(rec)} «${(nm || '').replace(/[\r\n].*$/s, '')}»`);
        console.log(`  по хешу : ${sig(h0.parts)}`);
        console.log(`  по имени: ${sig(n0.parts)}`);
        console.log(`  вариантов по имени: ${nmForms.length}, по хешу: ${hashHits.length}`);
      }
    }
    if (hashHits.length && !nmForms.length) byHashOnly++;
  }
  const lk = R.childListKid(rec);
  if (lk) for (const ch of lk.kids) visit(ch);
};
const modelBranch = rootKids[4];
if (modelBranch) for (const ch of modelBranch.kids) visit(ch);
console.log(`\n${path.basename(file)}: крепежей ${total}; по хешу ${byHash} (без хеша ${noHash}, неоднозначных ${ambiguous});`
  + ` только по хешу ${byHashOnly}; детали формы по хешу ≠ по имени: ${diff}`);
