// tools/b3d-fronttex.mjs — поиск носителей front/tex/thickness в записи панели.
//
// front/tex — перечислимые свойства Базиса (0..2). Имена полей пляшут, надо
// найти поле-носитель. Инструмент для каждого файла собирает прямые числовые
// поля записей-панелей и проверяет, какое из них совпадает со значением
// front (или tex) из эталона model.xml во ВСЕХ панелях файла.
//
// Запуск: node tools/b3d-fronttex.mjs [--dir <папка>] [--only A,B] [--maxmb N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { refTree } from './refcmp.mjs';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { classCodeOf, PANEL_CLASS_CODE, posKid } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const ONLY = arg('--only', '') ? arg('--only', '').split(',').map((s) => s.trim().toLowerCase()) : null;

const isNum = (k) => k.type === 3 || k.type === 4 || k.type === 5 || k.type === 9 || k.type === 10;

/** Панели эталона: [uid → {front, tex, thickness}] */
function refPanelAttrs(xml) {
  const map = new Map();
  const attrsOf = (s) => {
    const o = {};
    for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
    return o;
  };
  const nodeRe = /<node\b([^>]*?)(\/?)>/g;
  let m;
  const nodes = [];
  while ((m = nodeRe.exec(xml))) {
    if (m[2] === '/') continue;
    nodes.push({ attrs: attrsOf(m[1]), at: m.index });
  }
  const panelRe = /<panel\b([^>]*)>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) {
    // ближайший <node> перед панелью
    let par = null;
    for (const n of nodes) { if (n.at < pm.index) par = n.attrs; else break; }
    if (!par || !par.uid) continue;
    map.set(par.uid, attrsOf(pm[1]));
  }
  return map;
}

/** Записи-панели модели: [{rec, uid}] */
function panelRecords(roots) {
  const branch = roots[0].kids[4];
  const out = [];
  const stack = branch ? [...branch.kids] : [];
  while (stack.length) {
    const rec = stack.pop();
    if (classCodeOf(rec) === PANEL_CLASS_CODE) out.push(rec);
    for (const k of rec.kids || []) if (k.type === 0) stack.push(k);
  }
  return out;
}

/** UID панели: первое число после имени (Key/ArtPos/…). */
function uidOfRec(rec) {
  const kids = rec.kids || [];
  const ni = kids.findIndex((k) => k.type === 6);
  for (let i = ni + 1; i < kids.length; i++) {
    const k = kids[i];
    if (k.type === 0) continue;
    if (isNum(k) && typeof k.v === 'number') return k.v;
  }
  return null;
}

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  const buf = new Uint8Array(fs.readFileSync(file));
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  const tree = parseRecords(payload);
  const recs = panelRecords(tree.roots);
  if (!recs.length) continue;
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const refs = refPanelAttrs(xml);

  // Кандидаты: (путь к полю, имя, тип) → сколько совпало с front/tex/thick
  const cands = new Map();
  let n = 0;
  const PI4 = Math.PI / 4;
  const PI2 = Math.PI / 2;
  /** Собрать числовые поля записи с путём (глубина ≤ 2). */
  const numFields = (rec) => {
    const out = [];
    const walk = (k, path, depth) => {
      if (depth > 2) return;
      const kids = k.kids || [];
      for (const f of kids) {
        if (isNum(f) && typeof f.v === 'number') out.push({ path: path + '/' + f.name, name: f.name, type: f.type, v: f.v });
        if (f.type === 0) walk(f, path + '/' + f.name, depth + 1);
      }
    };
    walk(rec, '', 0);
    return out;
  };
  for (const rec of recs) {
    const uid = uidOfRec(rec);
    const ref = refs.get(String(uid));
    if (!ref) continue;
    n++;
    for (const f of numFields(rec)) {
      const key = `${f.path}|t${f.type}`;
      let c = cands.get(key);
      if (!c) { c = { n: 0, front: 0, tex: 0, thick: 0 }; cands.set(key, c); }
      c.n++;
      const fr = Number(ref.front); const tx = Number(ref.tex);
      if (f.v === fr) c.front++;
      else if (Math.abs(f.v - fr * PI4) < 1e-6) c.front++;
      else if (Math.abs(f.v - fr * PI2) < 1e-6) c.front++;
      if (f.v === tx) c.tex++;
      else if (Math.abs(f.v - tx * PI4) < 1e-6) c.tex++;
      else if (Math.abs(f.v - tx * PI2) < 1e-6) c.tex++;
      if (f.v === Number(ref.thickness)) c.thick++;
    }
  }
  if (!n) continue;
  const hits = [...cands.entries()]
    .filter(([, c]) => c.front === n || c.tex === n || c.thick === n)
    .map(([key, c]) => `${key}${c.front === n ? ' [front]' : ''}${c.tex === n ? ' [tex]' : ''}${c.thick === n ? ' [thick]' : ''}`);
  console.log(`${base}: панелей ${n} → ${hits.length ? hits.join(', ') : 'носитель front/tex не найден'}`);
}
