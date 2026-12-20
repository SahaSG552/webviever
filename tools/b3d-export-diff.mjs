// tools/b3d-export-diff.mjs — разница между выгрузкой Базиса и выгрузкой из WM.
//
// Оба файла produced ОДНИМ скриптом (`export_model_xml.js`), поэтому узлы
// сопоставляются по UID, а внутри узла — по тегу и содержимому.
//
// Запуск:
//   node tools/b3d-export-diff.mjs <наш.model.xml> <эталон.model.xml> [--limit N]

import fs from 'node:fs';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const LIMIT = Number(arg('--limit', '25'));

const cp = (f) => new TextDecoder('windows-1251').decode(fs.readFileSync(f));

/** Мини-парсер XML: дерево { tag, attrs, kids }. */
function parse(xml) {
  const root = { tag: '#root', attrs: {}, kids: [] };
  const stack = [root];
  const re = /<([!?/]?)([A-Za-z0-9_:.-]*)((?:\s+[A-Za-z0-9_:.-]+\s*=\s*"[^"]*")*)\s*(\/?)>|<\/([A-Za-z0-9_:.-]+)\s*>|<!--[\s\S]*?-->/g;
  let m;
  while ((m = re.exec(xml))) {
    if (m[1] === '!' || m[1] === '?') continue;
    if (m[1] === '/' || m[5]) { if (stack.length > 1) stack.pop(); continue; }
    const tag = m[2];
    if (!tag) continue;
    const attrs = {};
    for (const a of m[3].matchAll(/([A-Za-z0-9_:.-]+)\s*=\s*"([^"]*)"/g)) attrs[a[1]] = a[2];
    const node = { tag, attrs, kids: [] };
    stack[stack.length - 1].kids.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}

const IGNORE = new Set(['exported', 'file']);
const near = (a, b) => {
  if (a === b) return true;
  const x = Number(a), y = Number(b);
  if (Number.isFinite(x) && Number.isFinite(y)) return Math.abs(x - y) < 0.002;
  return false;
};

/** Плоский список узлов по UID (последний выигрывает — UID уникален). */
function byUid(tree) {
  const out = new Map();
  const walk = (n) => {
    const uid = n.attrs.uid;
    if (uid !== undefined && n.tag === 'node') out.set(uid, n);
    for (const k of n.kids) walk(k);
  };
  for (const k of tree.kids) walk(k);
  return out;
}

/**
 * Блоки внутри узла, сгруппированные по ТЕГУ: порядок блоков разных тегов
 * (props/children) в двух выгрузках разный, а блоки одного тега идут
 * по порядку.
 */
function groupTags(node) {
  const out = new Map();
  for (const k of node.kids) {
    if (!out.has(k.tag)) out.set(k.tag, []);
    out.get(k.tag).push(k);
  }
  return out;
}

const out = [];
const stats = new Map();
const byName = new Map();
const add = (kind, text, name) => {
  stats.set(kind, (stats.get(kind) || 0) + 1);
  if (name) byName.set(name, (byName.get(name) || 0) + 1);
  out.push(`${kind}: ${text}`);
};

const ours = parse(cp(argv[0]));
const ref = parse(cp(argv[1]));
const A = byUid(ours), B = byUid(ref);

for (const [uid, node] of A) {
  const other = B.get(uid);
  if (!other) { add('нет-узла', `uid ${uid} (${node.attrs.type || node.attrs.name || ''}) есть только у нас`); continue; }
  const keys = new Set([...Object.keys(node.attrs), ...Object.keys(other.attrs)]);
  for (const k of keys) {
    if (IGNORE.has(k)) continue;
    const va = node.attrs[k], vb = other.attrs[k];
    if (va === undefined) { add('нет-атрибута', `uid ${uid}: нет ${k} (эталон «${vb}»)`, k); continue; }
    if (vb === undefined) { add('лишний-атрибут', `uid ${uid}: лишний ${k} («${va}»)`, k); continue; }
    if (va === vb || near(va, vb)) continue;
    add('атрибут', `uid ${uid}: ${k} «${va}» ≠ «${vb}»`, k);
  }
  // блоки внутри узла: contour/butts/cuts/holes — по тегу и по порядку
  const ga = groupTags(node), gb = groupTags(other);
  for (const [tag, listA] of ga) {
    const listB = gb.get(tag) || [];
    const n = Math.min(listA.length, listB.length);
    if (listA.length !== listB.length) {
      add('счётчик', `uid ${uid}: <${tag}> ${listA.length} ≠ ${listB.length}`);
    }
    for (let i = 0; i < n; i++) {
      const blk = listA[i], o = listB[i];
      const ka = new Set([...Object.keys(blk.attrs), ...Object.keys(o.attrs)]);
      for (const k of ka) {
        const va = blk.attrs[k], vb = o.attrs[k];
        if (va === undefined) { add('нет-атрибута', `uid ${uid} <${tag}>: нет ${k} (эталон «${vb}»)`, k); continue; }
        if (vb === undefined) { add('лишний-атрибут', `uid ${uid} <${tag}>: лишний ${k} («${va}»)`, k); continue; }
        if (va === vb || near(va, vb)) continue;
        add('атрибут', `uid ${uid} <${tag}>: ${k} «${va}» ≠ «${vb}»`, k);
      }
      // вложенные элементы (например <e> геометрии контура) — рекурсивно
      const ga2 = groupTags(blk), gb2 = groupTags(o);
      for (const [tag2, la] of ga2) {
        const lb = gb2.get(tag2) || [];
        const n2 = Math.min(la.length, lb.length);
        if (la.length !== lb.length) add('счётчик', `uid ${uid} <${tag}><${tag2}>: ${la.length} ≠ ${lb.length}`);
        for (let i2 = 0; i2 < n2; i2++) {
          const ka2 = new Set([...Object.keys(la[i2].attrs), ...Object.keys(lb[i2].attrs)]);
          for (const k of ka2) {
            const va = la[i2].attrs[k], vb = lb[i2].attrs[k];
            if (va === undefined) { add('нет-атрибута', `uid ${uid} <${tag}><${tag2}>: нет ${k} (эталон «${vb}»)`, k); continue; }
            if (vb === undefined) { add('лишний-атрибут', `uid ${uid} <${tag}><${tag2}>: лишний ${k} («${va}»)`, k); continue; }
            if (va === vb || near(va, vb)) continue;
            add('атрибут', `uid ${uid} <${tag}><${tag2}>: ${k} «${va}» ≠ «${vb}»`, k);
          }
        }
      }
    }
  }
}
for (const [uid, node] of B) {
  if (!A.has(uid)) add('нет-узла', `uid ${uid} (${node.attrs.type || node.attrs.name || ''}) есть только в эталоне`);
}

console.log('наш   :', argv[0]);
console.log('эталон:', argv[1]);
console.log('узлов: наших', A.size, '/ эталон', B.size);
console.log('расхождений:', out.length);
console.log('по видам:', [...stats.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}=${v}`).join(', '));
console.log('по атрибутам:', [...byName.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k}=${v}`).join(', '));
for (const l of out.slice(0, LIMIT)) console.log('  ', l);
if (out.length > LIMIT) console.log(`  … ещё ${out.length - LIMIT}`);
