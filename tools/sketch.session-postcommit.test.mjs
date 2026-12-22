/**
 * Юнит-тесты P2 (session-часть аудита 2D-инструментов, docs/agents/2d-tool-audit.md
 * gap #7 «Params после коммита не привязаны к геометрии»):
 *
 * 1. params after commit для сессионных операций chamfer/connect/offsetMultiple
 *    (ui/sessions.js): коммит записывает снимок скетча ДО операции
 *    (state.sessionCommitted), а правка параметров на первом шаге перезапущенной
 *    сессии пересобирает геометрию из снимка — как reapplyFillet/reapplyOffset
 *    в ui.js (P2-2, tools/sketch.postcommit.test.mjs).
 * 2. Live ghost числовых альтернатив точечных шагов (line: L, rect: Ш×В)
 *    обновляется при onChange, а не только по Enter.
 *
 * Запуск: node --test tools/sketch.session-postcommit.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { applyChamferBetween, applyConnect, applyOffset, loopsOf } from '../src/sketch/shapeops.js';
import { startSketchSession } from '../src/sketch/ui/sessions.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

/** Два отрезка под прямым углом: (−100;0)→(0;0) и (0;0)→(0;100). */
function cornerSketch() {
  const sk = M.createSketch();
  const p1 = M.addPoint(sk, -100, 0), p2 = M.addPoint(sk, 0, 0), p3 = M.addPoint(sk, 0, 100);
  const a = M.addLine(sk, p1, p2);
  const b = M.addLine(sk, p2, p3);
  return { sk, a, b };
}

/** Квадрат 200×200 как контур details (loop 0) — слои внутрь до 100 мм не схлопываются. */
function squareSketch() {
  const sk = M.createSketch();
  const pts = [
    M.addPoint(sk, 0, 0), M.addPoint(sk, 200, 0),
    M.addPoint(sk, 200, 200), M.addPoint(sk, 0, 200)
  ];
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(M.addLine(sk, pts[i], pts[(i + 1) % 4], { loop: 0, section: 1 }));
  return { sk, ids };
}

/** parseWH хоста ui.js (не экспортируется) — та же грамматика «Ш*В». */
function parseWH(v) {
  const raw = String(v == null ? '' : v).trim().replace(',', '.');
  const m = /^([0-9]+(?:\.[0-9]+)?)\s*[x*×х]\s*([0-9]+(?:\.[0-9]+)?)$/i.exec(raw);
  if (!m) return null;
  const w = Number(m[1]), h = Number(m[2]);
  if (!isFinite(w) || !isFinite(h) || w <= 0 || h <= 0) return null;
  return { w, h };
}

/** Мок ctx хоста (ui.js sketchSessionCtx): sk заменяется через restoreSk. */
function makeCtx(sk, tool, extra = {}) {
  const calls = { fail: [], toast: [], params: null, cmdSet: [], draws: 0, afterEdits: 0, commits: [] };
  const state = { tool, variant: null, session: null, dimChainMode: 'single' };
  const holder = { sk };
  const ctx = {
    get sk() { return holder.sk; },
    restoreSk(json) { holder.sk = JSON.parse(json); },
    state,
    cmd: {
      set: (...a) => calls.cmdSet.push(a),
      setParams: f => { calls.params = f; },
    },
    fail: m => calls.fail.push(m),
    toast: (...a) => calls.toast.push(a),
    draw: () => { calls.draws += 1; },
    withDimRebind: fn => ({ res: fn(), rb: { rebound: 0, lost: [] } }),
    afterEdit() { calls.afterEdits += 1; },
    applyChamferBetween, applyConnect, applyOffset, loopsOf,
    parseWH,
    commitLine: (a, b) => calls.commits.push(['line', a, b]),
    commitRect: (a, b) => calls.commits.push(['rect', a, b]),
    ...extra,
  };
  return { ctx, calls, state, holder };
}

/** Есть ли точка скетча с координатами (x, y). */
function hasPoint(sk, x, y, eps = 1e-6) {
  return sk.points.some(p => near(p.x, x, eps) && near(p.y, y, eps));
}

/* ===================== P2: params after commit — chamfer ===================== */

test('P2-s1: chamfer коммит записывает снимок ДО операции и params; панель шага 0 — параметр D', () => {
  const { sk, a, b } = cornerSketch();
  const beforeJson = JSON.stringify(sk);
  const { ctx, calls, state } = makeCtx(sk, 'chamfer');
  const s = startSketchSession('chamfer', null, ctx);
  assert.ok(s);
  state.session = s;
  s.object(M.entityOf(sk, a));
  s.object(M.entityOf(sk, b));
  assert.ok(s.text('20'), 'NUMBER-шаг D принят');

  const C = state.sessionCommitted;
  assert.ok(C, 'комммит записан');
  assert.equal(C.tool, 'chamfer');
  assert.deepEqual(C.ids, [a, b]);
  assert.equal(C.params.d, 20);
  assert.equal(C.beforeJson, beforeJson, 'снимок — скетч ДО фаски');
  assert.ok(state.session && state.session !== s, 'сессия перезапущена');
  assert.equal(state.session.idx, 0);

  // панель первого шага перезапущенной сессии — параметр коммита D=20
  assert.ok(Array.isArray(calls.params) && calls.params.length === 1, 'только params коммита');
  assert.equal(calls.params[0].key, 'd');
  assert.equal(calls.params[0].value, '20');
  // подсказка сообщает о пересчёте геометрии
  assert.ok(/параметры коммита/.test(calls.cmdSet.at(-1)[1]), 'подсказка о params коммита');

  // фаска построена: точки отступа 20 от угла (0;0)
  assert.ok(hasPoint(ctx.sk, -20, 0) && hasPoint(ctx.sk, 0, 20), 'фаска D=20 построена');
});

test('P2-s2: chamfer — правка D после коммита пересобирает фаску из снимка ДО операции', () => {
  const { sk, a, b } = cornerSketch();
  const beforeJson = JSON.stringify(sk);
  const { ctx, calls, state } = makeCtx(sk, 'chamfer');
  const s = startSketchSession('chamfer', null, ctx);
  state.session = s;
  s.object(M.entityOf(sk, a));
  s.object(M.entityOf(sk, b));
  s.text('20');
  assert.ok(hasPoint(ctx.sk, -20, 0), 'фаска D=20: точка (−20;0)');

  // правка параметра коммита: D 20 → 35 (Enter в поле панели)
  calls.params.find(f => f.key === 'd').onEnter('35');
  assert.equal(state.sessionCommitted.params.d, 35, 'params обновлены');
  assert.equal(state.sessionCommitted.beforeJson, beforeJson, 'снимок ДО операции прежний');
  assert.ok(hasPoint(ctx.sk, -35, 0) && hasPoint(ctx.sk, 0, 35), 'фаска пересобрана с D=35');
  assert.ok(!hasPoint(ctx.sk, -20, 0), 'старая геометрия D=20 снята — восстановление из снимка');
  assert.equal(calls.afterEdits, 2, 'afterEdit: коммит + пересборка');
  // панель перерисована новым значением
  assert.equal(calls.params.find(f => f.key === 'd').value, '35');

  // невалидный ввод не пересобирает геометрию
  calls.params.find(f => f.key === 'd').onEnter('abc');
  assert.equal(calls.fail.length, 1, 'fail на невалидном числе');
  assert.equal(state.sessionCommitted.params.d, 35);
});

/* ===================== P2: params after commit — offsetMultiple ===================== */

test('P2-s3: offsetMultiple коммит записывает снимок и params (N/Dl/углы); панель — N, Dl, Углы', () => {
  const { sk, ids } = squareSketch();
  const beforeJson = JSON.stringify(sk);
  const { ctx, calls, state } = makeCtx(sk, 'offsetMultiple');
  const s = startSketchSession('offsetMultiple', null, ctx);
  state.session = s;
  s.object(M.entityOf(sk, ids[0]));   // контур
  assert.ok(s.text('2'), 'N=2');
  assert.ok(s.text('10'), 'Dl=10');

  const C = state.sessionCommitted;
  assert.ok(C, 'комммит записан');
  assert.equal(C.tool, 'offsetMultiple');
  assert.equal(C.entityId, ids[0]);
  assert.deepEqual(C.params, { n: 2, d: 10, corners: 'round' });
  assert.equal(C.beforeJson, beforeJson, 'снимок — скетч ДО слоёв');

  // панель первого шага перезапущенной сессии: N, Dl, Углы
  assert.deepEqual(calls.params.map(f => f.key), ['n', 'd', 'corners']);
  assert.equal(calls.params[0].value, '2');
  assert.equal(calls.params[1].value, '10');
  assert.equal(calls.params[2].value, 'round');

  // слои добавлены: исходный контур + 2 слоя
  assert.equal(loopsOf(ctx.sk).length, 3, 'loops: исходный + 2 слоя');
});

test('P2-s4: offsetMultiple — правка N/Dl/углов пересобирает слои из снимка ДО операции', () => {
  const { sk, ids } = squareSketch();
  const beforeJson = JSON.stringify(sk);
  const { ctx, calls, state } = makeCtx(sk, 'offsetMultiple');
  const s = startSketchSession('offsetMultiple', null, ctx);
  state.session = s;
  s.object(M.entityOf(sk, ids[0]));
  s.text('2');
  s.text('10');
  assert.equal(loopsOf(ctx.sk).length, 3);

  // правка Dl: 10 → 20 — число слоёв то же, геометрия пересобрана из снимка
  calls.params.find(f => f.key === 'd').onEnter('20');
  assert.equal(state.sessionCommitted.params.d, 20);
  assert.equal(state.sessionCommitted.beforeJson, beforeJson, 'снимок прежний');
  assert.equal(loopsOf(ctx.sk).length, 3, 'слоёв по-прежнему 2 + исходный');

  // правка N: 2 → 3 — слой добавлен
  calls.params.find(f => f.key === 'n').onEnter('3');
  assert.equal(state.sessionCommitted.params.n, 3);
  assert.equal(loopsOf(ctx.sk).length, 4, 'слоёв 3 + исходный');

  // правка углов: round → sharp (enum, onChange)
  calls.params.find(f => f.key === 'corners').onChange('sharp');
  assert.equal(state.sessionCommitted.params.corners, 'sharp');
  assert.equal(loopsOf(ctx.sk).length, 4, 'геометрия пересобрана с угловыми соединениями');

  // невалидный N не пересобирает
  calls.params.find(f => f.key === 'n').onEnter('0');
  assert.ok(calls.fail.length >= 1, 'fail на N < 1');
  assert.equal(state.sessionCommitted.params.n, 3);
});

/* ===================== P2: connect — комммит записан, панель не меняется ===================== */

test('P2-s5: connect коммит записывает снимок; редактируемых params нет — панель как раньше', () => {
  const sk = M.createSketch();
  const a = M.addLine(sk, M.addPoint(sk, 0, 0), M.addPoint(sk, 90, 0));
  const b = M.addLine(sk, M.addPoint(sk, 100, 10), M.addPoint(sk, 100, 80));
  const beforeJson = JSON.stringify(sk);
  const { ctx, calls, state } = makeCtx(sk, 'connect');
  const s = startSketchSession('connect', null, ctx);
  state.session = s;
  s.object(M.entityOf(sk, a));
  s.object(M.entityOf(sk, b));

  const C = state.sessionCommitted;
  assert.ok(C, 'комммит записан (единый контракт)');
  assert.equal(C.tool, 'connect');
  assert.deepEqual(C.params, {}, 'редактируемых параметров нет');
  assert.equal(C.beforeJson, beforeJson);
  // панель перезапущенной сессии — без committed-полей (их нет у connect)
  assert.equal(calls.params, null, 'панель не меняется');
  assert.ok(!calls.cmdSet.some(a => /параметры коммита/.test(String(a[1]))), 'подсказка не меняется');
  assert.ok(calls.toast.some(t => /соединены/.test(t[0])), 'тост о соединении');
});

/* ===================== P2: комммит снимается с панели при новых элементах ===================== */

test('P2-s6: комммит снимается с панели, когда сессия берёт новые элементы (шаг > 0)', () => {
  const { sk, a, b } = cornerSketch();
  const { ctx, calls, state } = makeCtx(sk, 'chamfer');
  const s = startSketchSession('chamfer', null, ctx);
  state.session = s;
  s.object(M.entityOf(sk, a));
  s.object(M.entityOf(sk, b));
  s.text('20');
  assert.ok(state.sessionCommitted, 'комммит записан');
  assert.equal(calls.params.length, 1, 'шаг 0 показывает params коммита');

  // перезапущенная сессия берёт новый элемент → комммит снимается с панели
  const s2 = state.session;
  assert.ok(s2 && s2 !== s && s2.idx === 0, 'перезапущенная сессия на шаге 0');
  s2.object(M.entityOf(ctx.sk, ctx.sk.entities[0].id));
  assert.equal(state.sessionCommitted, null, 'комммит снят с панели');
  assert.equal(calls.params, null, 'панель — поля шага (у object-шага их нет)');
});

/* ===================== P2: live ghost числовых альтернатив точечных шагов ===================== */

test('P2-s7: line — числовая альтернатива L обновляет live ghost при onChange (не только Enter)', () => {
  const sk = M.createSketch();
  const { ctx, calls, state } = makeCtx(sk, 'line');
  const s = startSketchSession('line', null, ctx);
  state.session = s;
  s.point({ x: 10, y: 20 });   // начало отрезка (шаг 0)

  const L = calls.params.find(f => f.key === 'L');
  assert.ok(L, 'поле числовой альтернативы L есть');
  L.onChange('250');           // live ввод, без Enter
  assert.equal(s.draft.L, 250, 'draft хранит введённую длину');
  assert.deepEqual(s.preview, [{ x: 10, y: 20 }, { x: 260, y: 20 }], 'ghost по введённой длине');
  assert.deepEqual(state.preview, s.preview, 'мост session → state обновляет ghost');
  assert.ok(calls.draws > 0, 'перерисовка холста');

  // движение мыши после ввода — ghost следует курсору (draft уступает курсору)
  s.cursor({ x: 500, y: 500 });
  assert.deepEqual(s.preview, [{ x: 10, y: 20 }, { x: 500, y: 500 }]);

  // Enter коммитит введённую длину
  L.onEnter('250');
  assert.deepEqual(calls.commits[0], ['line', { x: 10, y: 20 }, { x: 260, y: 20 }]);
});

test('P2-s8: rect — числовая альтернатива Ш×В обновляет live ghost при onChange', () => {
  const sk = M.createSketch();
  const { ctx, calls, state } = makeCtx(sk, 'rect');
  const s = startSketchSession('rect', 'rect2pt', ctx);
  state.session = s;
  s.point({ x: 10, y: 20 });   // угол (шаг 0)

  const wh = calls.params.find(f => f.key === 'wh');
  assert.ok(wh, 'поле числовой альтернативы Ш×В есть');
  wh.onChange('300*200');      // live ввод, без Enter
  assert.deepEqual(s.draft.wh, { w: 300, h: 200 });
  assert.deepEqual(s.preview, [   // ghost — прямоугольник (10;20)→(310;220)
    { x: 10, y: 20 }, { x: 310, y: 20 }, { x: 310, y: 220 },
    { x: 10, y: 220 }, { x: 10, y: 20 }
  ]);
  assert.deepEqual(state.preview, s.preview, 'мост session → state');

  // частичный ввод не меняет draft и ghost
  wh.onChange('300*');
  assert.deepEqual(s.draft.wh, { w: 300, h: 200 }, 'draft не испортился');
  assert.deepEqual(s.preview[2], { x: 310, y: 220 }, 'ghost прежний');

  // Enter коммитит размеры
  wh.onEnter('300*200');
  assert.deepEqual(calls.commits[0], ['rect', { x: 10, y: 20 }, { x: 310, y: 220 }]);
});
