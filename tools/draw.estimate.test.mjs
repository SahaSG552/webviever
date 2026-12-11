// tools/draw.estimate.test.mjs — смета: честные null-цены, округление строк.
// Синтетика: панель с ценой за м², кромка без цены (total null, unpriced),
// фурнитура за шт, профиль за м; итоги сходятся с суммой округлённых строк.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectDrawing } from '../src/draw/collect.js';
import { buildEstimate, fmtMoney } from '../src/draw/estimate.js';

const FIELDS = ['ID_M', 'ARTICLE', 'NAME', 'PRICE', 'MEASURE', 'GROUP_TYPE', 'THICKNESS', 'WIDTH'];
const materialsDb = {
  fields: FIELDS,
  rows: [
    // листовой с ценой за м²
    ['1', 'ART1', 'ЛДСП 16мм Тест', '1000.00', 'кв. м', '2', '16.00', '2050.00'],
    // кромка без цены (как 2120/2120 в реальной базе)
    ['2', 'EDGE1', 'Кромка белая 1х19', '0.00', 'м', '3', '1.00', '19.00'],
    // фурнитура с ценой за шт
    ['3', 'SCR1', 'Евровинт 7х50', '10.00', 'шт', '4', '', ''],
    // погонный профиль с ценой за м
    ['4', 'PROF1', 'Профиль алюминиевый', '500.00', 'м', '2', '', ''],
    // листовой без цены и без пары в модели — не должен всплыть сам
    ['5', 'ART9', 'ЛДСП 16мм Чужая', '0.00', 'кв.м', '2', '16.00', '2050.00'],
  ],
};

const q = { x: 0, y: 0, z: 0, w: 1 };
const rect = (w, h) => ({
  ccw: true,
  elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: w, y: 0 } },
    { t: 'line', p1: { x: w, y: 0 }, p2: { x: 0, y: h } },
    { t: 'line', p1: { x: w, y: h }, p2: { x: 0, y: h } },
    { t: 'line', p1: { x: 0, y: h }, p2: { x: 0, y: 0 } },
  ],
});

function model() {
  const panelNode = (uid, name) => ({
    uid, type: 'panel', name, desig: 'D1', pos: { x: 0, y: 0, z: 0 }, quat: q, children: [],
    panel: {
      thickness: 16, mat: 'ЛДСП 16мм Тест', matArt: 'ART1', contour: rect(600, 400),
      butts: [
        { elem: 0, cutIndex: -1, mat: 'Кромка белая 1х19', matArt: 'EDGE1', thick: 1, width: 19, len: 600 },
        { elem: 1, cutIndex: -1, mat: 'Кромка белая 1х19', matArt: 'EDGE1', thick: 1, width: 19, len: 400 },
      ],
      holes: [], cuts: [],
    },
  });
  const profNode = {
    uid: 50, type: 'body', name: 'Профиль', desig: 'P1', pos: { x: 0, y: 0, z: 0 }, quat: q, children: [],
    body: { mat: 'Профиль алюминиевый', thick: 1500, contour: rect(20, 20) },
  };
  const fastNode = (uid) => ({
    uid, type: 'fastener', name: 'Евровинт 7х50', artPos: 'SCR1',
    pos: { x: 0, y: 0, z: 0 }, quat: q, children: [],
    fast: { mat: '', art: 'SCR1', name: 'Евровинт 7х50', drill: [] },
  });
  return {
    article: {},
    root: {
      uid: 1, type: 'root', children: [
        panelNode(2, 'Бок'), panelNode(3, 'Бок'),
        profNode, profNode && { ...profNode, uid: 51 },
        fastNode(60), fastNode(61), fastNode(62), fastNode(63),
        fastNode(64), fastNode(65), fastNode(66), fastNode(67),
      ],
    },
  };
}

test('estimate: панель за м², кромка без цены, фурнитура за шт, профиль за м', () => {
  const doc = collectDrawing(model());
  assert.equal(doc.parts.length, 1);
  assert.equal(doc.parts[0].qty, 2);
  const est = buildEstimate(doc, { materialsDb });

  const panel = est.lines.find((l) => l.kind === 'panel');
  assert.equal(panel.unit, 'м²');
  assert.equal(panel.qty, 0.48); // 600×400 мм × 2 шт
  assert.equal(panel.unitPrice, 1000);
  assert.equal(panel.total, 480);

  const edge = est.lines.find((l) => l.kind === 'edge');
  assert.equal(edge.unit, 'м');
  assert.equal(edge.qty, 2); // (600+400) мм × 2 шт
  assert.equal(edge.unitPrice, null);
  assert.equal(edge.total, null);
  assert.match(edge.note, /цена не задана/);

  const profile = est.lines.find((l) => l.kind === 'profile');
  assert.equal(profile.unit, 'м');
  assert.equal(profile.qty, 3); // 1500 мм × 2
  assert.equal(profile.total, 1500);

  const hardware = est.lines.find((l) => l.kind === 'hardware');
  assert.equal(hardware.unit, 'шт');
  assert.equal(hardware.qty, 8);
  assert.equal(hardware.total, 80);

  // итоги = сумма округлённых строк; без цены — ровно одна строка (кромка)
  const sum = est.lines.reduce((s, l) => s + (l.total || 0), 0);
  assert.equal(est.totals.priced, Math.round(sum * 100) / 100);
  assert.equal(est.totals.priced, 2060);
  assert.equal(est.totals.unpriced, 1);
});

test('estimate: нет базы — все строки без цены, а не нули', () => {
  const est = buildEstimate(collectDrawing(model()), {});
  assert.equal(est.totals.priced, 0);
  assert.equal(est.totals.unpriced, est.lines.length);
  assert.ok(est.lines.every((l) => l.total === null && l.unitPrice === null));
  assert.match(est.lines[0].note, /база материалов не загружена/);
});

test('estimate: материал не в базе помечается, цена за м² профилю не применяется', () => {
  const doc = {
    parts: [{
      pos: 1, name: 'Деталь', desig: 'X1', qty: 1, size: { w: 100, h: 100 }, thickness: 16,
      material: 'Несуществующий материал', matArt: 'NOPE', panel: { butts: [] },
    }],
    profiles: [{ name: 'Профиль', desig: '', material: 'ЛДСП 16мм Тест', length: 1000, qty: 1 }],
    hardware: [],
  };
  const est = buildEstimate(doc, { materialsDb });
  const panel = est.lines.find((l) => l.kind === 'panel');
  assert.equal(panel.total, null);
  assert.match(panel.note, /не найден в базе/);
  const profile = est.lines.find((l) => l.kind === 'profile');
  assert.equal(profile.total, null);
  assert.match(profile.note, /цена за .кв\. ?м.|цена за «кв\. м»/);
});

test('estimate: цена фурнитуры из каталога (локальная запись) имеет приоритет', () => {
  const doc = {
    parts: [], profiles: [],
    hardware: [{ name: 'Шкант дубовый', article: 'SH1', artPos: 'SH1', qty: 4, material: '', type: 'fastener' }],
  };
  const furnitureCatalog = { groups: [{ id: 'g0', name: 'Группа', fasteners: [{ id: 'g0-f0', name: 'Шкант дубовый\rSH1', price: 5 }] }] };
  const est = buildEstimate(doc, { materialsDb, furnitureCatalog });
  assert.equal(est.lines[0].total, 20);
  assert.equal(est.totals.unpriced, 0);
});

test('fmtMoney: null — прочерк, число — с копейками', () => {
  assert.equal(fmtMoney(null), '—');
  assert.equal(fmtMoney(2060), '2\u00A0060,00');
});
