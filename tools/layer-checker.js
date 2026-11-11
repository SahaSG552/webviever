// tools/layer-checker.js — проверка слоёв и циклов импортов (задача 1 плана П0).
//
// Модуль читает исходники как текст (без AST-разбора) и отвечает на три
// вопроса архитектуры:
//   1. Соблюдает ли каталог правило «вниз только»: L1 (src/geom) не тянет
//      DOM/three/wasm/Node-API; L2 (src/ops) не тянет ни L1-нарушителей, ни
//      верхних слоёв (sketch/draw/draft3d).
//   2. Есть ли циклы импортов в src/** (Тарьян, SCC).
//   3. Какие файлы вообще участвуют в графе.
//
// Проверка — статическая и по тексту импортов: этого достаточно, чтобы
// ловить нарушения слоёв и циклы, и не тянет зависимостей.

import fs from 'node:fs';
import path from 'node:path';

/** Что запрещено в L1 (чистое геометрическое ядро). */
export const L1_FORBIDDEN = [
  { re: /\b(?:from\s*|import\s*\()\s*['"](?:node:)?(?:fs|path|url|http|https|child_process|os)(?:\/[^'"]*)?['"]/g, label: 'Node API' },
  { re: /\b(?:document|window|localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest)\b/g, label: 'browser/service global' },
  { re: /(?:from\s*|import\s*\()\s*['"][^'"]*(?:three|smlibwasm|replicad-opencascadejs)[^'"]*['"]/g, label: '3D/wasm dependency' },
];

/** Что запрещено в L2 (домен операций) поверх запретов L1. */
export const L2_FORBIDDEN = [
  ...L1_FORBIDDEN,
  { re: /from\s*['"][^'"]*\/(?:sketch|draw|draft3d)\//g, label: 'upper layer (sketch/draw/draft3d)' },
  { re: /from\s*['"]\.\.\/(?:sketch|draw|draft3d)\//g, label: 'upper layer (sketch/draw/draft3d)' },
];

/** Импорты модуля: только статические `import ... from '...'`. */
export function importsOf(text) {
  const out = [];
  const re = /(?:^|\n)\s*import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(text))) out.push(m[1]);
  return out;
}

/** Все .js под каталогом (рекурсивно). */
export function sourceFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.isFile() && entry.name.endsWith('.js') ? [full] : [];
  });
}

/**
 * Текст БЕЗ комментариев: нарушение слоя — это код, а не упоминание в
 * комментарии («здесь только localStorage» — не зависимость).
 */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/**
 * Нарушения правил слоя в каталоге.
 * @param {string} dir каталог (абсолютный или относительный корню)
 * @param {Array} forbidden список правил {re, label}
 * @returns {{files: string[], violations: string[]}}
 */
export function checkLayer(dir, forbidden) {
  const files = sourceFiles(dir);
  const violations = [];
  for (const file of files) {
    const raw = fs.readFileSync(file, 'utf8');
    const text = stripComments(raw);
    for (const { re, label } of forbidden) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        const line = text.slice(0, m.index).split('\n').length;
        violations.push(`${file}:${line} ${label}: ${m[0].trim()}`);
      }
    }
  }
  return { files, violations };
}

/**
 * Граф импортов src/**: вершина — модуль, ребро — «A импортирует B».
 * @param {string} srcDir корень исходников (src)
 * @returns {Map<string, string[]>} модуль → список импортируемых модулей
 */
export function importGraph(srcDir) {
  const graph = new Map();
  for (const file of sourceFiles(srcDir)) {
    const text = fs.readFileSync(file, 'utf8');
    const targets = [];
    for (const spec of importsOf(text)) {
      if (!spec.startsWith('.')) continue;
      const abs = path.resolve(path.dirname(file), spec);
      const candidates = [abs, abs + '.js', path.join(abs, 'index.js')];
      const hit = candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
      if (hit) targets.push(path.relative(srcDir, hit).replace(/\\/g, '/'));
    }
    graph.set(path.relative(srcDir, file).replace(/\\/g, '/'), targets);
  }
  return graph;
}

/**
 * Циклы импортов (сильные компоненты с размером > 1 и «висящие» петли).
 * Алгоритм Тарьяна, итеративный — чтобы не падать на глубоком графе.
 *
 * @param {Map<string,string[]>} graph
 * @returns {string[][]} список циклов (каждый — модули цикла по порядку)
 */
export function findCycles(graph) {
  const index = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const cycles = [];
  let counter = 0;

  for (const start of graph.keys()) {
    if (index.has(start)) continue;
    // итеративный обход: кадры [узел, итератор по рёбрам]
    const work = [[start, null]];
    while (work.length) {
      const frame = work[work.length - 1];
      const v = frame[0];
      if (frame[1] === null) {
        index.set(v, counter);
        low.set(v, counter);
        counter++;
        stack.push(v);
        onStack.add(v);
        frame[1] = 0;
      }
      const edges = graph.get(v) || [];
      if (frame[1] < edges.length) {
        const w = edges[frame[1]++];
        if (!graph.has(w)) continue;
        if (!index.has(w)) {
          work.push([w, null]);
        } else if (onStack.has(w)) {
          low.set(v, Math.min(low.get(v), index.get(w)));
        }
        continue;
      }
      // все рёбра обработаны — выходим из v
      work.pop();
      if (work.length) {
        const parent = work[work.length - 1][0];
        low.set(parent, Math.min(low.get(parent), low.get(v)));
      }
      if (low.get(v) === index.get(v)) {
        const comp = [];
        let w;
        do {
          w = stack.pop();
          onStack.delete(w);
          comp.push(w);
        } while (w !== v);
        if (comp.length > 1) cycles.push(comp.reverse());
      }
    }
  }
  return cycles;
}

/**
 * Полная проверка: слои + циклы.
 * @param {string} root корень проекта
 */
export function main(root = process.cwd()) {
  const geomDir = path.join(root, 'src', 'geom');
  const opsDir = path.join(root, 'src', 'ops');
  const l1 = checkLayer(geomDir, L1_FORBIDDEN);
  const l2 = checkLayer(opsDir, L2_FORBIDDEN);
  const graph = importGraph(path.join(root, 'src'));
  const cycles = findCycles(graph);
  return { l1, l2, cycles, graph };
}
