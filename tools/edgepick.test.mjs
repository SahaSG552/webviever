// tools/edgepick.test.mjs — RED-тест чистой логики выбора ребра во вьювере.
//
// Модуль `src/edgepick.js` — БЕЗ three.js: только математика «какое ребро под
// курсором». Камера приходит снаружи функцией `project(world) → {x,y} | null`,
// поэтому логику можно проверять в node (в three.js нужен WebGL-контекст).
//
// Кандидат — ровно тот объект, который движок отдаёт провайдеру выбора
// (`src/scripts/runtime.js`: `edgeCandidates`): `{uid, kind, poly, dir, length}`.
// `poly` — мировые точки (ГСК) ребра.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  nearestEdgeCandidate,
  candidateScreenPoly,
  axisLabel,
  pickPrompt,
  createEdgePickController,
  EDGE_PICK_PX,
} from '../src/edgepick.js';

/** Кандидат-ребро (низ фасада 600×400 в ГСК). */
const bottom = () => ({
  uid: 11, kind: 'contour-bottom',
  poly: [{ x: 0, y: 0, z: 0 }, { x: 600, y: 0, z: 0 }],
  dir: { x: 1, y: 0, z: 0 }, length: 600,
});

/** Кандидат-ребро (верх фасада). */
const top = () => ({
  uid: 11, kind: 'contour-top',
  poly: [{ x: 0, y: 400, z: 0 }, { x: 600, y: 400, z: 0 }],
  dir: { x: 1, y: 0, z: 0 }, length: 600,
});

/** Проекция «как будто камера смотрит по +Z»: экран = мировые X/Y. */
const projectXY = (p) => ({ x: p.x, y: p.y });

test('edgepick: под курсором находится ближайшее ребро, точка — в ГСК', () => {
  const edge = bottom();
  const hit = nearestEdgeCandidate([edge], { x: 150, y: 3 }, projectXY);
  assert.ok(hit, 'ребро под курсором найдено');
  assert.equal(hit.candidate, edge, 'вернулось то самое ребро');
  assert.ok(Math.abs(hit.dist - 3) < 1e-9, 'экранное расстояние до ребра — 3 px');
  assert.ok(Math.abs(hit.point.x - 150) < 1e-9, 'точка на ребре — по X курсора');
  assert.ok(Math.abs(hit.point.y - 0) < 1e-9, 'точка на ребре — по Y ребра');
  assert.equal(hit.point.z, 0, 'Z — как у ребра');
});

test('edgepick: курсор дальше порога — ребро не выбрано', () => {
  assert.equal(nearestEdgeCandidate([bottom()], { x: 300, y: 100 }, projectXY), null,
    'далеко от ребра — null');
  const far = EDGE_PICK_PX + 1;
  assert.equal(nearestEdgeCandidate([bottom()], { x: 300, y: far }, projectXY), null,
    'на 1 px дальше порога — null');
  const on = nearestEdgeCandidate([bottom()], { x: 300, y: EDGE_PICK_PX }, projectXY);
  assert.ok(on, 'ровно на пороге — ребро выбрано');
  assert.ok(Math.abs(on.dist - EDGE_PICK_PX) < 1e-9);
});

test('edgepick: из нескольких рёбер выбирается БЛИЖАЙШЕЕ, а не первое', () => {
  const a = bottom();
  const b = top();
  const hit = nearestEdgeCandidate([a, b], { x: 300, y: 397 }, projectXY);
  assert.ok(hit);
  assert.equal(hit.candidate, b, 'выбрано верхнее ребро (3 px), а не нижнее (397 px)');
});

test('edgepick: ребро, которое не проецируется, пропускается', () => {
  const edge = bottom();
  const hit = nearestEdgeCandidate([edge], { x: 150, y: 3 }, () => null);
  assert.equal(hit, null, 'непроецируемое ребро не выбирается');
  const partial = nearestEdgeCandidate([edge], { x: 150, y: 3 }, (p) => (p.x > 300 ? null : { x: p.x, y: p.y }));
  assert.equal(partial, null, 'частично непроецируемое ребро — тоже пропуск');
});

test('edgepick: экранная ломаная кандидата (null, если часть точек не спроецировалась)', () => {
  const edge = bottom();
  const scr = candidateScreenPoly(edge, projectXY);
  assert.deepEqual(scr, [{ x: 0, y: 0 }, { x: 600, y: 0 }]);
  assert.equal(candidateScreenPoly(edge, () => null), null);
  assert.equal(candidateScreenPoly(edge, (p) => (p.x > 300 ? null : { x: p.x, y: p.y })), null);
});

test('edgepick: подпись оси (X/Y/Z) и текст подсказки', () => {
  assert.equal(axisLabel({ x: 1, y: 0, z: 0 }), 'X');
  assert.equal(axisLabel({ x: 0, y: 1, z: 0 }), 'Y');
  assert.equal(axisLabel({ x: 0, y: 0, z: 1 }), 'Z');
  assert.equal(axisLabel(null), '', 'без оси — пусто');
  assert.equal(axisLabel({ x: 0, y: 0, z: 0 }), '', 'нулевая ось — пусто');
  assert.equal(pickPrompt('Укажите левую границу', { x: 0, y: 1, z: 0 }),
    'Укажите левую границу (параллельно Y)');
  assert.equal(pickPrompt('Укажите ребро', null), 'Укажите ребро');
  assert.equal(pickPrompt('', null), 'Выберите ребро');
});

// ─────────────────────────────────────────────── контроллер режима выбора

/** Фейковый движок: `resumePick`/`cancelPick` — с записью вызовов. */
function fakeRuntime(onResume) {
  const calls = { resume: [], cancel: 0 };
  return {
    calls,
    resumePick(cand) {
      calls.resume.push(cand);
      return onResume ? onResume(cand) : { ok: true };
    },
    cancelPick() {
      calls.cancel++;
      return { cancelled: true };
    },
  };
}

test('edgepick: контроллер — провайдер движка включает режим ожидания клика', () => {
  const rt = fakeRuntime();
  const changes = [];
  const ctl = createEdgePickController({ runtime: rt, project: projectXY, onChange: (s) => changes.push(s) });
  assert.equal(ctl.active(), false);

  ctl.begin({ hint: 'Укажите левую границу', axis: { x: 0, y: 1, z: 0 }, candidates: [bottom()] });
  assert.equal(ctl.active(), true, 'режим выбора включился');
  assert.equal(ctl.state().hint, 'Укажите левую границу');
  assert.equal(ctl.state().prompt, 'Укажите левую границу (параллельно Y)', 'подсказка собрана');
  assert.equal(ctl.state().candidates.length, 1);
  assert.ok(changes.length >= 1, 'вьюверу сообщили об изменении состояния');
});

test('edgepick: контроллер — наведение находит ребро под курсором', () => {
  const rt = fakeRuntime();
  const ctl = createEdgePickController({ runtime: rt, project: projectXY });
  ctl.begin({ hint: 'любую', axis: null, candidates: [bottom(), top()] });
  const hit = ctl.hover({ x: 300, y: 398 });
  assert.ok(hit, 'ребро под курсором найдено');
  assert.equal(hit.candidate.kind, 'contour-top');
  assert.equal(ctl.state().hover.candidate.kind, 'contour-top', 'состояние держит наведение');
  assert.equal(ctl.hover({ x: 300, y: 200 }), null, 'мимо ребра — ничего');
});

test('edgepick: контроллер — клик выбирает ребро и продолжает скрипт', () => {
  const edge = bottom();
  const rt = fakeRuntime();
  const ctl = createEdgePickController({ runtime: rt, project: projectXY });
  ctl.begin({ hint: 'любую', axis: null, candidates: [edge] });

  const res = ctl.click({ x: 150, y: 2 });
  assert.equal(rt.calls.resume.length, 1, 'движок получил ответ');
  assert.equal(rt.calls.resume[0], edge, 'ответ — то самое ребро');
  assert.equal(res.ok, true, 'результат прогона отдан вьюверу');
  assert.equal(ctl.active(), false, 'режим выбора выключился');
});

test('edgepick: контроллер — клик мимо ребра не продолжает скрипт', () => {
  const rt = fakeRuntime();
  const ctl = createEdgePickController({ runtime: rt, project: projectXY });
  ctl.begin({ hint: 'любую', axis: null, candidates: [bottom()] });
  assert.equal(ctl.click({ x: 300, y: 200 }), null);
  assert.equal(rt.calls.resume.length, 0, 'движок не трогали');
  assert.equal(ctl.active(), true, 'режим выбора остался');
});

test('edgepick: clear сбрасывает визуальное состояние без повторной отмены runtime', () => {
  const rt = fakeRuntime();
  const ctl = createEdgePickController({ runtime: rt, project: projectXY });
  ctl.begin({ hint: 'любую', axis: null, candidates: [bottom()] });
  assert.equal(ctl.clear(), null);
  assert.equal(ctl.active(), false);
  assert.equal(rt.calls.cancel, 0, 'runtime не отменяется повторно');
});

test('edgepick: контроллер — отмена выбора останавливает скрипт', () => {
  const rt = fakeRuntime();
  const ctl = createEdgePickController({ runtime: rt, project: projectXY });
  ctl.begin({ hint: 'любую', axis: null, candidates: [bottom()] });
  const res = ctl.cancel();
  assert.equal(res.cancelled, true);
  assert.equal(rt.calls.cancel, 1, 'движок отменил выбор');
  assert.equal(ctl.active(), false, 'режим выбора выключился');
});

test('edgepick: контроллер — следующий выбор (перезапуск скрипта) включается сразу', () => {
  const rt = fakeRuntime(() => {
    // движок перезапустил скрипт, и тот снова позвал GetEdge — провайдер
    // (вызов `begin`) происходит ВНУТРИ `resumePick`.
    return { ok: true };
  });
  const ctl = createEdgePickController({ runtime: rt, project: projectXY });
  ctl.begin({ hint: 'первую', axis: null, candidates: [bottom()] });

  // сценарий: скрипт после ответа спрашивает второе ребро
  const original = rt.resumePick.bind(rt);
  rt.resumePick = (cand) => {
    const r = original(cand);
    ctl.begin({ hint: 'вторую', axis: null, candidates: [top()] });
    return r;
  };
  ctl.click({ x: 150, y: 2 });
  assert.equal(ctl.active(), true, 'ожидаем второго выбора');
  assert.equal(ctl.state().hint, 'вторую');
  assert.equal(ctl.state().candidates[0].kind, 'contour-top');
});
