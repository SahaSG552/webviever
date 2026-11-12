// tools/fanout.mjs — измеритель fan-out (число зависимостей) god-файлов.
//
// Критерий П4/Э5 (docs/agents/unification.md §6.3): fan-out `src/sketch/ui.js`
// и `src/main.js` — не больше 20 модулей. Инструмент показывает, сколько модулей
// и имён тянет файл и где лежат «одноразовые» импорты — их можно выносить
// вместе с потребителем.
//
// Запуск:
//   node tools/fanout.mjs src/sketch/ui.js [src/main.js ...]
//   node tools/fanout.mjs --clusters src/sketch/ui.js   # только кластеры одноразовых импортов

import fs from 'node:fs';

const argv = process.argv.slice(2);
const clustersOnly = argv.includes('--clusters');
const files = argv.filter(a => !a.startsWith('--'));

if (!files.length) {
  console.error('usage: node tools/fanout.mjs [--clusters] FILE...');
  process.exit(1);
}

/** Имена, импортируемые файлом, с указанием модуля-источника. */
function importsOf(src) {
  const names = new Map();
  const re = /import\s+(?:\*\s+as\s+(\w+)|\{([^}]*)\}|(\w+))\s+from\s+['"]([^'"]+)['"]/g;
  const lines = new Set();
  let m;
  while ((m = re.exec(src))) {
    lines.add(src.slice(0, m.index).split('\n').length);
    if (m[1]) names.set(m[1], m[4]);
    else if (m[2]) {
      for (const part of m[2].split(',')) {
        const t = part.trim();
        if (!t) continue;
        const as = /\sas\s+(\w+)$/.exec(t);
        names.set(as ? as[1] : t, m[4]);
      }
    } else if (m[3]) names.set(m[3], m[4]);
  }
  return { names, importLines: lines };
}

/** Строки, где символ реально используется (без строк импорта). */
function usageOf(src, names) {
  const lines = src.split(/\r?\n/);
  const { importLines } = importsOf(src);
  const usage = new Map();
  for (const n of names.keys()) usage.set(n, []);
  const re = new RegExp('\\b(' + [...names.keys()].map(n => n.replace(/[$]/g, '\\$')).join('|') + ')\\b', 'g');
  lines.forEach((line, i) => {
    if (importLines.has(i + 1)) return;
    re.lastIndex = 0;
    let hit;
    while ((hit = re.exec(line))) usage.get(hit[1]).push(i + 1);
  });
  return usage;
}

for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  const { names } = importsOf(src);
  const usage = usageOf(src, names);
  const modules = new Set(names.values());
  const single = [...usage].filter(([, l]) => l.length === 1);
  console.log(`${file}: модулей ${modules.size}, имён ${names.size}, строк ${src.split(/\r?\n/).length}, одноразовых импортов ${single.length}`);

  if (clustersOnly) {
    // кластеры: одноразовые импорты, соседние по строкам
    const rows = single.map(([name, l]) => ({ name, at: l[0], from: names.get(name) })).sort((a, b) => a.at - b.at);
    let start = 0;
    for (const r of rows) {
      if (r.at > start + 60) { console.log(`  — кластер около строки ${r.at}:`); start = r.at; }
      console.log(`      ${r.name} (строка ${r.at}) ← ${r.from}`);
    }
    continue;
  }

  const byModule = new Map();
  for (const [name, from] of names) {
    if (!byModule.has(from)) byModule.set(from, []);
    byModule.get(from).push(name);
  }
  const top = [...byModule].sort((a, b) => b[1].length - a[1].length).slice(0, 12);
  console.log('  модули с наибшим числом имён:');
  for (const [mod, list] of top) console.log(`    ${String(list.length).padStart(3)}  ${mod}`);
}
