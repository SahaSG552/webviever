// treeops.js — операции над деревом структуры модели:
//   сортировка элементов, извлечение из вложенности, вложение в другой узел,
//   создание блока и разрушение блока.
//
// Модуль — чистый ESM без node:-API и без DOM: работает с «деревом узлов»
// вьювера ({uid, type, name, pos, quat, children}) и ничего не знает про
// three.js, панели и историю.
//
// СИСТЕМЫ КООРДИНАТ (как в build.js и b3d/adapter.js):
//   pos узла — ЛОКАЛЬНАЯ (относительно родителя), quat — тоже локальный;
//   мировая рамка узла = рамка родителя ∘ локальная рамка узла:
//     worldPos(u)  = worldPos(parent)  + R(worldQuat(parent)) · u.pos
//     worldQuat(u) = worldQuat(parent) · u.quat
//   При переносе узла его локальные pos/quat пересчитываются так, чтобы
//   МИРОВОЕ положение и ориентация не изменились.
//
// КАЖДАЯ ОПЕРАЦИЯ возвращает { apply, revert } — замыкания, мутирующие дерево.
// apply() выполняет правку, revert() её откатывает. Обе функции безопасны для
// повторного вызова (redo): состояние восстанавливается из сохранённых снимков,
// а не «донаращивается». Историю вызывает вызывающая сторона (main.js):
//   hist.push('Создать блок', op.apply, op.revert);
// (history.push вызывает doFn сразу — поэтому apply() и есть «сделать»).
import { quatMul, quatRot, quatConj, quatArr } from './geom/xform.js';

/** Режимы сортировки (используются меню панели «Структура модели»). */
export const SORT_MODES = [
  { id: 'name', title: 'По имени' },
  { id: 'artPos', title: 'По артикулу' },
  { id: 'posX', title: 'По позиции X' },
  { id: 'posY', title: 'По позиции Y' },
  { id: 'posZ', title: 'По позиции Z' },
  { id: 'type', title: 'По типу' },
  { id: 'size', title: 'По размеру' }
];

const EPS = 1e-6;

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const round6 = v => Math.round(v * 1e6) / 1e6;

function nodePos(n) { return (n && n.pos) ? n.pos : { x: 0, y: 0, z: 0 }; }
function nodeQuat(n) { return (n && n.quat) ? n.quat : { x: 0, y: 0, z: 0, w: 1 }; }
function kids(n) { return (n && n.children) ? n.children : []; }

// ─────────────────────────── поиск по дереву ───────────────────────────

/** Родитель узла в дереве (null, если узел — корень или не найден). */
export function findParentOf(root, node) {
  if (!root || !node) return null;
  const walk = p => {
    for (const c of kids(p)) {
      if (c === node) return p;
      const r = walk(c);
      if (r) return r;
    }
    return null;
  };
  return walk(root);
}

/** Цепочка узлов от корня до node включительно (null, если node не в дереве). */
export function pathTo(root, node) {
  if (!root || !node) return null;
  const walk = p => {
    if (p === node) return [p];
    for (const c of kids(p)) {
      const r = walk(c);
      if (r) return [p, ...r];
    }
    return null;
  };
  return walk(root);
}

/** node — потомок ancestor (в любой вложенности)? */
export function isDescendant(ancestor, node) {
  if (!ancestor || !node) return false;
  const walk = n => {
    for (const c of kids(n)) {
      if (c === node) return true;
      if (walk(c)) return true;
    }
    return false;
  };
  return walk(ancestor);
}

/** Узел с заданным uid (строковое сравнение — uid бывают числа и строки). */
export function findByUid(root, uid) {
  if (root == null || uid == null) return null;
  const want = String(uid);
  const walk = n => {
    if (n && n.uid != null && String(n.uid) === want) return n;
    for (const c of kids(n)) {
      const r = walk(c);
      if (r) return r;
    }
    return null;
  };
  return walk(root);
}

// ─────────────────────────── мировые рамки ───────────────────────────

function normQuat(q) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/**
 * Мировая рамка узла: { pos:[x,y,z], quat:[x,y,z,w] }.
 * root — корень модели (если узел в дереве не найден, узел считается корнем
 * собственной ветки: берём его локальную рамку).
 */
export function worldFrame(node, root = null) {
  const chain = root ? pathTo(root, node) : null;
  const list = chain && chain.length ? chain : [node];
  let pos = [0, 0, 0];
  let quat = [0, 0, 0, 1];
  for (const n of list) {
    if (!n) continue;
    const p = nodePos(n);
    const r = quatRot(quat, [num(p.x), num(p.y), num(p.z)]);
    pos = [pos[0] + r[0], pos[1] + r[1], pos[2] + r[2]];
    quat = quatMul(quat, quatArr(nodeQuat(n)));
  }
  return { pos, quat: normQuat(quat) };
}

/**
 * Локальная рамка узла относительно родителя с заданной мировой рамкой:
 * перевод мировой позиции/ориентации в систему координат родителя.
 */
function localIn(parentFrame, wpos, wquat) {
  const inv = quatConj(parentFrame.quat);
  const d = [wpos[0] - parentFrame.pos[0], wpos[1] - parentFrame.pos[1], wpos[2] - parentFrame.pos[2]];
  const r = quatRot(inv, d);
  const q = normQuat(quatMul(inv, wquat));
  return {
    pos: { x: round6(r[0]), y: round6(r[1]), z: round6(r[2]) },
    quat: { x: q[0], y: q[1], z: q[2], w: q[3] }
  };
}

// ─────────────────────────── низкоуровневые правки ───────────────────────────

function removeFrom(parent, node) {
  if (!parent || !parent.children) return;
  const i = parent.children.indexOf(node);
  if (i >= 0) parent.children.splice(i, 1);
}

/** Вставить node в parent на позицию index (индексы предыдущих вставок сдвигаются). */
function insertAt(parent, node, index) {
  if (!parent.children) parent.children = [];
  const cur = parent.children.indexOf(node);
  if (cur >= 0) parent.children.splice(cur, 1);
  const max = parent.children.length;
  const i = index == null ? max : Math.max(0, Math.min(index, max));
  parent.children.splice(i, 0, node);
}

// ─────────────────────────── uid ───────────────────────────

/** Все uid дерева (строковые) — для проверки уникальности. */
export function collectUids(root) {
  const out = new Set();
  const walk = n => {
    if (!n) return;
    if (n.uid != null) out.add(String(n.uid));
    for (const c of kids(n)) walk(c);
  };
  walk(root);
  return out;
}

/** Следующий свободный uid в модели (числовой, больше всех числовых). */
export function nextUid(root) {
  const used = collectUids(root);
  let max = 0;
  for (const u of used) {
    const v = Number(u);
    if (Number.isFinite(v) && v > max) max = Math.floor(v);
  }
  let uid = max + 1;
  while (used.has(String(uid))) uid++;
  return uid;
}

/**
 * Дублировать узел (§render3d-plan R6, копирование по Ctrl-драге).
 * Глубокий клон поддерева; ВСЕ uid клона переозначаются свободными.
 * Ссылки внутри копии перепривязываются на клоны (hole.fast, _schemeMain);
 * ссылка на крепёж ВНЕ копии снимается (отверстие становится свободным) —
 * иначе копия «владела» бы чужим крепежом, и перенос копии уводил бы
 * оригинал вместе с его присадкой.
 * Копия вставляется в родителя сразу после оригинала; apply идемпотентен
 * (перед вставкой копия удаляется, позиция ищется заново — после undo/redo
 * индексы плывут). Возвращает { node, apply, revert } или null (узел вне
 * дерева/корень).
 */
export function duplicateNode(root, node, opts = {}) {
  if (!root || !node || node === root) return null;
  const parent = findParentOf(root, node);
  if (!parent) return null;
  const copy = JSON.parse(JSON.stringify(node));
  const used = collectUids(root);
  let max = 0;
  for (const u of used) {
    const v = Number(u);
    if (Number.isFinite(v) && v > max) max = Math.floor(v);
  }
  const remap = new Map();            // uid оригинала → uid клона
  const walk = (n) => {
    if (n.uid != null) {
      max++;
      while (used.has(String(max))) max++;
      remap.set(String(n.uid), max);
      n.uid = max;
      used.add(String(max));
    }
    for (const c of kids(n)) walk(c);
  };
  walk(copy);
  const relink = (n) => {
    for (const h of ((n.panel && n.panel.holes) || [])) {
      if (!h || h.fast == null) continue;
      const hit = remap.get(String(h.fast));
      h.fast = hit != null ? hit : null;
    }
    if (n._schemeMain != null) {
      const hit = remap.get(String(n._schemeMain));
      n._schemeMain = hit != null ? hit : null;
    }
    for (const c of kids(n)) relink(c);
  };
  relink(copy);
  if (opts.nameSuffix !== false && copy.name) copy.name = copy.name + ' (копия)';
  return {
    node: copy,
    parent,
    apply() {
      if (!parent.children) parent.children = [];
      const i = parent.children.indexOf(copy);
      if (i >= 0) parent.children.splice(i, 1);
      const at = parent.children.indexOf(node);
      if (at >= 0) parent.children.splice(at + 1, 0, copy);
      else parent.children.push(copy);
    },
    revert() {
      const i = parent.children ? parent.children.indexOf(copy) : -1;
      if (i >= 0) parent.children.splice(i, 1);
    },
  };
}

// ─────────────────────────── сортировка ───────────────────────────

function cmpText(a, b) {
  const x = a == null ? '' : String(a);
  const y = b == null ? '' : String(b);
  const r = x.localeCompare(y, 'ru', { numeric: true, sensitivity: 'base' });
  return r < 0 ? -1 : r > 0 ? 1 : 0;
}

function cmpNum(a, b) {
  const x = Number.isFinite(a) ? a : 0;
  const y = Number.isFinite(b) ? b : 0;
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Габарит контура (плоского) — для сортировки по размеру. */
function contourBBox(contour) {
  const elems = (contour && contour.elems) || [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const put = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  };
  for (const e of elems) {
    if (!e) continue;
    if (e.t === 'line' || e.t === 'arc') {
      if (e.p1) put(num(e.p1.x), num(e.p1.y));
      if (e.p2) put(num(e.p2.x), num(e.p2.y));
    } else if (e.t === 'circle' && e.c) {
      const r = num(e.r);
      put(num(e.c.x) - r, num(e.c.y) - r);
      put(num(e.c.x) + r, num(e.c.y) + r);
    }
  }
  if (!Number.isFinite(x0)) return null;
  return { x0, y0, x1, y1 };
}

/** Габаритный размер узла (мм): наибольшая сторона. */
export function sizeOf(node) {
  if (!node) return 0;
  if (node.gsize) return Math.max(num(node.gsize.x), num(node.gsize.y), num(node.gsize.z));
  const p = node.panel;
  if (p) {
    const bb = contourBBox(p.contour);
    const t = num(p.thickness);
    if (bb) return Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0, t);
    return t;
  }
  const b = node.body;
  if (b) {
    const bb = contourBBox(b.contour);
    if (bb) return Math.max(bb.x1 - bb.x0, bb.y1 - bb.y0);
  }
  return 0;
}

function axisOf(node, root, axis) {
  if (root) {
    const w = worldFrame(node, root);
    return axis === 'x' ? w.pos[0] : axis === 'y' ? w.pos[1] : w.pos[2];
  }
  const p = nodePos(node);
  return axis === 'x' ? num(p.x) : axis === 'y' ? num(p.y) : num(p.z);
}

function sortComparator(mode, root) {
  switch (mode) {
    case 'name': return (a, b) => cmpText(a.name, b.name);
    case 'artPos': return (a, b) => cmpText(a.artPos, b.artPos);
    case 'desig': return (a, b) => cmpText(a.desig, b.desig);
    case 'type': return (a, b) => cmpText(a.type, b.type);
    case 'posX': return (a, b) => cmpNum(axisOf(a, root, 'x'), axisOf(b, root, 'x'));
    case 'posY': return (a, b) => cmpNum(axisOf(a, root, 'y'), axisOf(b, root, 'y'));
    case 'posZ': return (a, b) => cmpNum(axisOf(a, root, 'z'), axisOf(b, root, 'z'));
    case 'size': return (a, b) => cmpNum(sizeOf(a), sizeOf(b));
    default: return () => 0;
  }
}

/** Стабильная сортировка (порядок равных не меняется). */
function stableSort(arr, cmp) {
  return arr
    .map((v, i) => ({ v, i }))
    .sort((a, b) => cmp(a.v, b.v) || (a.i - b.i))
    .map(x => x.v);
}

/**
 * Сортировка детей узла (parent.children) по ключу mode.
 * mode: 'name' | 'artPos' | 'posX' | 'posY' | 'posZ' | 'type' | 'size'
 * opts: { desc:boolean, root:узел-корень } — root нужен, чтобы сортировать по
 *       МИРОВЫМ координатам (иначе — по локальным).
 * Возвращает { apply, revert }: apply сортирует, revert возвращает исходный порядок.
 */
export function sortChildren(parent, mode, opts = {}) {
  if (!parent) return null;
  const list = kids(parent).slice();
  const desc = !!opts.desc;
  const cmp = sortComparator(mode, opts.root || null);
  const sorted = stableSort(list, (a, b) => {
    const c = cmp(a, b);
    return desc ? -c : c;
  });
  return {
    mode,
    desc,
    before: list,
    sorted,
    apply() { parent.children = sorted.slice(); },
    revert() { parent.children = list.slice(); }
  };
}

// ─────────────────────────── перенос узлов ───────────────────────────

/**
 * Извлечь узел из вложенности — поднять на уровень корня модели,
 * сохранив мировое положение и ориентацию.
 * root — корень модели (его children — верхний уровень структуры).
 * Возвращает { apply, revert } либо null, если перенос невозможен
 * (узел — корень, уже на верхнем уровне или не найден в дереве).
 */
export function unparentNode(node, root) {
  if (!node || !root || node === root) return null;
  const oldParent = findParentOf(root, node);
  if (!oldParent) return null;
  if (oldParent === root) return null; // уже на верхнем уровне
  const oldIndex = kids(oldParent).indexOf(node);
  const oldPos = { ...nodePos(node) };
  const oldQuat = { ...nodeQuat(node) };
  const wf = worldFrame(node, root);
  const loc = localIn(worldFrame(root, root), wf.pos, wf.quat);
  return {
    node,
    oldParent,
    newParent: root,
    apply() {
      removeFrom(oldParent, node);
      node.pos = { ...loc.pos };
      node.quat = { ...loc.quat };
      if (!root.children) root.children = [];
      if (root.children.indexOf(node) < 0) root.children.push(node);
    },
    revert() {
      removeFrom(root, node);
      node.pos = { ...oldPos };
      node.quat = { ...oldQuat };
      insertAt(oldParent, node, oldIndex);
    }
  };
}

/**
 * Перенести узел в другой узел (новый родитель), сохранив мировое положение
 * и ориентацию.
 * opts: { root } — корень модели (нужен, чтобы найти прежнего родителя).
 *       Можно передать третьим аргументом сам корень: reparentNode(node, parent, root).
 * Возвращает { apply, revert } либо null, если перенос невозможен
 * (перенос в самого себя, цикл, узел не найден).
 */
export function reparentNode(node, newParent, opts = {}) {
  if (!node || !newParent) return null;
  const opt = (opts && opts.children) ? { root: opts } : (opts || {});
  const root = opt.root || null;
  if (node === newParent) return null;
  if (isDescendant(node, newParent)) return null; // цикл
  if (!root) throw new Error('reparentNode: нужен корень модели (opts.root)');
  const oldParent = findParentOf(root, node);
  if (!oldParent) return null;
  if (oldParent === newParent) return null; // уже там
  const oldIndex = kids(oldParent).indexOf(node);
  const oldPos = { ...nodePos(node) };
  const oldQuat = { ...nodeQuat(node) };
  const wf = worldFrame(node, root);
  const loc = localIn(worldFrame(newParent, root), wf.pos, wf.quat);
  return {
    node,
    oldParent,
    newParent,
    apply() {
      removeFrom(oldParent, node);
      node.pos = { ...loc.pos };
      node.quat = { ...loc.quat };
      if (!newParent.children) newParent.children = [];
      newParent.children.push(node);
    },
    revert() {
      removeFrom(newParent, node);
      node.pos = { ...oldPos };
      node.quat = { ...oldQuat };
      insertAt(oldParent, node, oldIndex);
    }
  };
}

// ─────────────────────────── блоки ───────────────────────────

/**
 * Перенести узел в нового родителя на заданную позицию (index), сохранив
 * мировое положение и ориентацию.
 *
 * Отличие от reparentNode: можно указать ИНДЕКС в списке детей нового
 * родителя (перетаскивание в структуре: «перед узлом», «после узла»,
 * «внутрь узла»).
 *
 * @param {object} root корень модели
 * @param {object} node переносимый узел
 * @param {object} newParent новый родитель
 * @param {number|null} index индекс в children нового родителя (null — в конец)
 * @returns {null|{apply, revert}}
 */
export function moveNode(root, node, newParent, index) {
  if (!root || !node || !newParent) return null;
  if (node === newParent || node === root) return null;
  if (isDescendant(node, newParent)) return null;          // цикл
  const oldParent = findParentOf(root, node);
  if (!oldParent) return null;
  const oldIndex = kids(oldParent).indexOf(node);
  let target = index == null ? kids(newParent).length : index;
  if (oldParent === newParent) {
    if (target === oldIndex) return null;                   // ничего не изменилось
    if (oldIndex < target) target--;                        // после удаления из списка
  }
  const oldPos = { ...nodePos(node) };
  const oldQuat = { ...nodeQuat(node) };
  const wf = worldFrame(node, root);
  const loc = localIn(worldFrame(newParent, root), wf.pos, wf.quat);
  return {
    node, oldParent, newParent, oldIndex, index: target,
    apply() {
      removeFrom(oldParent, node);
      node.pos = { ...loc.pos };
      node.quat = { ...loc.quat };
      insertAt(newParent, node, target);
    },
    revert() {
      removeFrom(newParent, node);
      node.pos = { ...oldPos };
      node.quat = { ...oldQuat };
      insertAt(oldParent, node, oldIndex);
    }
  };
}

/**
 * Создать блок (class 1005) и перенести в него выделенные узлы.
 * opts: { name, nodes:[узлы], parent } — parent, если задан, иначе корень.
 *       nodes может быть пустым — получится пустой блок.
 * Мировое положение переносимых узлов сохраняется: блок имеет нулевую локальную
 * рамку, а дети пересчитываются в его систему координат.
 * Возвращает { apply, revert, node } — node = созданный узел блока.
 */
export function createBlock(root, opts = {}) {
  if (!root) return null;
  const parent = opts.parent || root;
  const name = opts.name || 'Блок';
  const wanted = (opts.nodes || []).filter(n => n && n !== parent && n !== root);
  // узлы, реально лежащие в дереве
  const moved = [];
  const seen = new Set();
  for (const n of wanted) {
    if (seen.has(n)) continue;
    seen.add(n);
    const p = findParentOf(root, n);
    if (!p) continue; // не в дереве — переносить нечего
    moved.push({ node: n, oldParent: p, oldIndex: kids(p).indexOf(n) });
  }
  // мировые рамки — ДО любых мутаций
  const parentFrame = worldFrame(parent, root);
  const frames = moved.map(m => worldFrame(m.node, root));
  const olds = moved.map(m => ({ pos: { ...nodePos(m.node) }, quat: { ...nodeQuat(m.node) } }));
  const locs = frames.map(f => localIn(parentFrame, f.pos, f.quat));

  const node = {
    uid: nextUid(root),
    type: 'block',
    name,
    pos: { x: 0, y: 0, z: 0 },
    quat: { x: 0, y: 0, z: 0, w: 1 },
    children: []
  };

  let firstApply = true;
  return {
    node,
    apply() {
      // uid должен оставаться уникальным в модели
      if (firstApply) {
        const used = collectUids(root);
        if (used.has(String(node.uid))) node.uid = nextUid(root);
        firstApply = false;
      }
      // переносимые узлы — из прежних родителей
      node.children = [];
      for (let i = 0; i < moved.length; i++) {
        const m = moved[i];
        removeFrom(m.oldParent, m.node);
        m.node.pos = { ...locs[i].pos };
        m.node.quat = { ...locs[i].quat };
        node.children.push(m.node);
      }
      // сам блок — в конец выбранного родителя
      if (!parent.children) parent.children = [];
      removeFrom(parent, node);
      parent.children.push(node);
    },
    revert() {
      removeFrom(parent, node);
      for (let i = 0; i < moved.length; i++) {
        const m = moved[i];
        removeFrom(node, m.node);        // узел выходит из блока
        m.node.pos = { ...olds[i].pos };
        m.node.quat = { ...olds[i].quat };
        insertAt(m.oldParent, m.node, m.oldIndex);
      }
      node.children = [];
    }
  };
}

/**
 * Разрушить блок: поднять его ДЕТЕЙ на уровень его родителя (с пересчётом
 * мирового положения), сам блок удалить. Пустой блок — просто удалить.
 * Возвращает { apply, revert } либо null, если блок не найден в дереве.
 */
export function explodeBlock(root, block) {
  if (!root || !block) return null;
  const parent = findParentOf(root, block);
  if (!parent) return null;
  const index = kids(parent).indexOf(block);
  const kidsList = kids(block).slice();
  const parentFrame = worldFrame(parent, root);
  const frames = kidsList.map(k => worldFrame(k, root));
  const olds = kidsList.map(k => ({ pos: { ...nodePos(k) }, quat: { ...nodeQuat(k) } }));
  const locs = frames.map(f => localIn(parentFrame, f.pos, f.quat));
  return {
    block,
    parent,
    apply() {
      removeFrom(parent, block);
      block.children = [];
      for (let i = 0; i < kidsList.length; i++) {
        const k = kidsList[i];
        k.pos = { ...locs[i].pos };
        k.quat = { ...locs[i].quat };
        insertAt(parent, k, index + i);
      }
    },
    revert() {
      for (const k of kidsList) removeFrom(parent, k);
      for (let i = 0; i < kidsList.length; i++) {
        kidsList[i].pos = { ...olds[i].pos };
        kidsList[i].quat = { ...olds[i].quat };
      }
      block.children = kidsList.slice();
      insertAt(parent, block, index);
    }
  };
}
