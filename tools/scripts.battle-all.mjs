// tools/scripts.battle-all.mjs — прогон ВСЕХ боевых скриптов папки `Скрипты`
// в нашем движке и сводный отчёт о нехватке API.
//
// Задача: не «прогнать один скрипт», а увидеть КАРТИНУ — какие глобалы и
// namespace'ы Базиса нужны боевым скриптам, а чего в движке нет.
//
// Запуск:
//   node tools/scripts.battle-all.mjs [--dir <папка скриптов>] [--model <.b3d>]
//        [--out <файл отчёта.md>] [--only <подстрока>] [--no-probe]
//
// Итог пишется в Markdown: по скрипту — статус, ошибка, недостающие глобалы,
// заглушки namespace'ов; в конце — сводная таблица «глобал → сколько скриптов».

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadModel, runBattle } from './scripts.battle-lib.mjs';
import { decodeScriptBytes } from '../src/scripts/encoding.js';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Строка скрипта по номеру (для колонки «место»): боевые файлы в cp1251. */
function sourceLine(file, line) {
  if (!line) return '';
  try {
    const text = decodeScriptBytes(fs.readFileSync(file));
    const s = text.split(/\r\n|\n|\r/)[line - 1] || '';
    return s.trim().slice(0, 120);
  } catch (e) { return ''; }
}

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);

const DIR = arg('--dir', 'E:/Работа/YandexDisk/Bazis8/Скрипты');
const MODEL = arg('--model', path.join(PROJECT, 'public', 'samples', 'Test.b3d'));
const ONLY = arg('--only', '');
const REPORT = arg('--out', path.join(PROJECT, 'tmp', 'battle-summary.md'));
const PROBE = !has('--no-probe');

/** Все .js в папке (без node_modules и без нашей папки webviewer). */
function listScripts(dir) {
  const out = [];
  const walk = (d) => {
    let items;
    try { items = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
    for (const it of items) {
      if (it.name === 'node_modules' || it.name === '.git') continue;
      const p = path.join(d, it.name);
      if (it.isDirectory()) { walk(p); continue; }
      if (!it.name.toLowerCase().endsWith('.js')) continue;
      if (p.includes(`${path.sep}AGENTS${path.sep}`) && p.includes('webviewer')) continue;
      out.push(p);
    }
  };
  walk(dir);
  return out.sort((a, b) => a.localeCompare(b, 'ru'));
}

const root = await loadModel(MODEL);
const scripts = listScripts(DIR).filter((p) => (ONLY ? p.includes(ONLY) : true));

console.log(`папка: ${DIR}`);
console.log(`модель: ${MODEL}`);
console.log(`скриптов: ${scripts.length}`);
console.log('─'.repeat(70));

const rows = [];
const gaps = new Map();        // глобал/член → {count, scripts:[]}
let okCount = 0;

for (const s of scripts) {
  let r;
  try {
    r = await runBattle({ script: s, root, modelFile: MODEL, probe: PROBE });
  } catch (e) {
    rows.push({ file: s, ok: false, error: `ХОСТ: ${e && e.message}`, at: '', src: '', stubbed: [], phaseGaps: [], warns: 0, outs: 0 });
    continue;
  }
  const stubbed = [...r.stubbed.keys()];
  const phaseGaps = [...r.phaseGaps];
  for (const g of stubbed.concat(phaseGaps.map((p) => p.split(' (')[0]))) {
    const row = gaps.get(g) || { count: 0, scripts: [] };
    row.count += 1;
    row.scripts.push(path.basename(s));
    gaps.set(g, row);
  }
  if (r.ok) okCount += 1;
  const warns = r.lines.filter((l) => l.kind === 'warn').length;
  rows.push({
    file: s,
    ok: r.ok,
    error: r.ok ? '' : `${r.error.name}: ${r.error.message}`,
    at: r.ok ? '' : (r.error.at || ''),
    src: r.ok ? '' : sourceLine(s, r.error.line),
    stubbed,
    phaseGaps,
    warns,
    outs: r.outputs.length,
    buttons: r.buttons.length,
  });
  const mark = r.ok ? '✔' : '✖';
  console.log(`${mark} ${path.relative(DIR, s)} — ${r.ok ? 'выполнен' : (r.error.name + ': ' + r.error.message)}`
    + (r.ok ? '' : ` @ ${r.error.at || '?'}`)
    + (stubbed.length ? ` | глобалы: ${stubbed.join(', ')}` : '')
    + (phaseGaps.length ? ` | namespace: ${phaseGaps.length}` : ''));
}

// ── отчёт ────────────────────────────────────────────────────────────────────
const lines = [];
lines.push('# Прогон боевых скриптов Базиса в движке вьювера');
lines.push('');
lines.push(`Папка: \`${DIR}\` · модель: \`${MODEL}\` · режим разведки: ${PROBE ? 'вкл' : 'выкл'}`);
lines.push('');
lines.push(`Скриптов: **${rows.length}** · выполнено без ошибок: **${okCount}** · с ошибкой: **${rows.length - okCount}**`);
lines.push('');

lines.push('## Сводка: чего не хватает движку');
lines.push('');
lines.push('| Глобал / член namespace\'а | Скриптов | Примеры |');
lines.push('|---|---|---|');
for (const [name, row] of [...gaps.entries()].sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0], 'ru'))) {
  const ex = row.scripts.slice(0, 3).join(', ') + (row.scripts.length > 3 ? `, +${row.scripts.length - 3}` : '');
  lines.push(`| \`${name}\` | ${row.count} | ${ex} |`);
}
lines.push('');

lines.push('## По скриптам');
lines.push('');
lines.push('| Скрипт | Итог | Ошибка | Место | Строка | Не хватает глобалов | Заглушек namespace\'ов |');
lines.push('|---|---|---|---|---|---|---|');
for (const row of rows) {
  const rel = path.relative(DIR, row.file).replace(/\\/g, '/');
  const cell = (t) => String(t || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').slice(0, 160);
  const st = row.stubbed.length ? row.stubbed.map((g) => `\`${g}\``).join(', ') : '—';
  const ph = row.phaseGaps.length ? row.phaseGaps.map((g) => `\`${g}\``).join(', ') : '—';
  lines.push(`| ${rel} | ${row.ok ? '✔' : '✖'} | ${cell(row.error)} | ${cell(row.at)} | ${cell(row.src)} | ${st} | ${ph} |`);
}
lines.push('');

fs.mkdirSync(path.dirname(REPORT), { recursive: true });
fs.writeFileSync(REPORT, lines.join('\n'), 'utf-8');
console.log('─'.repeat(70));
console.log(`отчёт: ${REPORT}`);
console.log(`скриптов: ${rows.length}, выполнено: ${okCount}, с ошибкой: ${rows.length - okCount}`);
console.log(`уникальных недостающих глобалов: ${gaps.size}`);
