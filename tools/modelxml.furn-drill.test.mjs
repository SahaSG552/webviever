// tools/modelxml.furn-drill.test.mjs — XML-круг фурнитуры: fast.drill (форма
// сверления нативного .b3d) и габарит тела формы (fast.box) должны переживать
// serializeModel → parseBazisXml. Раньше serializer писал только fast.holes,
// а у фурнитуры из .b3d данные лежат в fast.drill ⇒ при восстановлении
// вкладки (снапшот XML) сверления и габариты терялись целиком, и сохранение
// .b3d давало фурнитуру с нулевыми габаритами и без сверлений.

import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from 'linkedom';

globalThis.DOMParser = DOMParser;

const { serializeModel } = await import('../src/modelxml.js');
const { parseBazisXml } = await import('../src/parse.js');

const IDENT = { x: 0, y: 0, z: 0, w: 1 };

function modelWithFastener(fast) {
  return {
    file: 'test.b3d',
    root: {
      type: 'root', uid: 1, name: 'Model', pos: { x: 0, y: 0, z: 0 }, quat: IDENT,
      children: [{
        type: 'fastener', uid: 7, name: 'Конфирмат',
        pos: { x: 50, y: 50, z: 16 }, quat: IDENT,
        fast, children: [],
      }],
    },
  };
}

const DRILL = [
  { x: 17, y: 17, z: 0, r: 1.5, depth: 32, axis: 2, sign: -1, mode: 2 },
  { x: -17, y: -17, z: 0, r: 3.75, depth: 8, axis: 0, sign: 1, mode: 1 },
];
const BOX = { min: { x: -28.5, y: -28.5, z: -1 }, max: { x: 28.5, y: 43, z: 22 } };

function collectFast(root, out = []) {
  const walk = (n) => {
    if (n.type === 'fastener') out.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return out;
}

test('XML-круг: fast.drill переживает serializeModel → parseBazisXml', () => {
  const model = modelWithFastener({
    mat: 'Конфирмат', art: 'A1', datum: '2',
    drill: DRILL.map((d) => ({ ...d })),
    box: JSON.parse(JSON.stringify(BOX)),
  });
  const back = parseBazisXml(serializeModel(model));
  const [f] = collectFast(back.root);
  assert.ok(f && f.fast, 'крепёж с fast есть');
  assert.equal(f.fast.drill.length, DRILL.length, 'число деталей формы');
  for (let i = 0; i < DRILL.length; i++) {
    const a = DRILL[i], b = f.fast.drill[i];
    assert.ok(Math.abs(b.x - a.x) < 0.001 && Math.abs(b.y - a.y) < 0.001 && Math.abs(b.z - a.z) < 0.001, `позиция [${i}]`);
    assert.ok(Math.abs(b.r - a.r) < 0.001, `радиус [${i}]: ${b.r} vs ${a.r}`);
    assert.equal(b.depth, a.depth, `глубина [${i}]`);
    assert.equal(b.axis, a.axis, `ось [${i}]`);
    assert.equal(b.sign, a.sign, `знак [${i}]`);
    assert.equal(b.mode, a.mode, `режим [${i}]`);
  }
});

test('XML-круг: габарит тела формы (fast.box) переживаетserializeModel → parseBazisXml', () => {
  const model = modelWithFastener({
    mat: 'Ножка', drill: [], box: JSON.parse(JSON.stringify(BOX)),
  });
  const back = parseBazisXml(serializeModel(model));
  const [f] = collectFast(back.root);
  const box = (f.fast && f.fast.box) || f.fastBox;
  assert.ok(box && box.min && box.max, 'fast.box восстановлен');
  assert.ok(Math.abs(box.min.x - BOX.min.x) < 0.001 && Math.abs(box.max.z - BOX.max.z) < 0.001,
    `габарит: ${JSON.stringify(box)}`);
});

test('XML-круг: fast.holes (model.xml) имеет приоритет над fast.drill', () => {
  const holes = [{ x: 1, y: 2, z: 3, dx: 0, dy: 0, dz: -1, d: 8, depth: 16, r: 4, mode: 2 }];
  const model = modelWithFastener({
    mat: 'Шкант',
    holes: holes.map((h) => ({ ...h })),
    drill: DRILL.map((d) => ({ ...d })),
  });
  const back = parseBazisXml(serializeModel(model));
  const [f] = collectFast(back.root);
  assert.equal(f.fast.drill.length, 1, 'берутся именно fast.holes');
  assert.equal(f.fast.drill[0].r, 4);
  assert.equal(f.fast.drill[0].axis, 2);
  assert.equal(f.fast.drill[0].sign, -1);
});

test('XML-круг: крепёж без сверлений и без габарита остаётся пустым (без выдуманных данных)', () => {
  const model = modelWithFastener({ mat: 'Заглушка' });
  const back = parseBazisXml(serializeModel(model));
  const [f] = collectFast(back.root);
  assert.equal((f.fast.drill || []).length, 0);
  assert.ok(!f.fast.box || !f.fast.box.min, 'box не выдуман');
});
