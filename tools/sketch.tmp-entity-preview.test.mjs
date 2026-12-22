/**
 * Регрессионные тесты P0-3 аудита 2D-инструментов (docs/agents/2d-tool-audit.md
 * «Главные gap'ы» #4): generic preview ломается, когда в state.tmp лежит НЕ
 * точка, а сущность/идентификатор:
 *  • auxParallel/auxNormal/bisector — state.tmp = [entity] из pickEntity
 *    (src/sketch/ui/geomtools.js);
 *  • circle2tan/circle3tan — state.tmp.push({lineId,a,b}) из lineOf
 *    (src/sketch/ui/drawtools.js);
 *  • extend — state.tmp = [point, entity] (свой фантом, ветка extend в move);
 *  • dim chain — state.tmp.push(id вершины) (src/sketch/ui.js).
 *
 * pointer.js move() generic-веткой кладёт последнюю запись в state.preview
 * ([a, курсор]), а draw() (src/sketch/ui.js) проецирует её project() →
 * у не-точки x/y undefined → NaN на холсте.
 *
 * Контракт исправления: generic preview строится только когда ВСЕ записи
 * state.tmp — точки (конечные числовые x/y); иначе generic preview запрещён (null).
 * Entity-инструменты (auxParallel/auxNormal/bisector/circle2tan) получают свой
 * фантом через ui/entitypreview.js (state.previewPolys/previewShape из валидных
 * точек) — см. tools/sketch.entity-preview.test.mjs.
 * Тесты проверяют: при не-точке в state.tmp preview НЕ содержит NaN —
 * либо запрещён (null), либо состоит из валидных точек.
 *
 * На старом коде падают (state.preview = [entity, курсор] → project → NaN),
 * после гарда в pointer.js move() — зелёные.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPointerHandlers } from '../src/sketch/ui/pointer.js';
import * as M from '../src/sketch/model.js';

/** Harness move(): ни одна спец-ветка не срабатывает — доходит до generic/entity preview. */
function makeHarness() {
  const calls = [];
  const state = {
    pan: null, drag: null, snap: null, cursor: null,
    session: null, tool: 'select', variant: '', tmp: [],
    sel: new Set(), rubber: null, cutState: null, trim: null,
    moveState: null, mod: null, split2: null, fillet: null, offset: null,
  };
  // реальный скетч: entity-моки (p1:1, p2:2) резолвятся lineOf через живой sk
  const sk = M.createSketch();
  for (let i = 0; i < 10; i++) M.addPoint(sk, i * 10, (i % 3) * 7);
  const deps = {
    sk: () => sk,
    state,
    localOf: () => ({ x: 5, y: 5 }),
    isManipulating: () => true,
    snapPoint: p => p,
    screenOf: p => ({ x: p.x, y: p.y }),
    cmdBar: { setCursor: (x, y) => calls.push(['cmdBar.setCursor', x, y]) },
    cmd: {
      paramValue: (v, k) => calls.push(['cmd.paramValue', v, k]),
      paramValueOf: key => (key === 'L' ? '' : '10'),   // 'L' — auxParallel (пусто), иначе поле R circle2tan
    },
    draw: () => calls.push('draw'),
    MOD_TOOLS: new Set(),
    usDist: (a, b) => Math.hypot(b.x - a.x, b.y - a.y),
    pickEntity: () => null,       // bisector: второй элемент под курсором не найден
    // проекция как в draw() ui.js: читает p.x/p.y — у не-точки их нет → NaN
    project: p => ({ x: p.x * 2, y: p.y * 2 }),
  };
  const handlers = createPointerHandlers(deps);
  return { calls, state, deps, sk, move: handlers.move };
}

const ev = () => ({ clientX: 100, clientY: 100 });

/** Сущность (как из pickEntity): НЕ точка — нет числовых x/y. */
const entity = (id = 7) => ({ id, type: 'line', p1: 1, p2: 2 });
/** Result lineOf (как кладёт circle2tan/circle3tan в tmp): {lineId,a,b} — не точка.
 *  Чётный id — вертикальная сторона, нечётный — горизонтальная (чтобы две стороны
 *  были неколлинеарны и circle2tan фантом действительно строился). */
const lineSide = (id = 7) => id % 2
  ? { lineId: id, a: { x: 0, y: 0 }, b: { x: 10, y: 0 } }
  : { lineId: id, a: { x: 0, y: 0 }, b: { x: 0, y: 10 } };

const isPoint = p => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);

/** Рекурсивно: ни одна координата preview* не NaN/undefined/бесконечность. */
function assertNoNaN(v, path, label) {
  if (v == null) return;
  if (Array.isArray(v)) { v.forEach((x, i) => assertNoNaN(x, `${path}[${i}]`, label)); return; }
  if (typeof v === 'object') {
    for (const [k, val] of Object.entries(v)) {
      if (k === 'x' || k === 'y' || k === 'r' || k === 'rx' || k === 'ry') {
        assert.ok(typeof val === 'number' && Number.isFinite(val),
          `${label}: ${path}.${k} = ${val}`);
      } else assertNoNaN(val, `${path}.${k}`, label);
    }
  }
}

/** Контракт P0-3: preview запрещён (null) ИЛИ состоит из валидных точек, без NaN. */
function assertPreviewValid(state, label) {
  assertNoNaN(state.preview, 'preview', label);
  assertNoNaN(state.previewShape, 'previewShape', label);
  assertNoNaN(state.previewPolys, 'previewPolys', label);
  if (state.preview) {
    for (const p of state.preview) {
      assert.ok(isPoint(p), `${label}: entry preview не точка: ${JSON.stringify(p)}`);
    }
  }
}

test('P0-3.1: auxParallel — entity в state.tmp: preview без NaN (запрещён или из точек)', () => {
  const h = makeHarness();
  h.state.tool = 'auxParallel';
  h.state.tmp = [entity(7)];               // geomtools.js: state.tmp = [e]
  h.move(ev());
  assertPreviewValid(h.state, 'auxParallel');
});

test('P0-3.2: auxNormal — entity в state.tmp: preview без NaN', () => {
  const h = makeHarness();
  h.state.tool = 'auxNormal';
  h.state.tmp = [entity(8)];
  h.move(ev());
  assertPreviewValid(h.state, 'auxNormal');
});

test('P0-3.3: bisector — entity в state.tmp: preview без NaN', () => {
  const h = makeHarness();
  h.state.tool = 'bisector';
  h.state.tmp = [entity(9)];               // geomtools.js: state.tmp = [e1]
  h.move(ev());
  assertPreviewValid(h.state, 'bisector');
});

test('P0-3.4: circle2tan, одна сторона (tmp.length=1): preview без NaN', () => {
  const h = makeHarness();
  h.state.tool = 'circle';
  h.state.variant = 'circle2tan';
  h.state.tmp = [lineSide(7)];             // drawtools.js: state.tmp.push(ln)
  h.move(ev());
  assertPreviewValid(h.state, 'circle2tan/1');
});

test('P0-3.5: circle2tan, две стороны (tmp.length=2): preview без NaN', () => {
  const h = makeHarness();
  h.state.tool = 'circle';
  h.state.variant = 'circle2tan';
  h.state.tmp = [lineSide(7), lineSide(8)];
  h.move(ev());
  assertPreviewValid(h.state, 'circle2tan/2');
});

test('P0-3.6: circle3tan — стороны в state.tmp: preview без NaN', () => {
  for (const n of [1, 2, 3]) {
    const h = makeHarness();
    h.state.tool = 'circle';
    h.state.variant = 'circle3tan';
    h.state.tmp = Array.from({ length: n }, (_, i) => lineSide(7 + i));
    h.move(ev());
    assertPreviewValid(h.state, `circle3tan/${n}`);
  }
});

test('P0-3.7: dim chain — id вершины в state.tmp: preview без NaN', () => {
  const h = makeHarness();
  h.state.tool = 'dim';
  h.state.tmp = [12, 13];                  // ui.js: state.tmp.push(vid) — id (number)
  h.move(ev());
  assertPreviewValid(h.state, 'dim-chain');
});

test('P0-3.8 (control): line с точками в tmp — preview [a, курсор] сохраняется', () => {
  const h = makeHarness();
  h.state.tool = 'line';
  h.state.tmp = [{ x: 1, y: 1 }];
  h.move(ev());
  assert.deepEqual(h.state.preview, [{ x: 1, y: 1 }, { x: 5, y: 5 }],
    'point-based tmp по-прежнему даёт ghost [a, курсор]');
  assertPreviewValid(h.state, 'line-control');
});
