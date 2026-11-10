#!/usr/bin/env node
/* tools/projects-index.mjs — индекс проектов из рабочей папки БАЗИС.
 *
 * Запуск: node tools/projects-index.mjs [папка] [out.json]
 * Пишет public/samples/projects.json: список выгрузок .model.xml с размерами и
 * числом панелей/сверлений/пазов — приложение показывает их в выпадающем списке
 * и открывает прямо с диска (через /@fs/), без копирования файлов в репозиторий.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(here, '..');
const DIR = process.argv[2] || 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ';
const OUT = process.argv[3] || path.join(PROJECT, 'public', 'samples', 'projects.json');

const files = fs.readdirSync(DIR).filter(f => /\.model\.xml$/i.test(f));

const out = [];
for (const f of files) {
  const p = path.join(DIR, f);
  const size = fs.statSync(p).size;
  const txt = new TextDecoder('windows-1251').decode(fs.readFileSync(p));
  let panels = 0, holes = 0, cuts = 0;
  const chunks = txt.split('<node ');
  for (let i = 1; i < chunks.length; i++) {
    const ch = chunks[i];
    const m = /^type="([^"]+)"/.exec(ch);
    if (!m || m[1] !== 'panel') continue;
    panels++;
    holes += (ch.match(/<h\s/g) || []).length;
    cuts += (ch.match(/<cut\s/g) || []).length;
  }
  out.push({ name: f, kb: Math.round(size / 1024), panels, holes, cuts });
}
out.sort((a, b) => b.panels - a.panels);

fs.writeFileSync(OUT, JSON.stringify(out, null, 1), 'utf8');
console.log('записано проектов:', out.length, '→', OUT);
for (const o of out.slice(0, 8)) {
  console.log(`  ${o.name.padEnd(26)} ${String(o.kb).padStart(5)} КБ  панелей=${String(o.panels).padStart(4)} сверл=${String(o.holes).padStart(5)} пазов=${String(o.cuts).padStart(3)}`);
}
