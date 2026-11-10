// tools/b3d-tex-scan.mjs — есть ли в .b3d путь к текстуре (файл изображения)?
//
// Вопрос: можем ли мы по .b3d получить текстуру детали (из базы материалов)?
// Ищем в записях строки-пути: «.jpg/.png/.jpeg/.bmp», «Текстуры», «\LDSP\» и т.п.
//
// Запуск: node tools/b3d-tex-scan.mjs [--maxmb N] [--files N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const FILES = Number(arg('--files', '0'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort()
  .slice(0, FILES || undefined);

const RE = /\.(jpe?g|png|bmp|tiff?|webp)\b/i;
const HINT = /текстур|texture|\\ldsp\\|\\egger\\|\\arzell|\.jpg/i;
let totalStrings = 0, pathStrings = 0;
const samples = [];
const byFile = [];

for (const file of files) {
  const base = path.basename(file, '.b3d');
  let roots;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch (e) { continue; }
  let fStr = 0, fPath = 0;
  const walk = (rec) => {
    for (const k of rec.kids || []) {
      if (k.type === 6 && typeof k.v === 'string') {
        fStr++; totalStrings++;
        if (RE.test(k.v) || HINT.test(k.v)) {
          fPath++; pathStrings++;
          if (samples.length < 15) samples.push(`${base}: ${JSON.stringify(k.v.slice(0, 120))}`);
        }
      }
      if (k.type === 0) walk(k);
    }
  };
  walk(roots[0]);
  byFile.push({ base, fStr, fPath });
}

console.log(`строк всего: ${totalStrings}; похожих на путь к текстуре: ${pathStrings}`);
console.log('\n--- файлы с находками ---');
for (const f of byFile.filter((x) => x.fPath)) console.log(`  ${f.base}: строк ${f.fStr}, путей ${f.fPath}`);
if (samples.length) {
  console.log('\n--- примеры ---');
  for (const s of samples) console.log('  ' + s);
}
