/**
 * Юнит-тесты: операции с кромками детали (edgeops.js) — назначение, замена,
 * снятие; приведение контура к плоскому виду БАЗИС.
 *
 * Проверяем на РЕАЛЬНЫХ файлах model.xml (public/samples):
 *   • грани детали — по cutIndex кромок (наружный периметр / вырезы);
 *   • назначение кромки на рёбра грани;
 *   • замена облицовки по типу материала (БАЗИС §9.2);
 *   • снятие кромок.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOMParser } from 'linkedom';

globalThis.DOMParser = DOMParser;
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const { parseBazisXml } = await import('../src/parse.js');
const { edgeGroups, assignButtsTo, replaceButts, clearButts, normalizePanelContour, flatContour, buttMaterials }
  = await import('../src/sketch/edgeops.js');

function model(file) {
  const text = readFileSync(join(ROOT, 'public/samples/' + file)).toString('latin1');
  return parseBazisXml(text);
}
function panels(m) {
  const out = [];
  const walk = n => { if (!n) return; if (n.panel) out.push(n.panel); for (const c of (n.children || [])) walk(c); };
  walk(m.root);
  return out;
}
const clone = p => JSON.parse(JSON.stringify(p));

test('edgeGroups: грани детали по cutIndex кромок (MEBCOM1221.01.03)', () => {
  const m = model('MEBCOM1221.model.xml');
  const p = panels(m).find(x => (x.contour.elems || []).length === 10);
  assert.ok(p, 'панель с 10 элементами контура найдена');
  const gs = edgeGroups(p);
  assert.equal(gs.length, 2, 'грань: наружный периметр + вырез');
  assert.deepEqual(gs.map(g => g.cutIndex), [-1, 0]);
  assert.equal(gs[0].idx.length, 5, 'наружный периметр — 5 рёбер');
  assert.equal(gs[1].idx.length, 5, 'вырез — 5 рёбер');
  assert.equal(gs[0].title, 'Наружный периметр');
  assert.equal(gs[1].title, 'Вырез 1');
});

test('edgeGroups: два круглых выреза (MEBCOM1169.16.06)', () => {
  const m = model('MEBCOM1169.model.xml');
  const p = panels(m).find(x => (x.contour.elems || []).length === 16);
  assert.ok(p, 'панель с 16 элементами найдена');
  const gs = edgeGroups(p);
  assert.equal(gs.length, 3);
  assert.deepEqual(gs.map(g => g.cutIndex), [-1, 0, 1]);
  assert.deepEqual(gs.map(g => g.idx.length), [4, 6, 6]);
});

test('assignButtsTo: назначение кромки на все рёбра грани', () => {
  const m = model('MEBCOM1221.model.xml');
  const p = clone(panels(m).find(x => (x.contour.elems || []).length === 10));
  p.butts = [];
  const gs = edgeGroups(p);
  const targets = gs[0].idx.map(e => ({ elem: e, cutIndex: gs[0].cutIndex }));
  const res = assignButtsTo(p, targets, { mat: 'ПВХ 1×19', thick: 1, width: 19 });
  assert.equal(res.added, 5);
  assert.equal(p.butts.length, 5);
  assert.ok(p.butts.every(b => b.cutIndex === -1 && b.mat === 'ПВХ 1×19' && b.thick === 1 && b.width === 19));
  // длина кромки = длина ребра
  const e0 = p.contour.elems[p.butts[0].elem];
  assert.ok(Math.abs(p.butts[0].len - Math.hypot(e0.p2.x - e0.p1.x, e0.p2.y - e0.p1.y)) < 0.01);
});

test('assignButtsTo: повторное назначение заменяет кромку, а не дублирует', () => {
  const m = model('MEBCOM1221.model.xml');
  const p = clone(panels(m).find(x => (x.contour.elems || []).length === 10));
  p.butts = [];
  const gs = edgeGroups(p);
  const targets = gs[0].idx.map(e => ({ elem: e, cutIndex: gs[0].cutIndex }));
  assignButtsTo(p, targets, { mat: 'A', thick: 1, width: 19 });
  assignButtsTo(p, targets, { mat: 'B', thick: 2, width: 19 });
  assert.equal(p.butts.length, targets.length, 'кромок столько же, сколько рёбер');
  assert.ok(p.butts.every(b => b.mat === 'B' && b.thick === 2));
});

test('replaceButts: замена облицовки по типу материала (БАЗИС §9.2)', () => {
  const m = model('MEBCOM1221.model.xml');
  const p = clone(panels(m).find(x => (x.contour.elems || []).length === 10));
  const mats = buttMaterials(p);
  assert.ok(mats.length > 0, 'у панели есть материалы кромок: ' + mats.join(', '));
  const from = mats[0];
  const res = replaceButts(p, { from, mat: 'Новый', thick: 2, width: 19 });
  assert.ok(res.changed > 0);
  assert.ok(p.butts.filter(b => b.mat === from).length === 0, 'старых кромок не осталось');
  assert.equal(p.butts.filter(b => b.mat === 'Новый' && b.thick === 2).length, res.changed);
});

test('clearButts: снятие всех кромок', () => {
  const m = model('MEBCOM1221.model.xml');
  const p = clone(panels(m).find(x => (x.contour.elems || []).length === 10));
  const n = p.butts.length;
  assert.ok(n > 0);
  const res = clearButts(p);
  assert.equal(res.removed, n);
  assert.equal(p.butts.length, 0);
});

test('normalizePanelContour: вложенный контур → плоский БАЗИС, наружный первый', () => {
  // деталь с вырезом: наружный контур + вложенный список
  const p = {
    thickness: 16,
    contour: {
      ccw: true,
      elems: [
        { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } },
        { t: 'line', p1: { x: 100, y: 0 }, p2: { x: 100, y: 50 } },
        { t: 'line', p1: { x: 100, y: 50 }, p2: { x: 0, y: 50 } },
        { t: 'line', p1: { x: 0, y: 50 }, p2: { x: 0, y: 0 } },
        { t: 'list', contour: { ccw: true, elems: [
          { t: 'line', p1: { x: 20, y: 20 }, p2: { x: 40, y: 20 } },
          { t: 'line', p1: { x: 40, y: 20 }, p2: { x: 40, y: 30 } },
          { t: 'line', p1: { x: 40, y: 30 }, p2: { x: 20, y: 30 } },
          { t: 'line', p1: { x: 20, y: 30 }, p2: { x: 20, y: 20 } }
        ] } }
      ]
    },
    butts: [
      { elem: 0, cutIndex: -1, mat: 'A', thick: 1, width: 19 },
      { elem: 1, cutIndex: -1, mat: 'A', thick: 1, width: 19 },
      { elem: 5, cutIndex: 0, mat: 'B', thick: 1, width: 19 }
    ]
  };
  const res = normalizePanelContour(p);
  assert.equal(res.changed, true);
  assert.equal(p.contour.elems.length, 8, 'плоский список: 4 ребра периметра + 4 ребра выреза');
  assert.equal(p.contour.elems.some(e => e.t === 'list'), false, 'вложенных списков не осталось');
  // кромки периметра сохранены, кромка на вложенном списке — потеряна
  assert.equal(p.butts.length, 2);
  assert.ok(p.butts.every(b => Number(b.elem) < 4));
  // грани после нормализации: наружный периметр + вырез
  const gs = edgeGroups(p);
  assert.equal(gs.length, 2);
  assert.deepEqual(gs.map(g => g.cutIndex), [-1, 0]);
});

test('flatContour: плоский контур БАЗИС сохраняет индексы рёбер', () => {
  const m = model('MEBCOM1221.model.xml');
  const p = panels(m).find(x => (x.contour.elems || []).length === 10);
  const flat = flatContour(p);
  assert.equal(flat.elems.length, 10);
  assert.deepEqual(flat.map.map(m2 => m2.global), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});
