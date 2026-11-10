/* Запись в леджер SDD-рабочей папки (CRLF).
   Использование:
     node tools/_ledger.mjs <root> <workspace-slug> "<строка 1>" "<строка 2>" ...
   workspace-slug — имя папки в .superpowers/sdd (напр. 2026-11-01-sketch-arc3-iteration46).
   Файл леджера: .superpowers/sdd/<slug>/progress.md */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const root = process.argv[2];
const slug = process.argv[3];
if (!root || !slug) {
  console.log('Использование: node tools/_ledger.mjs <root> <workspace-slug> "<строка>" ...');
  process.exit(1);
}
const path = root + '\\.superpowers\\sdd\\' + slug + '\\progress.md';
if (!existsSync(path)) {
  console.log('НЕТ ФАЙЛА ЛЕДЖЕРА: ' + path);
  process.exit(1);
}
let s = readFileSync(path, 'utf8');
if (!s.endsWith('\n')) s += '\n';
for (const line of process.argv.slice(4)) {
  s += line.replace(/\r?\n/g, ' ') + '\r\n';
}
writeFileSync(path, s, 'utf8');
console.log('леджер обновлён (' + (process.argv.length - 4) + ' строк) → ' + path);
