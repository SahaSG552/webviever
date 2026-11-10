// tools/b3d-cut-fields.mjs — сверка полей записи паза (.b3d) с атрибутами эталона.
//
// Гипотеза: у записи операции (паза) в .b3d
//   type  (CutType)  = u8-поле  (type=3)
//   thick (Thickness)= float-поле (type=5)
//   front (FrontSide)= bool-поле (type=1/2): true→1, false→0
// Печатает совпадения по корпусу.
//
// Запуск: node tools/b3d-cut-fields.mjs [--only A,B] [--limit N] [--maxmb N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { objectType, childListKid, modelRootIndex } = await import(mod('roles.js'));
const { decodeBlob } = await import(mod('geom.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const ONLY = (arg('--only', '') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const LIMIT = Number(arg('--limit', '15'));
const MAXMB = Number(arg('--maxmb', '200'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY.length ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

/** Панели модели + их записи-операции (тем же обходом, что и в адаптере). */
function modelPanels(roots) {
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

/** Записи-операции панели: type-0 контейнер, дети с blob-геометрией. */
function opsOf(rec) {
  for (const k of rec.kids || []) {
    if (k.type !== 0) continue;
    const ops = (k.kids || []).filter((g) => g.type === 0 && (g.kids || []).some((x) => x.type === 7 && decodeBlob(x.raw)));
    if (ops.length) return ops;
  }
  return [];
}

/** Кандидаты полей записи паза. */
function fieldsOf(op) {
  const kids = op.kids || [];
  const u8 = kids.find((k) => k.type === 3 && typeof k.v === 'number');
  const flt = kids.find((k) => k.type === 5 && typeof k.v === 'number');
  const bool = kids.find((k) => (k.type === 1 || k.type === 2) && typeof k.v === 'boolean');
  // ptype (тип ПАРАМЕТРОВ паза) — u8 внутри под-объекта параметров
  const sub = kids.find((k) => k.type === 0 && (k.kids || []).some((x) => x.type === 3));
  const subU8 = sub ? (sub.kids || []).find((k) => k.type === 3 && typeof k.v === 'number') : null;
  return {
    u8: u8 ? u8.v : undefined,
    u8Name: u8 ? u8.name : undefined,
    flt: flt ? flt.v : undefined,
    fltName: flt ? flt.name : undefined,
    bool: bool ? bool.v : undefined,
    boolName: bool ? bool.name : undefined,
    sub: sub ? sub.name : undefined,
    ptype: subU8 ? subU8.v : undefined,
  };
}

/** Панели эталона: cuts с атрибутами type/thick/front. */
function refCuts(xml) {
  const out = [];
  const attrsOf = (s) => {
    const o = {};
    for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
    return o;
  };
  const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) {
    const cuts = [...pm[2].matchAll(/<cut\b([^>]*)>/g)].map((c) => attrsOf(c[1]));
    out.push(cuts);
  }
  return out;
}

const tally = { type: 0, thick: 0, front: 0, cuts: 0, noBool: 0, noU8: 0, noFlt: 0, ptype: 0, ptypeSeen: 0, ptypeRef: 0 };
const kinds = new Map();
let printed = 0;

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  let panels;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    panels = modelPanels(parseRecords(payload).roots);
  } catch (e) {
    console.log(`!! ${base}: ${e.message}`);
    continue;
  }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const refs = refCuts(xml);
  for (let i = 0; i < Math.min(panels.length, refs.length); i++) {
    const ops = opsOf(panels[i]);
    const rc = refs[i];
    const n = Math.min(ops.length, rc.length);
    for (let j = 0; j < n; j++) {
      const f = fieldsOf(ops[j]);
      const y = rc[j];
      tally.cuts++;
      if (f.u8 === undefined) tally.noU8++;
      if (f.flt === undefined) tally.noFlt++;
      if (f.bool === undefined) tally.noBool++;
      const ourType = f.u8 === undefined ? 0 : f.u8;
      const ourThick = f.flt === undefined ? 0 : f.flt;
      const ourFront = f.bool === undefined ? '' : (f.bool ? 1 : 0);
      const okType = ourType === Number(y.type ?? 0);
      const okThick = Math.abs(ourThick - Number(y.thick ?? 0)) < 0.01;
      const okFront = String(ourFront) === String(y.front ?? '');
      if (!okType) { tally.type++; kinds.set(`type: наше ${ourType} / эталон ${y.type ?? 0}`, 1 + (kinds.get(`type: наше ${ourType} / эталон ${y.type ?? 0}`) || 0)); }
      if (!okThick) { tally.thick++; kinds.set(`thick: наше ${ourThick} / эталон ${y.thick ?? 0}`, 1 + (kinds.get(`thick: наше ${ourThick} / эталон ${y.thick ?? 0}`) || 0)); }
      if (!okFront) { tally.front++; kinds.set(`front: наше ${ourFront} / эталон ${y.front ?? ''}`, 1 + (kinds.get(`front: наше ${ourFront} / эталон ${y.front ?? ''}`) || 0)); }
      // ptype — тип параметров паза
      if (y.ptype !== undefined) {
        tally.ptypeRef++;
        if (f.ptype !== undefined) {
          tally.ptypeSeen++;
          if (f.ptype !== Number(y.ptype)) {
            tally.ptype++;
            kinds.set(`ptype: наше ${f.ptype} / эталон ${y.ptype}`, 1 + (kinds.get(`ptype: наше ${f.ptype} / эталон ${y.ptype}`) || 0));
          }
        }
      }
      if ((!okType || !okThick || !okFront) && printed < LIMIT) {
        printed++;
        console.log(`\n--- ${base} панель #${i} паз #${j}`);
        console.log(`    поля .b3d: u8=${f.u8}(${f.u8Name}) float=${f.flt}(${f.fltName}) bool=${f.bool}(${f.boolName})`);
        console.log(`    эталон: type=${y.type} thick=${y.thick} front=${y.front} name=${JSON.stringify(y.name || '')}`);
      }
    }
  }
}

console.log(`\nпазов сверено: ${tally.cuts}`);
console.log(`  расхождений: type ${tally.type}, thick ${tally.thick}, front ${tally.front}`);
console.log(`  записей без u8: ${tally.noU8}, без float: ${tally.noFlt}, без bool: ${tally.noBool}`);
console.log(`  ptype: в эталоне ${tally.ptypeRef}, извлечён ${tally.ptypeSeen}, расхождений ${tally.ptype}`);
console.log('=== разбивка расхождений ===');
for (const [k, v] of [...kinds].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ×${v}  ${k}`);
