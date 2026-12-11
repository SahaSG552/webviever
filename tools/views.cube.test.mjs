// tools/views.cube.test.mjs — состав куба видов: 6 граней + 8 углов-фасок на срезах вершин.
// linkedom — минимальный DOM; проверяем data-v, клики и что треугольники лежат на рёбрах куба.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';
import { buildCube } from '../src/views.js';

const HALF = 25; // полусфера куба, px (как в app.css: грани 50×50 на ±25px)
const { window } = parseHTML('<!doctype html><html><body><div id="vcube"></div></body></html>');
const container = window.document.getElementById('vcube');
const clicks = [];
buildCube(container, v => clicks.push(v));

const faces = [...container.querySelectorAll('.vface')];
const corners = [...container.querySelectorAll('.vcorner')];
const OCTANTS = [];
for (const sx of [1, -1]) for (const sy of [1, -1]) for (const sz of [1, -1]) OCTANTS.push(`iso:${sx},${sy},${sz}`);

test('куб: 6 граней с подписями', () => {
  assert.deepEqual(faces.map(f => f.dataset.v).sort(), ['back', 'bottom', 'front', 'left', 'right', 'top']);
  assert.deepEqual(faces.map(f => f.textContent), ['П', 'З', 'Л', 'Пр', 'В', 'Н']);
});

test('куб: 8 углов-фасок, все октанты', () => {
  assert.equal(corners.length, 8);
  assert.deepEqual(corners.map(c => c.dataset.v).sort(), [...OCTANTS].sort());
});

test('куб: клик по грани и по углу отдаёт data-v', () => {
  faces[0].dispatchEvent(new window.Event('click'));
  corners[0].dispatchEvent(new window.Event('click'));
  assert.deepEqual(clicks, [faces[0].dataset.v, corners[0].dataset.v]);
});

// Вершины треугольника-фаски в координатах куба: две координаты на гранях (±HALF),
// третья — на ребре, отступив срез c от вершины; знаки — по октанту.
test('куб: треугольники углов лежат на рёбрах куба, нормаль — наружу по диагонали', () => {
  for (const el of corners) {
    const [sx, sy, sz] = el.dataset.v.slice(4).split(',').map(Number);
    const m = el.style.transform.match(/matrix3d\(([^)]+)\)/)[1].split(',').map(Number);
    const w = parseFloat(el.style.width), h = parseFloat(el.style.height);
    const c = w / Math.SQRT2; // срез угла по ребру
    assert.ok(Math.abs(h - c * Math.sqrt(6) / 2) < 0.02, 'высота равностороннего треугольника');
    // вершины элемента: (0,−h/2), (±w/2, h/2); столбцы matrix3d — u, v, n, t
    const at = (x, y) => [0, 1, 2].map(i => m[i] * x + m[4 + i] * y + m[12 + i]);
    for (const [x, y] of [[0, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]) {
      const p = at(x, y);
      const off = p.map((v, i) => Math.abs(Math.abs(v) - HALF) < 0.05 ? 0 : Math.abs(Math.abs(v) - (HALF - c)) < 0.05 ? 1 : 2);
      assert.ok(off.filter(k => k === 0).length === 2 && off.filter(k => k === 1).length === 1, `вершина на ребре: ${p}`);
      assert.deepEqual(p.map(v => Math.sign(Math.round(v))), [sx, sy, sz]);
    }
    const n = [m[8], m[9], m[10]];
    assert.ok(n.every((v, i) => Math.abs(v - [sx, sy, sz][i] / Math.sqrt(3)) < 1e-4), 'нормаль (sx,sy,sz)/√3');
  }
});

test('куб: грани срезаны восьмиугольником на ту же величину, что и фаски', () => {
  const cutNum = parseFloat(corners[0].style.width) / Math.SQRT2 / (2 * HALF) * 100;
  const allowed = ['0', '100%', cutNum.toFixed(2) + '%', (100 - cutNum).toFixed(2) + '%'];
  for (const f of faces) {
    const poly = f.getAttribute('style').match(/clip-path:\s*polygon\(([^)]+)\)/)[1].split(',');
    assert.equal(poly.length, 8);
    for (const p of poly) assert.ok(p.trim().split(/\s+/).every(v => allowed.includes(v)), `вершина восьмиугольника: ${p}`);
  }
});
