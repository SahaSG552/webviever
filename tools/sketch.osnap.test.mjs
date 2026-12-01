/**
 * Тесты osnap-движка v2 (Ф4) — компаратор приоритетов по контракту Rhino 8
 * (research/rhino_gumball_and_snaps.md §2.4) и поведение pick-box/гистерезиса.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  OSNAP, snapEventBetter, pickOsnap, snapEvent, secondaryModes, dragSuppress,
  OSNAP_PICKBOX_PX, OSNAP_DRAG_THRESHOLD_MS
} from '../src/sketch/osnap.js';

const ev = (mode, distPx, extra = {}) => ({ mode, distPx, x: 0, y: 0, ...extra });

test('правило 1: пустой режим проигрывает любому', () => {
  assert.equal(snapEventBetter(ev(OSNAP.END, 10), ev(OSNAP.NONE, 0)), true);
  assert.equal(snapEventBetter(ev(OSNAP.NONE, 0), ev(OSNAP.END, 10)), false);
  assert.equal(snapEventBetter(null, ev(OSNAP.END, 10)), false);
  assert.equal(snapEventBetter(ev(OSNAP.END, 10), null), true);
});

test('правило 2: режимы сильнее Center важнее расстояния', () => {
  // End дальше, но бьет Near — без сравнения расстояний
  assert.equal(snapEventBetter(ev(OSNAP.END, 12), ev(OSNAP.NEAR, 1)), true);
  assert.equal(snapEventBetter(ev(OSNAP.NEAR, 1), ev(OSNAP.END, 12)), false);
  // Midpoint бьет Center на любом расстоянии
  assert.equal(snapEventBetter(ev(OSNAP.MIDPOINT, 13), ev(OSNAP.CENTER, 0.5)), true);
  // Center против Near — по числовому биту (Center=0x20 < Near... нет: Near=0x2)
  assert.equal(snapEventBetter(ev(OSNAP.CENTER, 5), ev(OSNAP.NEAR, 5)), false);
});

test('правило 4: расстояние с гистерезисом ±5 %', () => {
  // 4.8 vs 5.0 — в пределах 5 % → «равны», дальше по биту; равные биты → прежний (b)
  assert.equal(snapEventBetter(ev(OSNAP.END, 4.8), ev(OSNAP.END, 5)), false);
  // 4.0 vs 5.0 — за гистерезисом → побеждает более близкий
  assert.equal(snapEventBetter(ev(OSNAP.END, 4), ev(OSNAP.END, 5)), true);
  assert.equal(snapEventBetter(ev(OSNAP.END, 5), ev(OSNAP.END, 4)), false);
  // невалидное расстояние проигрывает валидному
  assert.equal(snapEventBetter(ev(OSNAP.END, 3), ev(OSNAP.END, NaN)), true);
});

test('правила 4→10–11: расстояние раньше режима; при равенстве End бьет Perp/Tan, меньше бит — сильнее', () => {
  // расстояния различаются за гистерезисом → ближе важнее режима (правило 4 раньше)
  assert.equal(snapEventBetter(ev(OSNAP.END, 10), ev(OSNAP.PERPENDICULAR, 1)), false);
  // расстояния в гистерезисе → правило 10: End бьет Perpendicular/Tangent
  assert.equal(snapEventBetter(ev(OSNAP.END, 1), ev(OSNAP.PERPENDICULAR, 1.02)), true);
  assert.equal(snapEventBetter(ev(OSNAP.END, 1), ev(OSNAP.TANGENT, 1.02)), true);
  // правило 11: меньше бит — сильнее (при равных расстояниях)
  assert.equal(snapEventBetter(ev(OSNAP.QUADRANT, 1), ev(OSNAP.MIDPOINT, 1.02)), true);
  assert.equal(snapEventBetter(ev(OSNAP.MIDPOINT, 1), ev(OSNAP.QUADRANT, 1.02)), false);
  // INTERSECTION (0x2000) < END (0x20000) — меньший бит сильнее
  assert.equal(snapEventBetter(ev(OSNAP.INTERSECTION, 1), ev(OSNAP.END, 1.02)), true);
});

test('pickOsnap: pick-box в пикселях, по умолчанию 13', () => {
  assert.equal(OSNAP_PICKBOX_PX, 13);
  const project = q => ({ x: q.x, y: q.y });   // 1:1
  const cands = [{ x: 20, y: 0, kind: 'endpoint' }, { x: 47, y: 0, kind: 'midpoint' }];
  // оба дальше 13px от курсора → null
  assert.equal(pickOsnap(cands, { x: 5, y: 0 }, project), null);
  // расстояния равны (12 и 12... нет: 15 и 12) → midpoint ближе и в box
  const r = pickOsnap(cands, { x: 35, y: 0 }, project);
  assert.equal(r.kind, 'midpoint');
  // ровно на границе (d == 13) — захватывается
  const r2 = pickOsnap([{ x: 48, y: 0, kind: 'endpoint' }], { x: 35, y: 0 }, project);
  assert.equal(r2.kind, 'endpoint');
  // за границей (d = 14) — нет
  assert.equal(pickOsnap([{ x: 49, y: 0, kind: 'endpoint' }], { x: 35, y: 0 }, project), null);
});

test('pickOsnap: гистерезис против удержанной привязки — маркер не дёргается', () => {
  const project = q => ({ x: q.x, y: q.y });
  const cands = [
    { x: 0, y: 0, kind: 'endpoint' },      // d=4.9
    { x: 10, y: 0, kind: 'endpoint' }      // d=5.0
  ];
  const p = { x: 4.95, y: 0 };
  // без удержанной — берётся ближайший (первый)
  assert.equal(pickOsnap(cands, p, project, { on: { endpoint: true } }).x, 0);
  // удержана ВТОРАЯ точка: первая ближе на 0.1 (< 5 %) → удержание сохраняется
  const held = { ...snapEvent(cands[1], 0), x: 10, y: 0 };
  assert.equal(pickOsnap(cands, p, project, { prev: held }).x, 10);
  // первая significantly ближе (за гистерезисом) → переход
  const p2 = { x: 3, y: 0 };
  assert.equal(pickOsnap(cands, p2, project, { prev: held }).x, 0);
});

test('pickOsnap: one-shot (on) перекрывает постоянный набор', () => {
  const project = q => ({ x: q.x, y: q.y });
  const cands = [
    { x: 0, y: 0, kind: 'midpoint' },
    { x: 3, y: 0, kind: 'endpoint' }
  ];
  const p = { x: 1, y: 0 };
  // постоянные (полный набор) — midpoint ближе
  assert.equal(pickOsnap(cands, p, project, { on: { midpoint: true, endpoint: true } }).kind, 'midpoint');
  // one-shot F8 — только середина; Ctrl — только конец/центр/пересечение
  assert.equal(pickOsnap(cands, p, project, { on: { midpoint: true } }).kind, 'midpoint');
  assert.equal(pickOsnap(cands, p, project, { on: { endpoint: true, center: true, intersect: true } }).kind, 'endpoint');
});

test('secondaryModes: та же точка — другие режимы', () => {
  const project = q => ({ x: q.x, y: q.y });
  const best = { ...snapEvent({ kind: 'endpoint', x: 5, y: 5 }, 1) };
  const cands = [
    { x: 5, y: 5, kind: 'point' },        // та же точка → вторичный
    { x: 5.0000001, y: 5, kind: 'point' },// в допуске 1e-6 → вторичный
    { x: 6, y: 5, kind: 'point' },        // другая точка
    { x: 5, y: 5, kind: 'endpoint' }      // тот же режим — не дублируется
  ];
  const m = secondaryModes(best, cands, project);
  assert.deepEqual(m, [OSNAP.POINT]);
});

test('dragSuppress: порог 0,25 с', () => {
  assert.equal(OSNAP_DRAG_THRESHOLD_MS, 250);
  assert.equal(dragSuppress(1000, 1100), true);   // 100 мс — подавить
  assert.equal(dragSuppress(1000, 1300), false);  // 300 мс — привязка работает
  assert.equal(dragSuppress(null, 9999), false);  // не drag — не подавлять
});
