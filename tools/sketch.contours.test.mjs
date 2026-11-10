/**
 * Юнит-тесты: контуры и грани детали; принадлежность кромок (БАЗИС-формат).
 *
 * Проверяем на РЕАЛЬНЫХ файлах model.xml (public/samples):
 *   • <contour> — плоский список элементов всех контуров детали;
 *   • <butt> — ребро грани: elem (индекс в плоском списке) + cutIndex
 *     (-1 = наружный периметр, 0 = первый вырез, 1 = второй).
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
const { splitChains, faceLoops, bindButts, buttsByLoop, bazisCutIndex, loopOfCutIndex, panelLoops, flattenLoops } =
  await import('../src/sketch/contours.js');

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

test('splitChains: плоский список БАЗИС делится на цепочки по обходу', () => {
  const m = model('MEBCOM1221.model.xml');
  const p = panels(m).find(x => (x.contour.elems || []).length === 10);
  assert.ok(p, 'панель с 10 элементами контура найдена');
  const chains = splitChains(p.contour.elems);
  assert.equal(chains.length, 1, 'периметр детали — одна цепочка обхода');
  assert.ok(chains[0].closed);
  assert.deepEqual([...chains[0].idx].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
});

test('faceLoops: врезанный вырез отделяется от наружного периметра (MEBCOM1221.01.03)', () => {
  const m = model('MEBCOM1221.model.xml');
  const p = panels(m).find(x => (x.contour.elems || []).length === 10);
  const faces = faceLoops(p.contour);
  assert.equal(faces.length, 2, 'грань: наружный периметр + вырез');
  assert.equal(faces[0].cutIndex, -1);
  assert.equal(faces[1].cutIndex, 0);
  assert.deepEqual([...faces[0].idx].sort((a, b) => a - b), [0, 1, 2, 3, 4]);
  assert.deepEqual([...faces[1].idx].sort((a, b) => a - b), [5, 6, 7, 8, 9]);
});

test('faceLoops: два круглых выреза внутри (MEBCOM1169.16.06)', () => {
  const m = model('MEBCOM1169.model.xml');
  const p = panels(m).find(x => (x.contour.elems || []).length === 16);
  assert.ok(p, 'панель с 16 элементами найдена');
  const faces = faceLoops(p.contour);
  assert.equal(faces.length, 3);
  assert.deepEqual(faces.map(f => f.cutIndex), [-1, 0, 1]);
  assert.deepEqual([...faces[0].idx].sort((a, b) => a - b), [0, 1, 2, 3]);
  assert.deepEqual([...faces[1].idx].sort((a, b) => a - b), [4, 5, 6, 7, 8, 9]);
  assert.deepEqual([...faces[2].idx].sort((a, b) => a - b), [10, 11, 12, 13, 14, 15]);
});

test('bindButts: кромка принадлежит грани (elem + cutIndex согласованы)', () => {
  const m = model('MEBCOM1221.model.xml');
  const p = panels(m).find(x => (x.contour.elems || []).length === 10);
  const bound = bindButts(p);
  assert.equal(bound.length, p.butts.length);
  assert.equal(bound.filter(b => b.loop === 0).length, 5, 'наружный периметр: 5 кромок');
  assert.equal(bound.filter(b => b.loop === 1).length, 5, 'вырез: 5 кромок');
  assert.ok(bound.every(b => !b.mismatch), 'elem и cutIndex согласованы');
  assert.ok(bound.every(b => b.elem), 'у каждой кромки есть ребро');
});

test('bindButts: панель с двумя вырезами (MEBCOM1169.16.06)', () => {
  const m = model('MEBCOM1169.model.xml');
  const p = panels(m).find(x => (x.contour.elems || []).length === 16);
  const bound = bindButts(p);
  assert.equal(bound.filter(b => b.loop === 0).length, 4, 'наружный: 4 кромки');
  assert.equal(bound.filter(b => b.loop === 1).length, 6, 'вырез 1: 6 кромок');
  assert.equal(bound.filter(b => b.loop === 2).length, 6, 'вырез 2: 6 кромок');
  assert.ok(bound.every(b => !b.mismatch));
});

test('buttsByLoop: кромки сгруппированы по граням', () => {
  const m = model('MEBCOM1221.model.xml');
  const p = panels(m).find(x => (x.contour.elems || []).length === 10);
  const groups = buttsByLoop(p);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].loop, 0);
  assert.equal(groups[1].loop, 1);
  assert.equal(groups[0].items.length + groups[1].items.length, p.butts.length);
});

test('cutIndex ↔ loop: -1 → наружный, 0 → вырез 1', () => {
  assert.equal(bazisCutIndex(0), -1);
  assert.equal(bazisCutIndex(1), 0);
  assert.equal(bazisCutIndex(2), 1);
  assert.equal(loopOfCutIndex(-1), 0);
  assert.equal(loopOfCutIndex(0), 1);
  assert.equal(loopOfCutIndex(1), 2);
});

test('panelLoops/flattenLoops: вложенная структура → плоский список БАЗИС', () => {
  const line = (x1, y1, x2, y2) => ({ t: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
  const outer = { ccw: true, elems: [line(0, 0, 10, 0), line(10, 0, 0, 0)] };
  const hole = { ccw: false, elems: [line(2, 2, 4, 2), line(4, 2, 2, 2)] };
  const nested = { ccw: true, elems: [...outer.elems, { t: 'list', contour: hole }] };
  const loops = panelLoops({ contour: nested });
  assert.equal(loops.length, 2);
  assert.equal(loops[0].loop, 0);
  assert.equal(loops[0].elems.length, 2);
  assert.equal(loops[1].loop, 1);
  assert.equal(loops[1].elems.length, 2);
  const flat = flattenLoops(loops);
  assert.equal(flat.elems.length, 4);
  assert.deepEqual(flat.map.map(x => x.global), [0, 1, 2, 3]);
  assert.deepEqual(flat.map.map(x => x.loop), [0, 0, 1, 1]);
});
