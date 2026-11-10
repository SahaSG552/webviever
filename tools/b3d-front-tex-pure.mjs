// tools/b3d-front-tex-pure.mjs — поиск ПОЛЯ-НОСИТЕЛЯ front/tex панели по ЧИСТОТЕ.
//
// Равение значений не работает: в эталоне front почти везде «2» ⇒ любое поле,
// совпадающее с «2», выглядит предсказателем (базовая частота). Поэтому меряем
// предсказуемость: поле — кандидат, если ОДНО его значение всегда даёт ОДИН и тот
// же эталонный ответ (чистота 100 %) и покрывает почти все панели.
//
// Настоящий носитель обязан иметь МАЛО значений: у front их 3 (0/1/2), у tex — 4.
// Поля, которые просто идентифицируют деталь (Anim=обозначение, Key, uid), чистые
// тривиально: одноимённые детали имеют одинаковый front/tex. Они отсекаются
// ограничением на число различных значений.
//
// Запуск: node tools/b3d-front-tex-pure.mjs [--dir <папка>] [--maxmb N] [--values K] [--detail]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const roles = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const MAXVALS = Number(arg('--values', '4'));
const DETAIL = argv.includes('--detail');

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => fs.existsSync(path.join(DIR, f.replace(/\.b3d$/i, '.model.xml'))))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

const attrs = (s) => { const o = {}; for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2]; return o; };

/** эталон: uid узла → атрибуты <panel> */
function refByUid(xml) {
  const out = new Map();
  const nodeAt = (pos) => {
    let best = {};
    const re = /<node\b([^>]*?)(\/?)>/g;
    let m;
    while ((m = re.exec(xml)) && m.index < pos) { if (m[2] === '/') continue; best = attrs(m[1]); }
    return best;
  };
  for (const pm of xml.matchAll(/<panel\b([^>]*)>/g)) {
    const par = nodeAt(pm.index);
    if (par.uid !== undefined) out.set(String(par.uid), attrs(pm[1]));
  }
  return out;
}

/** поля запис-панели: свои + первый уровень вложенных под-объектов */
function fieldsOf(rec) {
  const out = [];
  (rec.kids || []).forEach((k, i) => {
    if (k.type === 0) {
      (k.kids || []).forEach((kk, j) => {
        if (kk.type === 0) return;
        out.push({ key: `${k.name}.${kk.name} (t${kk.type})`, v: kk.v });
      });
    } else out.push({ key: `${k.name} (t${k.type})`, v: k.v });
    out.push({ key: `[${i}] (t${k.type})`, v: k.v });
  });
  return out;
}

// ключ → { files: Map(файл → [pureN, totN]), pure, tot, vals: Map(значение → Map(ответ → n)) }
const stats = { front: new Map(), tex: new Map() };
const bump = (m, key, val, answer) => {
  let s = m.get(key);
  if (!s) m.set(key, s = { pure: 0, tot: 0, files: new Map(), vals: new Map() });
  let byRef = s.vals.get(val);
  if (!byRef) s.vals.set(val, byRef = new Map());
  const before = byRef.size;
  byRef.set(answer, (byRef.get(answer) || 0) + 1);
  const n = (byRef.get(answer) || 0);
  s.tot += 1;
  if (before <= 1) s.pure += 1;                        // значение осталось чистым
  const f = s.files.get(keyFile) || [0, 0];
  f[1] += 1; if (before <= 1) f[0] += 1;
  s.files.set(keyFile, f);
};
let keyFile = '';

for (const file of files) {
  keyFile = path.basename(file);
  const buf = new Uint8Array(fs.readFileSync(file));
  let tree;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    tree = parseRecords(payload);
  } catch (e) { console.log(`!! ${keyFile}: ${e.message}`); continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(file.replace(/\.b3d$/i, '.model.xml')));
  const refs = refByUid(xml);
  const recs = [];
  const walk = (rec) => { if (roles.isPanelRec(rec)) recs.push(rec); for (const k of rec.kids || []) if (k.type === 0) walk(k); };
  for (const r of tree.roots) walk(r);
  let paired = 0;
  for (const rec of recs) {
    const ref = refs.get(String(roles.uidOf(rec)));
    if (!ref) continue;
    paired++;
    for (const f of fieldsOf(rec)) {
      if (f.v === undefined || typeof f.v === 'bigint') continue;
      const v = String(f.v);
      bump(stats.front, f.key, v, ref.front ?? '');
      bump(stats.tex, f.key, v, ref.tex ?? '');
    }
  }
  console.log(`— ${keyFile}: панелей ${recs.length}, с эталоном ${paired}`);
}

const report = (m, label) => {
  const rows = [];
  for (const [key, s] of m) {
    if (s.vals.size > MAXVALS) continue;               // носитель обязан иметь мало значений
    let minFile = 1;
    for (const [p, n] of s.files.values()) if (n >= 20) minFile = Math.min(minFile, p / n);
    rows.push({ key, pure: s.pure / s.tot, tot: s.tot, vals: s.vals.size, minFile });
  }
  rows.sort((a, b) => (b.pure - a.pure) || (b.tot - a.tot));
  console.log(`\n=== ${label}: кандидаты (значений ≤ ${MAXVALS}) — по чистоте ===`);
  for (const r of rows.slice(0, DETAIL ? 25 : 12)) {
    console.log(`${(100 * r.pure).toFixed(1).padStart(6)} %  худший файл ${(100 * r.minFile).toFixed(1).padStart(6)} %  n=${String(r.tot).padStart(6)}  значений ${r.vals}  ${r.key}`);
  }
  if (!rows.length) console.log('  нет ни одного поля с ≤ ' + MAXVALS + ' значениями');
};

report(stats.front, 'front');
report(stats.tex, 'tex');
