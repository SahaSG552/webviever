// tools/b3d-trajbody.mjs — записи «Тело по траектории» (класс 2001).
//
// Печатает сырые записи узлов типа trajbody: поля, blob'ы (профиль/путь),
// габариты примитивов — чтобы понять, из чего строится тело.
//
// Запуск: node tools/b3d-trajbody.mjs <file.b3d> [--all] [--corpus]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob, primExtent, primPathClosed, primCount } = await import(mod('geom.js'));
const { classCodeOf, childListKid, modelRootIndex, uidOf, nameKid } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const CORPUS = argv.includes('--corpus');

const blobInfo = (raw) => {
  const pr = decodeBlob(raw);
  if (!pr || !pr.length) return `blob[${raw.length}] не-геометрия`;
  const e = primExtent(pr);
  const kinds = {};
  for (const p of pr) kinds[p.t] = (kinds[p.t] || 0) + 1;
  const first = pr.slice(0, 10).map((p) => (p.t === 'line'
    ? `line(${p.x1.toFixed(1)},${p.y1.toFixed(1)})→(${p.x2.toFixed(1)},${p.y2.toFixed(1)})`
    : p.t === 'arc'
      ? `arc(c=${p.cx.toFixed(1)},${p.cy.toFixed(1)} r=${p.r.toFixed(1)} (${p.x1.toFixed(1)},${p.y1.toFixed(1)})→(${p.x2.toFixed(1)},${p.y2.toFixed(1)}))`
      : `circle(c=${p.cx.toFixed(1)},${p.cy.toFixed(1)} r=${p.r.toFixed(1)})`)).join('\n        ');
  return `blob ${pr.length} прим.${primPathClosed(pr) ? ' closed' : ' open'}`
    + ` [${Object.entries(kinds).map(([k, v]) => `${k}:${v}`).join(' ')}]`
    + ` габ ${(e.x1 - e.x0).toFixed(1)}×${(e.y1 - e.y0).toFixed(1)}`
    + ` (${e.x0.toFixed(1)}..${e.x1.toFixed(1)} / ${e.y0.toFixed(1)}..${e.y1.toFixed(1)})`
    + `\n        ${first}`;
};

const dump = (rec, ind, depth) => {
  if (depth > 6) return;
  for (const k of rec.kids || []) {
    const kids = k.kids || [];
    let extra = '';
    if (k.type === 7 && k.raw) extra = ' ' + blobInfo(k.raw);
    else if (kids.length && k.type === 0) {
      extra = ' → {' + kids.map((x) => `${x.name}:t${x.type}`).join(',') + '}';
    } else if (k.type !== 0) {
      extra = ' = ' + (typeof k.v === 'number' ? k.v : JSON.stringify(String(k.v).slice(0, 50)));
    }
    console.log(`${ind}${k.name}:t${k.type}${extra}`);
    if (k.type === 0 && kids.length) dump(k, ind + '  ', depth + 1);
  }
};

const scan = (roots, label) => {
  const kids0 = (roots && roots[0] && roots[0].kids) || [];
  const mi = modelRootIndex(roots, {});
  const branch = mi >= 0 ? kids0[mi] : null;
  if (!branch) { console.log(`${label}: ветка модели не найдена`); return; }
  let n = 0;
  const walk = (rec, p) => {
    if (classCodeOf(rec) === 2001) {
      n++;
      const nk = nameKid(rec);
      console.log(`\n=== ${label}: trajbody uid=${uidOf(rec)} name=${nk ? String(nk.v).slice(0, 40) : '—'} path=${p}`);
      dump(rec, '  ', 0);
    }
    const lk = childListKid(rec);
    if (lk) for (const ch of lk.kids) walk(ch, `${p}>${ch.name || '?'}`);
  };
  for (const ch of branch.kids) walk(ch, `${branch.name}>${ch.name || '?'}`);
  console.log(`\n${label}: записей trajbody — ${n}`);
};

if (CORPUS) {
  const files = fs.readdirSync(DIR)
    .filter((f) => f.toLowerCase().endsWith('.b3d'))
    .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
    .map((f) => path.join(DIR, f))
    .sort();
  for (const f of files) {
    const buf = fs.readFileSync(f);
    try {
      const c = parseContainer(buf);
      const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
      const roots = parseRecords(payload).roots;
      scan(roots, path.basename(f));
    } catch (e) { /* пропускаем битые */ }
  }
} else {
  const file = argv[0];
  const buf = fs.readFileSync(file);
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  const roots = parseRecords(payload).roots;
  scan(roots, path.basename(file));
}
