// Тесты наблюдения за диском (src/scripts/fs-watch.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFsWatch, debounceChange } from '../src/scripts/fs-watch.js';

/** Фейковый FileSystemObserver: перехватывает callback из конструктора. */
function fakeObserverCtor() {
  const instances = [];
  class FakeObserver {
    constructor(cb) { this.cb = cb; this.observed = []; instances.push(this); }
    observe(handle) { this.observed.push(handle); }
    disconnect() { this.disconnected = true; }
  }
  return { FakeObserver, instances };
}

/** Фейковые таймеры: tick(ms) исполняет накопленные setTimeout-ы. */
function fakeTimers() {
  const q = [];
  let seq = 0;
  return {
    q,
    schedule(fn, ms) { const id = ++seq; q.push({ fn, ms, order: id }); return id; },
    cancel(id) { const i = q.findIndex((x) => x.order === id); if (i >= 0) q.splice(i, 1); },
    tick(ms) {
      for (const t of [...q].filter((x) => x.ms <= ms).sort((a, b) => a.order - b.order)) {
        t.cancelled !== true && t.fn();
      }
    },
  };
}

test('fs-watch: событие диска → дедебаунс → один onChange', async () => {
  const { FakeObserver, instances } = fakeObserverCtor();
  const ft = fakeTimers();
  const fired = [];
  const fw = createFsWatch({ Observer: FakeObserver, debounceMs: 1000, onChange: (k) => fired.push(k), schedule: ft.schedule, cancel: ft.cancel });
  const handle = { name: 'Скрипты' };
  assert.equal(fw.watch('e:/скрипты', handle), true);
  // пачка событий: три callback подряд — окно тишины сдвигается, fire один
  instances[0].cb([{ type: 'appeared' }]);
  instances[0].cb([{ type: 'modified' }]);
  instances[0].cb([{ type: 'disappeared' }]);
  ft.tick(500);
  assert.equal(fired.length, 0, 'окно тишины ещё не истекло (дедебаунс сдвигался)');
  ft.tick(1000);
  assert.deepEqual(fired, ['e:/скрипты']);
  fw.stopAll();
});

test('fs-watch: unwatch гасит и наблюдателя, и незакрывшееся окно дедебаунса', async () => {
  const { FakeObserver, instances } = fakeObserverCtor();
  const ft = fakeTimers();
  let fired = 0;
  const fw = createFsWatch({ Observer: FakeObserver, debounceMs: 500, onChange: () => fired++, schedule: ft.schedule, cancel: ft.cancel });
  fw.watch('k', { name: 'x' });
  instances[0].cb([{ type: 'appeared' }]);
  fw.unwatch('k');
  assert.ok(instances[0].disconnected);
  ft.tick(1000);
  assert.equal(fired, 0, 'после unwatch onChange не стреляет');
  assert.equal(fw.watching('k'), false);
});

test('fs-watch: без FileSystemObserver watch возвращает false (поведение прежнее)', () => {
  const fw = createFsWatch({ Observer: null, onChange: () => {} });
  assert.equal(fw.watch('k', { name: 'x' }), false);
  assert.equal(fw.count(), 0);
});

test('fs-watch: повторное watch того же key заменяет наблюдателя', () => {
  const { FakeObserver, instances } = fakeObserverCtor();
  const fw = createFsWatch({ Observer: FakeObserver, debounceMs: 10, onChange: () => {}, schedule: (f) => f(), cancel: () => {} });
  fw.watch('k', { name: 'a' });
  fw.watch('k', { name: 'b' });
  assert.equal(instances.length, 2);
  assert.ok(instances[0].disconnected, 'первый отсоединён');
  assert.equal(fw.count(), 1);
  fw.stopAll();
});

test('debounceChange: сдвиг окна при каждом событии, fire один раз', () => {
  const ft = fakeTimers();
  let fired = 0;
  const timers = new Map();
  debounceChange(timers, 'k', 100, () => fired++, ft.schedule, ft.cancel);
  ft.tick(99); debounceChange(timers, 'k', 100, () => fired++, ft.schedule, ft.cancel);
  ft.tick(99); debounceChange(timers, 'k', 100, () => fired++, ft.schedule, ft.cancel);
  ft.tick(100);
  assert.equal(fired, 1);
  assert.equal(timers.size, 0);
});

// ─────────────── rescanGate: антишторм фоновых ресканов папки ───────────────

import { createRescanGate } from '../src/scripts/fs-watch.js';

/** Фейковые часы: time(ms) двигает время, без реального ожидания. */
function fakeClock() {
  let t = 1000;
  return { now: () => t, advance: (ms) => { t += ms; } };
}

test('rescanGate: волна событий → один скан; повторы в кулдауне — один хвост', async () => {
  const clock = fakeClock();
  const ft = fakeTimers();
  let scans = 0;
  const gate = createRescanGate({
    cooldownMs: 30000,
    fire: async () => { scans++; },
    now: clock.now,
    schedule: ft.schedule,
    cancel: ft.cancel,
  });
  // волна из 5 событий с интервалом 1 с: первый стартует, остальные в кулдауне
  for (let i = 0; i < 5; i++) { gate.event(); clock.advance(1000); }
  await new Promise((r) => setTimeout(r, 0)); // скан асинхронный
  assert.equal(scans, 1, 'первая волна = один скан');
  // хвостовой таймер стоит; до кулдауна сканов больше нет
  assert.equal(ft.q.length, 1, 'хвост запланирован');
  clock.advance(10000); ft.tick(10000);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(scans, 1, 'внутри кулдауна сканов нет');
  // хвост сработал по истечении кулдауна — ровно один дополнительный скан
  clock.advance(30000); ft.tick(30000);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(scans, 2, 'хвост = ровно один скан после кулдауна');
  gate.dispose();
});

test('rescanGate: события во время скана → один хвост, не мгновенный (кулдаун)', async () => {
  const clock = fakeClock();
  const ft = fakeTimers();
  let resolveScan;
  let scans = 0;
  const gate = createRescanGate({
    cooldownMs: 30000,
    fire: () => new Promise((r) => { scans++; resolveScan = r; }),
    now: clock.now,
    schedule: ft.schedule,
    cancel: ft.cancel,
  });
  gate.event();
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(gate.state().busy, 'скан в полёте');
  gate.event(); gate.event(); // два события во время скана → один хвост
  assert.equal(gate.state().queued, true, 'хвост помечен');
  resolveScan();
  await new Promise((r) => setTimeout(r, 0));
  // lastAt = начало скана; кулдаун не вышел → хвост уходит в таймер, не стартует
  assert.equal(scans, 1, 'хвост не стартует мгновенно (кулдаун)');
  assert.equal(ft.q.length, 1, 'хвостовой таймер стоит');
  gate.dispose();
});

test('rescanGate: ошибка fire гасится, шлюз остаётся рабочим', async () => {
  const clock = fakeClock();
  let scans = 0;
  const gate = createRescanGate({
    cooldownMs: 0,
    fire: async () => { scans++; if (scans === 1) throw new Error('доступ потерян'); },
    now: clock.now,
  });
  gate.event();
  await new Promise((r) => setTimeout(r, 0));
  gate.event(); // после падения шлюз снова принимает события
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(scans, 2);
  gate.dispose();
});
