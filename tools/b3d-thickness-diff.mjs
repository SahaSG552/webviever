// tools/b3d-thickness-diff.mjs — панели, где толщина импорта отличается от эталона.
//
// Печатает: файл, индекс панели, нашу/эталонную толщину, поля записи панели
// (кандидаты-числа) и профили пазов (макс. Y профиля) — чтобы понять, откуда
// берётся толщина.
//
// Запуск: node tools/b3d-thickness-diff.mjs [--only A,B] [--maxmb N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));
const { objectType, childListKid, modelRootIndex } = await import(mod('roles.js'));
const { decodeBlob, primExtent } = await import(mod('geom.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const ONLY = (arg('--only', '') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const MAXMB = Number(arg('--maxmb', '200'));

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

function ourPanels(node, acc = []) {
  if (node.panel) acc.push(node);
  for (const c of node.children || []) ourPanels(c, acc);
  return acc;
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

const f = (v) => (Math.round(v * 1000) / 1000);

const SHOW = Number(arg('--show', '0'));

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  let ours;
  let recs;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    const roots = parseRecords(payload).roots;
    ours = ourPanels(toViewerModel(roots).root);
    recs = modelPanelRecs(roots);
  } catch (e) {
    console.log(`!! ${base}: ${e.message}`);
    continue;
  }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const refs = refPanels(xml);
  if (SHOW) {
    console.log(`\n=== ${base}: первые ${SHOW} панелей ===`);
    for (let i = 0; i < Math.min(SHOW, ours.length); i++) {
      console.log(`  #${i}: наша ${ours[i].panel.thickness} / эталон ${refs[i].thickness ?? '—'} | ` +
        (recs[i].kids || []).filter((k) => typeof k.v === 'number' || typeof k.v === 'string')
          .map((k) => `${k.name}=${typeof k.v === 'string' ? JSON.stringify(k.v.slice(0, 18)) : k.v}`).join(' '));
    }
  }
  for (let i = 0; i < Math.min(ours.length, refs.length); i++) {
    const our = Number(ours[i].panel.thickness);
    const ref = Number(refs[i].thickness ?? 0);
    if (Math.abs(our - ref) <= 0.01) continue;
    const rec = recs[i];
    console.log(`\n--- ${base} панель #${i} uid=${refs[i].uid ?? ''} name=${JSON.stringify(refs[i].name ?? '')}`);
    console.log(`    наша толщина ${our} / эталон ${ref}`);
    console.log(`    поля записи (числа): ${(rec.kids || []).filter((k) => typeof k.v === 'number').map((k) => `${k.name}=${k.v}`).join(' ')}`);
    // профили пазов: максимальный Y
    const cuts = ours[i].panel.cuts || [];
    for (const c of cuts) {
      const el = (c.prof && c.prof.elems) || [];
      let maxY = -Infinity;
      for (const e of el) {
        for (const q of [e.p1, e.p2, e.c]) if (q) maxY = Math.max(maxY, q.y);
      }
      console.log(`    паз ${JSON.stringify(c.name || c.sign)}: prof Ymax=${f(maxY)} w=${c.w} d=${c.d} type=${c.type}`);
    }
  }
}
