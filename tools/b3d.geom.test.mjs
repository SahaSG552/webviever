import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseContainer, inflatePayload } from '../src/b3d/container.js';
import { parseRecords } from '../src/b3d/records.js';
import { decodeBlob, primExtent, primPathClosed, primRadius, primsClosedLoop } from '../src/b3d/geom.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const buf = new Uint8Array(fs.readFileSync(path.join(here, '..', 'public', 'samples', 'Test.b3d')));
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);

/** Все блобы (type 7) дерева в детерминированном DFS-порядке. */
function allBlobs() {
  const out = [];
  const stack = [...parseRecords(payload).roots].reverse();
  while (stack.length) {
    const r = stack.pop();
    if (r.type === 7 && r.raw) out.push(r);
    for (let i = r.kids.length - 1; i >= 0; i--) stack.push(r.kids[i]);
  }
  return out;
}

const blobs = allBlobs();
assert.ok(blobs.length > 800, `блобов в дереве: ${blobs.length}`);

/** count блоба по смещению 0 (независимо от decodeBlob — суть теста 1). */
function blobCount(raw) {
  return new DataView(raw.buffer, raw.byteOffset, raw.byteLength).getUint32(0, true);
}

/** Числа контура панели uid=3985 из Test.model.xml (windows-1251; DOMParser в node нет). */
function xmlPanel3985Contour() {
  const xml = new TextDecoder('windows-1251')
    .decode(fs.readFileSync(path.join(here, '..', 'public', 'samples', 'Test.model.xml')));
  const from = xml.indexOf('uid="3985"');
  assert.ok(from > 0, 'панель uid=3985 найдена в XML');
  const m = xml.slice(from).match(/<contour[\s\S]*?<\/contour>/);
  assert.ok(m, 'первый <contour> панели 3985 найден');
  const prims = [];
  const re = /<e t="line" p1="([-\d.]+);([-\d.]+)" p2="([-\d.]+);([-\d.]+)"\/>/g;
  let e;
  while ((e = re.exec(m[0]))) prims.push({ t: 'line', x1: +e[1], y1: +e[2], x2: +e[3], y2: +e[4] });
  assert.ok(prims.length >= 4, `линий в контуре XML: ${prims.length}`);
  return prims;
}

const EPS = 0.01;
const near = (a, b) => Math.abs(a - b) <= EPS;

test('count в блобе по смещению 0, примитивы с 4', () => {
  const b = blobs.find(r => r.name === 'Drawings' && blobCount(r.raw) >= 4 && r.raw[4] === 0x10);
  assert.ok(b, 'найден блоб Drawings с count>=4 и первым тегом line');
  const count = blobCount(b.raw);
  const prims = decodeBlob(b.raw);
  assert.ok(prims, 'блоб — геометрия');
  assert.equal(prims.length, count, `примитивов ${prims.length}, count=${count}`);
  assert.equal(prims[0].t, 'line');
});

test('контур панели из блоба совпадает с контуром из Test.model.xml', () => {
  const want = xmlPanel3985Contour();
  const b = blobs.find(r => {
    const p = decodeBlob(r.raw);
    return p && p.length === want.length &&
      p.every((pr, i) => pr.t === 'line' &&
        near(pr.x1, want[i].x1) && near(pr.y1, want[i].y1) &&
        near(pr.x2, want[i].x2) && near(pr.y2, want[i].y2));
  });
  assert.ok(b, 'блоб с контуром панели 3985 найден (4 линии 0,0→1100,0→…→0,0)');
});

test('дуга: радиуса в блобе нет — выводится из центра и p1', () => {
  const b = blobs.find(r => {
    const p = decodeBlob(r.raw);
    return p && p.some(pr => pr.t === 'arc' && near(primRadius(pr), 5));
  });
  assert.ok(b, 'найден блоб с дугой R5');
  const arc = decodeBlob(b.raw).find(pr => pr.t === 'arc');
  assert.equal(typeof arc.dir, 'boolean', 'arc.dir — boolean');
  assert.ok(near(arc.r, 5), `радиус arc.r=${arc.r} ≈ 5`);
  assert.ok(near(primRadius(arc), 5), `primRadius=${primRadius(arc)} ≈ 5`);
  assert.ok(near(primRadius(arc), arc.r), 'primRadius совпадает с arc.r');
});

test('примитивы не-геометрии → null', () => {
  assert.equal(decodeBlob(new Uint8Array(0)), null, 'пустой блоб');
  assert.equal(decodeBlob(new Uint8Array([0, 0, 0, 0])), null, 'count = 0');
  assert.equal(decodeBlob(new Uint8Array([0xff, 0xff, 0xff, 0xff])), null, 'count = 2^32-1');
  assert.equal(decodeBlob(new Uint8Array([1, 0, 0, 0, 0x99])), null, 'неизвестный тег 0x99');
  assert.equal(
    decodeBlob(new Uint8Array([1, 0, 0, 0, 0x10, 1, 2, 3, 4, 5])), null,
    'line обрезан (10 Б из 33)',
  );
  assert.equal(
    decodeBlob(new Uint8Array([1, 0, 0, 0, 0x12, ...new Uint8Array(20)])), null,
    'arc обрезан (20 Б из 50)',
  );
  const junk = blobs.find(r => blobCount(r.raw) === 0);
  assert.ok(junk, 'в Test.b3d есть не-геометрические блобы (count=0)');
  assert.equal(decodeBlob(junk.raw), null, 'реальный не-геометрический блоб → null');
});

test('primExtent и primPathClosed', () => {
  // контур панели 3985: extent 0..1100 × 0..2000, замкнут
  const panel = blobs.map(r => decodeBlob(r.raw))
    .find(p => p && p.length === 4 && primPathClosed(p) && near(p[0].x2, 1100) && near(p[0].y2, 0));
  assert.ok(panel, 'контур панели найден');
  const ext = primExtent(panel);
  assert.ok(near(ext.x0, 0) && near(ext.y0, 0) && near(ext.x1, 1100) && near(ext.y1, 2000),
    `extent=${JSON.stringify(ext)}`);
  assert.equal(primPathClosed(panel), true, 'контур замкнут');

  // разомкнутая линия — не замкнута
  const line = decodeBlob(new Uint8Array([1, 0, 0, 0, 0x10,
    ...pack(0, 0), ...pack(100, 0)]));
  assert.equal(primPathClosed(line), false);
  const ext1 = primExtent(line);
  assert.ok(near(ext1.x0, 0) && near(ext1.x1, 100));

  // окружность: extent c±r; одиночная окружность — замкнута
  const circ = [{ t: 'circle', cx: 10, cy: 20, r: 5 }];
  const ec = primExtent(circ);
  assert.ok(near(ec.x0, 5) && near(ec.y0, 15) && near(ec.x1, 15) && near(ec.y1, 25));
  assert.equal(primPathClosed(circ), true);
});

test('primsClosedLoop — замкнутость без учёта порядка примитивов', () => {
  // Сечение выемки «Выемка G=8» (АР270-2): примитивы в blob'е вперемешку,
  // стыкуются только при развороте (arc → «хвост» → «голова»).
  const pocket = [
    { t: 'arc', cx: -678.684, cy: -1442, x1: -683.684, y1: -1442, x2: -678.684, y2: -1447, dir: true, r: 5 },
    { t: 'line', x1: -683.684, y1: -1442, x2: -683.684, y2: -1248 },
    { t: 'arc', cx: -678.684, cy: -1248, x1: -678.684, y1: -1243, x2: -683.684, y2: -1248, dir: true, r: 5 },
    { t: 'line', x1: -678.684, y1: -1243, x2: -484.684, y2: -1243 },
    { t: 'arc', cx: -484.684, cy: -1248, x1: -479.684, y1: -1248, x2: -484.684, y2: -1243, dir: true, r: 5 },
    { t: 'line', x1: -479.684, y1: -1248, x2: -479.684, y2: -1442 },
    { t: 'line', x1: -678.684, y1: -1447, x2: -484.684, y2: -1447 },
    { t: 'arc', cx: -484.684, cy: -1442, x1: -479.684, y1: -1442, x2: -484.684, y2: -1447, dir: false, r: 5 },
  ];
  assert.equal(primPathClosed(pocket), false,
    'старая проверка (первый конец = последнему) перепутанный порядок не видит');
  assert.equal(primsClosedLoop(pocket), true, 'контур замкнут — стыковка по концам');

  assert.equal(primsClosedLoop([{ t: 'line', x1: 0, y1: 0, x2: 100, y2: 0 }]), false,
    'разомкнутая линия — не контур');
  assert.equal(primsClosedLoop([{ t: 'circle', cx: 0, cy: 0, r: 5 }]), true,
    'одиночная окружность — замкнута');
  assert.equal(primsClosedLoop([
    { t: 'circle', cx: 0, cy: 0, r: 5 },
    { t: 'line', x1: 0, y1: 0, x2: 10, y2: 0 },
  ]), false, 'окружность в смеси с линиями — не контур');
  assert.equal(primsClosedLoop([
    { t: 'line', x1: 0, y1: 0, x2: 10, y2: 0 },
    { t: 'line', x1: 10, y1: 0, x2: 10, y2: 10 },
  ]), false, 'незамкнутая цепочка — не контур');
  assert.equal(primsClosedLoop([]), false, 'пустой набор — не контур');
});

function pack(x, y) {
  const b = new Uint8Array(16);
  new DataView(b.buffer).setFloat64(0, x, true);
  new DataView(b.buffer).setFloat64(8, y, true);
  return [...b];
}
