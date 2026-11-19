// tools/features.test.mjs — модель обработок (features) и подавление.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  featuresOfNode, cutFeatureKind, FEATURE_KINDS,
  isSuppressed, setSuppressed, suppressedSet,
  activeCuts, activeHoles, panelForBuild, holeName,
  featureCategories, holeTypeOf, HOLE_TYPES,
} from '../src/ops/features.js';

function panel() {
  return {
    type: 'panel', uid: 'p1', name: 'Деталь',
    panel: {
      thickness: 16,
      contour: { ccw: true, elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 400, y: 0 } }] },
      cuts: [
        { name: 'Паз 1', ptype: '1', w: 12, d: 8, thick: 16, front: 0, sign: 'паз' },
        { name: 'скос 45гр', ptype: '5', w: 14, d: 14, ang: 45 },
        { name: 'Выборка 3', type: '2', w: 20, d: 10, thick: 3 },
      ],
      holes: [
        { x: 10, y: 20, z: 0, d: 5, depth: 16, mode: 1 },
        { x: 30, y: 40, z: 0, d: 8, depth: 10, mode: 2 },
      ],
    },
  };
}

test('виды обработок по ptype Базиса', () => {
  assert.equal(cutFeatureKind({ ptype: 1 }), 'groove');
  assert.equal(cutFeatureKind({ ptype: '2' }), 'groove');
  assert.equal(cutFeatureKind({ ptype: 3 }), 'slot');
  assert.equal(cutFeatureKind({ ptype: 4 }), 'corner');
  assert.equal(cutFeatureKind({ ptype: 5 }), 'chamfer');
  assert.equal(cutFeatureKind({ ptype: 6 }), 'chamfer');
  assert.equal(cutFeatureKind({ ptype: 7 }), 'fillet');
  assert.equal(cutFeatureKind({ ptype: 8 }), 'mill');
  assert.equal(cutFeatureKind({ ptype: 10 }), 'mill');
  assert.equal(cutFeatureKind({ type: '2' }), 'pocket', 'выборка — type=2 без траектории');
  assert.ok(FEATURE_KINDS.groove.title);
});

test('сбор обработок узла: пазы + отверстия', () => {
  const f = featuresOfNode(panel());
  assert.equal(f.length, 5, '3 паза + 2 отверстия');
  const kinds = f.map(x => x.kind);
  assert.ok(kinds.includes('groove'));
  assert.ok(kinds.includes('chamfer'));
  assert.ok(kinds.includes('pocket'));
  assert.ok(kinds.includes('drill'));
  const h = f.find(x => x.kind === 'drill');
  assert.equal(h.source, 'hole');
  assert.equal(h.params.d, 5);
  assert.equal(h.params.depth, null, 'у сквозного отверстия глубина не задаётся');
  assert.equal(h.params.type, 'through');
  const c = f.find(x => x.name === 'Паз 1');
  assert.equal(c.source, 'cut');
  assert.equal(c.params.w, 12);
  assert.equal(c.id, 'cut:0');
});

test('имя отверстия: по диаметру и глубине, следует за правкой параметров', () => {
  assert.equal(holeName({ d: 5, depth: 16 }), 'Ø5×16');
  // правка глубины тут же меняет имя (35x13 → 35x12)
  assert.equal(holeName({ d: 35, depth: 13 }), 'Ø35×13');
  assert.equal(holeName({ d: 35, depth: 12 }), 'Ø35×12');
  assert.equal(holeName({ d: 3, mode: 1 }), 'Ø3', 'сквозное — только диаметр');
  assert.equal(holeName({ r: 1.5, depth: 10 }), 'Ø3×10', 'радиус → диаметр');
  // имя из модели показывается только без диаметра
  assert.equal(holeName({ name: 'минификс' }, 0), 'минификс');
  assert.equal(holeName({ fast: 48794 }, 0), 'Отверстие 1', 'uid крепежа больше не имя');
});

test('подавление: флаг, список и обратное переключение', () => {
  const n = panel();
  assert.equal(isSuppressed(n, 'cut:0'), false);
  assert.equal(setSuppressed(n, 'cut:0', true), true);
  assert.equal(isSuppressed(n, 'cut:0'), true);
  assert.ok(suppressedSet(n).has('cut:0'));
  assert.equal(setSuppressed(n, 'cut:0', true), false, 'повторное включение — без изменений');
  assert.equal(setSuppressed(n, 'cut:0', false), true);
  assert.equal(isSuppressed(n, 'cut:0'), false);
});

test('подавленные обработки не попадают в геометрию', () => {
  const n = panel();
  setSuppressed(n, 'cut:0', true);
  setSuppressed(n, 'hole:1', true);
  assert.equal(activeCuts(n).length, 2);
  assert.equal(activeHoles(n).length, 1);
  const p = panelForBuild(n);
  assert.equal(p.cuts.length, 2);
  assert.equal(p.holes.length, 1);
  assert.equal(p.thickness, 16, 'остальные поля панели сохраняются');
  assert.equal(p.contour.elems.length, 1);
});

test('подавление не трогает исходные массивы модели', () => {
  const n = panel();
  const before = n.panel.cuts.length;
  setSuppressed(n, 'cut:0', true);
  assert.equal(n.panel.cuts.length, before, 'массив операций на месте — подавление отдельным флагом');
  assert.equal(n.panel.cuts[0].name, 'Паз 1');
});

test('виды отверстий — таксономия 2D-редактора (сквоз/лиц/обр/торц)', () => {
  // сквозное: режим 1
  assert.equal(holeTypeOf({ mode: 1, z: 0 }, 16), 'through');
  // глухое с лицевой стороны: вход на верхней грани (z = толщина), сверло вниз
  assert.equal(holeTypeOf({ mode: 2, z: 16, dz: -1, depth: 10 }, 16), 'front');
  // глухое с обратной стороны: вход на нижней грани (z = 0), сверло вверх
  assert.equal(holeTypeOf({ mode: 2, z: 0, dz: 1, depth: 10 }, 16), 'back');
  // торцевое: ось лежит в плоскости панели (|dz| <= 0.9)
  assert.equal(holeTypeOf({ mode: 2, z: 8, dz: 0, dx: 1, depth: 10 }, 16), 'end');
  assert.ok(HOLE_TYPES.through.title && HOLE_TYPES.end.title);
});

test('категории обработок: виды пазов и виды отверстий — раздельно', () => {
  const n = panel();
  n.panel.cuts.push({ name: 'Угловой', ptype: '4', w: 20, d: 10 });
  n.panel.holes.push({ x: 5, y: 5, z: 16, dz: -1, d: 5, depth: 8, mode: 2 });   // лицевое
  const cats = featureCategories(n);
  const keys = cats.map(c => c.key);
  assert.ok(keys.includes('cut:groove'), 'паз — своя категория');
  assert.ok(keys.includes('cut:chamfer'), 'скос — своя категория');
  assert.ok(keys.includes('cut:pocket'), 'выборка — своя категория');
  assert.ok(keys.includes('cut:corner'), 'угловой паз — своя категория');
  assert.ok(keys.includes('hole:through'), 'сквозные отверстия — своя категория');
  assert.ok(keys.includes('hole:front'), 'лицевые отверстия — своя категория');
  // каждый вид пазов — в своей категории (не смешан с отверстиями)
  const groove = cats.find(c => c.key === 'cut:groove');
  assert.equal(groove.items.length, 1);
  assert.ok(groove.items[0].source === 'cut');
  const through = cats.find(c => c.key === 'hole:through');
  assert.equal(through.items.length, 1);
  assert.ok(through.items[0].source === 'hole');
  // порядок: сначала пазы, потом отверстия
  const firstHole = cats.findIndex(c => c.source === 'hole');
  const lastCut = cats.map(c => c.source).lastIndexOf('cut');
  assert.ok(lastCut < firstHole, 'категории пазов идут раньше категорий отверстий');
  // количество операций в категориях = количество операций всего
  const total = cats.reduce((k, c) => k + c.items.length, 0);
  assert.equal(total, featuresOfNode(n).length);
});
