// tools/furn-info.mjs — проверка «паспорта» фурнитуры (F2).
//
// Запуск:
//   node tools/furn-info.mjs --check
//   node tools/furn-info.mjs --key 32b14b775760967e
//   node tools/furn-info.mjs --catalog public/furniture.json --json
//
// Проверяет, что у каждой позиции/схемы есть role, meaning, mount, drilling,
// install, checks и confidence. Числа не выдумывает: они уже лежат в каталоге
// (Param/Plane/Table), сгенерированы tools/furn-export.mjs.

import fs from 'node:fs';
import path from 'node:path';
import { validateInfo } from '../src/furn/info.js';

const ROOT = path.resolve(import.meta.dirname, '..');

function parseArgs(argv) {
  const out = { catalog: path.resolve(ROOT, 'public', 'furniture.json'), check: false, json: false, key: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') out.check = true;
    else if (a === '--json') out.json = true;
    else if (a === '--catalog') out.catalog = argv[++i];
    else if (a === '--key') out.key = argv[++i];
    else if (a === '--help' || a === '-h') out.help = true;
  }
  return out;
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.help) {
    console.log('usage: node tools/furn-info.mjs [--catalog public/furniture.json] [--check] [--key KEY] [--json]');
    return;
  }
  if (!fs.existsSync(a.catalog)) {
    console.error('Каталог не найден: ' + a.catalog);
    process.exit(1);
  }
  const cat = JSON.parse(fs.readFileSync(a.catalog, 'utf8'));
  const fasteners = (cat.groups || []).flatMap(g => (g.fasteners || []).map(f => ({ ...f, groupName: g.name })));
  const schemes = cat.schemes || [];
  const all = [...fasteners, ...schemes];
  if (a.key) {
    const one = all.find(x => x.key === a.key);
    if (!one) {
      console.error('Позиция с key=' + a.key + ' не найдена');
      process.exit(2);
    }
    console.log(JSON.stringify(one.info || null, null, 2));
    return;
  }
  const bad = [];
  for (const x of all) {
    const errors = validateInfo(x.info);
    if (errors.length) bad.push({ key: x.key, name: x.name, errors });
  }
  const roles = {};
  for (const x of all) {
    const r = x.info && x.info.role || 'missing';
    roles[r] = (roles[r] || 0) + 1;
  }
  if (a.json) {
    console.log(JSON.stringify({ catalog: a.catalog, total: all.length, bad, roles }, null, 2));
  } else {
    console.log(`Каталог: ${a.catalog}`);
    console.log(`Позиций: ${fasteners.length}; схем: ${schemes.length}; всего: ${all.length}`);
    console.log(`info: полных ${all.length - bad.length}/${all.length}; ошибок ${bad.length}`);
    console.log('Роли: ' + Object.entries(roles).sort((x, y) => y[1] - x[1])
      .map(([r, n]) => `${r}=${n}`).join(', '));
    for (const b of bad.slice(0, 20)) console.log(`  ${b.key} ${JSON.stringify(b.name)}: ${b.errors.join('; ')}`);
  }
  if (a.check && bad.length) process.exit(1);
}

main();
