// Тесты сторожа BREP-воркера (src/brep-watchdog.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWatchdog } from '../src/brep-watchdog.js';

/** Фейковый планировщик: таймеры исполняются только вручную tick(). */
function fakeScheduler() {
  const timers = new Map();
  let nextId = 1;
  let seqOrder = 0;
  return {
    timers,
    schedule(fn, ms) { const id = nextId++; timers.set(id, { fn, ms, order: seqOrder++ }); return id; },
    cancel(id) { timers.delete(id); },
    /** Исполнить все таймеры, чей срок истёк, в порядке назначения.
     *  Отменённый до своего хода таймер не срабатывает — как setTimeout. */
    tick(ms) {
      const ids = [...timers.entries()].filter(([, x]) => x.ms <= ms).sort((a, b) => a[1].order - b[1].order).map(([id]) => id);
      for (const id of ids) {
        const t = timers.get(id);
        if (!t) continue; // отменён внутри предыдущего обработчика
        timers.delete(id);
        t.fn();
      }
    },
    get size() { return timers.size; },
  };
}

test('watchdog: setteled вызов не срабатывает по таймауту', () => {
  const sch = fakeScheduler();
  let fired = 0;
  const wd = createWatchdog({ timeoutMs: 120000, onExpire: () => fired++, schedule: sch.schedule, cancel: sch.cancel });
  wd.arm(1, 'buildPanel');
  assert.equal(wd.size, 1);
  assert.ok(wd.settle(1));
  sch.tick(120000);
  assert.equal(fired, 0);
  assert.equal(wd.size, 0);
});

test('watchdog: истечение — onExpire с истёкшим и остальными зависшими, всё очищено', () => {
  const sch = fakeScheduler();
  const events = [];
  const wd = createWatchdog({ timeoutMs: 1000, onExpire: (e) => events.push(e), schedule: sch.schedule, cancel: sch.cancel });
  wd.arm(1, 'buildPanel');
  wd.arm(2, 'exportStep');
  wd.settle(2); // второй успел ответить
  sch.tick(1000);
  assert.equal(events.length, 1);
  assert.equal(events[0].id, 1);
  assert.equal(events[0].label, 'buildPanel');
  assert.deepEqual(events[0].rest, []);
  assert.equal(wd.size, 0);
  // другие вызовы не остались в планировщике (тот же таймер одинакового срока
  // мог остаться у второго arm — settle уже снял его)
  assert.equal(sch.size, 0);
});

test('watchdog: при истечении одного остальные тоже уходят в onExpire.rest', () => {
  const sch = fakeScheduler();
  let event = null;
  const wd = createWatchdog({ timeoutMs: 500, onExpire: (e) => { event = e; }, schedule: sch.schedule, cancel: sch.cancel });
  wd.arm(7, 'a');
  wd.arm(8, 'b');
  sch.tick(500);
  assert.equal(event.id, 7);
  assert.deepEqual(event.rest, [{ id: 8, label: 'b' }]);
  assert.equal(wd.size, 0);
});

test('watchdog: clear снимает все таймеры без события', () => {
  const sch = fakeScheduler();
  let fired = 0;
  const wd = createWatchdog({ timeoutMs: 100, onExpire: () => fired++, schedule: sch.schedule, cancel: sch.cancel });
  wd.arm(1, 'x');
  wd.arm(2, 'y');
  wd.clear();
  sch.tick(200);
  assert.equal(fired, 0);
  assert.equal(wd.size, 0);
});

test('watchdog: повторный arm того же id — без дублей таймеров', () => {
  const sch = fakeScheduler();
  let fired = 0;
  const wd = createWatchdog({ timeoutMs: 100, onExpire: () => fired++, schedule: sch.schedule, cancel: sch.cancel });
  wd.arm(1, 'buildPanel');
  wd.arm(1, 'buildPanel'); // тот же вызов пере-arm-нут — старый отсчёт снят
  sch.tick(200);
  assert.equal(fired, 1);
});
