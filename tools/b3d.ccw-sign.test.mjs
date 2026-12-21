// tools/b3d.ccw-sign.test.mjs — знак ccw line-контуров в primsToContour
// (src/b3d/native-doc.js): цепочка по КООРДИНАТАМ (допуск), не по identity.
//
// Баг (исправлен): сумма площади шла по порядку blob'а со сравнением
// `next.p1 !== a` — для разных объектов это всегда true ⇒ цепочка рвалась
// на первом сегменте, area=0, raw.ccw для line-контуров был всегда true.
// Теперь как adapter.js → ccwOf (и API IsCounterClockWise через closedChains):
// chainElems собирает цепь по концам с допуском (с разворотом сегментов),
// contourArea считает дуги точно; берётся цепь с максимумом |площади| —
// внешний контур.
//
// Правила сохранены: теги окружностей (0x14→1, 0x11→0) и инверсия ArtPos
// «3»/«4» только для line-only контуров extrusion (Obj 2004) — line+arc
// инверсию не получают.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { writeNativeB3d, nativeToViewerModel } from '../src/b3d/native-doc.js';
import { createContourFactory } from '../src/scripts/api/contour.js';

const contours = createContourFactory();

// CCW прямоугольник (знак площади > 0), элементы в порядке обхода
const rectCcw = () => [
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } },
  { t: 'line', p1: { x: 600, y: 0 }, p2: { x: 600, y: 720 } },
  { t: 'line', p1: { x: 600, y: 720 }, p2: { x: 0, y: 720 } },
  { t: 'line', p1: { x: 0, y: 720 }, p2: { x: 0, y: 0 } },
];
// тот же прямоугольник по часовой (знак площади < 0)
const rectCw = () => rectCcw().map((e) => ({ t: 'line', p1: e.p2, p2: e.p1 })).reverse();
// элементы CCW-контура в перемешанном порядке blob'а (цепочка по координатам)
const rectCcwShuffled = () => {
  const e = rectCcw();
  return [e[2], e[0], e[3], e[1]];
};
// CCW прямоугольник, одна сторона — дуга (выпуклость вправо): площадь > 0
const rectArcCcw = () => [
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } },
  { t: 'arc', c: { x: 600, y: 360 }, p1: { x: 600, y: 0 }, p2: { x: 600, y: 720 }, dir: true, r: 360 },
  { t: 'line', p1: { x: 600, y: 720 }, p2: { x: 0, y: 720 } },
  { t: 'line', p1: { x: 0, y: 720 }, p2: { x: 0, y: 0 } },
];

function extrusion(uid, artPos, elems) {
  return {
    type: 'extrusion', name: 'профиль uid' + uid, uid, artPos,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    body: { contour: { ccw: true, elems }, thick: 1836, mat: 'INTEGRO Профиль рамочный', matArt: 'IN09117A' },
    children: [],
  };
}

function modelOf(...kids) {
  return { root: { type: 'root', name: 'ТЕСТ-ccw-sign', pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: kids }, article: 'ТЕСТ-ccw-sign' };
}

const readBack = (model) => {
  const { bytes } = writeNativeB3d(model, { name: 'ТЕСТ-ccw-sign' });
  const { model: back } = nativeToViewerModel(bytes);
  return back;
};
const extrOf = (back, name) => {
  let found = null;
  const walk = (n) => { if (n && n.type === 'extrusion' && n.name === name) found = n; for (const c of (n && n.children) || []) walk(c); };
  walk(back.root);
  return found;
};

test('ccw знак: CCW line-контур → ccw=true', () => {
  const back = readBack(modelOf(extrusion(9101, '8', rectCcw())));
  const e = extrOf(back, 'профиль uid9101');
  assert.ok(e, 'extrusion узел должен прочитаться');
  assert.equal(e.body.contour.ccw, true, 'CCW по площади → ccw=true');
  assert.equal(e.body.contour.ccwInverted, undefined);
});

test('ccw знак: CW line-контур → ccw=false (до фикса был всегда true)', () => {
  const back = readBack(modelOf(extrusion(9102, '8', rectCw())));
  const e = extrOf(back, 'профиль uid9102');
  assert.ok(e, 'extrusion узел должен прочитаться');
  assert.equal(e.body.contour.ccw, false, 'CW по площади → ccw=false');
  assert.equal(contours.wrap(e.body.contour).IsCounterClockWise(), false, 'API соглашается');
});

test('ccw знак: элементы не по обходу → цепочка по координатам', () => {
  const back = readBack(modelOf(extrusion(9103, '8', rectCcwShuffled())));
  const e = extrOf(back, 'профиль uid9103');
  assert.ok(e, 'extrusion узел должен прочитаться');
  assert.equal(e.body.contour.ccw, true, 'CCW в перемешанном порядке → ccw=true');
});

test('ccw знак: line+arc контур → площадь с дугой точно', () => {
  const back = readBack(modelOf(extrusion(9104, '8', rectArcCcw())));
  const e = extrOf(back, 'профиль uid9104');
  assert.ok(e, 'extrusion узел должен прочитаться');
  assert.equal(e.body.contour.ccw, true, 'CCW line+arc → ccw=true');
});

test('ccw ArtPos: CW line-only + ArtPos=3 → инверсия один раз, без удвоения', () => {
  // геометрия CW (ccw=false); ArtPos=3 + line-only инвертирует → ccw=true
  const back1 = readBack(modelOf(extrusion(9105, '3', rectCw())));
  const e1 = extrOf(back1, 'профиль uid9105');
  assert.equal(e1.body.contour.ccw, true, 'инверсия геометрического false → true');
  assert.equal(e1.body.contour.ccwInverted, true);
  assert.equal(contours.wrap(e1.body.contour).IsCounterClockWise(), true, 'API отражает ту же инверсию');
  // read → write → read: инверсия пересчитывается с геометрии, не накапливается
  const back2 = readBack(back1);
  const e2 = extrOf(back2, 'профиль uid9105');
  assert.equal(e2.body.contour.ccw, true, 'второй round-trip не удваивает инверсию');
  assert.equal(e2.body.contour.ccwInverted, true);
  assert.equal(contours.wrap(e2.body.contour).IsCounterClockWise(), true);
});

test('ccw ArtPos: CW line-only + ArtPos=8 → без инверсии (контроль)', () => {
  const back = readBack(modelOf(extrusion(9106, '8', rectCw())));
  const e = extrOf(back, 'профиль uid9106');
  assert.equal(e.body.contour.ccw, false, 'геометрический CW без инверсии');
  assert.equal(e.body.contour.ccwInverted, undefined);
  assert.equal(contours.wrap(e.body.contour).IsCounterClockWise(), false);
});

test('ccw ArtPos: CW line+arc + ArtPos=3 → инверсии нет (правило только line-only)', () => {
  const cwArc = rectArcCcw().map((e) => (e.t === 'line'
    ? { t: 'line', p1: e.p2, p2: e.p1 }
    : { ...e, p1: e.p2, p2: e.p1, dir: !e.dir }));
  const back = readBack(modelOf(extrusion(9107, '3', cwArc)));
  const e = extrOf(back, 'профиль uid9107');
  assert.equal(e.body.contour.ccwInverted, undefined, 'line+arc инверсию не получает');
  assert.equal(e.body.contour.ccw, false, 'CW line+arc → ccw=false без инверсии');
});
