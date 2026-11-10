// tools/b3d-classcodes.mjs — перепись КОДОВ КЛАССОВ по корпусу: какие типы узлов
// не распознаются (нет в CLASS_TYPES) и сколько записей они дают.
//
// Запуск: node tools/b3d-classcodes.mjs [--dir <корпус>] [--only <файл>] [--maxmb N] [--verbose]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const M = (p) => pathToFileURL(path.join(ROOT, 'src/b3d', p)).href;
const { parseContainer, inflatePayload } = await import(M('container.js'));
const { parseRecords } = await import(M('records.js'));
const { CLASS_TYPES, MODEL_ROOT_INDEX } = await import(M('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const DIR = arg('dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const ONLY = arg('only', null);
const MAXMB = Number(arg('maxmb', 200));
const verbose = argv.includes('--verbose');

const KNOWN = new Set(Object.keys(CLASS_TYPES).map(Number));

function files(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...files(p));
    else if (e.name.toLowerCase().endsWith('.b3d')) out.push(p);
  }
  return out;
}

const tally = new Map();      // код → {n, names:Set, files:Set, known}
let filesOk = 0, filesErr = 0;

for (const f of files(DIR)) {
  if (ONLY && !path.basename(f).includes(ONLY)) continue;
  const st = fs.statSync(f);
  if (st.size > MAXMB * 1024 * 1024) continue;
  let roots;
  try {
    const buf = fs.readFileSync(f);
    const c = parseContainer(buf);
    roots = parseRecords(await inflatePayload(buf, c.payloadStart, c.payloadEnd)).roots;
  } catch (e) {
    filesErr++;
    if (verbose) console.error(`✗ ${path.basename(f)}: ${e.message}`);
    continue;
  }
  filesOk++;
  const seenHere = new Set();
  const nameOf = (r) => { const k = (r.kids || []).find((x) => x.type === 6); return k ? String(k.v).replace(/[\r\n].*$/s, '').slice(0, 34) : null; };
  const walk = (r) => {
    const kids = r.kids || [];
    // код класса — ПЕРВОЕ поле записи (int32)
    const k0 = kids[0];
    if (k0 && k0.type === 4 && Number.isInteger(k0.v)) {
      const code = k0.v;
      if (!tally.has(code)) tally.set(code, { n: 0, names: new Map(), files: new Set(), known: KNOWN.has(code) });
      const t = tally.get(code);
      t.n++;
      const nm = nameOf(r);
      if (nm) t.names.set(nm, (t.names.get(nm) || 0) + 1);
      if (!seenHere.has(code)) { seenHere.add(code); t.files.add(path.basename(f)); }
    }
    for (const k of kids) if (k.type === 0) walk(k);
  };
  for (const r of roots) walk(r);
}

const rows = [...tally].sort((a, b) => (a[1].known === b[1].known ? b[1].n - a[1].n : a[1].known ? -1 : 1));
console.log(`файлов разобрано: ${filesOk}, с ошибкой: ${filesErr}\n`);
console.log('код    изв.  записей  файлов  имена (топ)');
for (const [code, t] of rows) {
  const names = [...t.names].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, c]) => `${n}×${c}`).join(' | ');
  console.log(`${String(code).padEnd(6)} ${t.known ? '  +  ' : '  ✗  '} ${String(t.n).padStart(8)} ${String(t.files.size).padStart(7)}  ${t.known ? CLASS_TYPES[code] + ' — ' : '? — '}${names}`);
}
