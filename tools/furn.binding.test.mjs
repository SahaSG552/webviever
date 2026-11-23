// tools/furn.binding.test.mjs — отверстия принадлежат фурнитуре, а не панели.
//
// Узел fastener — владелец присадки: panel.holes с h.fast = UID. Перенос
// крепежа обязан пересчитать его отверстия (redrillFastener), не затерев
// отверстия других крепежей на тех же панелях.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseContainer, inflatePayload } from '../src/b3d/container.js';
import { parseRecords } from '../src/b3d/records.js';
import { toViewerModel } from '../src/b3d/adapter.js';
import { redrillFastener } from '../src/scripts/adopt-drill.js';
import { validateFurniture } from '../src/furn/validate.js';

const ROOT = path.resolve(import.meta.dirname, '..');

function loadModel(file) {
  const buf = new Uint8Array(fs.readFileSync(file));
  const c = parseContainer(buf);
  return inflatePayload(buf, c.payloadStart, c.payloadEnd)
    .then((payload) => toViewerModel(parseRecords(payload).roots).root);
}

function allNodes(root) {
  const out = [];
  const walk = (n) => { out.push(n); for (const c of n.children || []) walk(c); };
  walk(root);
  return out;
}

function holesOf(root, uid) {
  const id = String(uid);
  const out = [];
  const walk = (n) => {
    for (const h of n.panel?.holes || []) {
      if (h.fast != null && String(h.fast) === id) {
        out.push({ panel: n.uid, x: h.x, y: h.y, z: h.z, d: h.d, depth: h.depth });
      }
    }
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return out.sort((a, b) => a.panel - b.panel || a.x - b.x || a.y - b.y || a.z - b.z);
}

function allHoleCount(root) {
  let n = 0;
  const walk = (x) => { n += (x.panel?.holes || []).length; for (const c of x.children || []) walk(c); };
  walk(root);
  return n;
}

test('redrillFastener: присадка едет с фурнитурой, чужие отверстия не теряются', async () => {
  const root = await loadModel(path.join(ROOT, 'public', 'samples', 'MEBCOM1221.b3d'));
  const fast = allNodes(root).find((n) => n.type === 'fastener' && n.fast?.drill?.length);
  assert.ok(fast, 'в модели есть параметрический крепёж');

  const before = holesOf(root, fast.uid);
  const totalBefore = allHoleCount(root);
  assert.ok(before.length > 0, 'у крепежа есть отверстия');

  fast.pos.x += 10;
  const changed = redrillFastener(root, fast.uid);
  assert.ok(changed > 0, 'затронуты панели с присадкой');

  const after = holesOf(root, fast.uid);
  assert.equal(after.length, before.length, 'число отверстий крепежа сохранилось');
  assert.equal(allHoleCount(root), totalBefore, 'отверстия других крепежей не затёрты');
  assert.ok(!after.every((h, i) => h.x === before[i].x && h.y === before[i].y && h.z === before[i].z),
    'хотя бы одно отверстие сдвинулось вместе с крепежом');

  fast.pos.x -= 10;
  redrillFastener(root, fast.uid);
  const restored = holesOf(root, fast.uid);
  assert.equal(restored.length, before.length);
  for (let i = 0; i < before.length; i++) {
    for (const k of ['x', 'y', 'z', 'd', 'depth']) {
      assert.ok(Math.abs(Number(restored[i][k]) - Number(before[i][k])) < 0.001,
        `${k}[${i}]: ${restored[i][k]} ≠ ${before[i][k]}`);
    }
  }
});

test('redrillFastener: унесённая фурнитура помечается «формы не попали в панель»', async () => {
  const root = await loadModel(path.join(ROOT, 'public', 'samples', 'MEBCOM1221.b3d'));
  const fast = allNodes(root).find((n) => n.type === 'fastener' && (n.fast?.drill?.length || 0) > 2);
  assert.ok(fast, 'в модели есть крепёж с несколькими формами');
  fast.pos.x += 500;                     // часть форм уходит мимо панели
  redrillFastener(root, fast.uid);
  assert.ok((fast._lostParts || []).length > 0, 'потерянные формы записаны на крепеже');
  validateFurniture(root);
  const left = holesOf(root, fast.uid).length;
  assert.equal(fast._fastHealth.status, left ? 'warning' : 'error');
  if (left) assert.equal(fast._fastHealth.code, 'lost-parts');
});
