/**
 * P1-4a: чистые geometry-fantoms и onDynamic сессий chamfer/connect/offsetMultiple.
 * Preview считается без mutations скетча и совпадает с геометрией коммита.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { loopsOf, applyChamferBetween, applyConnect, applyOffset } from '../src/sketch/shapeops.js';
import { startSketchSession } from '../src/sketch/ui/sessions.js';
import { chamferPreviewPolys, connectPreviewPolys, offsetPreviewPolys } from '../src/sketch/ui/session-previews.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const hasPoint = (polys, x, y) => polys.some(poly => poly.some(p => near(p.x, x) && near(p.y, y)));

function lineSketch() {
  const sk = M.createSketch();
  const a = M.addLine(sk, M.addPoint(sk, 0, 0), M.addPoint(sk, 100, 0));
  const b = M.addLine(sk, M.addPoint(sk, 100, 0), M.addPoint(sk, 100, 80));
  return { sk, a, b };
}

function squareSketch() {
  const sk = M.createSketch();
  const pts = [[0, 0], [100, 0], [100, 60], [0, 60]].map(([x, y]) => M.addPoint(sk, x, y));
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(M.addLine(sk, pts[i], pts[(i + 1) % 4], { loop: 0 }));
  return { sk, ids };
}

function ctxFor(sk, extra = {}) {
  const calls = { fail: [], toast: [], draw: 0, params: null };
  const ctx = {
    sk,
    state: { tool: 'chamfer', session: null, dimChainMode: 'single' },
    cmd: { set() {}, setParams: fields => { calls.params = fields; } },
    fail: m => calls.fail.push(m),
    toast: (...a) => calls.toast.push(a),
    draw: () => { calls.draw += 1; },
    withDimRebind: fn => ({ res: fn() }),
    afterEdit() {},
    applyChamferBetween,
    applyConnect,
    applyOffset,
    loopsOf,
    ...extra,
  };
  return { ctx, calls };
}

test('P1-4a.1: chamferPreviewPolys — две стороны и сегмент фаски, без mutations', () => {
  const { sk } = lineSketch();
  const before = JSON.stringify(sk);
  const pa = { type: 'line', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } };
  const pb = { type: 'line', a: { x: 100, y: 0 }, b: { x: 100, y: 80 } };
  const polys = chamferPreviewPolys(pa, pb, 20);
  assert.equal(polys.length, 3);
  assert.ok(hasPoint(polys, 80, 0));
  assert.ok(hasPoint(polys, 100, 20));
  assert.equal(JSON.stringify(sk), before, 'preview не меняет скетч');
});

test('P1-4a.2: connectPreviewPolys — носители доводятся до общей вершины', () => {
  const pa = { type: 'line', a: { x: 0, y: 0 }, b: { x: 90, y: 0 } };
  const pb = { type: 'line', a: { x: 100, y: 10 }, b: { x: 100, y: 80 } };
  const polys = connectPreviewPolys(pa, pb);
  assert.equal(polys.length, 2);
  assert.ok(hasPoint(polys, 100, 0));
  assert.equal(connectPreviewPolys(pa, { type: 'line', a: { x: 0, y: 5 }, b: { x: 10, y: 5 } }), null);
});

test('P1-4a.3: offsetPreviewPolys — контур-призрак без mutations', () => {
  const { sk } = squareSketch();
  const before = JSON.stringify(sk);
  const prims = loopsOf(sk)[0].prims;
  const polys = offsetPreviewPolys(prims, 10, 'sharp');
  assert.ok(polys && polys.length >= 4);
  assert.equal(JSON.stringify(sk), before);
});

test('P1-4a.4: chamfer onDynamic — ghost после выбора двух отрезков и live D', () => {
  const { sk, a, b } = lineSketch();
  const { ctx, calls } = ctxFor(sk, { state: { tool: 'chamfer', session: null, dimChainMode: 'single' } });
  const s = startSketchSession('chamfer', null, ctx);
  assert.ok(s);
  ctx.state.session = s;
  s.object(M.entityOf(sk, a));
  s.object(M.entityOf(sk, b));
  s.cursor({ x: 90, y: 10 });
  const dField = calls.params.find(f => f.key === 'd');
  assert.ok(dField, 'на NUMBER-шаге есть поле D');
  dField.onChange('20');
  assert.equal(s.draft.d, 20);
  assert.ok(s.previewPolys && s.previewPolys.length === 3);
  assert.ok(hasPoint(s.previewPolys, 80, 0));
  assert.ok(hasPoint(s.previewPolys, 100, 20));
  assert.equal(ctx.state.previewPolys, s.previewPolys, 'мост session → state обновляет ghost');
  assert.ok(calls.draw > 0, 'live input перерисовывает холст');
});

test('P1-4a.5: connect onDynamic — ghost по entity под курсором до второго клика', () => {
  const sk = M.createSketch();
  const a = M.addLine(sk, M.addPoint(sk, 0, 0), M.addPoint(sk, 90, 0));
  const b = M.addLine(sk, M.addPoint(sk, 100, 10), M.addPoint(sk, 100, 80));
  const { ctx } = ctxFor(sk, {
    state: { tool: 'connect', session: null, dimChainMode: 'single' },
    pickEntity: () => M.entityOf(sk, b),
  });
  const s = startSketchSession('connect', null, ctx);
  s.object(M.entityOf(sk, a));
  s.cursor({ x: 100, y: 0 });
  assert.ok(s.previewPolys && s.previewPolys.length === 2);
  assert.ok(hasPoint(s.previewPolys, 100, 0));
});

test('P1-4a.6: offsetMultiple onDynamic — ghost слоёв после выбора контура', () => {
  const { sk, ids } = squareSketch();
  const { ctx } = ctxFor(sk, { state: { tool: 'offsetMultiple', session: null, dimChainMode: 'single' } });
  const s = startSketchSession('offsetMultiple', null, ctx);
  s.object(M.entityOf(sk, ids[0]));
  s.cursor({ x: 110, y: 30 });
  assert.ok(s.previewPolys && s.previewPolys.length >= 4);
  assert.equal(sk.entities.length, 4, 'onDynamic не добавляет сущности');
});
