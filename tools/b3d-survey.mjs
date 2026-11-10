#!/usr/bin/env node
/* tools/b3d-survey.mjs — обзор корпуса .b3d: сколько панелей, отверстий и пазов.
 *
 * Запуск: node tools/b3d-survey.mjs [dir] [--limit N] [--top N]
 *   dir   — папка с .b3d (по умолчанию корпус БАЗИС)
 *   --limit N — читать не больше N файлов (по убыванию размера)
 *   --top N   — вывести N самых «сложных» панелей
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = p => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { readB3d } = await import(mod('readb3d.js'));

const argv = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};
const DIR = argv.find(a => !a.startsWith('--') && argv[argv.indexOf(a) - 1] !== '--limit' && argv[argv.indexOf(a) - 1] !== '--top')
  || 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ';
const LIMIT = Number(opt('limit', 999));
const TOP = Number(opt('top', 12));

const files = fs.readdirSync(DIR)
  .filter(f => /\.b3d$/i.test(f))
  .map(f => {
    const p = path.join(DIR, f);
    return { name: f, path: p, size: fs.statSync(p).size };
  })
  .sort((a, b) => b.size - a.size)
  .slice(0, LIMIT);

const rows = [];
const panels = [];
for (const f of files) {
  const t0 = Date.now();
  try {
    const { model, stats } = await readB3d(fs.readFileSync(f.path));
    const holes = Number(stats.holes || 0);
    const cuts = Number(stats.cuts || 0);
    const pcount = Number(stats.panels || 0);
    rows.push({ file: f.name, kb: Math.round(f.size / 1024), panels: pcount, holes, cuts, ms: Date.now() - t0 });
    for (const n of model.root?.kids || []) {
      const p = n.panel;
      if (!p) continue;
      const h = (p.holes || []).length, c = (p.cuts || []).length;
      if (h || c) panels.push({ file: f.name, uid: n.uid, name: n.name, holes: h, cuts: c, thick: p.thickness, mat: p.material });
    }
  } catch (e) {
    rows.push({ file: f.name, kb: Math.round(f.size / 1024), panels: '—', holes: '—', cuts: '—', ms: Date.now() - t0, err: e.message });
  }
}

console.log('файл'.padEnd(22), 'КБ'.padStart(7), 'панелей'.padStart(8), 'сверл'.padStart(7), 'пазов'.padStart(7), 'мс'.padStart(7));
for (const r of rows) {
  console.log(
    String(r.file).padEnd(22),
    String(r.kb).padStart(7),
    String(r.panels).padStart(8),
    String(r.holes).padStart(7),
    String(r.cuts).padStart(7),
    String(r.ms).padStart(7),
    r.err ? '  ← ' + r.err : ''
  );
}

panels.sort((a, b) => (b.holes + b.cuts * 2) - (a.holes + a.cuts * 2));
console.log('\nтоп-' + TOP + ' панелей по операциям:');
for (const p of panels.slice(0, TOP)) {
  console.log(`  ${p.file}  uid=${p.uid}  «${p.name}»  сверлений=${p.holes} пазов=${p.cuts} толщина=${p.thick}  ${String(p.mat || '').slice(0, 24)}`);
}
