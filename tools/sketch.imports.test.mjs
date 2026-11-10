// Инвариант имён модулей: локальное объявление НЕ должно перекрывать импорт.
//
// Находка итерации 43: в src/sketch/ui.js импортировался chainOf из
// ./opassign.js, но ниже по файлу была мёртвая локальная function chainOf(...).
// Она перекрывала импорт на всю createSketchMode, и commitAssign вызывал не
// ту функцию: паз и выборка не создавались (юнит-тесты модуля проходили).
//
// Проверка: для каждого модуля src/**.js собираем импортированные имена
// (в т.ч. многострочные импорты и namespace-импорты) и все локальные
// объявления (function / const / let / var). Пересечение — ошибка.
//
// Известные случаи перечислены в KNOWN — они безвредны (внутреннее имя
// перекрывает импорт только в своей области и там другое значение).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');

/** Известные безвредные перекрытия: файл → имя (с пояснением). */
const KNOWN = {
  'src/brep-worker.js': {
    near: 'внутри cutHole локальная near — это «ближайшая точка контура» (объект), а импорт near — функция сравнения; импорт используется выше по файлу'
  }
};

/** Все .js в каталоге (рекурсивно). */
function jsFiles(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...jsFiles(p));
    else if (e.name.endsWith('.js')) out.push(p);
  }
  return out;
}

/** Импортированные имена: [обычные] + [namespace]. */
function importsOf(src) {
  const names = [];
  const lines = src.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m = l.match(/^import\s*\{([^}]*)\}\s*from\s*['"][^'"]+['"]/);
    if (m) {
      for (const s of m[1].split(',')) {
        const n = s.trim().split(/\s+as\s+/).pop().trim();
        if (n) names.push({ name: n, line: i + 1 });
      }
      continue;
    }
    m = l.match(/^import\s*\{([^}]*)$/);            // многострочный импорт
    if (m) {
      let buf = m[1], j = i + 1, from = '';
      while (j < lines.length) {
        const fm = lines[j].match(/from\s*['"][^'"]+['"]/);
        if (fm) { from = fm[1]; break; }
        buf += ' ' + lines[j];
        j++;
      }
      for (const s of buf.split(',')) {
        const n = s.trim().split(/\s+as\s+/).pop().trim();
        if (n) names.push({ name: n, line: i + 1 });
      }
      i = j;
      continue;
    }
    m = l.match(/^import\s+(\w+)\s+from\s*['"][^'"]+['"]/);   // namespace
    if (m) names.push({ name: m[1], line: i + 1 });
  }
  return names;
}

/** Локальные объявления имён. */
function localsOf(src) {
  const out = [];
  src.split(/\r?\n/).forEach((l, i) => {
    let m = l.match(/^\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/);
    if (m) { out.push({ name: m[1], line: i + 1, text: l.trim() }); return; }
    m = l.match(/^\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)/);
    if (m) out.push({ name: m[1], line: i + 1, text: l.trim() });
  });
  return out;
}

test('локальные объявления не перекрывают импорты (src/**.js)', () => {
  const files = jsFiles(join(ROOT, 'src'));
  assert.ok(files.length > 20, 'файлы src найдены: ' + files.length);
  const problems = [];
  for (const f of files) {
    const rel = f.slice(ROOT.length + 1).replace(/\\/g, '/');
    const src = readFileSync(f, 'utf8');
    const known = KNOWN[rel] || {};
    for (const im of importsOf(src)) {
      for (const lo of localsOf(src)) {
        if (lo.name !== im.name) continue;
        if (known[im.name]) continue;           // известное безвредное перекрытие
        problems.push(`${rel}: ${im.name} — импорт @${im.line}, локальное @${lo.line}: ${lo.text}`);
      }
    }
  }
  assert.deepEqual(problems, [], 'перекрытия имён:\n' + problems.join('\n'));
});

test('известные безвредные перекрытия всё ещё на месте (осознанно оставлены)', () => {
  for (const [rel, names] of Object.entries(KNOWN)) {
    const src = readFileSync(join(ROOT, rel), 'utf8');
    for (const name of Object.keys(names)) {
      const im = importsOf(src).some(x => x.name === name);
      const lo = localsOf(src).some(x => x.name === name);
      assert.ok(im && lo, `${rel}: ${name} — импорт и локальное объявление на месте`);
    }
  }
});
