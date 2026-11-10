// tools/xmltree.mjs — разбор эталонного model.xml в дерево тегов.
//
// Используется инструментами сверки: разбор отступов не нужен, теги
// вложены, самозакрывающиеся обрабатываются.
// Экспортирует: parseTree, collectTags, findByUid, ancestors, readCp1251.

import fs from 'node:fs';

export function readCp1251(file) {
  return new TextDecoder('windows-1251').decode(fs.readFileSync(file));
}

/** Дерево тегов: { tag, attrs, kids } */
export function parseTree(s) {
  const root = { tag: '#root', attrs: {}, kids: [], parent: null };
  const stack = [root];
  const re = /<(\/?)([\w-]+)((?:\s+[\w-]+="[^"]*")*)\s*(\/?)>/g;
  let m;
  while ((m = re.exec(s))) {
    const [, close, tag, attrStr, selfClose] = m;
    if (close) { if (stack.length > 1) stack.pop(); continue; }
    const attrs = {};
    for (const a of attrStr.matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    const node = { tag, attrs, kids: [], parent: stack[stack.length - 1] };
    stack[stack.length - 1].kids.push(node);
    if (!selfClose) stack.push(node);
  }
  return root;
}

/** Все узлы дерева (включая корень). */
export function allNodes(root) {
  const out = [];
  (function walk(n) { for (const k of n.kids) { out.push(k); walk(k); } })(root);
  return out;
}

/** Потомки по тегу (рекурсивно). */
export function collectTags(node, tag) {
  const out = [];
  (function walk(n) {
    for (const k of n.kids) { if (k.tag === tag) out.push(k); walk(k); }
  })(node);
  return out;
}

/** Узел с атрибутом uid (первый). */
export function findByUid(root, uid) {
  for (const n of allNodes(root)) if (n.attrs.uid !== undefined && String(n.attrs.uid) === String(uid)) return n;
  return null;
}

/** Цепочка предков от корня до узла (включая узел). */
export function ancestors(node) {
  const out = [];
  for (let n = node; n; n = n.parent) out.unshift(n);
  return out;
}
