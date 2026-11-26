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
