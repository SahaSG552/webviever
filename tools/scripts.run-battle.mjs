// tools/scripts.run-battle.mjs — прогон ЛЮБОГО боевого скрипта Базиса в нашем
// движке: модель .b3d → скрипт → журнал + кнопки дашборда + выходные файлы.
//
// Инструмент диагностический: он показывает, где скрипт спотыкается об API
// вьювера (заглушки «API «X» ещё не реализован (фаза ФN)», TypeError и т.п.).
//
// Запуск:
//   node tools/scripts.run-battle.mjs --script <путь.js> [--model <путь.b3d>]
//        [--dir <папка скрипта>] [--article <обозначение>] [--log]
//        [--click "текст кнопки"] [--maxlog N] [--probe] [--out <папка>]
//
// Режим РАЗВЕДКИ (--probe): глобал, которого нет в движке, роняет скрипт —
// тогда имя добавляется в список заглушек, глобал подменяется пустышкой и прогон
// ПОВТОРЯЕТСЯ. Так за один заход находится вся нехватка API, а не только первая
// ошибка, и видно, где скрипт об неё спотыкается.
//
// ВАЖНО: песочница — обычный объект, а не Proxy. Замерено на node:vm: ловушка
// `get` у Proxy-песочницы ПЕРЕКРЫВАЕТ встроенные объекты контекста (`String`,
// `Map`, `Object`…), и скрипт падает с «String is not a function» — то есть
// ловушка ломает сам скрипт. Поэтому неизвестные глобалы ищутся по ошибке.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadModel, runBattle } from './scripts.battle-lib.mjs';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);
const all = (k) => argv.reduce((a, v, i) => (v === k ? [...a, argv[i + 1]] : a), []);

const SCRIPT = arg('--script', '');
const MODEL = arg('--model', path.join(PROJECT, 'public', 'samples', 'Test.b3d'));
const SCRIPT_DIR = arg('--dir', path.dirname(SCRIPT));
const ARTICLE = arg('--article', '');
const MAXLOG = Number(arg('--maxlog', 60));
const CLICKS = all('--click');
const PROBE = has('--probe');

if (!SCRIPT) {
  console.error('нужен --script <путь.js>');
  process.exit(2);
}

const root = await loadModel(MODEL);
const r = await runBattle({
  script: SCRIPT, dir: SCRIPT_DIR, root, modelFile: MODEL, article: ARTICLE, probe: PROBE,
});

console.log(`скрипт: ${SCRIPT}`);
console.log(`модель: ${MODEL}`);
console.log('─'.repeat(70));

console.log(`\n=== ИТОГ: ${r.ok ? 'выполнен' : 'ОШИБКА'} ===`);
if (!r.ok && r.error) {
  console.log(`ошибка: ${r.error.name}: ${r.error.message}`);
  if (r.error.at) console.log(`в: ${r.error.at}`);
  if (r.error.stack) console.log(String(r.error.stack).split('\n').slice(0, 12).join('\n'));
}

const errs = r.lines.filter((l) => l.kind === 'error');
const warns = r.lines.filter((l) => l.kind === 'warn');
console.log(`\nжурнал: всего строк ${r.lines.length}, ошибок ${errs.length}, предупреждений ${warns.length}`);
if (errs.length) {
  console.log('\n--- ОШИБКИ ---');
  for (const l of errs.slice(0, MAXLOG)) console.log('  ' + l.text);
}
if (warns.length && has('--log')) {
  console.log('\n--- ПРЕДУПРЕЖДЕНИЯ ---');
  for (const l of warns.slice(0, MAXLOG)) console.log('  ' + l.text);
}
if (has('--log')) {
  console.log('\n--- ЖУРНАЛ ---');
  for (const l of r.lines.slice(0, MAXLOG)) console.log(`  [${l.kind}] ${l.text}`);
}

if (PROBE && r.stubbed.size) {
  console.log(`\n--- НЕХВАТКА API: глобалы, которых нет в движке (${r.stubbed.size}) ---`);
  for (const [name, at] of r.stubbed) console.log(`  ${name} — ${at || 'место не определено'}`);
}
if (r.phaseGaps.size) {
  console.log(`\n--- НЕХВАТКА API: члены namespace'ов (${r.phaseGaps.size}) ---`);
  for (const p of r.phaseGaps) console.log(`  ${p}`);
}

console.log(`\nкнопки дашборда (${r.buttons.length}): ${r.buttons.slice(0, 40).join(' | ') || '—'}`);

for (const text of CLICKS) {
  const btn = Array.from(r.document.querySelectorAll('[data-bv-ui="button"]')).find((b) => b.textContent.includes(text));
  if (!btn) { console.log(`кнопка «${text}» не найдена`); continue; }
  console.log(`клик: «${text}»`);
  btn.dispatchEvent(new r.window.Event('click', { bubbles: true }));
  r.rt.ui.syncNow();
}

const outs = r.outputs;
if (outs.length) {
  console.log(`\nвыходные файлы (${outs.length}):`);
  for (const f of outs.slice(0, 40)) console.log(`  ${f.path} — ${f.bytes.length} Б`);
} else {
  console.log('\nвыходных файлов нет');
}

// Выгрузка результатов на диск (--out <папка>): файлы, что скрипт записал в ФС.
const OUTDIR = arg('--out', '');
if (OUTDIR && outs.length) {
  for (const f of outs) {
    const rel = String(f.path).replace(/^([A-Za-z]:)?[\\/]/, '').replace(/[\\/]+/g, '__');
    const dest = path.join(OUTDIR, path.basename(rel));
    fs.mkdirSync(OUTDIR, { recursive: true });
    fs.writeFileSync(dest, Buffer.from(f.bytes));
    console.log(`  сохранено: ${dest}`);
  }
}

process.exitCode = r.ok ? 0 : 1;
