/* Выгружает набор рисунков ClassCAD (src/ui/rcad-icons.js) в JSON — для разбора и поиска.
 *
 * Запуск: node tools/rcad-icons-extract.mjs [выход.json]
 *
 * Канонический источник — пакет @buerli.io/react-cad (ISC); пересобрать vendored-файл:
 *   node tools/rcad-icons-sync.mjs [версия]
 */
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SRC = join(ROOT, 'src', 'ui', 'rcad-icons.js');
const OUT = process.argv[2] || join(ROOT, 'rcad-drawings.json');

const { DRAWINGS } = await import(pathToFileURL(SRC).href);
const names = Object.keys(DRAWINGS).sort();

writeFileSync(OUT, JSON.stringify(DRAWINGS, null, 1), 'utf8');

console.log('рисунков: ' + names.length + ' → ' + OUT);
console.log('имена: ' + names.join(', '));
