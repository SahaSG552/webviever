// src/scripts/script-tree.js — дерево файлов подключённой папки скриптов.
//
// Источник — список относительных путей (`rt.mounts.files(prefix)` → `rel`).
// Дерево строится по ПАПКАМ и файлам: папки идут перед файлами, по алфавиту.
//
// Форма узла:
//   { name, path, kind: 'dir'|'file', children: [] }
// `path` — относительный путь от корня подключённой папки (`lib/helper.js`).

/** Разделитель путей в дереве (внутри подключённой папки). */
const SEP = '/';

/** Расширения скриптов — в дерево попадают только они. */
const SCRIPT_EXT = /\.(js|mjs)$/i;

/** Файл — скрипт? (остальное — конфиги, картинки, чужие данные) */
export function isScriptFile(name) {
  return SCRIPT_EXT.test(String(name || ''));
}

function byName(a, b) {
  const x = String(a.name || '').toLowerCase();
  const y = String(b.name || '').toLowerCase();
  if (x === y) return 0;
  return x < y ? -1 : 1;
}

/**
 * @param {Array<{rel?:string, path?:string}>} files элементы подключённой папки
 * @returns {Array} корневые узлы дерева
 */
export function buildTree(files) {
  const root = { name: '', path: '', kind: 'dir', children: [] };
  // Индекс детей по имени: без него buildTree на 14k файлов делает O(n²)
  // поисков `.find` в одной папке и блокирует загрузку панели.
  const index = new Map(); // node → Map(name → child)
  const childrenOf = (node) => {
    let map = index.get(node);
    if (!map) { map = new Map(); index.set(node, map); }
    return map;
  };
  for (const f of files || []) {
    const rel = String((f && (f.rel || f.path)) || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rel) continue;
    const parts = rel.split(SEP).filter(Boolean);
    let cur = root;
    let childPath = '';
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const last = i === parts.length - 1;
      // не-скрипты в дерево не попадают: папка скриптов бывает большой,
      // а дерево — для запуска, а не для обзора всех файлов
      if (last && !isScriptFile(part)) break;
      childPath = childPath ? childPath + SEP + part : part;
      const siblings = childrenOf(cur);
      let child = siblings.get(part);
      if (!child) {
        child = {
          name: part,
          path: childPath,
          kind: last ? 'file' : 'dir',
          children: [],
        };
        siblings.set(part, child);
        cur.children.push(child);
      }
      cur = child;
    }
  }
  sortTree(root);
  return root.children;
}

/**
 * Разложить дерево по правилам: папки перед файлами, внутри — по алфавиту.
 * Папки, в которых не осталось скриптов, убираются: в дереве они не нужны.
 */
export function sortTree(node) {
  if (!node || !Array.isArray(node.children)) return node;
  node.children.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
    return byName(a, b);
  });
  for (const c of node.children) sortTree(c);
  if (node.kind === 'dir') {
    node.children = node.children.filter((c) => c.kind !== 'dir' || c.children.length);
  }
  return node;
}

/**
 * Развернуть дерево в строки (для таблицы): папки и файлы по порядку,
 * с глубиной и признаком «есть дети».
 * @param {Array} nodes корневые узлы
 * @param {Set} [collapsed] пути свернутых папок
 * @returns {Array} строки {name, path, kind, depth, hasChildren}
 */
export function flattenTree(nodes, collapsed) {
  const closed = collapsed || new Set();
  const out = [];
  const walk = (list, depth) => {
    for (const n of list || []) {
      out.push({
        name: n.name,
        path: n.path,
        kind: n.kind,
        depth,
        hasChildren: !!(n.children && n.children.length),
      });
      if (n.kind === 'dir' && !closed.has(n.path)) walk(n.children, depth + 1);
    }
  };
  walk(nodes, 0);
  return out;
}

/** Найти узел дерева по относительному пути. */
export function findNode(nodes, path) {
  const want = String(path || '').split('\\').join('/').replace(/^\/+/, '');
  const walk = (list) => {
    for (const n of list || []) {
      if (n.path === want) return n;
      const hit = walk(n.children);
      if (hit) return hit;
    }
    return null;
  };
  return walk(nodes);
}

/** Родительские папки узла (от корня к непосредственному родителю). */
export function parentPaths(path) {
  const parts = String(path || '').split('\\').join('/').split('/').filter(Boolean);
  const out = [];
  for (let i = 1; i < parts.length; i++) out.push(parts.slice(0, i).join('/'));
  return out;
}
