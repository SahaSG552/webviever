import test from 'node:test';
import assert from 'node:assert/strict';
import { validateHole, validateFurniture } from '../src/furn/validate.js';

const line = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
const contour = {
  elems: [
    line(0, 0, 100, 0), line(100, 0, 100, 100),
    line(100, 100, 0, 100), line(0, 100, 0, 0),
  ],
};
const panel = (holes) => ({ type: 'panel', uid: 1, name: 'Бок', panel: { thickness: 16, contour, holes }, children: [] });
const hole = (over = {}) => ({
  x: 50, y: 50, z: 0, dx: 0, dy: 0, dz: 1, d: 8, depth: 13, r: 4, mode: 2, fast: 10, _part: 0,
  ...over,
});
const fastener = (drill = [{ x: 0, y: 0, z: 0, r: 4, depth: 13, axis: 2, sign: 1, mode: 2 }]) => ({
  type: 'fastener', uid: 10, name: 'Петля', fast: { drill }, children: [],
});

test('validateHole: отверстие в материале — ok', () => {
  assert.equal(validateHole(hole(), panel([]).panel).status, 'ok');
});

test('validateHole: отверстие вне панели — error', () => {
  const h = hole({ x: 300, y: 300 });
  assert.equal(validateHole(h, panel([]).panel).status, 'error');
});

test('validateHole: отверстие на краю — warning', () => {
  const h = hole({ x: 1.5, y: 50 });
  assert.equal(validateHole(h, panel([]).panel).status, 'warning');
});

test('validateFurniture: без отверстий фурнитура «висит в воздухе»', () => {
  const root = { children: [panel([]), fastener()] };
  const r = validateFurniture(root);
  assert.equal(r.errors, 1);
  assert.equal(root.children[1]._fastHealth.code, 'hanging');
});

test('validateFurniture: отверстие привязано — ok', () => {
  const p = panel([hole()]);
  const root = { children: [p, fastener()] };
  const r = validateFurniture(root);
  assert.equal(r.errors, 0);
  assert.equal(p.children[0]?._fastHealth, undefined);
  assert.equal(root.children[1]._fastHealth.status, 'ok');
  assert.equal(p.panel.holes[0]._health.status, 'ok');
});

test('validateFurniture: чужое отверстие не спасает фурнитуру', () => {
  const p = panel([hole({ fast: 99 })]);
  const root = { children: [p, fastener()] };
  const r = validateFurniture(root);
  assert.equal(r.errors, 1);
});
