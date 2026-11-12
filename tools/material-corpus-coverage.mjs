// tools/material-corpus-coverage.mjs — покрытие материалов боевого корпуса картой текстур.
//
// Использует тот же lookupKeys(), что и браузерный src/mattex.js, поэтому
// результат совпадает с подстановкой текстуры во вьювере.
//
// Запуск:
//   node tools/material-corpus-coverage.mjs [--dir PATH] [--map public/materials-tex.json] [--show 20]

import fs from 'node:fs';
import path from 'node:path';
import { lookupKeys, resolveMaterial } from '../src/mattex.js';
import { parseContainer, inflatePayload } from '../src/b3d/container.js';
import { parseRecords } from '../src/b3d/records.js';
import { toViewerModel } from '../src/b3d/adapter.js';

const argv = process.argv.slice(2);
const arg = (key, fallback) => argv.includes(key) ? argv[argv.indexOf(key) + 1] : fallback;
const dir = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const mapPath = arg('--map', 'public/materials-tex.json');
const show = Number(arg('--show', '20'));

if (!fs.existsSync(dir)) {
  console.error('каталог корпуса не найден: ' + dir);
  process.exit(1);
}

const mapJson = JSON.parse(fs.readFileSync(mapPath, 'utf8'));
const entries = mapJson.entries || {};
const byName = new Map();
for (const name of Object.keys(entries)) {
  const entry = entries[name];
  if (!entry) continue;
  for (const key of lookupKeys(name)) {
    if (!byName.has(key)) byName.set(key, entry);
  }
}

const materialMap = { byName, entries, root: mapJson.root || '' };

const files = fs.readdirSync(dir)
  .filter(name => name.toLowerCase().endsWith('.b3d'))
  .filter(name => !name.toLowerCase().includes('.rebuilt.'))
  .sort();

const materials = new Map();
let parsedFiles = 0;
for (const file of files) {
  try {
    const bytes = fs.readFileSync(path.join(dir, file));
    const container = parseContainer(bytes);
    const payload = await inflatePayload(bytes, container.payloadStart, container.payloadEnd);
    const { roots } = parseRecords(payload);
    const { root } = toViewerModel(roots);
    const visit = (node) => {
      if (node && node.panel && node.panel.mat) {
        const name = String(node.panel.mat).trim();
        if (!materials.has(name)) materials.set(name, { count: 0, files: new Set() });
        const item = materials.get(name);
        item.count++;
        item.files.add(file);
      }
      for (const child of node && node.children || []) visit(child);
    };
    visit(root);
    parsedFiles++;
  } catch (error) {
    console.error(`${file}: ${error.message}`);
  }
}

const missing = [];
let coveredPanels = 0;
let allPanels = 0;
for (const [name, usage] of materials) {
  const entry = resolveMaterial(materialMap, name);
  if (entry.url || entry.color) coveredPanels += usage.count;
  else missing.push({ name, ...usage });
  allPanels += usage.count;
}

missing.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ru'));
console.log(`файлов корпуса: ${files.length}, разобрано: ${parsedFiles}`);
console.log(`уникальных материалов: ${materials.size}`);
console.log(`панелей с материалом: ${allPanels}; найдено в карте: ${coveredPanels} (${allPanels ? (coveredPanels / allPanels * 100).toFixed(1) : '0'}%)`);
console.log(`уникальных материалов вне карты: ${missing.length}`);
for (const item of missing.slice(0, show)) {
  console.log(`  ${item.count}× ${JSON.stringify(item.name)} (${item.files.size} файлов)`);
}
if (missing.length > show) console.log(`  … ещё ${missing.length - show}`);
