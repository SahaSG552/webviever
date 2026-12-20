// tools/bench-open.mjs — замер фаз открытия .b3d (разбор → дерево → сверление).
//
// Браузер меряет остальное (BREP в воркере, сборка сцены) — здесь только то,
// что считается в JS основного потока.
//
// Запуск: node tools/bench-open.mjs [файл.b3d] [--repeat N]

import fs from 'node:fs';
import { readB3d } from '../src/b3d/readb3d.js';

const argv = process.argv.slice(2);
const file = argv.find((a) => !a.startsWith('--')) || 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ/MEBCOM1169.b3d';
const ri = argv.indexOf('--repeat');
const repeat = ri >= 0 ? Number(argv[ri + 1]) : 1;

const buf = fs.readFileSync(file);
console.log('файл:', file, `(${(buf.length / 1048576).toFixed(1)} МБ)`);

for (let i = 0; i < repeat; i++) {
  const t0 = performance.now();
  const { model, warnings } = await readB3d(buf);
  const t1 = performance.now();
  let nodes = 0, panels = 0, holes = 0;
  (function w(n) {
    nodes++;
    if (n.type === 'panel') { panels++; holes += ((n.panel || {}).holes || []).length; }
    for (const c of n.children || []) w(c);
  })(model.root);
  const mem = process.memoryUsage();
  console.log(`  чтение+разбор: ${(t1 - t0).toFixed(0)} мс | узлов ${nodes}, панелей ${panels}, отверстий ${holes}, предупреждений ${(warnings || []).length} | RSS ${(mem.rss / 1048576).toFixed(0)} МБ, heap ${(mem.heapUsed / 1048576).toFixed(0)} МБ`);
}
