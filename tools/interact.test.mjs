// tools/interact.test.mjs — рамка выбора и hover-политика (§render3d-plan R2)
import test from 'node:test';
import assert from 'node:assert/strict';
import { marqueeRect, selectByMarquee, projectNodeBounds, convexHull2D, polyIntersectsRect, setMathClasses, hoverAllowed, hoverPickKey, hoverPickNeeded } from '../src/interact.js';

test('marqueeRect: окно слева-направо, пересечение справа-налево', () => {
  assert.equal(marqueeRect(10, 10, 50, 50).window, true);
  assert.equal(marqueeRect(50, 50, 10, 10).window, false);
  assert.deepEqual(
    { x0: marqueeRect(50, 50, 10, 10).x0, y0: marqueeRect(50, 50, 10, 10).y0 },
    { x0: 10, y0: 10 });
});

const b = (minX, minY, maxX, maxY) => ({ minX, minY, maxX, maxY });
const E = (uid, bb) => ({ uid, b: bb });

test('selectByMarquee: окно берёт только целиком попавших', () => {
  const entries = [E('a', b(0, 0, 10, 10)), E('b', b(5, 5, 15, 15)), E('c', b(20, 20, 30, 30))];
  const rect = { ...marqueeRect(0, 0, 12, 12), window: true };
  assert.deepEqual(selectByMarquee(entries, rect, false, []), ['a']);
});

test('selectByMarquee: пересечение берёт и частично попавших', () => {
  const entries = [E('a', b(0, 0, 10, 10)), E('b', b(5, 5, 15, 15)), E('c', b(20, 20, 30, 30))];
  const rect = { ...marqueeRect(0, 0, 12, 12), window: false };
  assert.deepEqual(selectByMarquee(entries, rect, false, []), ['a', 'b']);
});

test('polyIntersectsRect: диагональная тонкая панель не ловится в пустоте', () => {
  // проекция тонкой диагональной панели — вытянутый параллелограмм;
  // рамка в пустом углу его AABB НЕ должна его выбирать (раньше ловил AABB)
  const poly = convexHull2D([[0, 0], [100, 100], [90, 110], [-10, 10]]);
  const emptyCorner = { ...marqueeRect(0, 105, 40, 145), window: false };
  assert.equal(polyIntersectsRect(poly, emptyCorner), false);
  // пересекающая рамка на самой полосе
  assert.equal(polyIntersectsRect(poly, { ...marqueeRect(40, 40, 70, 70), window: false }), true);
});

test('selectByMarquee: полигон (точная проекция) вместо AABB', () => {
  const poly = convexHull2D([[100, 100], [120, 100], [120, 120], [100, 120]]);
  const entries = [{ uid: 'p', polys: [poly] }];
  assert.deepEqual(selectByMarquee(entries, { ...marqueeRect(300, 300, 200, 250), window: false }, false, []), []);
  assert.deepEqual(selectByMarquee(entries, { ...marqueeRect(250, 250, 210, 220), window: false }, false, []), []);
  assert.deepEqual(selectByMarquee(entries, { ...marqueeRect(0, 0, 110, 110), window: false }, false, []), ['p']);
  assert.deepEqual(selectByMarquee(entries, { ...marqueeRect(90, 90, 130, 130), window: false }, false, []), ['p']);
});

test('selectByMarquee: добавление к текущему выбору (Ctrl/Shift)', () => {
  const entries = [E('a', b(0, 0, 10, 10))];
  const rect = { ...marqueeRect(0, 0, 12, 12), window: true };
  assert.deepEqual(selectByMarquee(entries, rect, true, ['z', 'a']), ['z', 'a']);
  assert.deepEqual(selectByMarquee(entries, rect, false, ['z']), ['a']);
});

test('hoverAllowed: запрещён при инструментах, драге и Action', () => {
  const ok = { sketchMode: null, edgeBrush: null, edgePickerActive: false, furnPlacerActive: false, buttons: 0, marquee: false };
  assert.equal(hoverAllowed(ok), true);
  assert.equal(hoverAllowed({ ...ok, buttons: 1 }), false);
  assert.equal(hoverAllowed({ ...ok, edgeBrush: {} }), false);
  assert.equal(hoverAllowed({ ...ok, sketchMode: {} }), false);
  assert.equal(hoverAllowed({ ...ok, furnPlacerActive: true }), false);
  assert.equal(hoverAllowed({ ...ok, marquee: true }), false);
  assert.equal(hoverAllowed({ ...ok, actionOpen: true }), false);
});

test('perf3d(b): hoverPickKey — пик нужен только при смене пикселя/камеры/версии сцены', () => {
  const k1 = hoverPickKey(100, 200, 'camA', 3);
  assert.equal(hoverPickNeeded(k1, hoverPickKey(100, 200, 'camA', 3)), false, 'тот же пиксель+камера+сцена — пик не нужен');
  assert.equal(hoverPickNeeded(k1, hoverPickKey(101, 200, 'camA', 3)), true, 'курсор сдвинулся');
  assert.equal(hoverPickNeeded(k1, hoverPickKey(100, 200, 'camB', 3)), true, 'камера сдвинулась');
  assert.equal(hoverPickNeeded(k1, hoverPickKey(100, 200, 'camA', 4)), true, 'сцена пересобрана');
  assert.equal(hoverPickNeeded(null, k1), true, 'первый пик');
});

// projectNodeBounds — с настоящими three-классами
test('projectNodeBounds: проекция габарита меша в экран', async () => {
  const THREE = await import('three');
  setMathClasses(THREE.Box3, THREE.Vector3);
  const camera = new THREE.PerspectiveCamera(50, 2, 1, 10000);
  camera.position.set(0, 0, 500);
  camera.lookAt(0, 0, 0);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(100, 100, 100), new THREE.MeshBasicMaterial());
  mesh.updateMatrixWorld(true);
  const b = projectNodeBounds(mesh, camera, 1000, 500);
  assert.ok(b, 'габарит спроецирован');
  assert.ok(b.minX < 500 && b.maxX > 500, 'центр кадра внутри проекции');
  assert.ok(b.maxX - b.minX > 50, 'размер проекции заметен');
  const off = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial());
  off.position.set(100000, 0, 0); // далеко за кадром
  off.updateMatrixWorld(true);
  const b2 = projectNodeBounds(off, camera, 1000, 500);
  assert.ok(!b2 || b2.minX > 1000, 'внеэкранный узел не даёт рамки в кадре');
});
