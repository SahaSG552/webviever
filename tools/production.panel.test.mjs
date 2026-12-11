// tools/production.panel.test.mjs - "Производство" launcher panel:
// two actions (Раскрой / ЧПУ) wired to injected openers; panel icon registered.
// ASCII-only assertions for titles would be meaningless for Russian labels,
// so label checks use includes() on the two required words.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHTML } from 'linkedom';

import { buildProductionEl, PRODUCTION_PANEL_ID } from '../src/production/ui.js';
import { PANEL_ICONS, panelIconName, icon } from '../src/ui/design/icons.js';

async function makeDoc() {
  const LT = String.fromCharCode(60);
  const gt = String.fromCharCode(62);
  const { document } = parseHTML(LT + '!doctype html' + gt + LT + 'html' + gt + LT + 'head' + gt + LT + '/head' + gt + LT + 'body' + gt + LT + '/body' + gt + LT + '/html' + gt);
  globalThis.document = document;
  return document;
}

test('production panel: two buttons with Раскрой and ЧПУ labels', async () => {
  await makeDoc();
  const el = buildProductionEl({ onNesting: () => {}, onCam: () => {} });
  const text = el.textContent;
  assert.ok(text.includes('Раскрой'), 'nesting button present');
  assert.ok(text.includes('ЧПУ'), 'cam button present');
  const buttons = el.querySelectorAll('button');
  assert.equal(buttons.length, 2, 'exactly two action buttons');
});

test('production panel: buttons call their openers', async () => {
  await makeDoc();
  const calls = [];
  const el = buildProductionEl({
    onNesting: () => calls.push('nesting'),
    onCam: () => calls.push('cam'),
  });
  const buttons = [...el.querySelectorAll('button')];
  for (const b of buttons) {
    if (typeof b.click === 'function') b.click();
    else b.dispatchEvent(new globalThis.document.defaultView.Event('click'));
  }
  assert.deepEqual(calls.sort(), ['cam', 'nesting']);
});

test('production panel: icon registered for the panel id', () => {
  assert.equal(PRODUCTION_PANEL_ID, 'production');
  assert.ok(PANEL_ICONS.production, 'PANEL_ICONS has production');
  assert.equal(panelIconName('production'), PANEL_ICONS.production);
  assert.match(icon(panelIconName('production')), /<svg/, 'icon renders');
});
