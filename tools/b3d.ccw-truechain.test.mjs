// tools/b3d.ccw-truechain.test.mjs — унифицированное правило ccw по ИСТИННОЙ
// замкнутой цепи (REA NOR518): цепь собирается со ВСЕМИ сегментами, включая
// микросегменты <0.25 мм (chainElems больше их не отбрасывает, стыковка концов —
// по CHAIN_JOIN_TOL=0.002), ccw — знак площади цепи с максимумом |площади|.
// Инверсия ArtPos="3"/"4" (line-only extrusion) XOR-ится с ИСТИННЫМ знаком,
// а не с наивной суммой по порядку blob'а: ридер (primsToContour) и API
// IsCounterClockWise (contourCcw) дают согласованный результат.
// Правила сохранены: line+arc инверсию не получают, окружности — по тегам
// блоба (0x14→true, 0x11→false), ArtPos 12/13/14 — не дискриминатор.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { writeNativeB3d, nativeToViewerModel } from '../src/b3d/native-doc.js';
import { createContourFactory } from '../src/scripts/api/contour.js';
import { closedChains } from '../src/geom/contour.js';

const contours = createContourFactory();

// Микроконтур NOR518: прямоугольник 16×0.01 мм — 2 линии по 16 мм и 2
// микролинии по 0.01 мм. Порядок blob'а подобран так, что наивная сумма
// площади по порядку blob'а даёт ОТРИЦАТЕЛЬНЫЙ знак (-0.16), а истинная
// замкнутая цепь — положительный (+0.16): старый код (отбрасывание
// микросегментов → ломаная цепь → naive fallback) отдавал ccw=false.
const microRectCcw = () => [
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 16, y: 0 } },         // низ слева направо (16 мм)
  { t: 'line', p1: { x: 16, y: 0.01 }, p2: { x: 16, y: 0 } },     // правый бок вниз в blob'е (0.01 мм)
  { t: 'line', p1: { x: 0, y: 0.01 }, p2: { x: 16, y: 0.01 } },   // верх слева направо в blob'е (16 мм)
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 0, y: 0.01 } },       // левый бок вверх (0.01 мм)
];
// Тот же прямоугольник по часовой: первый элемент blob'а — низ справа налево
// (направление цепи задаётся первым элементом, chainElems разворачивает остальные).
const microRectCw = () => [
  { t: 'line', p1: { x: 16, y: 0 }, p2: { x: 0, y: 0 } },         // низ справа налево (16 мм)
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 0, y: 0.01 } },       // левый бок вверх (0.01 мм)
  { t: 'line', p1: { x: 0, y: 0.01 }, p2: { x: 16, y: 0.01 } },   // верх слева направо (16 мм)
  { t: 'line', p1: { x: 16, y: 0.01 }, p2: { x: 16, y: 0 } },     // правый бок вниз (0.01 мм)
];

// line+arc контур (инверсия ArtPos 3/4 не положена — правило line-only)
const rectArc = () => [
  { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } },
  { t: 'arc', c: { x: 600, y: 360 }, p1: { x: 600, y: 0 }, p2: { x: 600, y: 720 }, dir: true, r: 360 },
  { t: 'line', p1: { x: 600, y: 720 }, p2: { x: 0, y: 720 } },
  { t: 'line', p1: { x: 0, y: 720 }, p2: { x: 0, y: 0 } },
];

const circleTag = (tag) => [{ t: 'circle', c: { x: 300, y: 360 }, r: 100, tag }];

function extrusion(uid, artPos, elems) {
  return {
    type: 'extrusion', name: 'профиль uid' + uid, uid, artPos,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    body: { contour: { ccw: true, elems }, thick: 1836, mat: 'INTEGRO Профиль рамочный', matArt: 'IN09117A' },
    children: [],
  };
}

function modelOf(...kids) {
  return { root: { type: 'root', name: 'ТЕСТ-ccw-truechain', pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: kids }, article: 'ТЕСТ-ccw-truechain' };
}

const readBack = (model) => {
  const { bytes } = writeNativeB3d(model, { name: 'ТЕСТ-ccw-truechain' });
  const { model: back } = nativeToViewerModel(bytes);
  return back;
};
const extrOf = (back, name) => {
  let found = null;
  const walk = (n) => { if (n && n.type === 'extrusion' && n.name === name) found = n; for (const c of (n && n.children) || []) walk(c); };
  walk(back.root);
  return found;
};

test('true chain: микросегменты <0.25 мм попадают в цепь (NOR518)', () => {
  const back = readBack(modelOf(extrusion(9201, '8', microRectCcw())));
  const e = extrOf(back, 'профиль uid9201');
  assert.ok(e, 'extrusion узел должен прочитаться');
  assert.equal(e.body.contour.elems.length, 4, 'все 4 сегмента, включая микролинии');
  const chains = closedChains(e.body.contour.elems);
  assert.equal(chains.length, 1, 'одна замкнутая цепь');
  assert.equal(chains[0].ch.elems.length, 4, 'цепь содержит ВСЕ сегменты, включая микросегменты');
  assert.ok(chains[0].area > 0, 'истинная цепь — положительная площадь (CCW)');
});

test('true chain: ccw по истинной цепи, не по наивной сумме blob\'а (NOR518 uid 12321/12673/12692)', () => {
  const back = readBack(modelOf(extrusion(9202, '8', microRectCcw())));
  const e = extrOf(back, 'профиль uid9202');
  assert.equal(e.body.contour.ccw, true, 'истинная цепь CCW → ccw=true (наивный fallback давал false)');
  assert.equal(contours.wrap(e.body.contour).IsCounterClockWise(), true, 'API соглашается с ридером');
});

test('true chain: CW микроконтур → ccw=false', () => {
  const back = readBack(modelOf(extrusion(9203, '8', microRectCw())));
  const e = extrOf(back, 'профиль uid9203');
  assert.equal(e.body.contour.ccw, false, 'истинная цепь CW → ccw=false');
  assert.equal(contours.wrap(e.body.contour).IsCounterClockWise(), false, 'API соглашается');
});

test('ArtPos=3 + line-only микроконтур → инверсия по ИСТИННОЙ цепи, ридер и API согласованы', () => {
  const back = readBack(modelOf(extrusion(9204, '3', microRectCcw())));
  const e = extrOf(back, 'профиль uid9204');
  assert.equal(e.body.contour.ccwInverted, true, 'флаг инверсии должен стоять');
  assert.equal(e.body.contour.ccw, false, 'истинный true инвертирован → false');
  const api = contours.wrap(e.body.contour).IsCounterClockWise();
  assert.equal(api, false, 'API XOR-ит флаг с ИСТИННЫМ знаком (старый код давал true из наивного fallback)');
  assert.equal(api, e.body.contour.ccw, 'API и сохранённый ccw согласованы');
});

test('ArtPos=3 + line-only CW микроконтур → инверсия один раз, без удвоения', () => {
  const back1 = readBack(modelOf(extrusion(9205, '3', microRectCw())));
  const e1 = extrOf(back1, 'профиль uid9205');
  assert.equal(e1.body.contour.ccw, true, 'истинный false инвертирован → true');
  assert.equal(contours.wrap(e1.body.contour).IsCounterClockWise(), true);
  const back2 = readBack(back1);
  const e2 = extrOf(back2, 'профиль uid9205');
  assert.equal(e2.body.contour.ccwInverted, true);
  assert.equal(e2.body.contour.ccw, true, 'второй round-trip не удваивает инверсию');
  assert.equal(contours.wrap(e2.body.contour).IsCounterClockWise(), true);
});

test('ArtPos=12 + line-only микроконтур → без инверсии (ArtPos 12/13/14 — не дискриминатор, NOR518)', () => {
  const back = readBack(modelOf(extrusion(9206, '12', microRectCcw())));
  const e = extrOf(back, 'профиль uid9206');
  assert.equal(e.body.contour.ccwInverted, undefined, 'ArtPos=12 инверсию не даёт');
  assert.equal(e.body.contour.ccw, true);
  assert.equal(contours.wrap(e.body.contour).IsCounterClockWise(), true);
});

test('ArtPos=3 + line+arc → без инверсии (LMRF191D1/NOR475)', () => {
  const back = readBack(modelOf(extrusion(9207, '3', rectArc())));
  const e = extrOf(back, 'профиль uid9207');
  assert.equal(e.body.contour.ccwInverted, undefined, 'line+arc контур инверсию не получает');
  assert.equal(contours.wrap(e.body.contour).IsCounterClockWise(), true, 'CCW line+arc → true');
});

test('окружности: теги блоба 0x14/0x11, инверсии нет даже с ArtPos=3', () => {
  const back = readBack(modelOf(
    extrusion(9208, '3', circleTag(0x14)),
    extrusion(9209, '3', circleTag(0x11)),
  ));
  const e14 = extrOf(back, 'профиль uid9208');
  const e11 = extrOf(back, 'профиль uid9209');
  assert.equal(e14.body.contour.ccwInverted, undefined);
  assert.equal(e11.body.contour.ccwInverted, undefined);
  assert.equal(contours.wrap(e14.body.contour).IsCounterClockWise(), true, 'tag 0x14 → ccw=1');
  assert.equal(contours.wrap(e11.body.contour).IsCounterClockWise(), false, 'tag 0x11 → ccw=0');
});
