import test from 'node:test';
import assert from 'node:assert/strict';
import { runDesignLint } from './design-lint.mjs';

test('design-lint: tokens, icons, and app.css pass all rules', () => {
  const res = runDesignLint();
  assert.equal(res.ok, true, res.errors.join('\n'));
  assert.ok(res.stats.totalIcons >= 200, `expected >= 200 icons, got ${res.stats.totalIcons}`);
});
