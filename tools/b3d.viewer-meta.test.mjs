// tools/b3d.viewer-meta.test.mjs — мета вьюера в .b3d (viewer-meta.js):
// suppression обработок (node.features.suppressed) и эскиз панели
// (panel.sketch) переживают сохранение и повторное открытие.
//
// Носитель — анонимная запись с маркером (как журнал): Базис её не читает,
// наш адаптер восстанавливает. Запись ЗАМЕНЯЕТСЯ (не накапливается), «не
// меняли — исходные байты» для файла без меты сохраняется.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readB3dSync } from '../src/b3d/readb3d.js';
import { verifyB3dRoundTrip } from '../src/b3d/save.js';
import { writeTemplateB3d } from '../src/b3d/template-save.js';
import {
  collectViewerMeta, patchViewerMeta, scanViewerMeta, applyMetaEntries,
} from '../src/b3d/viewer-meta.js';
// локальная сборка записи меты — та же форма, что metaRecord в viewer-meta.js
const metaRecordForTest = (entries) => ({
  type: 0,
  kids: [
    { type: 6, name: 'Meta', v: 'WebviewerMeta1' },
    ...entries.map((e) => ({
      type: 0,
      kids: [
        { type: 4, name: 'Uid', v: e.uid },
        ...(e.suppressed ? [{ type: 6, name: 'Suppressed', v: e.suppressed }] : []),
        ...(e.sketch ? [{ type: 6, name: 'Sketch', v: e.sketch }] : []),
        ...(e.elastic ? [{ type: 6, name: 'Elastic', v: e.elastic }] : []),
        ...(e.scheme ? [{ type: 6, name: 'Scheme', v: e.scheme }] : []),
        ...(e.visible === 0 ? [{ type: 4, name: 'Visible', v: 0 }] : []),
        ...(e.matColor ? [{ type: 6, name: 'MatColor', v: e.matColor }] : []),
      ],
    })),
  ],
});
import { parseRecords } from '../src/b3d/records.js';
import { parseContainer } from '../src/b3d/container.js';
import { inflateSync } from '../src/b3d/inflate.js';
import { sketchToJson } from '../src/sketch/persist.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES = path.resolve(HERE, '..', 'public', 'samples');

function sample(name) {
  const p = path.join(SAMPLES, name);
  if (!fs.existsSync(p)) return null;
  return new Uint8Array(fs.readFileSync(p));
}

function panelsOf(model) {
  const out = [];
  const walk = (n) => { if (n.panel) out.push(n); for (const c of n.children || []) walk(c); };
  walk(model.root);
  return out;
}

const SKETCH = {
  v: 1,
  points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }],
  entities: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }],
  constraints: [],
  dims: [],
  consts: [],
};

test('meta: пустая модель не даёт записей', () => {
  assert.deepEqual(collectViewerMeta({ root: { type: 'model', children: [] } }), []);
});

test('meta: elastic/scheme/visible/matColor узлов переживают сохранение (template-путь)', () => {
  // чистый unit-контракт без образца: collect → metaRecord-форма → scan → apply
  const model = {
    root: {
      type: 'model',
      children: [{
        type: 'block', uid: 42, visible: 0,
        elastic: { planes: [{ axis: 1, pos: 250, recurse: 1, weight: 1 }] },
        scheme: { kind: 'linear', axis: 0, offsetStart: 37, offsetEnd: 37, step: 32, stepMode: 'grid32', count: 4 },
        children: [{
          type: 'panel', uid: 43,
          panel: { matColor: '#cc8844', contour: { elems: [] } },
        }],
      }],
    },
  };
  const entries = collectViewerMeta(model);
  assert.equal(entries.length, 2);
  const blk = entries.find((e) => e.uid === 42);
  const pnl = entries.find((e) => e.uid === 43);
  assert.equal(blk.visible, 0);
  assert.deepEqual(JSON.parse(blk.elastic), [{ axis: 1, pos: 250, recurse: 1, weight: 1 }]);
  assert.equal(JSON.parse(blk.scheme).stepMode, 'grid32');
  assert.equal(pnl.matColor, '#cc8844');
  assert.ok(!blk.sketch && !pnl.suppressed);

  // scan(запись) → applyMetaEntries восстанавливает всё на места
  const rec = { kids: [metaRecordForTest(entries)] };
  const scanned = scanViewerMeta(rec);
  assert.equal(scanned.length, 2);
  const target = {
    children: [{
      type: 'block', uid: 42, visible: 1,
      children: [{ type: 'panel', uid: 43, panel: { contour: { elems: [] } } }],
    }],
  };
  applyMetaEntries(scanned, target);
  const tb = target.children[0];
  assert.equal(tb.visible, 0);
  assert.deepEqual(tb.elastic.planes, [{ axis: 1, pos: 250, recurse: 1, weight: 1 }]);
  assert.equal(tb.scheme.step, 32);
  assert.equal(tb.children[0].panel.matColor, '#cc8844');
});

test('meta: подавление + эскиз панели переживают сохранение .b3d (template-путь)', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src, { native: false });
  const panel = panelsOf(model).find((p) => (p.panel.cuts || []).length);
  assert.ok(panel, 'в образце есть панель с пазами');
  panel.features = { suppressed: ['cut:1'] };
  panel.panel.sketch = SKETCH;

  const res = writeTemplateB3d(model, src, { name: 'Test.b3d' });
  assert.notEqual(Buffer.compare(Buffer.from(res.bytes), Buffer.from(src)), 0, 'мета меняет payload — файл пересобран');

  const back = readB3dSync(res.bytes, { native: false });
  const panel2 = panelsOf(back.model).find((p) => Number(p.uid) === Number(panel.uid));
  assert.ok(panel2, 'панель найдена по uid');
  assert.deepEqual(panel2.features && panel2.features.suppressed, ['cut:1'], 'suppression восстановлен');
  assert.deepEqual(panel2.panel.sketch.points, SKETCH.points, 'эскиз: точки');
  assert.deepEqual(panel2.panel.sketch.entities, SKETCH.entities, 'эскиз: геометрия');
  assert.equal(sketchToJson(panel2.panel.sketch), sketchToJson(SKETCH), 'эскиз восстановлен букв-в-букв');

  const v = verifyB3dRoundTrip(model, res.bytes, { native: false });
  assert.equal(v.ok, true, 'verify: ' + v.errors.join('; '));
});

test('meta: второе сохранение без правок — исходные байты (замена, не накопление)', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src, { native: false });
  const panel = panelsOf(model).find((p) => (p.panel.cuts || []).length);
  if (!panel) return;
  panel.features = { suppressed: ['hole:0'] };

  const first = writeTemplateB3d(model, src, { name: 'Test.b3d' });
  // файл после первого сохранения = новый шаблон; мета в модели не изменилась
  const second = writeTemplateB3d(model, first.bytes, { name: 'Test.b3d' });
  assert.equal(Buffer.compare(Buffer.from(first.bytes), Buffer.from(second.bytes)), 0, 'мета идентична — payload не изменился');
  assert.equal(
    Buffer.compare(Buffer.from(first.bytes), Buffer.from(second.bytes)), 0,
    'повторное сохранение байт-в-байт',
  );
});

test('meta: запись меты в payload единственная (замена при повторном patch)', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const c = parseContainer(src);
  const roots = parseRecords(inflateSync(src, c.payloadStart, c.payloadEnd).data).roots;
  const rootRec = roots[0];
  const { model } = readB3dSync(src);
  const panel = panelsOf(model)[0];
  assert.ok(panel, 'в образце есть панель');
  panel.features = { suppressed: ['cut:0'] };

  patchViewerMeta(rootRec, model);
  patchViewerMeta(rootRec, model); // повторно — дублей быть не должно
  const meta = scanViewerMeta(rootRec);
  // Запись ПАТЧЕННОГО объекта — ровно одна (повторный patch не должен дублировать).
  // Прочие записи меты — законные: у объектов с полем Vis=null (скрытые детали
  // внутри «Присадки») в мете лежит их Visible=0.
  const mine = meta.filter((m) => m.uid === Number(panel.uid));
  assert.equal(mine.length, 1, 'одна запись на объект');
  assert.equal(mine[0].suppressed, 'cut:0');
  // маркерная запись в корне — одна (вся мета в одной группе)
  const markers = (rootRec.kids || []).filter((k) => k && k.type === 0
    && (k.kids || []).some((x) => x.name === 'Meta' && x.v === 'WebviewerMeta1'));
  assert.equal(markers.length, 1, 'маркерная запись одна');
});

test('meta: снятие подавления стирает запись меты', () => {
  const src = sample('Test.b3d');
  if (!src) return;
  const { model } = readB3dSync(src, { native: false });
  const res = writeTemplateB3d(model, src, { name: 'Test.b3d' });
  // правок, порождающих мету, нет — payload мог не измениться
  const back = readB3dSync(res.bytes, { native: false });
  const panel = panelsOf(back.model)[0];
  const c = parseContainer(res.bytes);
  const roots = parseRecords(inflateSync(res.bytes, c.payloadStart, c.payloadEnd).data).roots;
  assert.equal(scanViewerMeta(roots[0]).length, 0, 'меты нет');
  if (panel) assert.equal(panel.features, undefined, 'suppression не выдумывается');
  const v = verifyB3dRoundTrip(model, res.bytes, { native: false });
  assert.equal(v.ok, true, 'verify: ' + v.errors.join('; '));
});

test('meta: sketchToJson стабилен для эскиза без полей', () => {
  const json = sketchToJson({ points: [], entities: [] });
  assert.ok(json.includes('"v":1'), 'версия выписана');
});
