// tools/b3d-xform.mjs — проверка цепочки преобразований дерева (pos/quat).
//
// Для каждого узла эталона считаем накопленную мировую рамку из pos/quat
// предков и сравниваем с gabmin/gabmax (глобальный габарит Базиса).
// Если рамка сходится — мировое положение фурнитуры восстановимо, а значит
// можно считать отверстия (движок сверления).
//
// Запуск: node tools/b3d-xform.mjs <file.model.xml>

import fs from 'node:fs';
import path from 'node:path';

/** Кватернион (x,y,z,w) → матрица 3×3 (строки). */
function quatMat(q) {
  const [x, y, z, w] = q;
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
}
const apply = (m, v) => [
  m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
  m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
  m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
];
const mul = (a, b) => a.map((row, i) => row.map((_, j) =>
  a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j]));

const file = process.argv[2];

const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(file));
const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const vec = (s) => (s ? s.split(';').map(Number) : null);

// Разбор дерева <node …>…</node> со стеком.
const toks = xml.match(/<node\b[^>]*\/>|<node\b[^>]*>|<\/node>/g) || [];
const root = { attrs: {}, children: [] };
const stack = [root];
for (const t of toks) {
  if (t === '</node>') { stack.pop(); continue; }
  const self = t.endsWith('/>');
  const a = attrsOf(t.replace(/^<node\s*/, '').replace(/\/?>$/, ''));
  const node = { attrs: a, children: [] };
  stack[stack.length - 1].children.push(node);
  if (!self) stack.push(node);
}

let ok = 0; let bad = 0; let none = 0;
const badTypes = new Map();
const visit = (node, parentM, parentT) => {
  const a = node.attrs;
  const pos = vec(a.pos) || [0, 0, 0];
  const quat = vec(a.quat) || [0, 0, 0, 1];
  const m = mul(parentM, quatMat(quat));
  const t = apply(parentM, pos).map((v, i) => v + parentT[i]);
  if (a.gabmin && a.gmin) {
    const gmin = vec(a.gmin); const gmax = vec(a.gmax);
    const gab = vec(a.gabmin); const gabMax = vec(a.gabmax);
    const c = [
      apply(m, [gmin[0], gmin[1], gmin[2]]),
      apply(m, [gmax[0], gmin[1], gmin[2]]),
      apply(m, [gmin[0], gmax[1], gmin[2]]),
      apply(m, [gmin[0], gmin[1], gmax[2]]),
    ].map((p) => p.map((v, i) => v + t[i]));
    const lo = [0, 1, 2].map((i) => Math.min(...c.map((p) => p[i])));
    const hi = [0, 1, 2].map((i) => Math.max(...c.map((p) => p[i])));
    const fits = [0, 1, 2].every((i) =>
      Math.abs(lo[i] - gab[i]) <= 1.5 && Math.abs(hi[i] - gabMax[i]) <= 1.5);
    if (fits) ok++;
    else { bad++; badTypes.set(a.type, (badTypes.get(a.type) || 0) + 1); }
  } else none++;
  for (const c of node.children) visit(c, m, t);
};
const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
for (const c of root.children) visit(c, I, [0, 0, 0]);

console.log(`${path.basename(file)}: узлов с габаритом — совпало ${ok}, не совпало ${bad}, без габарита ${none}`);
if (badTypes.size) {
  console.log('не совпало по типам:');
  for (const [t, n] of [...badTypes.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${t}: ${n}`);
}
