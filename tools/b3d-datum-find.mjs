// tools/b3d-datum-find.mjs — поиск поля записи крепежа, кодирующего DatumMode.
//
// Для каждого файла: для каждого индекса поля записи проверяем, однозначно ли
// значение поля определяет datum из эталона (<fast datum="…">) и наоборот.
//
// Запуск: node tools/b3d-datum-find.mjs [--dir <каталог>]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const R = await import(mod('roles.js'));
const { readCp1251, parseTree, allNodes } = await import(pathToFileURL(path.join(PROJECT, 'tools', 'xmltree.mjs')).href);

const argv = process.argv.slice(2);
const DIR = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1]
  : 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d')).sort();
const hits = [];

for (const f of files) {
  const xmlPath = path.join(DIR, f.replace(/\.b3d$/i, '.model.xml'));
  if (!fs.existsSync(xmlPath)) continue;
  const buf = fs.readFileSync(path.join(DIR, f));
  let roots;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch (e) { continue; }

  const fastRecs = new Map();
  {
    const branch = (roots[0].kids || [])[4];
    const visit = (rec) => {
      if (R.objectType(rec) === 'fastener') {
        const uid = R.uidOf(rec);
        if (uid !== undefined) fastRecs.set(String(uid), rec);
      }
      const lk = R.childListKid(rec);
      if (lk) for (const ch of lk.kids) visit(ch);
    };
    if (branch) for (const ch of branch.kids) visit(ch);
  }
  const tree = parseTree(readCp1251(xmlPath));
  const datum = new Map();
  for (const n of allNodes(tree)) {
    if (n.tag === 'node' && n.attrs.type === 'fastener' && n.attrs.uid !== undefined) {
      for (const k of n.kids) if (k.tag === 'fast' && k.attrs.datum !== undefined) datum.set(String(n.attrs.uid), Number(k.attrs.datum));
    }
  }
  const cat = R.fastenerCatalog(roots);

  // по индексу поля: значение → набор datum
  const byIdx = new Map();      // idx → Map(value → Set(datum))
  const datumToVals = new Map(); // datum → Set(value)
  for (const [uid, rec] of fastRecs) {
    if (!datum.has(uid)) continue;
    const d = datum.get(uid);
    const kids = rec.kids || [];
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      if (typeof k.v !== 'number') continue;
      if (!byIdx.has(i)) byIdx.set(i, new Map());
      const m = byIdx.get(i);
      if (!m.has(k.v)) m.set(k.v, new Set());
      m.get(k.v).add(d);
      if (!datumToVals.has(i)) datumToVals.set(i, new Map());
      const dm = datumToVals.get(i);
      if (!dm.has(d)) dm.set(d, new Set());
      dm.get(d).add(k.v);
    }
  }
  for (const [i, m] of byIdx) {
    let clean = 0; let n = 0;
    for (const [, s] of m) { n++; if (s.size === 1) clean++; }
    if (!n) continue;
    const dm = datumToVals.get(i);
    let clean2 = 0; let n2 = 0;
    for (const [, s] of dm) { n2++; if (s.size === 1) clean2++; }
    const name = [...fastRecs.values()].map((r) => (r.kids || [])[i]).find(Boolean);
    hits.push({ f, i, name: name ? name.name : '?', clean, n, clean2, n2, vals: m.size });
  }
}

hits.sort((a, b) => (b.clean / b.n) - (a.clean / a.n) || (b.n - a.n));
console.log('idx имя             значений  знач→datum чисто   datum→знач чисто');
for (const h of hits) {
  if (h.n < 20) continue;
  if (h.vals > 12) continue;                 // только поля с малым набором значений
  console.log(`${String(h.i).padStart(3)} ${String(h.name).padEnd(16)} ${String(h.vals).padStart(7)}   ${String(h.clean).padStart(6)}/${String(h.n).padEnd(6)} ${String(h.clean2).padStart(6)}/${String(h.n2).padEnd(6)}  ${h.f}`);
}
