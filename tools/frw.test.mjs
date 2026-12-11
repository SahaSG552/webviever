// tools/frw.test.mjs — парсер бинарного контура Базиса `.frw` (src/geom/frw.js)
// и метод `Contour.Load` (боевые вызовы: «Двери купе.js»:238, «Секция1.js»:2988).
//
// Формат восстановлен по корпусу (см. шапку src/geom/frw.js и
// research/frw-format.md): записи линий (57 Б), дуг (74 Б: p1,p2,центр,dir)
// и окружностей (45 Б) от смещения ~246/508 до EOF; порядок записей
// в файле произвольный ⇒ парсер упорядочивает цепочкой.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import { parseFrw } from '../src/geom/frw.js';
import { createScriptRuntime } from '../src/scripts/runtime.js';

/** Синтетический .frw: сигнатура + служебный мусор + записи (порядок — как дали). */
function buildFrw(recs) {
  const head = Buffer.alloc(300);
  head[0] = 11;
  head.write('*BAZIS*FRW*', 1, 'ascii');
  const parts = [head];
  for (const r of recs) {
    const b = Buffer.alloc(r.t === 1 ? 57 : r.t === 3 ? 74 : 45);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    b[0] = r.t;
    dv.setUint32(2, r.t === 1 ? 56 : r.t === 3 ? 80 : 48, true);
    dv.setUint32(6, 1, true);
    if (r.t === 1) {
      dv.setFloat64(12, -1, true); b[24] = 1;
      [r.p1.x, r.p1.y, r.p2.x, r.p2.y].forEach((v, i) => dv.setFloat64(25 + i * 8, v, true));
    } else if (r.t === 3) {
      dv.setFloat64(12, -1, true); b[24] = 1; b[25] = r.dir ? 1 : 0;
      [r.p1.x, r.p1.y, r.p2.x, r.p2.y, r.c.x, r.c.y].forEach((v, i) => dv.setFloat64(26 + i * 8, v, true));
    } else {
      dv.setFloat64(8, -1, true);
      [r.c.x, r.c.y, r.r].forEach((v, i) => dv.setFloat64(21 + i * 8, v, true));
    }
    parts.push(b);
  }
  return Buffer.concat(parts);
}

const L = (x1, y1, x2, y2) => ({ t: 1, p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });

test('parseFrw: линии вперемешку собираются в замкнутую цепочку', () => {
  // квадрат 10×10, записи не по порядку и с «развёрнутыми» концами
  const bytes = buildFrw([
    L(10, 10, 10, 0),
    L(0, 0, 10, 0),
    L(0, 10, 0, 0),
    L(10, 10, 0, 10),
  ]);
  const parsed = parseFrw(new Uint8Array(bytes));
  assert.ok(parsed, 'распознан');
  assert.equal(parsed.elems.length, 4);
  assert.ok(parsed.elems.every((e) => e.t === 'line'));
  const end = (e) => e.p2, start = (e) => e.p1;
  for (let i = 0; i < 4; i++) {
    const a = end(parsed.elems[i]), b = start(parsed.elems[(i + 1) % 4]);
    assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9, `стык ${i}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`);
  }
});

test('parseFrw: дуга (p1,p2,центр,dir) и окружность', () => {
  const arc = parseFrw(new Uint8Array(buildFrw([
    L(0, 0, 10, 0),
    { t: 3, dir: true, p1: { x: 10, y: 0 }, p2: { x: 10, y: 10 }, c: { x: 10, y: 5 } },
    L(10, 10, 0, 10),
    L(0, 10, 0, 0),
  ])));
  assert.ok(arc);
  const a = arc.elems.find((e) => e.t === 'arc');
  assert.ok(a && a.dir === true && Math.abs(a.r - 5) < 1e-9, 'dir и радиус из центра');

  const circ = parseFrw(new Uint8Array(buildFrw([{ t: 2, c: { x: 3, y: 4 }, r: 2.5 }])));
  assert.ok(circ && circ.elems[0].t === 'circle' && circ.elems[0].r === 2.5);
});

test('parseFrw: мусор и чужая сигнатура — null, не исключение', () => {
  assert.equal(parseFrw(new Uint8Array([1, 2, 3])), null);
  assert.equal(parseFrw(null), null);
  const junk = buildFrw([L(0, 0, 1, 1)]);
  junk[1] = 0x58; // сигнатура испорчена
  assert.equal(parseFrw(new Uint8Array(junk)), null);
  const trunc = buildFrw([L(0, 0, 1, 1)]).subarray(0, 320); // запись оборвана
  assert.equal(parseFrw(new Uint8Array(trunc)), null);
});

// Боевой образец из корпуса скриптов, если доступен (как dxf-dashboard тест).
test('parseFrw: боевой «Шлегель.frw» из корпуса «Двери купе»', (t) => {
  const file = 'E:/Работа/YandexDisk/Bazis8/Скрипты/Двери купе/Шлегель.frw';
  if (!fs.existsSync(file)) { t.skip('корпус скриптов недоступен'); return; }
  const parsed = parseFrw(new Uint8Array(fs.readFileSync(file)));
  assert.ok(parsed, 'распознан');
  assert.equal(parsed.elems.length, 4);
  assert.ok(parsed.elems.every((e) => e.t === 'line'));
  const xs = parsed.elems.flatMap((e) => [e.p1.x, e.p2.x]);
  const ys = parsed.elems.flatMap((e) => [e.p1.y, e.p2.y]);
  const near2 = (a, b) => Math.abs(a - b) < 1e-6;   // в файле — вычисленные f64 с шумом
  assert.ok(near2(Math.min(...xs), -5) && near2(Math.max(...xs), 1));
  assert.ok(near2(Math.min(...ys), -13.625) && near2(Math.max(...ys), -3.625));
});

test('parseFrw: боевой «Профиль Н.frw» — линии и дуги, цепочка замкнута', (t) => {
  const file = 'E:/Работа/YandexDisk/Bazis8/Скрипты/Двери купе/Профиль Н.frw';
  if (!fs.existsSync(file)) { t.skip('корпус скриптов недоступен'); return; }
  const parsed = parseFrw(new Uint8Array(fs.readFileSync(file)));
  assert.ok(parsed, 'распознан');
  assert.equal(parsed.elems.length, 20);
  assert.ok(parsed.elems.some((e) => e.t === 'arc'));
  for (const e of parsed.elems) {
    if (e.t !== 'arc') continue;
    // дуга файла: (p1,p2,центр) — радиусы до концов равны (проверка порядка полей)
    const r1 = Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
    const r2 = Math.hypot(e.p2.x - e.c.x, e.p2.y - e.c.y);
    assert.ok(Math.abs(r1 - r2) < 1e-6, `r1=${r1} r2=${r2}`);
  }
  // цепочка: конец каждого элемента = началу следующего (порядок после chainElems)
  const seq = parsed.elems.filter((e) => e.t !== 'circle');
  for (let i = 0; i < seq.length; i++) {
    const a = seq[i].p2, b = seq[(i + 1) % seq.length].p1;
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.01, `стык ${i} не замкнут`);
  }
});

/* ---------------- Contour.Load в движке ---------------- */

function createRealm() {
  const ctx = vm.createContext({});
  return {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename }); },
    get: (name) => ctx[name], set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx, delete: (name) => { delete ctx[name]; },
    global: () => ctx, dispose() {},
  };
}

test('Contour.Load: грузит .frw из ВФС в контур скрипта', () => {
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts',
    getModelState: () => ({
      root: { type: 'model', name: 'Model', uid: 1, pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [] },
      file: '', article: null, selected: [],
    }),
  });
  rt.addFile(path.join('E:/scripts', 'rect.frw'), buildFrw([L(0, 0, 10, 0), L(10, 0, 10, 7), L(10, 7, 0, 7), L(0, 7, 0, 0)]));
  rt.addScriptFile('s.js', [
    "var body = AddExtrusion();",
    "body.Contour.Load('rect.frw');",
    "system.log('n=' + body.Contour.Count);",
    "system.log('closed=' + body.Contour.IsClosedContour());",
  ].join('\n'), 'E:/scripts');
  const res = rt.run('s.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = rt.lines().map((l) => l.text);
  assert.ok(logs.includes('n=4'), logs.join(' | '));
  assert.ok(logs.includes('closed=true'), logs.join(' | '));
});

test('Contour.Load: нет файла / не .frw — честная ошибка', () => {
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts',
    getModelState: () => ({
      root: { type: 'model', name: 'Model', uid: 1, pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [] },
      file: '', article: null, selected: [],
    }),
  });
  rt.addFile('E:/scripts/junk.frw', Buffer.from('not a frw file at all........'));
  rt.addScriptFile('s.js', "var c = NewContour(); c.Load('junk.frw');", 'E:/scripts');
  const res = rt.run('s.js');
  assert.equal(res.ok, false);
  assert.match(res.error.message, /Contour\.Load/);
  rt.addScriptFile('m.js', "var c = NewContour(); c.Load('missing.frw');", 'E:/scripts');
  const res2 = rt.run('m.js');
  assert.equal(res2.ok, false);
  assert.match(res2.error.message, /Contour\.Load/);
});
