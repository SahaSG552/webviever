#!/usr/bin/env node
/* tools/xml-survey.mjs — обзор XML-выгрузок БАЗИС: где сверления (holes) и пазы (cuts).
 *
 * Запуск: node tools/xml-survey.mjs [dir] [--top N] [--file имя]
 * Печатает панели, отсортированные по «сложности» (сверления + 2×пазы).
 */
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};
const DIR = argv.find(a => !a.startsWith('--') && !['--top', '--file'].includes(argv[argv.indexOf(a) - 1]))
  || 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ';
const TOP = Number(opt('top', 20));
const ONLY = opt('file', null);

const files = fs.readdirSync(DIR)
  .filter(f => /\.model\.xml$/i.test(f) && (!ONLY || f.toLowerCase().includes(ONLY.toLowerCase())))
  .map(f => ({ name: f, path: path.join(DIR, f), size: fs.statSync(path.join(DIR, f)).size }))
  .sort((a, b) => b.size - a.size);

const rows = [];
const panels = [];
for (const f of files) {
  const buf = fs.readFileSync(f.path);
  const txt = new TextDecoder('windows-1251').decode(buf);
  let h = 0, c = 0, p = 0;
  const chunks = txt.split('<node ');
  for (let i = 1; i < chunks.length; i++) {
    const ch = chunks[i];
    const m = /^type="([^"]+)"/.exec(ch);
    if (!m || m[1] !== 'panel') continue;
    p++;
    const uid = /uid="([^"]+)"/.exec(ch)?.[1] || '';
    const name = /name="([^"]*)"/.exec(ch)?.[1] || '';
    const holes = (ch.match(/<h\s/g) || []).length;
    const cuts = (ch.match(/<cut\s/g) || []).length;
    h += holes; c += cuts;
    if (holes || cuts) panels.push({ file: f.name, uid, name, holes, cuts, score: holes + cuts * 2 });
  }
  rows.push({ file: f.name, kb: Math.round(f.size / 1024), panels: p, holes: h, cuts: c });
}

console.log('файл'.padEnd(24), 'КБ'.padStart(7), 'панелей'.padStart(8), 'сверл'.padStart(7), 'пазов'.padStart(7));
for (const r of rows) console.log(r.file.padEnd(24), String(r.kb).padStart(7), String(r.panels).padStart(8), String(r.holes).padStart(7), String(r.cuts).padStart(7));

panels.sort((a, b) => b.score - a.score);
console.log('\nтоп-' + TOP + ' панелей:');
for (const p of panels.slice(0, TOP)) {
  console.log(`  ${p.file.padEnd(24)} uid=${p.uid.padEnd(8)} сверл=${String(p.holes).padStart(3)} пазов=${String(p.cuts).padStart(3)}  «${p.name}»`);
}
