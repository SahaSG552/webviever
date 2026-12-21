// tools/b3d.ccw-artpos.test.mjs — round-trip поля ArtPos и инверсии ccw
// для extrusion (Obj 2004) с ArtPos="3"/"4" + line-only контуром.
//
// Правило (REA 21.12, исправлено): инверсия ccw детерминирована полем ArtPos,
// НЕ «Scheme» («Scheme» в первом отчёте REA — артефакт сдвига имён +10 при
// разборе BZ85-потока через parseRecords). ArtPos="3"/"4" И контур line-only
// → ccw = инверсия знака площади; line+arc и окружности инверсию не получают.
// Ридер ставит флаг contour.ccwInverted; API IsCounterClockWise (contour.js)
// отражает ту же инверсию — выгрузка скриптом совпадает с эталоном Базиса
// (LPPF012OBR: ccw-расхождения 12 → 0).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { writeNativeB3d, nativeToViewerModel } from '../src/b3d/native-doc.js';
import { createContourFactory } from '../src/scripts/api/contour.js';

const contours = createContourFactory();

const rect = () => ({ ccw: true, elems: [
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } },
  { t: 'line', p1: { x: 600, y: 0 }, p2: { x: 600, y: 720 } },
  { t: 'line', p1: { x: 600, y: 720 }, p2: { x: 0, y: 720 } },
  { t: 'line', p1: { x: 0, y: 720 }, p2: { x: 0, y: 0 } },
] });

// прямоугольник + дуга (line+arc — инверсии быть не должно)
const rectArc = () => ({ ccw: true, elems: [
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } },
  { t: 'arc', c: { x: 600, y: 360 }, p1: { x: 600, y: 0 }, p2: { x: 600, y: 720 }, dir: true, r: 360 },
  { t: 'line', p1: { x: 600, y: 720 }, p2: { x: 0, y: 720 } },
  { t: 'line', p1: { x: 0, y: 720 }, p2: { x: 0, y: 0 } },
] });

const circle = () => ({ ccw: true, elems: [
  { t: 'circle', c: { x: 300, y: 360 }, r: 100, tag: 0x14 },
] });

function extrusion(uid, artPos, contour) {
  return {
    type: 'extrusion', name: 'профиль uid' + uid, uid, artPos,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    body: { contour, thick: 1836, mat: 'INTEGRO Профиль рамочный', matArt: 'IN09117A', matWidth: 19 },
    children: [],
  };
}

function modelOf(...kids) {
  return { root: { type: 'root', name: 'ТЕСТ-ccw', pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: kids }, article: 'ТЕСТ-ccw' };
}

const readBack = (model) => {
  const { bytes } = writeNativeB3d(model, { name: 'ТЕСТ-ccw' });
  const { model: back } = nativeToViewerModel(bytes);
  return back;
};
const extrOf = (back, name) => {
  let found = null;
  const walk = (n) => { if (n && n.type === 'extrusion' && n.name === name) found = n; for (const c of (n && n.children) || []) walk(c); };
  walk(back.root);
  return found;
};

test('ccw: ArtPos=3 + line-only → инверсия ccw, ArtPos переживает round-trip', () => {
  const back = readBack(modelOf(extrusion(9001, '3', rect())));
  const e = extrOf(back, 'профиль uid9001');
  assert.ok(e, 'extrusion узел должен прочитаться');
  assert.equal(e.artPos, '3', 'ArtPos должен пережить round-trip');
  assert.equal(e.body.contour.ccwInverted, true, 'флаг инверсии должен стоять');
  assert.equal(e.body.contour.ccw, false, 'ccw инвертирован (был true)');
  // API должен отразить ту же инверсию: прямоугольник выше — ccw=true по площади,
  // с инверсией IsCounterClockWise должен отдать false
  assert.equal(contours.wrap(e.body.contour).IsCounterClockWise(), false);
});

test('ccw: ArtPos=4 + line-only → инверсия; второй round-trip не удваивает', () => {
  const back1 = readBack(modelOf(extrusion(9002, '4', rect())));
  const e1 = extrOf(back1, 'профиль uid9002');
  assert.equal(e1.body.contour.ccwInverted, true);
  assert.equal(contours.wrap(e1.body.contour).IsCounterClockWise(), false);
  // read → write → read: инверсия применяется к свежему разбору, не удваивается
  const back2 = readBack(back1);
  const e2 = extrOf(back2, 'профиль uid9002');
  assert.equal(e2.artPos, '4', 'ArtPos должен пережить второй round-trip');
  assert.equal(e2.body.contour.ccwInverted, true);
  assert.equal(contours.wrap(e2.body.contour).IsCounterClockWise(), false, 'инверсия не должна удвоиться');
});

test('ccw: ArtPos=8 + line-only → без инверсии (контроль)', () => {
  const back = readBack(modelOf(extrusion(9003, '8', rect())));
  const e = extrOf(back, 'профиль uid9003');
  assert.equal(e.artPos, '8');
  assert.equal(e.body.contour.ccwInverted, undefined, 'флага инверсии быть не должно');
  assert.equal(contours.wrap(e.body.contour).IsCounterClockWise(), true);
});

test('ccw: ArtPos=3 + line+arc → без инверсии (LMRF191D1/NOR475 широкие профили)', () => {
  const back = readBack(modelOf(extrusion(9004, '3', rectArc())));
  const e = extrOf(back, 'профиль uid9004');
  assert.equal(e.artPos, '3');
  assert.equal(e.body.contour.ccwInverted, undefined, 'line+arc контур инверсию не получает');
});

test('ccw: ArtPos=3 + окружность → без инверсии (теги блоба)', () => {
  const back = readBack(modelOf(extrusion(9005, '3', circle())));
  const e = extrOf(back, 'профиль uid9005');
  assert.equal(e.body.contour.ccwInverted, undefined, 'окружность решена тегом блоба');
  assert.equal(contours.wrap(e.body.contour).IsCounterClockWise(), true, 'tag 0x14 → ccw=1');
});

test('ccw: запись без ArtPos + line-only → без инверсии (контроль)', () => {
  const node = extrusion(9006, undefined, rect());
  delete node.artPos;
  const back = readBack(modelOf(node));
  const e = extrOf(back, 'профиль uid9006');
  assert.equal(e.artPos, undefined);
  assert.equal(e.body.contour.ccwInverted, undefined);
  assert.equal(contours.wrap(e.body.contour).IsCounterClockWise(), true);
});
