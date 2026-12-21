// tools/furn.joints.test.mjs — поиск стыков деталей (пробел G4).
//
// Стык — пара деталей, соприкасающихся по общему отрезку; на стык ставится
// схема крепежа. Проверяем на синтетических деталях: две панели под 90°
// (угол корпуса) дают стык, параллельные — нет.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { findJoints, panelEdges, outerPolyline, panelsOfModel } from '../src/furn/joints.js';
import { nativeToViewerModelAsync } from '../src/b3d/native-doc.js';
import { worldFrame } from '../src/geom/world.js';
import { listCorpusB3d, corpusFullScanEnabled, CORPUS_ROOT } from './corpus-files.mjs';

/** Прямоугольный контур детали (в локальных координатах). */
function rect(w, h) {
  return { elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: w, y: 0 } },
    { t: 'line', p1: { x: w, y: 0 }, p2: { x: w, y: h } },
    { t: 'line', p1: { x: w, y: h }, p2: { x: 0, y: h } },
    { t: 'line', p1: { x: 0, y: h }, p2: { x: 0, y: 0 } },
  ] };
}

/** Рамка: поворот вокруг Z на угол (в градусах) + сдвиг. */
function frame(angleDeg, x = 0, y = 0, z = 0) {
  const a = angleDeg * Math.PI / 180;
  return { p: { x, y, z }, q: [0, 0, Math.sin(a / 2), Math.cos(a / 2)] };
}

/** Рамка: поворот вокруг Y на 90° — плоскость детали становится вертикальной. */
function frameY90(x = 0, y = 0, z = 0) {
  return { p: { x, y, z }, q: [0, Math.SQRT1_2, 0, Math.SQRT1_2] };
}

test('outerPolyline: контур детали — ломаная по вершинам', () => {
  const pts = outerPolyline(rect(100, 50).elems);
  assert.ok(pts.length >= 4);
  assert.deepEqual(pts[0], { x: 0, y: 0 });
});

test('panelEdges: рёбра детали переносятся в мир, нормаль — ось толщины', () => {
  const { segments, normal } = panelEdges({ id: 'a', contour: rect(100, 50), thickness: 16, frame: frame(0, 10, 20, 30) });
  assert.equal(segments.length, 4);
  assert.deepEqual(normal, { x: 0, y: 0, z: 1 });
  const first = segments[0];
  assert.equal(Math.round(first.a.x), 10);
  assert.equal(Math.round(first.a.y), 20);
});

test('findJoints: две детали под 90° дают стык по общему ребру', () => {
  // деталь A — в плоскости XY (нормаль +Z), деталь B — вертикальная (нормаль +X);
  // их рёбра совпадают по отрезку y ∈ [0; 200] на прямой x = 0, z = 0
  const panels = [
    { id: 'A', contour: rect(300, 200), thickness: 16, frame: frame(0, 0, 0, 0) },
    { id: 'B', contour: rect(200, 300), thickness: 18, frame: frameY90() },
  ];
  const joints = findJoints(panels);
  assert.equal(joints.length, 1);
  assert.deepEqual(joints[0].panels, ['A', 'B']);
  assert.equal(joints[0].thick1, 16);
  assert.equal(joints[0].thick2, 18);
  assert.ok(Math.abs(joints[0].length - 200) < 0.01, 'длина стыка ≈ 200 мм, получено ' + joints[0].length);
});

test('findJoints: параллельные детали стыка не дают', () => {
  const panels = [
    { id: 'A', contour: rect(300, 200), thickness: 16, frame: frame(0, 0, 0, 0) },
    { id: 'B', contour: rect(300, 200), thickness: 16, frame: frame(0, 0, 0, 40) },
  ];
  assert.equal(findJoints(panels).length, 0);
});

test('findJoints: детали, не соприкасающиеся, стыка не дают', () => {
  const panels = [
    { id: 'A', contour: rect(300, 200), thickness: 16, frame: frame(0, 0, 0, 0) },
    { id: 'B', contour: rect(200, 300), thickness: 18, frame: frameY90(900, 0, 0) },
  ];
  assert.equal(findJoints(panels).length, 0);
});

test('panelsOfModel: панели дерева получают накопленную рамку', () => {  const root = {
    type: 'model', uid: 1, children: [
      { type: 'group', uid: 2, pos: { x: 5, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [
        { type: 'panel', uid: 7, pos: { x: 10, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
          panel: { contour: rect(100, 50), thickness: 16 } },
      ] },
    ],
  };
  const worldFrame = (r, n) => {
    // рамка = сумма позиций по пути корня → узел
    let p = { x: 0, y: 0, z: 0 };
    const walk = (node, acc) => {
      const np = { x: acc.x + (node.pos ? node.pos.x : 0), y: acc.y + (node.pos ? node.pos.y : 0), z: acc.z + (node.pos ? node.pos.z : 0) };
      if (node === n) return { p: np, q: [0, 0, 0, 1] };
      for (const c of node.children || []) { const res = walk(c, np); if (res) return res; }
      return null;
    };
    return walk(r, p);
  };
  const panels = panelsOfModel(root, worldFrame);
  assert.equal(panels.length, 1);
  assert.equal(panels[0].id, '7');
  assert.equal(panels[0].thickness, 16);
  assert.equal(Math.round(panels[0].frame.p.x), 15);
});

// Полный строгий скан корпуса — OPT-IN (env CORPUS_FULL=1, см.
// tools/corpus-files.mjs): в default unit suite тест skip'ится с причиной
// (~5 мин на скан всего дерева); synthetic-тесты findJoints выше — всегда.
// При opt-in скан читает ВСЕ .b3d из индекса корпуса через
// nativeToViewerModelAsync и НЕ скрывает проблемы: нарушения инвариантов
// стыков (длина ≤ 0, не ровно две детали) и нечитаемые файлы собираются
// в отчёт; при наличии проблем тест падает со списком файлов.
test('корпус: в боевых моделях стыки корректны', async (t) => {
  if (!corpusFullScanEnabled()) return t.skip('полный скан корпуса — opt-in: CORPUS_FULL=1 node --test tools/furn.joints.test.mjs');
  const files = listCorpusB3d();
  if (!files.length) return t.skip('корпус .b3d не найден в дереве ' + CORPUS_ROOT);
  const problems = [];
  let filesWithPanels = 0;
  let totalJoints = 0;
  for (const f of files) {
    let model;
    try {
      ({ model } = await nativeToViewerModelAsync(new Uint8Array(fs.readFileSync(f))));
    } catch (e) { problems.push(`${f}: файл не прочитан — ${e.message}`); continue; }
    const panels = panelsOfModel(model.root, worldFrame);
    const joints = findJoints(panels);
    if (panels.length) filesWithPanels++;
    totalJoints += joints.length;
    for (const j of joints) {
      if (!(j.length > 0)) problems.push(`${f}: стык с неположительной длиной (${j.length})`);
      if (j.panels.length !== 2) problems.push(`${f}: стык не между ровно двумя деталями (${j.panels.length})`);
    }
  }
  if (problems.length) {
    console.log(`joints full scan: ${problems.length} проблем(ы) в корпусе (открытые проблемы src):\n  ` + problems.join('\n  '));
    assert.fail(`joints: ${problems.length} проблем(ы) в корпусе — см. список выше`);
  }
  if (!filesWithPanels) return t.skip('в найденных файлах корпуса панелей не найдено');
  if (!totalJoints) return t.skip('в найденных файлах корпуса стыки не найдены');
  console.log(`joints full scan: ${files.length} файлов, панелей в ${filesWithPanels}, стыков ${totalJoints} — инварианты держатся`);
});
