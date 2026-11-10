// tools/b3d-unknown-codes.mjs — перепись КОДОВ КЛАССОВ, которые вьювер НЕ знает.
//
// Для каждого файла с эталонным model.xml:
//   1) кандидаты «узел дерева» = запись, у которой ПЕРВОЕ поле — int32 (так
//      Базис сериализует class-id); сверяем множество uid с эталоном;
//   2) коды классов вне CLASS_TYPES — и к какому типу эталона они относятся.
//
// Запуск: node tools/b3d-unknown-codes.mjs [--dir <корпус>] [--maxmb N] [--files]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const M = (p) => pathToFileURL(path.join(ROOT, 'src/b3d', p)).href;
const { parseContainer, inflatePayload } = await import(M('container.js'));
const { parseRecords } = await import(M('records.js'));
const { CLASS_TYPES, MODEL_ROOT_INDEX, uidOf, nameKid } = await import(M('roles.js'));
const { refTree, cp1251Lossy } = await import(pathToFileURL(path.join(ROOT, 'tools/refcmp.mjs')).href);

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const DIR = arg('dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('maxmb', 200));
const showFiles = argv.includes('--files');

const KNOWN = new Set(Object.keys(CLASS_TYPES).map(Number));

function findPairs(dir) {
  const out = [];
  const b3d = new Map();
  const xml = new Map();
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.toLowerCase().endsWith('.b3d')) b3d.set(path.basename(e.name).toLowerCase(), p);
      else if (e.name.toLowerCase().endsWith('.model.xml')) {
        const stem = e.name.toLowerCase().replace(/\.model\.xml$/, '');
        if (b3d.has(stem + '.b3d')) out.push([b3d.get(stem + '.b3d'), p]);
        else xml.set(stem, p);
      }
    }
  };
  walk(dir);
  for (const [stem, xp] of xml) {
    for (const [key, bp] of b3d) {
      if (key.replace(/\.b3d$/, '') === stem) { out.push([bp, xp]); break; }
    }
  }
  return out;
}

const codeTypes = new Map();   // код → Map(эталонный тип → число)
const codeNames = new Map();   // код → Map(имя → число)
const codeFiles = new Map();   // код → Set(файл)
let files = 0, bad = 0;
const extras = [];
let candTot = 0, refTot = 0, extraTot = 0, missTot = 0;
const perFile = [];

for (const [bp, xp] of findPairs(DIR)) {
  const base = path.basename(bp);
  if (fs.statSync(bp).size > MAXMB * 1024 * 1024) continue;
  let roots;
  try {
    const buf = fs.readFileSync(bp);
    const c = parseContainer(buf);
    roots = parseRecords(await inflatePayload(buf, c.payloadStart, c.payloadEnd)).roots;
  } catch (e) {
    bad++;
    console.error(`✗ ${base}: ${e.message}`);
    continue;
  }
  files++;
  const ref = refTree(new TextDecoder('windows-1251').decode(fs.readFileSync(xp)));
  const refByUid = new Map();
  const wr = (n) => {
    if (n.uid !== undefined && n.uid !== '' && !refByUid.has(String(n.uid))) refByUid.set(String(n.uid), n);
    for (const ch of n.children || []) wr(ch);
  };
  wr(ref);

  const branch = (roots[0] && roots[0].kids && roots[0].kids[MODEL_ROOT_INDEX]) || null;
  const cand = new Map();
  const walk = (r) => {
    const kids = r.kids || [];
    const k0 = kids[0];
    if (k0 && k0.type === 4 && Number.isInteger(k0.v)) {
      const uid = uidOf(r);
      if (uid !== undefined && !cand.has(String(uid))) {
        cand.set(String(uid), { code: k0.v, rec: r });
        if (!KNOWN.has(k0.v)) {
          const rn = refByUid.get(String(uid));
          const t = rn ? rn.type : '(нет в эталоне)';
          if (!codeTypes.has(k0.v)) codeTypes.set(k0.v, new Map());
          const m = codeTypes.get(k0.v);
          m.set(t, (m.get(t) || 0) + 1);
          const nmKid = nameKid(r);
          const key = nmKid ? cp1251Lossy(String(nmKid.v).replace(/[\r\n].*$/s, '')).slice(0, 40) : '(без имени)';
          if (!codeNames.has(k0.v)) codeNames.set(k0.v, new Map());
          const nn = codeNames.get(k0.v);
          nn.set(key, (nn.get(key) || 0) + 1);
          if (!codeFiles.has(k0.v)) codeFiles.set(k0.v, new Set());
          codeFiles.get(k0.v).add(base);
        }
      }
    }
    for (const k of kids) if (k.type === 0) walk(k);
  };
  for (const r of (branch && branch.kids) || []) walk(r);

  let extra = 0;
  for (const [u, k] of cand) if (!refByUid.has(u)) {
    extra++;
    if (extras.length < 20) {
      const nmKid = nameKid(k.rec);
      extras.push(`${base}: код ${k.code}, uid ${u}, «${nmKid ? cp1251Lossy(String(nmKid.v).replace(/[\r\n].*$/s, '')) : '—'}»`);
    }
  }
  let miss = 0;
  const missTypes = new Map();
  for (const [u, n] of refByUid) if (!cand.has(u)) {
    miss++;
    missTypes.set(n.type, (missTypes.get(n.type) || 0) + 1);
    if (showFiles) console.log(`  не найден в эталоне: ${base}: тип ${n.type}, uid ${u}, «${n.name}»`);
  }
  candTot += cand.size; refTot += refByUid.size; extraTot += extra; missTot += miss;
  perFile.push({ base, cand: cand.size, ref: refByUid.size, extra, miss });
  if (showFiles && (extra || miss > 1)) {
    console.log(`· ${base}: кандидатов ${cand.size}, эталон ${refByUid.size}, лишних ${extra}, не найдено ${miss}`);
  }
}

console.log(`\nфайлов: ${files}, с ошибкой: ${bad}`);
console.log(`правило «первое поле — int32»: кандидатов ${candTot}, узлов эталона ${refTot}, лишних ${extraTot}, не найдено ${missTot}` +
  ` (эталон включает узел model — его в ветке нет)`);
if (showFiles) {
  for (const e of extras) console.log('  лишний кандидат:', e);
}
if (codeTypes.size === 0) { console.log('\nнеизвестных кодов класса нет.'); }
else {
  console.log('\nНЕИЗВЕСТНЫЕ коды класса (нет в CLASS_TYPES):');
  for (const [code, m] of [...codeTypes].sort((a, b) => {
    const na = [...a[1].values()].reduce((s, x) => s + x, 0);
    const nb = [...b[1].values()].reduce((s, x) => s + x, 0);
    return nb - na;
  })) {
    const total = [...m.values()].reduce((s, x) => s + x, 0);
    const types = [...m].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t}×${n}`).join(', ');
    const names = [...codeNames.get(code)].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, c]) => `${n}×${c}`).join(' | ');
    console.log(`  ${code}: ${total} записей в ${codeFiles.get(code).size} файлах → ${types}`);
    console.log(`      имена: ${names}`);
  }
}
