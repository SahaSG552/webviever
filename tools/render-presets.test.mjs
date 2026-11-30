// tools/render-presets.test.mjs — пресеты материалов (M4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderPreset, applyPreset } from '../src/ops/render-presets.js';

test('M4: стекло — прозрачно, без металла', () => {
  const p = renderPreset('Стекло закаленное 4мм прозрачное');
  assert.equal(p.kind, 'glass');
  assert.ok(p.transparent && p.opacity < 0.5 && p.roughness < 0.2);
});

test('M4: зеркало — металлик, почти без шероховатости', () => {
  const p = renderPreset('Зеркало Люнс 3мм');
  assert.equal(p.kind, 'mirror');
  assert.equal(p.metalness, 1);
  assert.ok(p.roughness < 0.1);
});

test('M4: металл по ключевым словам', () => {
  for (const n of ['Металл: труба 20х20', 'Полкодержатель хром', 'Направляющая алюминиевая']) {
    assert.equal(renderPreset(n).kind, 'metal', n);
  }
});

test('M4: дерево/ЛДСП — матовый диэлектрик (умолчание)', () => {
  for (const n of ['ЛДСП 16мм ultradecor 8685BS Белый снег', 'МДФ фасадный', 'Шпон дуб', '']) {
    const p = renderPreset(n);
    assert.equal(p.kind, 'wood', n);
    assert.equal(p.metalness, 0);
    assert.equal(p.opacity, 1);
  }
});

test('M4: кромка ПВХ — не стекло и не металл', () => {
  const p = renderPreset('1*19 pv 2250 (белый гладкий)');
  assert.equal(p.kind, 'wood');
});

test('M4: applyPreset пишет свойства в материал', () => {
  const m = { roughness: 1, metalness: 0, opacity: 1, transparent: false };
  const p = applyPreset(m, 'Стекло 4мм');
  assert.equal(p.kind, 'glass');
  assert.equal(m.transparent, true);
  assert.equal(m.roughness, p.roughness);
  assert.equal(m.opacity, p.opacity);
});
