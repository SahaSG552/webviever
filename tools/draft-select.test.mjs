/**
 * Тесты чертёжных узлов (пункты 1б и 6): отображение, слои, собственные
 * материалы, подсветка.
 *
 *   node --test tools/draft-select.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  buildNode, setDraftVisible, setDraftBaseVisible, highlight, DRAFT_BASE_TYPES, DRAFT_SEL_COLOR,
} from '../src/build.js';

const draftNode = (over = {}) => ({
  type: 'limits', name: 'Габаритная рамка', uid: 1, pos: { x: 0, y: 0, z: 0 },
  quat: { x: 0, y: 0, z: 0, w: 1 }, visible: 1,
  body: { w: 1000, h: 2000, d: 700 },
  ...over,
});

const draftObjects = group => {
  const out = [];
  group.traverse(o => { if (o.userData && o.userData.draft) out.push(o); });
  return out;
};

test('габаритная рамка (limits) строится и видна по умолчанию', () => {
  const g = new THREE.Group();
  const n = draftNode();
  const o = buildNode(n, g);
  assert.ok(o, 'узел построен');
  const objs = draftObjects(g);
  assert.equal(objs.length, 1);
  assert.equal(objs[0].visible, true, 'базовый слой виден сразу');
  assert.equal(objs[0].userData.draftBase, true);
});

test('узел limits с visible="0" всё равно строится (жалоба: рамка не отображалась)', () => {
  const g = new THREE.Group();
  const n = draftNode({ visible: '0' });
  const o = buildNode(n, g);
  assert.ok(o, 'скрытая по файлy рамка построена');
  assert.equal(n.visible, 1, 'флаг приведён к 1 — дерево и сцена согласованы');
  assert.equal(draftObjects(g)[0].visible, true);
});

test('скрытый объёмный узел по-прежнему НЕ строится', () => {
  const g = new THREE.Group();
  const o = buildNode({ type: 'panel', name: 'Панель', uid: 2, visible: '0', contour: [] }, g);
  assert.ok(!o, 'скрытая панель не строится');
});

test('базовый слой: limits, line3d, auxline — всегда; size3d/contour3d — по переключателю', () => {
  assert.ok(DRAFT_BASE_TYPES.has('limits'));
  assert.ok(DRAFT_BASE_TYPES.has('line3d'));
  assert.ok(DRAFT_BASE_TYPES.has('auxline'));
  assert.ok(!DRAFT_BASE_TYPES.has('size3d'));
  assert.ok(!DRAFT_BASE_TYPES.has('contour3d'));
});

test('setDraftVisible(false) прячет дополнительный слой, но не базовый', () => {
  const g = new THREE.Group();
  buildNode(draftNode({ uid: 1 }), g);                       // limits — база
  const sz = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0x3aa0ff, transparent: true, opacity: 0.9 }),
  );
  sz.userData.draft = true;
  sz.userData.draftBase = false;
  sz.visible = true;
  g.add(sz);
  const objs = draftObjects(g);
  const base = objs.find(o => o.userData.draftBase);
  const extra = objs.find(o => !o.userData.draftBase);
  assert.ok(base && extra, 'есть базовый и дополнительный объекты');

  setDraftVisible(g, false);
  assert.equal(base.visible, true, 'базовый слой остаётся видимым');
  assert.equal(extra.visible, false, 'дополнительный слой скрыт');

  setDraftVisible(g, true);
  assert.equal(base.visible, true);
  assert.equal(extra.visible, true, 'дополнительный слой показан');
});

test('setDraftBaseVisible(false) прячет и базовый слой', () => {
  const g = new THREE.Group();
  buildNode(draftNode({ uid: 1 }), g);
  const base = draftObjects(g)[0];
  const n = setDraftBaseVisible(g, false);
  assert.equal(n, 0);
  assert.equal(base.visible, false);
  setDraftBaseVisible(g, true);
  assert.equal(base.visible, true);
});

test('у каждого чертёжного узла СВОЙ материал (стиль не протекает)', () => {
  const g = new THREE.Group();
  buildNode(draftNode({ uid: 1 }), g);
  buildNode(draftNode({ uid: 2 }), g);
  const objs = draftObjects(g);
  assert.equal(objs.length, 2);
  assert.notEqual(objs[0].material, objs[1].material, 'материалы разные');
  assert.equal(objs[0].material.color.getHex(), objs[1].material.color.getHex(), 'а цвет одинаковый');
});

test('подсветка чертёжного узла меняет только его цвет', () => {
  const g = new THREE.Group();
  buildNode(draftNode({ uid: 1 }), g);
  buildNode(draftNode({ uid: 2 }), g);
  const objs = draftObjects(g);
  const before = objs[1].material.color.getHex();

  global.window = { __viewer: { viewMode: 'shade' }, __picked: [] };
  highlight(objs[0], 'shade');

  assert.equal(objs[0].material.color.getHex(), DRAFT_SEL_COLOR, 'выделенный узел — цвет выделения');
  assert.equal(objs[1].material.color.getHex(), before, 'второй узел не изменился');

  highlight(null, 'shade');
  assert.equal(objs[0].material.color.getHex(), before, 'снятие выделения вернуло цвет');
  delete global.window;
});
