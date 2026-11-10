// tools/b3d-front-tex.mjs — поиск НОСИТЕЛЯ front/tex панели в .b3d корреляцией со эталоном.
//
// Эталон (export_model_xml.js:288):
//   <panel front="" + o.FrontFace  tex="" + o.TextureOrientation ...>
// faceType           = "back" | "default" | "front"            → число 0|1|2
// textureOrientation = "custom" | "horizontal" | "none" | "vertical" → число 0..3
//
// Имена полей в .b3d пляшут, поэтому для каждой панели-записи перебираем ВСЕ её
// поля (имя, тип, индекс) и считаем, сколько раз значение поля совпадает с
// эталонным front / tex. Панели сопоставлены по uid (дерево сверено ранее).
//
// node tools/b3d-front-tex.mjs [--dir <папка>] [--maxmb N] [--files K] [--show N]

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
const FILES = Number(arg('--files', '0'));
const SHOW = Number(arg('--show', '25'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => fs.existsSync(path.join(DIR, path.basename(f, '.b3d') + '.model.xml')))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

/** Эталон: uid панели → {front, tex}. */
function refByUid(xml) {
  const attrs = (s) => { const o = {}; for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2]; return o; };
  const nodeAt = (pos) => {
    let best = {}; const re = /<node\b([^>]*?)(\/?)>/g; let m;
    while ((m = re.exec(xml)) && m.index < pos) { if (m[2] === '/') continue; best = attrs(m[1]); }
    return best;
  };
  const out = new Map();
  for (const pm of xml.matchAll(/<panel\b([^>]*)>/g)) {
    const a = attrs(pm[1]); const par = nodeAt(pm.index);
    if (par.uid !== undefined) out.set(String(par.uid), { front: a.front, tex: a.tex });
  }
  return out;
}

/** Поля записи-панели: [{name, type, i, v, path}] (свои +depth=1 под-объекты). */
function fieldsOf(rec) {
  const out = [];
  const kids = rec.kids || [];
  kids.forEach((k, i) => {
    if (k.type === 0) {
      (k.kids || []).forEach((kk, j) => out.push({
        name: `${k.name}.${kk.name}`, type: kk.type, i: `${i}.${j}`, v: kk.v, deep: 1,
      }));
    } else out.push({ name: k.name, type: k.type, i: String(i), v: k.v, deep: 0 });
  });
  return out;
}

const stat = new Map();     // «поле» → [совпало front, совпало tex, всего]
const byIdx = new Map();    // «глубина.индекс» → то же
const refVals = { front: new Map(), tex: new Map() };
let panels = 0; let paired = 0; let done = 0;
const perFile = [];

const bump = (m, key, hitF, hitT) => {
  const a = m.get(key) || [0, 0, 0];
  a[0] += hitF ? 1 : 0; a[1] += hitT ? 1 : 0; a[2]++;
  m.set(key, a);
};

for (const file of files) {
  if (FILES && done >= FILES) break;
  const base = path.basename(file, '.b3d');
  const buf = new Uint8Array(fs.readFileSync(file));
  let tree;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    tree = parseRecords(payload);
  } catch (e) { console.log(`!! ${base}: ${e.message}`); continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(path.join(DIR, base + '.model.xml')));
  const refs = refByUid(xml);
  const recs = [];
  const walk = (rec) => { if (roles.isPanelRec(rec)) recs.push(rec); for (const k of rec.kids || []) if (k.type === 0) walk(k); };
  for (const r of tree.roots) walk(r);
  done++;
  panels += recs.length;

  let fHits = 0; let fTot = 0; let bestF = '';
  for (const rec of recs) {
    const uid = String(roles.uidOf(rec));
    const ref = refs.get(uid);
    if (!ref) continue;
    paired++;
    for (const key of ['front', 'tex']) refVals[key].set(ref[key], (refVals[key].get(ref[key]) || 0) + 1);
    for (const f of fieldsOf(rec)) {
      if (typeof f.v === 'bigint' || f.v === undefined) continue;
      const hitF = String(f.v) === String(ref.front);
      const hitT = String(f.v) === String(ref.tex);
      bump(stat, `d${f.deep} ${f.name} (t${f.type})`, hitF, hitT);
      bump(byIdx, `d${f.deep} [${f.i}] (t${f.type})`, hitF, hitT);
    }
    // лучший «своё числовое поле по индексу» для этого файла
    const own = (rec.kids || []).map((k, i) => ({ i, k })).filter((x) => x.k.type !== 0);
    for (const x of own) {
      fTot++;
      if (String(x.k.v) === String(ref.front)) fHits++;
    }
  }
  bestF = fTot ? `${(100 * fHits / fTot).toFixed(1)} %` : '—';
  perFile.push(`${base.padEnd(16)} панелей ${String(recs.length).padStart(4)} · с эталоном ${String(paired).padStart(4)} · any-поле→front ${bestF}`);
}

const pct = ([h, , t]) => (t ? (100 * h / t) : 0);
console.log(`файлов ${done} · панелей ${panels} · сопоставлено по uid ${paired}`);
console.log(`эталон front: ${[...refVals.front].sort((a, b) => String(a[0]).localeCompare(String(b[0]))).map(([k, v]) => `${k}×${v}`).join('  ')}`);
console.log(`эталон tex:   ${[...refVals.tex].sort((a, b) => String(a[0]).localeCompare(String(b[0]))).map(([k, v]) => `${k}×${v}`).join('  ')}`);

const top = (m, which, i) => [...m.entries()]
  .filter(([, a]) => a[2] >= Math.max(20, paired * 0.2))
  .sort((a, b) => b[i] / b[2] - a[i] / a[2]).slice(0, SHOW)
  .map(([k, a]) => `${(100 * a[i] / a[2]).toFixed(1).padStart(5)} %  ${String(a[i]).padStart(5)}/${String(a[2]).padStart(5)}  ${k}`);

console.log(`\n--- поля, чаще всего равные эталонному front ---\n${top(stat, 0, 0).join('\n')}`);
console.log(`\n--- поля, чаще всего равные эталонному tex ---\n${top(stat, 1, 1).join('\n')}`);
console.log(`\n--- по ИНДЕКСУ поля: front ---\n${top(byIdx, 0, 0).join('\n')}`);
console.log(`\n--- по ИНДЕКСУ поля: tex ---\n${top(byIdx, 1, 1).join('\n')}`);
console.log('\n--- по файлам ---');
perFile.forEach((s) => console.log(s));
