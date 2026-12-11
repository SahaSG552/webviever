// Тесты GPU-id picking (§render3d-plan R7): кодек id↔цвет, пул id на сессию.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idToColor, colorToId, GpuPicker } from '../src/pickgpu.js';

test('idToColor/colorToId: кодек обратим на всём диапазоне 24 бит', () => {
  for (const id of [1, 2, 255, 256, 65535, 65536, 1234567, 0xffffff]) {
    const [r, g, b] = idToColor(id);
    assert.ok(r > 0 || g > 0 || b > 0, 'id не кодируется нулём (фон): ' + id);
    assert.equal(colorToId(r, g, b), id);
  }
});

test('idToColor: id 0 и отрицательные зажимаются в 1 (0 — фон)', () => {
  assert.deepEqual(idToColor(0), [1, 0, 0]);
  assert.deepEqual(idToColor(-5), [1, 0, 0]);
  assert.equal(colorToId(0, 0, 0), 0);
});

test('GpuPicker: стабильные id по uid и обратное отображение', () => {
  const p = new GpuPicker(null, {});
  const a = p.idFor('42'), b = p.idFor('42'), c = p.idFor('43');
  assert.equal(a, b, 'тот же uid — тот же id');
  assert.notEqual(a, c, 'разные uid — разные id');
  assert.ok(a >= 1 && c >= 1, 'id с 1 (0 — фон)');
  assert.equal(p.uidFor(a), '42');
  assert.equal(p.uidFor(c), '43');
  assert.equal(p.uidFor(0), null, 'фон — не узел');
  assert.equal(p.uidFor(999999), null, 'неизвестный id — null');
});

test('GpuPicker: без THREE/root — null (фолбэк на рейкаст)', () => {
  const p = new GpuPicker(null, { getRoot: () => null });
  assert.equal(p.pickAt(10, 10, {}, {}), null);
  assert.equal(p.lastOk, false, 'perf3d(b): неуспешный проход — lastOk=false (вызывающий падает в рейкаст)');
});
