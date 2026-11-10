/* Приведение файла к CRLF (конвенция проекта для леджеров).
   Использование: node tools/_crlf.mjs <root> <путь-от-корня>... */
import { readFileSync, writeFileSync } from 'node:fs';

const root = process.argv[2];
for (const rel of process.argv.slice(3)) {
  const p = root + '\\' + rel.replace(/\//g, '\\');
  const before = readFileSync(p, 'utf8');
  const after = before.replace(/\r?\n/g, '\r\n');
  const lone = (before.match(/(?<!\r)\n/g) || []).length;
  if (before === after) {
    console.log('уже CRLF: ' + rel + '  (одиночных LF: ' + lone + ')');
    continue;
  }
  writeFileSync(p, after, 'utf8');
  const loneAfter = (after.match(/(?<!\r)\n/g) || []).length;
  console.log('нормализован: ' + rel + '  одиночных LF было ' + lone + ', стало ' + loneAfter);
}
