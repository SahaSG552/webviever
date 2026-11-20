// tools/scripts.settings.test.mjs — настройки панелей скриптов и дерево файлов.
//
// Редизайн панели «Скрипты» (11.11): дерево выбранной папки скриптов,
// параметры доступа к файловой системе, панель быстрого запуска. Всё это
// состояние ПЕРЕЖИВАЕТ перезагрузку страницы ⇒ хранится в localStorage.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createScriptSettings, normalize } from '../src/scripts/script-settings.js';
import { buildTree, flattenTree, findNode, parentPaths } from '../src/scripts/script-tree.js';

/** Хранилище в памяти (в браузере — localStorage). */
function memStorage(initial) {
  const data = new Map(Object.entries(initial || {}));
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
    dump: () => Object.fromEntries(data),
  };
}

test('настройки: состояние переживает перезагрузку (пишем — читаем заново)', () => {
  const storage = memStorage();
  const s1 = createScriptSettings({ storage });
  s1.setScriptDir('E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden');
  s1.addFavorite('E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden/Фасады_мастер.js', 'Фасады', '📐');
  s1.addAccess('E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden/Фасады_мастер.js', 'E:/Работа/YandexDisk/bazis_import', false);

  // «перезагрузка страницы» — новый экземпляр поверх того же хранилища
  const s2 = createScriptSettings({ storage });
  assert.equal(s2.get().scriptDir, 'E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden');
  assert.equal(s2.get().favorites.length, 1);
  assert.equal(s2.get().favorites[0].name, 'Фасады');
  assert.equal(s2.get().favorites[0].icon, '📐');
  assert.deepEqual(
    s2.paramsOf('E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden/Фасады_мастер.js'),
    [{ prefix: 'E:/Работа/YandexDisk/bazis_import', writable: false }],
  );
});

test('настройки: битое значение в хранилище не ломает панель', () => {
  const storage = memStorage({ 'bv.scripts.settings': '{ это не json' });
  const s = createScriptSettings({ storage });
  assert.equal(s.get().scriptDir, '');
  assert.deepEqual(s.get().favorites, []);
});

test('настройки: избранное без дублей, сортировка сдвигом, иконка', () => {
  const storage = memStorage();
  const s = createScriptSettings({ storage });
  s.addFavorite('a.js', 'A');
  s.addFavorite('b.js', 'B');
  s.addFavorite('c.js', 'C');
  s.addFavorite('a.js', 'A2');
  assert.deepEqual(s.get().favorites.map((f) => f.name), ['A', 'B', 'C']);

  s.moveFavorite('c.js', -1);
  assert.deepEqual(s.get().favorites.map((f) => f.name), ['A', 'C', 'B']);
  s.moveFavorite('c.js', 1);
  assert.deepEqual(s.get().favorites.map((f) => f.name), ['A', 'B', 'C']);

  s.setFavoriteIcon('b.js', '⭐');
  assert.equal(s.get().favorites.find((f) => f.path === 'b.js').icon, '⭐');

  s.removeFavorite('b.js');
  assert.deepEqual(s.get().favorites.map((f) => f.name), ['A', 'C']);
});

test('настройки: параметры доступа — без дублей, удаление работает', () => {
  const s = createScriptSettings({ storage: memStorage() });
  s.addAccess('s.js', 'E:/data', false);
  s.addAccess('s.js', 'e:/DATA', true);       // тот же путь в другом регистре
  assert.equal(s.paramsOf('s.js').length, 1);
  assert.equal(s.paramsOf('s.js')[0].writable, true, 'режим записи обновился');
  s.removeAccess('s.js', 'E:/data');
  assert.deepEqual(s.paramsOf('s.js'), []);
});

test('настройки: rememberMount обновляет режим уже сохранённой папки', () => {
  const s = createScriptSettings({ storage: memStorage() });
  s.rememberMount('E:/data', false, 'data');
  s.rememberMount('e:/DATA', true, 'data');
  assert.deepEqual(s.get().mounts, [{ prefix: 'E:/data', writable: true, kind: 'data' }]);
});

test('настройки: normalize отбрасывает мусорные поля', () => {
  const n = normalize({
    scriptDir: 42,
    favorites: [{ path: 'ok.js' }, { name: 'без пути' }, null],
    scriptParams: { 's.js': { access: [{ prefix: 'E:/x' }, { noPrefix: 1 }] } },
    mounts: 'не массив',
  });
  assert.equal(n.scriptDir, '');
  assert.equal(n.favorites.length, 1);
  assert.equal(n.favorites[0].icon, '');
  assert.equal(n.scriptParams['s.js'].access.length, 1);
  assert.deepEqual(n.mounts, []);
});

test('дерево: папки перед файлами, вложенность по глубине', () => {
  const nodes = buildTree([
    { rel: 'Фасады_мастер.js' },
    { rel: 'lib/helper.js' },
    { rel: 'lib/deep/inner.js' },
    { rel: 'readme.txt' },
  ]);
  const rows = flattenTree(nodes).map((r) => `${r.depth}:${r.kind}:${r.name}`);
  assert.deepEqual(rows, [
    '0:dir:lib',
    '1:dir:deep',
    '2:file:inner.js',
    '1:file:helper.js',
    '0:file:Фасады_мастер.js',
  ]);
});

test('дерево: только скрипты, папки без скриптов уходят', () => {
  const nodes = buildTree([
    { rel: 'Фасады_мастер.js' },
    { rel: 'картинки/фото.jpg' },
    { rel: 'данные/таблица.xlsx' },
    { rel: 'lib/helper.js' },
  ]);
  const rows = flattenTree(nodes).map((r) => `${r.depth}:${r.kind}:${r.name}`);
  assert.deepEqual(rows, [
    '0:dir:lib',
    '1:file:helper.js',
    '0:file:Фасады_мастер.js',
  ], 'не-скрипты и папки без скриптов не показываем');
});

test('дерево: папка сворачивается, поиск узла и родители', () => {
  const nodes = buildTree([{ rel: 'lib/deep/inner.js' }, { rel: 'top.js' }]);
  assert.deepEqual(flattenTree(nodes, new Set(['lib'])).map((r) => r.path), ['lib', 'top.js']);
  assert.equal(findNode(nodes, 'lib/deep/inner.js').name, 'inner.js');
  assert.equal(findNode(nodes, 'нет/такого'), null);
  assert.deepEqual(parentPaths('lib/deep/inner.js'), ['lib', 'lib/deep']);
});
test('дерево: 14k файлов в одной папке — без дублей и O(n²)', () => {
  const files = Array.from({ length: 14238 }, (_, i) => ({ rel: `flat/script_${i}.js` }));
  const nodes = buildTree(files);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].children.length, 14238);
  assert.equal(flattenTree(nodes).filter((r) => r.kind === 'file').length, 14238);
});
