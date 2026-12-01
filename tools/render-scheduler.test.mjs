// tools/render-scheduler.test.mjs — dirty-флаг on-demand рендера (§render3d-plan R4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { markRenderDirty, consumeRenderDirty, forceRenderDirty } from '../src/render-scheduler.js';

test('consume снимает флаг ровно один раз', () => {
  markRenderDirty();
  assert.equal(consumeRenderDirty(), true);
  assert.equal(consumeRenderDirty(), false, 'после снятия — кадры не нужны');
});

test('forceRenderDirty возвращает «нужен кадр» (после пересборок)', () => {
  forceRenderDirty();
  assert.equal(consumeRenderDirty(), true);
  assert.equal(consumeRenderDirty(), false);
});

test('несколько меток подряд — один кадр', () => {
  markRenderDirty(); markRenderDirty(); markRenderDirty();
  assert.equal(consumeRenderDirty(), true);
  assert.equal(consumeRenderDirty(), false);
});
