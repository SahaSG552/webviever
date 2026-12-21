/**
 * Юнит-тесты src/sketch/ui/autodim-actions.js (P0-4, gap #8 аудита).
 *
 * Проверяем:
 *  A1 — placeAutoDims вызывает hist.sync() ПОСЛЕ изменения sk.dims и ДО draw();
 *  A2 — clearAutoDims вызывает hist.sync() ПОСЛЕ фильтрации sk.dims и ДО draw();
 *  A3 — с реальным createHistory: place → undo restoring предыдущее состояние,
 *       redo повторяет действие; clear → undo возвращает авторазмеры;
 *  A4 — placeAutoDims без отверстий НЕ вызывает hist.sync() (ничего не изменилось);
 *  A5 — autoDimCount читает живой sk через getter.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { createHistory } from '../src/sketch/ui/history.js';
import { createAutoDimActions } from '../src/sketch/ui/autodim-actions.js';

/** Скетч с прямоугольным профилем и одним отверстием. */
function makeSketch() {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 600, 0),
    c = M.addPoint(sk, 600, 400), d = M.addPoint(sk, 0, 400);
  M.addLine(sk, a, b, { loop: 0 });
  M.addLine(sk, b, c, { loop: 0 });
  M.addLine(sk, c, d, { loop: 0 });
  M.addLine(sk, d, a, { loop: 0 });
  M.addCircle(sk, M.addPoint(sk, 300, 200), 4, {
    role: 'hole', idx: 0, side: 'top', kind: 'face', depth: 10, d: 8,
  });
  return sk;
}

/** Сериализация скетча для истории (упрощённая — только dims). */
function serializeDims(sk) {
  return JSON.stringify((sk.dims || []).map(d => ({ id: d.id, auto: !!d.auto })));
}
function restoreDims(sk, json) {
  const dims = JSON.parse(json);
  sk.dims = dims.map(d => ({ ...d }));
}

function makeHarness(overrides = {}) {
  const calls = [];
  const sk = makeSketch();
  const hist = createHistory({
    serialize: () => serializeDims(sk),
    restore: json => restoreDims(sk, json),
    toast: (msg, kind) => calls.push(['toast', msg, kind]),
  });
  // Обёртка для отслеживания вызовов hist.sync
  const histSpy = {
    sync: () => { calls.push('hist.sync'); hist.sync(); },
    undo: () => { calls.push('hist.undo'); return hist.undo(); },
    redo: () => { calls.push('hist.redo'); return hist.redo(); },
    canUndo: () => hist.canUndo(),
    canRedo: () => hist.canRedo(),
    reset: () => hist.reset(),
  };
  const deps = {
    sk: () => sk,
    hist: histSpy,
    autoDims: overrides.autoDims || ((s, opts) => ({
      dims: [
        { id: 0, auto: true, kind: 'chain', label: '⌀8' },
        { id: 0, auto: true, kind: 'overall', label: '600' },
      ],
    })),
    autoDimOpts: {},
    face: () => 'top',
    draw: () => calls.push('draw'),
    refreshPanel: () => calls.push('refreshPanel'),
    toast: (msg, kind) => calls.push(['toast', msg, kind]),
  };
  const actions = createAutoDimActions(deps);
  return { calls, sk, hist: histSpy, actions };
}

test('A1: placeAutoDims вызывает hist.sync после изменения sk.dims, до draw', () => {
  const h = makeHarness();
  const n = h.actions.placeAutoDims();
  assert.equal(n, 2, 'должно быть поставлено 2 авторазмера');
  assert.equal(h.sk.dims.filter(d => d.auto).length, 2);
  const syncIdx = h.calls.indexOf('hist.sync');
  const drawIdx = h.calls.indexOf('draw');
  assert.ok(syncIdx > -1, 'hist.sync должен быть вызван');
  assert.ok(syncIdx < drawIdx, 'hist.sync должен быть до draw');
});

test('A2: clearAutoDims вызывает hist.sync после фильтрации sk.dims, до draw', () => {
  const h = makeHarness();
  // Сначала ставим авторазмеры
  h.actions.placeAutoDims();
  h.calls.length = 0; // очищаем вызовы
  const n = h.actions.clearAutoDims();
  assert.equal(n, 2, 'должно быть убрано 2 авторазмера');
  assert.equal(h.sk.dims.filter(d => d.auto).length, 0);
  const syncIdx = h.calls.indexOf('hist.sync');
  const drawIdx = h.calls.indexOf('draw');
  assert.ok(syncIdx > -1, 'hist.sync должен быть вызван');
  assert.ok(syncIdx < drawIdx, 'hist.sync должен быть до draw');
});

test('A3: place → undo восстанавливает предыдущее состояние, redo повторяет', () => {
  const h = makeHarness();
  const before = serializeDims(h.sk);
  assert.equal(h.sk.dims.length, 0, 'изначально dims пуст');

  // placeAutoDims — действие
  h.actions.placeAutoDims();
  assert.equal(h.sk.dims.filter(d => d.auto).length, 2);
  assert.ok(h.hist.canUndo(), 'после place должен быть доступен undo');

  // undo — возвращаем предыдущее состояние
  const undone = h.hist.undo();
  assert.equal(undone, true, 'undo должен вернуть true');
  assert.equal(serializeDims(h.sk), before, 'undo должен восстановить прежние dims');
  assert.equal(h.sk.dims.filter(d => d.auto).length, 0);
  assert.ok(h.hist.canRedo(), 'после undo должен быть доступен redo');

  // redo — повторяем действие
  const redone = h.hist.redo();
  assert.equal(redone, true, 'redo должен вернуть true');
  assert.equal(h.sk.dims.filter(d => d.auto).length, 2, 'redo должен повторить place');
});

test('A3b: clear → undo возвращает авторазмеры, redo убирает их снова', () => {
  const h = makeHarness();
  h.actions.placeAutoDims();
  assert.equal(h.sk.dims.filter(d => d.auto).length, 2);

  // clearAutoDims — действие
  h.actions.clearAutoDims();
  assert.equal(h.sk.dims.filter(d => d.auto).length, 0);
  assert.ok(h.hist.canUndo(), 'после clear должен быть доступен undo');

  // undo — возвращаем авторазмеры
  h.hist.undo();
  assert.equal(h.sk.dims.filter(d => d.auto).length, 2, 'undo должен вернуть авторазмеры');

  // redo — убираем их снова
  h.hist.redo();
  assert.equal(h.sk.dims.filter(d => d.auto).length, 0, 'redo должен убрать авторазмеры');
});

test('A4: placeAutoDims без отверстий НЕ вызывает hist.sync', () => {
  const h = makeHarness({
    autoDims: () => ({ dims: [] }), // нет отверстий → пустой результат
  });
  const n = h.actions.placeAutoDims();
  assert.equal(n, 0);
  assert.ok(!h.calls.includes('hist.sync'), 'hist.sync не должен вызываться при отсутствии изменений');
  assert.ok(!h.hist.canUndo(), 'undo не должен быть доступен');
});

test('A5: autoDimCount читает живой sk через getter', () => {
  const h = makeHarness();
  assert.equal(h.actions.autoDimCount(), 0);
  h.actions.placeAutoDims();
  assert.equal(h.actions.autoDimCount(), 2);
  // Меняем sk «снаружи» — getter должен увидеть новое
  h.sk.dims.push({ id: 99, auto: true });
  assert.equal(h.actions.autoDimCount(), 3);
});
