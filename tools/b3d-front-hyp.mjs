// tools/b3d-front-hyp.mjs — поиск носителя front/tex панели в записи .b3d.
//
// front = o.FrontFace (0..2), tex = o.TextureOrientation (0..2) в эталонном
// model.xml. Печатает: сколько u8-полей у панели, какое по счёту совпадает
// с front и с tex.
//
// Запуск: node tools/b3d-front-hyp.mjs [--only A,B] [--maxmb N] [--show N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { objectType, childListKid, modelRootIndex } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const ONLY = (arg('--only', '') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const MAXMB = Number(arg('--maxmb', '200'));
const SHOW = Number(arg('--show', '0'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY.length ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

function modelPanelRecs(roots) {
  const kids = (roots && roots[0] && roots[0].kids) || [];
  const mi = modelRootIndex(roots, {});
  const branch = mi >= 0 ? kids[mi] : null;
  const out = [];
  const visit = (rec) => {
    if (objectType(rec) === 'panel') out.push(rec);
    const lk = childListKid(rec);
    if (lk) for (const ch of lk.kids) visit(ch);
  };
  if (branch) for (const ch of branch.kids || []) visit(ch);
  return out;
}

function refPanels(xml) {
  const out = [];
  const attrsOf = (s) => {
    const o = {};
    for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
    return o;
  };
  const panelRe = /<panel\b([^>]*)>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) out.push(attrsOf(pm[1]));
  return out;
}

/** Все u8-поля записи рекурсивно (путь → значение). */
function u8Deep(rec, prefix = '', out = [], depth = 0) {
  if (depth > 3) return out;
  for (const k of rec.kids || []) {
    if (k.type === 3 && typeof k.v === 'number') out.push({ path: prefix + (k.name || '?'), v: k.v, depth });
    else if (k.type === 0) u8Deep(k, prefix + (k.name || '?') + '.', out, depth + 1);
  }
  return out;
}

const u8Count = new Map();     // число u8-полей → панелей
const frontIdx = new Map();    // индекс u8-поля → совпало с front
const texIdx = new Map();
const frontByName = new Map(); // имя u8-поля → совпало с front
const texByName = new Map();
const deepFront = new Map();   // путь u8 → совпало с front
let panels = 0;
let frontOk = 0;
let texOk = 0;
let shown = 0;

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  let recs;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    recs = modelPanelRecs(parseRecords(payload).roots);
  } catch (e) { continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const refs = refPanels(xml);
  for (let i = 0; i < Math.min(recs.length, refs.length); i++) {
    const refFront = refs[i].front;
    const refTex = refs[i].tex;
    if (refFront === undefined) continue;
    panels++;
    const u8 = (recs[i].kids || []).filter((k) => k.type === 3 && typeof k.v === 'number');
    u8Count.set(u8.length, (u8Count.get(u8.length) || 0) + 1);
    const fv = Number(refFront);
    const tv = refTex === undefined ? undefined : Number(refTex);
    u8.forEach((k, idx) => {
      const key = `u8#${idx}`;
      const st = frontIdx.get(key) || { total: 0, eq: 0 };
      st.total++; if (k.v === fv) st.eq++; frontIdx.set(key, st);
      const st2 = texIdx.get(key) || { total: 0, eq: 0 };
      st2.total++; if (tv !== undefined && k.v === tv) st2.eq++; texIdx.set(key, st2);
      const st3 = frontByName.get(k.name) || { total: 0, eq: 0 };
      st3.total++; if (k.v === fv) st3.eq++; frontByName.set(k.name, st3);
      const st4 = texByName.get(k.name) || { total: 0, eq: 0 };
      st4.total++; if (tv !== undefined && k.v === tv) st4.eq++; texByName.set(k.name, st4);
    });
    if (u8.length && u8[0].v === fv) frontOk++;
    if (u8.length && tv !== undefined && u8[0].v === tv) texOk++;
    // рекурсивный поиск: путь u8-поля → совпадение с front
    for (const d of u8Deep(recs[i])) {
      const st = deepFront.get(d.path) || { total: 0, eq: 0 };
      st.total++; if (d.v === fv) st.eq++; deepFront.set(d.path, st);
    }
    if (shown < SHOW) {
      shown++;
      console.log(`  ${base} #${i}: эталон front=${refFront} tex=${refTex ?? '—'} | u8: ${u8.map((k) => `${k.name}=${k.v}`).join(', ')}`);
      if (process.env.B3D_DUMP) {
        for (const [ix, k] of (recs[i].kids || []).entries()) {
          const v = k.type === 7 ? `blob(${k.raw ? k.raw.length : 0})`
            : k.type === 0 ? `sub[${(k.kids || []).map((g) => g.name).join(',')}]`
              : JSON.stringify(k.v);
          console.log(`      [${ix}] ${k.name || '?'} type=${k.type} v=${v}`);
        }
      }
    }
  }
}

console.log(`панелей: ${panels}; наше правило «первое u8»: front совпало ${frontOk}, tex совпало ${texOk}`);
console.log('\nчисло u8-полей у панели → панелей');
for (const [k, v] of [...u8Count].sort((a, b) => a[0] - b[0])) console.log(`  ${k} → ${v}`);
console.log('\nfront по индексу u8:');
for (const [k, v] of [...frontIdx].sort()) console.log(`  ${k}: ${v.eq}/${v.total}`);
console.log('\ntex по индексу u8:');
for (const [k, v] of [...texIdx].sort()) console.log(`  ${k}: ${v.eq}/${v.total}`);
console.log('\nfront по имени u8 (всего ≥5):');
for (const [k, v] of [...frontByName].sort((a, b) => b[1].eq - a[1].eq)) {
  if (v.total < 5) continue;
  console.log(`  ${k}: ${v.eq}/${v.total}`);
}
console.log('\ntex по имени u8 (всего ≥5):');
for (const [k, v] of [...texByName].sort((a, b) => b[1].eq - a[1].eq)) {
  if (v.total < 5) continue;
  console.log(`  ${k}: ${v.eq}/${v.total}`);
}
console.log('\nfront по ПУТИ u8 (рекурсивно, всего ≥20):');
for (const [k, v] of [...deepFront].sort((a, b) => b[1].eq - a[1].eq)) {
  if (v.total < 20) continue;
  console.log(`  ${k}: ${v.eq}/${v.total}`);
}
