// Юнит-тесты подпроекта B: редактор сечения (профиля) паза.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mirrorForFace, sectionToEditor, sectionFromEditor,
  contourFromSketch, sectionBoundsOf, offsetContourX, createSectionEditor
} from '../src/sketch/section-editor.js';
import { createSketch, addPoint, addLine, addArc } from '../src/sketch/model.js';
import { arcThrough3 } from '../src/geom/arc3.js';
import { slotStadium } from '../src/sketch/families.js';
import { resolveSection, applySectionEdit, buildNewCut } from '../src/ops/assign.js';

const rect = (x0, y0, x1, y1) => ({
  ccw: true,
  elems: [
    { t: 'line', p1: { x: x0, y: y0 }, p2: { x: x1, y: y0 } },
    { t: 'line', p1: { x: x1, y: y0 }, p2: { x: x1, y: y1 } },
    { t: 'line', p1: { x: x1, y: y1 }, p2: { x: x0, y: y1 } },
    { t: 'line', p1: { x: x0, y: y1 }, p2: { x: x0, y: y0 } }
  ]
});

test('перевод модель→редактор: нижняя грань — как есть', () => {
  const p = rect(0, 0, 10, 6);
  const e = sectionToEditor(p, 0, 16);
  assert.equal(e.elems.length, 4);
  assert.deepEqual(e.elems[0].p1, { x: 0, y: 0 });
  assert.deepEqual(e.elems[2].p2, { x: 0, y: 6 });
});

test('перевод модель→редактор: верхняя грань — зеркало относительно середины толщины', () => {
  const p = rect(0, 10, 10, 16);          // модель: сечение у HighZ
  const e = sectionToEditor(p, 1, 16);
  assert.deepEqual(e.elems[0].p1, { x: 0, y: 6 });   // 16 − 10
  assert.deepEqual(e.elems[2].p2, { x: 0, y: 0 });   // 16 − 16
  assert.equal(e.ccw, false);                        // знак обхода меняется
});

test('перевод редактор→модель — обратное отражение (round-trip)', () => {
  const p = rect(0, 0, 10, 6);
  const back = sectionFromEditor(sectionToEditor(p, 1, 16), 1, 16);
  assert.deepEqual(back.elems.map(e => [e.p1.x, e.p1.y]),
    p.elems.map(e => [e.p1.x, e.p1.y]));
  assert.equal(back.ccw, p.ccw);
});

test('перевод сохраняет позицию по X (смещение от траектории)', () => {
  const p = rect(7, 0, 17, 6);
  const e = sectionToEditor(p, 0, 16);
  assert.equal(e.elems[0].p1.x, 7);
  assert.equal(e.elems[0].p2.x, 17);
});

test('смещение по X сдвигает контур, не меняя габарит', () => {
  const p = rect(0, 0, 10, 6);
  const m = offsetContourX(p, 3);
  assert.equal(m.elems[0].p1.x, 3);
  assert.equal(m.elems[0].p2.x, 13);
  assert.equal(sectionBoundsOf(m).w, sectionBoundsOf(p).w);
});

test('точки вне полосы материала не отбрасываются', () => {
  const p = rect(0, -5, 10, 6);           // точка выше грани
  const bb = sectionBoundsOf(p);
  assert.equal(bb.y0, -5);
  assert.equal(bb.h, 11);
});

test('контур из нарисованного: замкнутый, ccw, дуги с a1/a2', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 10, 0), c = addPoint(sk, 10, 6), d = addPoint(sk, 0, 6);
  addLine(sk, a, b); addLine(sk, b, c); addLine(sk, c, d); addLine(sk, d, a);
  const prof = contourFromSketch(sk, sk.entities);
  assert.equal(prof.elems.length, 4);
  assert.equal(prof.ccw, true);
  assert.equal(prof.closed, true);
});

test('контур из нарисованного: дуга получает a1/a2 (иначе XML пишет undefined)', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 10, 0), c = addPoint(sk, 10, 10);
  addLine(sk, a, b); addLine(sk, b, c);
  const g = arcThrough3({ x: 10, y: 10 }, { x: 5, y: 14 }, { x: 0, y: 10 });
  const cc = addPoint(sk, g.c.x, g.c.y);
  const p1 = addPoint(sk, 10, 10), p2 = addPoint(sk, 0, 10);
  addArc(sk, cc, p1, p2, g.r, g.dir);
  const prof = contourFromSketch(sk, sk.entities);
  const arc = prof.elems.find(e => e.t === 'arc');
  assert.ok(arc, 'дуга не собрана');
  assert.ok(Number.isFinite(Number(arc.a1)) && Number.isFinite(Number(arc.a2)),
    'a1/a2 не вычислены');
});

test('контур собирается, даже если элементы созданы не в цепочном порядке (слот)', () => {
  const sk = createSketch();
  const s = slotStadium({ x: 0, y: 0 }, { x: 20, y: 0 }, 6);
  const mkLine = l => {
    const a = addPoint(sk, l.a.x, l.a.y), b = addPoint(sk, l.b.x, l.b.y);
    addLine(sk, a, b);
  };
  const mkArc = arc => {
    const c = addPoint(sk, arc.c.x, arc.c.y);
    const a = addPoint(sk, arc.a.x, arc.a.y), b = addPoint(sk, arc.b.x, arc.b.y);
    addArc(sk, c, a, b, arc.r, arc.dir);
  };
  s.lines.forEach(mkLine);
  s.arcs.forEach(mkArc);
  const prof = contourFromSketch(sk, sk.entities);
  assert.equal(prof.elems.length, 4);
  assert.equal(prof.closed, true);
});

test('пустое сечение — null, а не исключение', () => {
  assert.equal(sectionToEditor(null, 0, 16), null);
  assert.equal(sectionToEditor({ ccw: true, elems: [] }, 0, 16), null);
  assert.equal(sectionBoundsOf(null), null);
});

test('resolveSection с keep: позиция по X сохраняется (без привязки к началу)', () => {
  const sec = resolveSection({ prof: rect(7, 0, 17, 6) }, 16, { keep: true });
  assert.ok(sec);
  assert.equal(sec.prof.elems[0].p1.x, 7);
  assert.equal(sec.bb.w, 10);
  assert.equal(sec.bb.h, 6);
});

test('resolveSection без keep: поведение прежнее (привязка к началу)', () => {
  const sec = resolveSection({ prof: rect(7, 3, 17, 9) }, 16);
  assert.equal(sec.prof.elems[0].p1.x, 0);
  assert.equal(sec.prof.elems[0].p1.y, 0);
});

test('applySectionEdit: профиль без привязки, ширина/высота из габарита', () => {
  const rec = { type: '0', front: 0, w: 0, d: 0, off: 0 };
  const edits = {};
  const ok = applySectionEdit(rec, 'profileGroove', rect(7, 0, 17, 6), 16, 0, edits, { keep: true, final: true });
  assert.equal(ok, true);
  assert.equal(rec.prof.elems[0].p1.x, 7);
  assert.equal(rec.w, 10);
  assert.equal(rec.d, 6);
  assert.equal(edits[0].profEdited, true);
  assert.equal(edits[0].profFinal, true);
  assert.equal(edits[0].params.side, 'bottom');
});

test('applySectionEdit: верхняя грань — сечение зеркалится (Y → thk − Y)', () => {
  const rec = { type: '0', front: 1, w: 0, d: 0, off: 0 };
  const edits = {};
  applySectionEdit(rec, 'profileGroove', rect(0, 0, 10, 6), 16, 0, edits, { keep: true, final: true });
  // канон Y[0;6] → модель Y[10;16]
  assert.equal(rec.prof.elems[0].p1.y, 16);
  assert.equal(rec.prof.elems[2].p2.y, 10);
  assert.equal(edits[0].profFinal, true);
});

test('buildNewCut с keep: профиль нового «паза с профилем» не привязан к началу', () => {
  const rec = buildNewCut('profileGroove', {
    traj: { ccw: true, elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }] },
    thk: 16, side: 'bottom', params: { profile: '' }, prof: rect(7, 0, 17, 6), keep: true
  });
  assert.ok(rec);
  assert.equal(rec.prof.elems[0].p1.x, 7);
  assert.equal(rec.w, 10);
  assert.equal(rec.d, 6);
});

test('редактор сечения: контур собирается из нарисованного, смещение по X применяется', () => {
  const ed = createSectionEditor({ getThk: () => 16, getFront: () => 'bottom' });
  try {
    ed.setContext({ prof: null, front: 'bottom', thk: 16, idx: 0, own: true });
    ed.setTool('rect');
    ed.addAt({ x: 0, y: 0 });
    ed.addAt({ x: 10, y: 6 });
    const prof = ed.contour();
    assert.equal(prof.elems.length, 4);
    ed.setOffsetX(4);
    assert.equal(ed.contour().elems[0].p1.x, 4);
    assert.equal(ed.state().offsetX, 4);
  } finally {
    ed.destroy();
  }
});

test('редактор сечения: пустой холст — contour() === null, apply отклоняется', () => {
  const ed = createSectionEditor({ getThk: () => 16, getFront: () => 'bottom' });
  try {
    ed.setContext({ prof: null, front: 'bottom', thk: 16, idx: 0, own: true });
    assert.equal(ed.contour(), null);
    assert.equal(ed.apply(), false);
  } finally {
    ed.destroy();
  }
});

test('редактор сечения: локальные undo/redo возвращают нарисованную геометрию', () => {
  const ed = createSectionEditor({ getThk: () => 16, getFront: () => 'bottom' });
  try {
    ed.setContext({ prof: null, front: 'bottom', thk: 16, idx: 0, own: true });
    ed.setTool('line');
    ed.addAt({ x: 0, y: 0 });
    ed.addAt({ x: 10, y: 0 });
    assert.equal(ed.state().count, 1);
    assert.equal(ed.canUndo(), true);
    assert.equal(ed.undo(), true);
    assert.equal(ed.state().count, 0);
    assert.equal(ed.redo(), true);
    assert.equal(ed.state().count, 1);
  } finally {
    ed.destroy();
  }
});

test('редактор сечения: очистку холста тоже можно отменить', () => {
  const ed = createSectionEditor({ getThk: () => 16, getFront: () => 'bottom' });
  try {
    ed.setContext({ prof: null, front: 'bottom', thk: 16, idx: 0, own: true });
    ed.setTool('rect');
    ed.addAt({ x: 0, y: 0 });
    ed.addAt({ x: 10, y: 6 });
    assert.equal(ed.state().count, 4);
    ed.clear();
    assert.equal(ed.state().count, 0);
    assert.equal(ed.undo(), true);
    assert.equal(ed.state().count, 4);
    assert.equal(ed.redo(), true);
    assert.equal(ed.state().count, 0);
  } finally {
    ed.destroy();
  }
});

test('редактор сечения: polyline накапливает точки до finish', () => {
  const ed = createSectionEditor({ getThk: () => 16, getFront: () => 'bottom' });
  try {
    ed.setContext({ prof: null, front: 'bottom', thk: 16, idx: 0, own: true });
    ed.setTool('polyline');
    ed.addAt({ x: 0, y: 0 });
    ed.addAt({ x: 10, y: 0 });
    ed.addAt({ x: 10, y: 10 });
    assert.equal(ed.state().count, 0, 'пока не завершена —entities ещё нет');
    assert.equal(ed.finish(), true);
    assert.equal(ed.state().count, 2);
  } finally {
    ed.destroy();
  }
});

test('редактор сечения: circle/ellipse/spline превращаются в контур prof', () => {
  const ed = createSectionEditor({ getThk: () => 16, getFront: () => 'bottom' });
  try {
    ed.setContext({ prof: null, front: 'bottom', thk: 16, idx: 0, own: true });
    ed.setTool('circle');
    ed.addAt({ x: 0, y: 0 });
    ed.addAt({ x: 10, y: 0 });
    const circle = ed.contour();
    assert.equal(circle.elems.length, 4);
    assert.ok(circle.elems.every(e => e.t === 'arc'));
    assert.equal(circle.closed, true);

    ed.setContext({ prof: null, front: 'bottom', thk: 16, idx: 0, own: true });
    ed.setTool('ellipse');
    ed.addAt({ x: 0, y: 0 });
    ed.addAt({ x: 10, y: 6 });
    const ellipse = ed.contour();
    assert.ok(ellipse.elems.length >= 32);
    assert.ok(ellipse.elems.every(e => e.t === 'line'));
    assert.equal(ellipse.closed, true);

    ed.setContext({ prof: null, front: 'bottom', thk: 16, idx: 0, own: true });
    ed.setTool('spline');
    ed.addAt({ x: 0, y: 0 });
    ed.addAt({ x: 10, y: 0 });
    ed.addAt({ x: 10, y: 10 });
    assert.equal(ed.finish(), true);
    assert.ok(ed.contour().elems.length > 2);
  } finally {
    ed.destroy();
  }
});

test('редактор сечения: контекст с готовым сечением — контур читается обратно', () => {
  const ed = createSectionEditor({ getThk: () => 16, getFront: () => 'bottom' });
  try {
    ed.setContext({ prof: rect(0, 0, 10, 6), front: 'bottom', thk: 16, idx: 0, own: true });
    const prof = ed.contour();
    assert.equal(prof.elems.length, 4);
    assert.equal(ed.state().dirty, false);
  } finally {
    ed.destroy();
  }
});

test('редактор сечения: новое построение не стирает геометрию, новое выделяется', () => {
  const ed = createSectionEditor({ getThk: () => 16, getFront: () => 'bottom' });
  try {
    ed.setContext({ prof: rect(0, 0, 10, 12), front: 'bottom', thk: 16, idx: 0, own: true });
    assert.equal(ed.state().count, 4);
    ed.setTool('rect');
    ed.addAt({ x: 0, y: 0 });
    ed.addAt({ x: 10, y: 6 });
    assert.equal(ed.state().count, 8, 'исходный профиль не должен стираться');
    assert.equal(ed.state().selection.length, 4, 'новый прямоугольник выбран');
    const prof = ed.contour();
    assert.equal(prof.elems.length, 4);
    const bb = sectionBoundsOf(prof);
    assert.ok(Math.abs(bb.w - 10) < 1e-6, 'w=' + bb.w);
    assert.ok(Math.abs(bb.h - 6) < 1e-6, 'h=' + bb.h);
  } finally {
    ed.destroy();
  }
});

test('редактор сечения: move преобразует профиль и undo/redo работают', () => {
  const ed = createSectionEditor({ getThk: () => 16, getFront: () => 'bottom' });
  try {
    ed.setContext({ prof: rect(0, 0, 10, 6), front: 'bottom', thk: 16, idx: 0, own: true });
    ed.selectAll();
    ed.setTool('move');
    ed.addAt({ x: 20, y: 20 });
    ed.addAt({ x: 30, y: 20 });
    const moved = ed.contour();
    assert.ok(Math.abs(moved.elems[0].p1.x - 10) < 1e-6, JSON.stringify(moved.elems[0]));
    assert.ok(Math.abs(moved.elems[0].p1.y) < 1e-6, JSON.stringify(moved.elems[0]));
    assert.equal(ed.undo(), true);
    assert.ok(Math.abs(ed.contour().elems[0].p1.x) < 1e-6);
    assert.equal(ed.redo(), true);
    assert.ok(Math.abs(ed.contour().elems[0].p1.x - 10) < 1e-6);
  } finally {
    ed.destroy();
  }
});

test('редактор сечения: линейный размер создаётся и удаляется', () => {
  const ed = createSectionEditor({ getThk: () => 16, getFront: () => 'bottom' });
  try {
    ed.setContext({ prof: rect(0, 0, 10, 6), front: 'bottom', thk: 16, idx: 0, own: true });
    ed.setTool('dim', 'dimlinear');
    ed.addAt({ x: 0, y: 0 });
    ed.addAt({ x: 10, y: 0 });
    ed.addAt({ x: 5, y: -5 });
    assert.equal(ed.state().dims, 1);
    assert.equal(ed.state().activeDim, 1);
    assert.equal(ed.deleteSelection(), true);
    assert.equal(ed.state().dims, 0);
  } finally {
    ed.destroy();
  }
});

test('редактор сечения: ограничение применяется к выбранному отрезку', () => {
  const ed = createSectionEditor({ getThk: () => 16, getFront: () => 'bottom' });
  try {
    ed.setContext({ prof: rect(0, 0, 10, 6), front: 'bottom', thk: 16, idx: 0, own: true });
    ed.setSelection([1]);
    assert.equal(ed.applyConstraint('horizontal', 1), 1);
    assert.equal(ed.state().constraints, 1);
  } finally {
    ed.destroy();
  }
});
