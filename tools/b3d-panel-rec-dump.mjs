// tools/b3d-panel-rec-dump.mjs — дамп записи-панели из .b3d (поля верхнего уровня
// и содержимое контейнера операций), чтобы разобрать структуру пазов.
//
// Запуск: node tools/b3d-panel-rec-dump.mjs <file.b3d> [index] [--depth N] [--kids N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { isPanelRec } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const file = argv[0];
const idx = Number(argv[1] || 0);
const DEPTH = Number(arg('--depth', '2'));
const MAXKIDS = Number(arg('--kids', '40'));

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;

const panels = [];
const walk = (rec) => {
  if (isPanelRec(rec)) panels.push(rec);
  for (const k of rec.kids || []) walk(k);
};
for (const r of roots) walk(r);

console.log(`панелей-кандидатов: ${panels.length}`);

// скан: у каких панелей есть type-0 дети с геометрией (кандидаты в контейнер пазов)
if (argv.includes('--scan')) {
  panels.forEach((p, i) => {
    const boxes = (p.kids || []).filter((k) => k.type === 0);
    const report = boxes.map((b) => {
      const kids = (b.kids || []);
      const withGeo = kids.filter((g) => (g.kids || []).some((x) => x.type === 7));
      const named = kids.filter((g) => (g.kids || []).some((x) => x.type === 6));
      return `${b.name || '?'}: детей ${kids.length}, с геометрией ${withGeo.length}, со строкой ${named.length}`;
    });
    const geo = boxes.some((b) => (b.kids || []).some((g) => (g.kids || []).some((x) => x.type === 7)));
    if (geo) console.log(`  [#${i}] ${report.join(' | ')}`);
  });
  process.exit(0);
}

const rec = panels[idx];
if (!rec) { console.log('нет панели с таким индексом'); process.exit(0); }

const short = (v) => {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'string') return JSON.stringify(v.length > 60 ? v.slice(0, 60) + '…' : v);
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 80);
  return String(v);
};

function dump(r, depth, prefix) {
  if (depth > DEPTH) return;
  const kids = (r.kids || []).slice(0, MAXKIDS);
  for (const [i, k] of kids.entries()) {
    const extra = k.type === 7 ? ` blob(${k.raw ? k.raw.length : 0}Б)` : '';
    console.log(`${'  '.repeat(depth)}${prefix}[${i}] ${k.name || '?'} type=${k.type}${extra} v=${short(k.v)}`);
    if (k.type === 0 || k.type === 1) dump(k, depth + 1, `${k.name || '?'}.`);
  }
}

console.log(`\n=== панель #${idx}: поля верхнего уровня ===`);
dump(rec, 1, '');
