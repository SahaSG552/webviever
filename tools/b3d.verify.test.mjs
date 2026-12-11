// tools/b3d.verify.test.mjs - verifyB3dRoundTrip must compare contour
// coordinates, not only element types and counts.
// ASCII-only on purpose: no encoding surprises in any editor.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { saveB3dBytes, verifyB3dRoundTrip } from '../src/b3d/save.js';
import { testModel } from './native-fixture.mjs';

function firstPanel(model) {
  let hit = null;
  const walk = (n) => {
    if (!n || hit) return;
    if (n.panel && n.panel.contour) { hit = n; return; }
    for (const c of n.children || []) walk(c);
  };
  walk(model.root);
  return hit;
}

test('verify: untouched model passes round-trip', () => {
  const model = testModel();
  const { bytes } = saveB3dBytes(model, { name: 'verify.b3d' });
  const res = verifyB3dRoundTrip(model, bytes);
  assert.equal(res.ok, true, res.errors.join('; '));
});

test('verify: contour shifted by 5 mm after writing is an error', () => {
  const model = testModel();
  const { bytes } = saveB3dBytes(model, { name: 'verify.b3d' });
  // The saved file holds the ORIGINAL contour, the model now differs: a writer
  // that lost the shift must be caught here.
  const panel = firstPanel(model);
  for (const e of panel.panel.contour.elems) { e.p1.x += 5; e.p2.x += 5; }
  const res = verifyB3dRoundTrip(model, bytes);
  assert.equal(res.ok, false, 'shifted contour must fail verification');
  assert.ok(res.errors.some((e) => e.includes('contour')), res.errors.join('; '));
});

test('verify: groove profile shifted by 1 mm is an error', () => {
  const model = testModel();
  const { bytes } = saveB3dBytes(model, { name: 'verify.b3d' });
  const panel = firstPanel(model);
  const prof = panel.panel.cuts[0].prof.elems;
  for (const e of prof) { e.p1.y += 1; e.p2.y += 1; }
  const res = verifyB3dRoundTrip(model, bytes);
  assert.equal(res.ok, false, 'shifted groove profile must fail verification');
  assert.ok(res.errors.some((e) => e.includes('prof')), res.errors.join('; '));
});
