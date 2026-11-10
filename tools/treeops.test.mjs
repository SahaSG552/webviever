// tools/treeops.test.mjs — юнит-тесты чистой логики дерева (node --test)
// Проверяем: извлечение/вложение сохраняют МИРОВОЕ положение и ориентацию,
// создание блока переносит выделенные узлы, разрушение блока поднимает детей,
// сортировка обратима, uid уникальны.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { quatMul, quatRot, quatArr } from '../src/b3d/xform.js';
import {
  sortChildren, unparentNode, reparentNode, createBlock, explodeBlock,
  worldFrame, nextUid, collectUids, findParentOf, pathTo, isDescendant, SORT_MODES
} from '../src/treeops.js';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ─────────────────────────── образец дерева ───────────────────────────

const QZ90 = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }; // поворот вокруг Z на 90°
const QX90 = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };

function mk(uid, type, name, pos, quat, children) {
  return {
    uid, type, name,
    pos: pos ? { ...pos } : { x: 0, y: 0, z: 0 },
    quat: quat ? { ...quat } : { x: 0, y: 0, z: 0, w: 1 },
    children: children || []
  };
}

// корень → блок (повёрнут на 90° вокруг Z) → две панели; рядом панель в корне
function sample() {
  const p1 = mk(11, 'panel', 'Панель 1', { x: 10, y: 0, z: 0 });
  const p2 = mk(12, 'panel', 'Панель 2', { x: 0, y: 20, z: 0 });
  const block = mk(10, 'block', 'Блок', { x: 100, y: 5, z: 0 }, QZ90, [p1, p2]);
  const p3 = mk(13, 'panel', 'Панель 3', { x: 5, y: 5, z: 0 });
  const root = mk(1, 'model', 'Модель', { x: 0, y: 0, z: 0 }, null, [block, p3]);
  return { root, block, p1, p2, p3 };
}

// мировая рамка узла — пересчётом от корня (через quatRot), независимо от treeops
function worldOf(root, node) {
  let out = null;
  const walk = (n, pos, quat) => {
    if (out) return;
    const p = n.pos || { x: 0, y: 0, z: 0 };
    const q = n.quat || { x: 0, y: 0, z: 0, w: 1 };
    const rp = quatRot(quat, [p.x, p.y, p.z]);
    const np = [pos[0] + rp[0], pos[1] + rp[1], pos[2] + rp[2]];
    const nq = quatMul(quat, quatArr(q));
    if (n === node) { out = { pos: np, quat: nq }; return; }
    for (const c of n.children || []) walk(c, np, nq);
  };
  walk(root, [0, 0, 0], [0, 0, 0, 1]);
  return out;
}

function assertFrame(actual, expected, msg) {
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(actual.pos[i] - expected.pos[i]) < 1e-6, `${msg}: pos[${i}] ${actual.pos[i]} ≠ ${expected.pos[i]}`);
  }
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(actual.quat[i] - expected.quat[i]) < 1e-6, `${msg}: quat[${i}] ${actual.quat[i]} ≠ ${expected.quat[i]}`);
  }
}

function assertWorld(root, node, expected, msg) {
  assertFrame(worldOf(root, node), expected, msg);
}

// ─────────────────────────── извлечение из вложенности ───────────────────────────

test('unparentNode: узел поднимается к корню, мировое положение и ориентация сохраняются', () => {
  const { root, p1 } = sample();
  const before = worldOf(root, p1);
  const op = unparentNode(p1, root);
  assert.ok(op, 'операция должна быть создана');
  op.apply();
  assert.equal(root.children.includes(p1), true, 'узел должен оказаться в корне');
  assert.equal(findParentOf(root, p1), root);
  assertWorld(root, p1, before, 'после извлечения');
  // локальная рамка пересчитана в систему корня
  assert.ok(Math.abs(p1.pos.x - before.pos[0]) < 1e-6);
  assert.ok(Math.abs(p1.quat.z - QZ90.z) < 1e-6);
});

test('unparentNode: revert возвращает узел в прежнего родителя с прежней локальной рамкой', () => {
  const { root, block, p1 } = sample();
  const localBefore = { ...p1.pos };
  const op = unparentNode(p1, root);
  op.apply();
  op.revert();
  assert.equal(findParentOf(root, p1), block, 'узел вернулся в блок');
  assert.equal(block.children.indexOf(p1), 0);
  assert.deepEqual(p1.pos, localBefore);
  assert.equal(p1.quat.w, 1);
});

test('unparentNode: apply/revert повторяемы (redo)', () => {
  const { root, p1 } = sample();
  const op = unparentNode(p1, root);
  const before = worldOf(root, p1);
  op.apply();
  op.revert();
  op.apply();
  assertWorld(root, p1, before, 'после повторного apply');
  op.revert();
  op.apply();
  assertWorld(root, p1, before, 'после второго цикла');
});

test('unparentNode: узел верхнего уровня переносить нельзя', () => {
  const { root, p3 } = sample();
  assert.equal(unparentNode(p3, root), null);
  assert.equal(unparentNode(root, root), null);
});

// ─────────────────────────── вложение ───────────────────────────

test('reparentNode: перенос в другой узел сохраняет мировое положение и ориентацию', () => {
  const { root, block, p3 } = sample();
  const before = worldOf(root, p3);
  const op = reparentNode(p3, block, { root });
  assert.ok(op);
  op.apply();
  assert.equal(findParentOf(root, p3), block);
  assertWorld(root, p3, before, 'после вложения');
  op.revert();
  assert.equal(findParentOf(root, p3), root);
  assertWorld(root, p3, before, 'после отката');
});

test('reparentNode: третий аргумент может быть самим корнем модели', () => {
  const { root, block, p1 } = sample();
  const before = worldOf(root, p1);
  const op = reparentNode(p1, root, root);
  assert.ok(op);
  op.apply();
  assert.equal(findParentOf(root, p1), root);
  assertWorld(root, p1, before, 'после переноса в корень');
});

test('reparentNode: цикл (в своего потомка) запрещён', () => {
  const { root, block, p1 } = sample();
  assert.equal(isDescendant(block, p1), true);
  assert.equal(reparentNode(block, p1, { root }), null);
  assert.equal(reparentNode(block, block, { root }), null);
});

// ─────────────────────────── создание блока ───────────────────────────

test('createBlock: выделенные узлы переносятся внутрь блока и уходят от прежних родителей', () => {
  const { root, block, p1, p3 } = sample();
  const w1 = worldOf(root, p1);
  const w3 = worldOf(root, p3);
  const op = createBlock(root, { name: 'Новый блок', nodes: [p1, p3] });
  assert.ok(op);
  assert.equal(op.node.type, 'block');
  assert.equal(op.node.name, 'Новый блок');
  op.apply();
  assert.equal(root.children.includes(op.node), true, 'блок в корне');
  assert.equal(op.node.children.length, 2);
  assert.equal(op.node.children.includes(p1), true);
  assert.equal(op.node.children.includes(p3), true);
  assert.equal(block.children.includes(p1), false, 'узел ушёл из прежнего блока');
  assert.equal(root.children.includes(p3), false, 'узел ушёл из корня');
  assertWorld(root, p1, w1, 'панель 1 сохранила мировое положение');
  assertWorld(root, p3, w3, 'панель 3 сохранила мировое положение');
});

test('createBlock: revert возвращает узлы на место и убирает блок', () => {
  const { root, block, p1, p3 } = sample();
  const w1 = worldOf(root, p1);
  const op = createBlock(root, { name: 'B', nodes: [p1, p3] });
  op.apply();
  op.revert();
  assert.equal(root.children.includes(op.node), false, 'блок убран');
  assert.equal(findParentOf(root, p1), block);
  assert.equal(findParentOf(root, p3), root);
  assertWorld(root, p1, w1, 'панель 1 на прежнем месте');
  assert.deepEqual(p1.pos, { x: 10, y: 0, z: 0 });
});

test('createBlock: пустой блок создаётся без содержимого', () => {
  const { root } = sample();
  const op = createBlock(root, { name: 'Пустой' });
  op.apply();
  assert.equal(op.node.children.length, 0);
  assert.equal(root.children.includes(op.node), true);
  op.revert();
  assert.equal(root.children.includes(op.node), false);
});

test('createBlock: uid нового блока уникален в модели', () => {
  const { root } = sample();
  const op = createBlock(root, { name: 'B' });
  const used = collectUids(root);
  assert.equal(used.has(String(op.node.uid)), false, 'uid не должен совпадать с существующими');
  op.apply();
  assert.equal(collectUids(root).has(String(op.node.uid)), true);
  // второй блок получает другой uid
  const op2 = createBlock(root, { name: 'B2' });
  op2.apply();
  assert.notEqual(op.node.uid, op2.node.uid);
});

test('nextUid: не выдаёт занятый uid', () => {
  const root = mk(1, 'model', 'M', null, null, [mk(5, 'panel', 'a'), mk('abc', 'panel', 'b')]);
  const u = nextUid(root);
  assert.equal(collectUids(root).has(String(u)), false);
  assert.ok(u > 5);
});

// ─────────────────────────── разрушение блока ───────────────────────────

test('explodeBlock: дети поднимаются на уровень родителя, блок удаляется', () => {
  const { root, block, p1, p2 } = sample();
  const w1 = worldOf(root, p1);
  const w2 = worldOf(root, p2);
  const op = explodeBlock(root, block);
  assert.ok(op);
  op.apply();
  assert.equal(root.children.includes(block), false, 'блок удалён');
  assert.equal(root.children.includes(p1), true, 'ребёнок поднят в корень');
  assert.equal(root.children.includes(p2), true);
  assertWorld(root, p1, w1, 'ребёнок 1 сохранил мировое положение');
  assertWorld(root, p2, w2, 'ребёнок 2 сохранил мировое положение');
});

test('explodeBlock: revert возвращает блок с детьми', () => {
  const { root, block, p1 } = sample();
  const w1 = worldOf(root, p1);
  const op = explodeBlock(root, block);
  op.apply();
  op.revert();
  assert.equal(findParentOf(root, block), root);
  assert.equal(block.children.includes(p1), true);
  assertWorld(root, p1, w1, 'после отката');
  assert.deepEqual(p1.pos, { x: 10, y: 0, z: 0 });
});

test('explodeBlock: пустой блок просто удаляется', () => {
  const { root, block } = sample();
  block.children = [];
  const op = explodeBlock(root, block);
  op.apply();
  assert.equal(root.children.includes(block), false);
  op.revert();
  assert.equal(root.children.includes(block), true);
});

test('explodeBlock: блок не в дереве — операции нет', () => {
  const { root } = sample();
  assert.equal(explodeBlock(root, mk(999, 'block', 'чужак')), null);
});

// ─────────────────────────── сортировка ───────────────────────────

test('sortChildren: по имени — порядок изменился, revert вернул исходный', () => {
  const root = mk(1, 'model', 'M', null, null, [
    mk(2, 'panel', 'Яблоко'), mk(3, 'panel', 'Апельсин'), mk(4, 'panel', 'Банан')
  ]);
  const before = root.children.map(c => c.uid);
  const op = sortChildren(root, 'name');
  op.apply();
  const after = root.children.map(c => c.uid);
  assert.deepEqual(after, [3, 4, 2]);
  op.revert();
  assert.deepEqual(root.children.map(c => c.uid), before);
});

test('sortChildren: стабильна — равные ключи сохраняют исходный порядок', () => {
  const root = mk(1, 'model', 'M', null, null, [
    mk(2, 'panel', 'одинаковое'), mk(3, 'panel', 'одинаковое'), mk(4, 'panel', 'одинаковое')
  ]);
  const op = sortChildren(root, 'name');
  op.apply();
  assert.deepEqual(root.children.map(c => c.uid), [2, 3, 4]);
});

test('sortChildren: по позиции X (мировые координаты) и по артикулу', () => {
  const a = mk(2, 'panel', 'A', { x: 30, y: 0, z: 0 });
  a.artPos = '2-10';
  const b = mk(3, 'panel', 'B', { x: 10, y: 0, z: 0 });
  b.artPos = '2-2';
  const root = mk(1, 'model', 'M', null, null, [a, b]);
  const op = sortChildren(root, 'posX', { root });
  op.apply();
  assert.deepEqual(root.children.map(c => c.uid), [3, 2]);
  const op2 = sortChildren(root, 'artPos');
  op2.apply();
  assert.deepEqual(root.children.map(c => c.uid), [3, 2]);
  const op3 = sortChildren(root, 'artPos', { desc: true });
  op3.apply();
  assert.deepEqual(root.children.map(c => c.uid), [2, 3]);
});

test('sortChildren: по типу и по размеру', () => {
  const p = mk(2, 'panel', 'A', { x: 0, y: 0, z: 0 });
  p.gsize = { x: 100, y: 50, z: 16 };
  const f = mk(3, 'fastener', 'B', { x: 0, y: 0, z: 0 });
  const root = mk(1, 'model', 'M', null, null, [p, f]);
  sortChildren(root, 'type').apply();
  assert.deepEqual(root.children.map(c => c.uid), [3, 2]);
  sortChildren(root, 'size').apply();
  assert.deepEqual(root.children.map(c => c.uid), [3, 2]);
});

test('sortChildren: повторный apply (redo) даёт тот же порядок', () => {
  const root = mk(1, 'model', 'M', null, null, [mk(2, 'panel', 'Б'), mk(3, 'panel', 'А')]);
  const op = sortChildren(root, 'name');
  op.apply();
  const first = root.children.map(c => c.uid);
  op.revert();
  op.apply();
  assert.deepEqual(root.children.map(c => c.uid), first);
});

// ─────────────────────────── вспомогательное ───────────────────────────

test('pathTo: цепочка от корня до узла', () => {
  const { root, block, p1 } = sample();
  const chain = pathTo(root, p1);
  assert.deepEqual(chain.map(n => n.uid), [1, 10, 11]);
  assert.equal(pathTo(root, block).length, 2);
});

test('SORT_MODES: список режимов для меню', () => {
  const ids = SORT_MODES.map(m => m.id);
  assert.deepEqual(ids, ['name', 'artPos', 'posX', 'posY', 'posZ', 'type', 'size']);
  assert.ok(SORT_MODES.every(m => m.title && m.title.length));
});

// ─────────────────────────── панель дерева ───────────────────────────

test('tree.js импортируется без ошибок и не содержит console.log', async () => {
  const mod = await import('../src/tree.js');
  assert.equal(typeof mod.renderTree, 'function');
  assert.equal(typeof mod.getSelected, 'function');
  const src = fs.readFileSync(path.join(PROJECT, 'src', 'tree.js'), 'utf8');
  assert.ok(!/console\.log/.test(src), 'в src/tree.js не должно быть console.log');
});

test('treeops.js не содержит console.log', () => {
  const src = fs.readFileSync(path.join(PROJECT, 'src', 'treeops.js'), 'utf8');
  assert.ok(!/console\.log/.test(src), 'в src/treeops.js не должно быть console.log');
  assert.ok(!/from 'node:/.test(src), 'модуль без node:-API');
});

// ─────────────────────────── панель дерева (DOM) ───────────────────────────

// linkedom — минимальный DOM для проверки кнопок и вызовов api.onTreeOp
async function setupDom() {
  const { parseHTML } = await import('linkedom');
  const { window } = parseHTML('<!doctype html><html><body><div id="tree"></div><span id="stHint"></span></body></html>');
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  return window.document.getElementById('tree');
}

function stubApi(root) {
  const calls = [];
  return {
    calls,
    container: null,
    findNode: uid => {
      let found = null;
      const walk = n => {
        if (found) return;
        if (String(n.uid) === String(uid)) { found = n; return; }
        for (const c of n.children || []) walk(c);
      };
      walk(root);
      return found;
    },
    onSelectMulti: () => {},
    onTreeOp: (name, payload) => calls.push({ name, payload })
  };
}

test('панель дерева: в полосе .ttools есть кнопки блоков, сортировки и вложенности', async () => {
  const container = await setupDom();
  const tree = await import('../src/tree.js');
  const { root } = sample();
  const api = stubApi(root);
  api.container = container;
  tree.renderTree(root, container, api);
  tree.treeHighlight(container, null);   // сброс выделения: состояние панели общее
  const tools = container.querySelector('.ttools');
  assert.ok(tools, 'полоса инструментов на месте');
  for (const id of ['tnewblock', 'texplode', 'tsort', 'tnest']) {
    assert.ok(tools.querySelector('#' + id), `кнопка #${id} должна быть в .ttools`);
  }
  // прежние кнопки не сломаны
  for (const id of ['tsearch', 'texpand', 'tcollapse', 'tseldeep', 'tcols']) {
    assert.ok(tools.querySelector('#' + id), `кнопка #${id} должна остаться`);
  }
  // дерево построилось: блок + 2 панели внутри + панель в корне
  assert.equal(container.querySelectorAll('li.tnode').length, 4);
});

test('панель дерева: кнопка «Создать блок» вызывает onTreeOp(create-block)', async () => {
  const container = await setupDom();
  const tree = await import('../src/tree.js');
  const { root, p1 } = sample();
  const api = stubApi(root);
  api.container = container;
  tree.renderTree(root, container, api);
  tree.treeHighlight(container, null);   // сброс выделения: состояние панели общее
  container.querySelector('#tnewblock').click();
  assert.equal(api.calls.length, 1);
  assert.equal(api.calls[0].name, 'create-block');
  assert.ok(api.calls[0].payload.name, 'имя блока передаётся');
  assert.deepEqual(api.calls[0].payload.nodes, [], 'без выделения — пустой блок');
});

test('панель дерева: «Разрушить блок» требует выделенный блок', async () => {
  const container = await setupDom();
  const tree = await import('../src/tree.js');
  const { root, block } = sample();
  const api = stubApi(root);
  api.container = container;
  tree.renderTree(root, container, api);
  tree.treeHighlight(container, null);   // сброс выделения: состояние панели общее
  container.querySelector('#texplode').click();
  assert.equal(api.calls.length, 0, 'без выделенного блока операция не вызывается');
  // выделяем блок кликом по строке и повторяем
  const li = container.querySelector('li.tnode[data-uid="10"] .trow');
  li.click();
  container.querySelector('#texplode').click();
  assert.equal(api.calls.length, 1);
  assert.equal(api.calls[0].name, 'explode-block');
  assert.equal(api.calls[0].payload.node, block);
});

test('панель дерева: меню сортировки вызывает onTreeOp(sort) с выбранным режимом', async () => {
  const container = await setupDom();
  const tree = await import('../src/tree.js');
  const { root } = sample();
  const api = stubApi(root);
  api.container = container;
  tree.renderTree(root, container, api);
  tree.treeHighlight(container, null);   // сброс выделения: состояние панели общее
  container.querySelector('#tsort').click();
  const items = [...document.querySelectorAll('#tmenu .tmenu-item')];
  assert.equal(items.length, SORT_MODES.length, 'в меню — все режимы сортировки');
  assert.ok(items.some(i => /По имени/.test(i.textContent)));
  assert.ok(items.some(i => /По размеру/.test(i.textContent)));
  items.find(i => /По имени/.test(i.textContent)).click();
  assert.equal(api.calls.length, 1);
  assert.equal(api.calls[0].name, 'sort');
  assert.equal(api.calls[0].payload.mode, 'name');
  assert.equal(api.calls[0].payload.desc, false);
  assert.equal(api.calls[0].payload.parent, null, 'без выделения сортируем корень');
});

test('панель дерева: «Извлечь из вложенности» вызывает onTreeOp(unparent)', async () => {
  const container = await setupDom();
  const tree = await import('../src/tree.js');
  const { root, p1 } = sample();
  const api = stubApi(root);
  api.container = container;
  tree.renderTree(root, container, api);
  tree.treeHighlight(container, null);   // сброс выделения: состояние панели общее
  container.querySelector('li.tnode[data-uid="11"] .trow').click();  // выделяем панель
  container.querySelector('#tnest').click();
  const items = [...document.querySelectorAll('#tmenu .tmenu-item')];
  assert.equal(items.length, 2, 'в меню — извлечение и вложение');
  items.find(i => /Извлечь/.test(i.textContent)).click();
  assert.equal(api.calls.length, 1);
  assert.equal(api.calls[0].name, 'unparent');
  assert.deepEqual(api.calls[0].payload.nodes, [p1]);
});

test('панель дерева: «Вложить в…» — клик по строке выбирает приёмника', async () => {
  const container = await setupDom();
  const tree = await import('../src/tree.js');
  const { root, p1, block } = sample();
  const api = stubApi(root);
  api.container = container;
  tree.renderTree(root, container, api);
  tree.treeHighlight(container, null);   // сброс выделения: состояние панели общее
  container.querySelector('li.tnode[data-uid="11"] .trow').click();  // выделяем панель
  container.querySelector('#tnest').click();
  const items = [...document.querySelectorAll('#tmenu .tmenu-item')];
  items.find(i => /Вложить/.test(i.textContent)).click();
  assert.equal(api.calls.length, 0, 'до выбора приёмника операция не вызывается');
  container.querySelector('li.tnode[data-uid="13"] .trow').click();  // приёмник — панель 3
  assert.equal(api.calls.length, 1);
  assert.equal(api.calls[0].name, 'reparent');
  assert.deepEqual(api.calls[0].payload.nodes, [p1]);
  assert.equal(api.calls[0].payload.parent.uid, 13);
  assert.notEqual(api.calls[0].payload.parent, block);
});

test('панель дерева: без api.onTreeOp кнопка не падает и пишет «операция недоступна»', async () => {
  const container = await setupDom();
  const tree = await import('../src/tree.js');
  const { root } = sample();
  const api = stubApi(root);
  api.container = container;
  delete api.onTreeOp;
  tree.renderTree(root, container, api);
  tree.treeHighlight(container, null);   // сброс выделения: состояние панели общее
  container.querySelector('#tnewblock').click();
  container.querySelector('#tsort').click();
  container.querySelector('#tnest').click();
  const hint = document.getElementById('stHint');
  assert.equal(hint.textContent, 'операция недоступна');
});

