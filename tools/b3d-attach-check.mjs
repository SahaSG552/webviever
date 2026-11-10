// tools/b3d-attach-check.mjs — проверка гипотезы «крепёж сверлится только
// в панели СВОЕГО родительского блока (поддерева)».
//
// Для каждого engine-отверстия эталона проверяем: панель-получатель лежит в
// поддереве родителя крепежа? Считаем совпадения/нарушения.
//
// Запуск: node tools/b3d-attach-check.mjs [--dir <каталог>]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const R = await import(mod('roles.js'));
const { readCp1251, parseTree, allNodes, ancestors } = await import(pathToFileURL(path.join(PROJECT, 'tools', 'xmltree.mjs')).href);

const argv = process.argv.slice(2);
const DIR = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1]
  : 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d')).sort();
let ok = 0; let bad = 0; let noFast = 0;
const badEx = [];
const perFile = [];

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

  // дерево модели с родителями
  const nodes = [];
  const byUid = new Map();
  {
    const branch = (roots[0].kids || [])[4];
    const visit = (rec, parent) => {
      const type = R.objectType(rec);
      if (!type) return;
      const node = { rec, type, uid: R.uidOf(rec), parent, kids: [] };
      nodes.push(node);
      if (node.uid !== undefined && !byUid.has(String(node.uid))) byUid.set(String(node.uid), node);
      if (parent) parent.kids.push(node);
      const lk = R.childListKid(rec);
      if (lk) for (const ch of lk.kids) visit(ch, node);
    };
    if (branch) for (const ch of branch.kids) visit(ch, null);
  }
  /** Множество uid панелей в поддереве узла. */
  const panelsOf = new Map();
  const collect = (n) => {
    const s = new Set();
    if (n.type === 'panel' && n.uid !== undefined) s.add(String(n.uid));
    for (const k of n.kids) for (const x of collect(k)) s.add(x);
    panelsOf.set(n, s);
    return s;
  };
  for (const n of nodes) collect(n);

  const tree = parseTree(readCp1251(xmlPath));
  let fOk = 0; let fBad = 0;
  for (const n of allNodes(tree)) {
    if (n.tag !== 'h' || n.attrs.src !== 'engine') continue;
    if (n.attrs.fast === undefined) continue;
    const chain = ancestors(n);
    let pnode = null;
    for (let i = chain.length - 1; i >= 0; i--) {
      if (chain[i].tag === 'node' && chain[i].attrs.type === 'panel') { pnode = chain[i]; break; }
    }
    if (!pnode) continue;
    const fast = byUid.get(String(n.attrs.fast));
    if (!fast) { noFast++; continue; }
    const pset = fast.parent ? panelsOf.get(fast.parent) : new Set();
    if (pset && pset.has(String(pnode.attrs.uid))) ok++; else {
      bad++; fBad++;
      if (badEx.length < 20) {
        badEx.push(`${f} fast=${n.attrs.fast} (родитель: ${fast.parent ? fast.parent.type + ' uid=' + fast.parent.uid : 'нет'}) → панель ${pnode.attrs.uid}`);
      }
    }
  }
  perFile.push(`${f}: нарушений ${fBad}`);
}

for (const s of perFile) console.log(s);
console.log(`\nсовпало ${ok}; нарушений ${bad}; без крепежа ${noFast}`);
for (const e of badEx) console.log('  НАРУШЕНИЕ: ' + e);
