import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../src/sketch/model.js';
import { kindOfCut } from '../src/ops/kinds.js';
import { opsToSketch, sketchToOps, holeSide, cutSide, visibleOn, solidOn } from '../src/sketch/ops.js';

const rect = (x0, y0, x1, y1) => ({
  ccw: true,
  elems: [
    { t: 'line', p1: { x: x0, y: y0 }, p2: { x: x1, y: y0 } },
    { t: 'line', p1: { x: x1, y: y0 }, p2: { x: x1, y: y1 } },
    { t: 'line', p1: { x: x1, y: y1 }, p2: { x: x0, y: y1 } },
    { t: 'line', p1: { x: x0, y: y1 }, p2: { x: x0, y: y0 } }
  ]
});

function panel() {
  return {
    thickness: 16,
    contour: rect(0, 0, 300, 200),
    holes: [
      { x: 50, y: 40, z: 16, d: 10, r: 5, depth: 8, mode: '1', dx: 0, dy: 0, dz: 1 },
      { x: 0, y: 80, z: 8, d: 6, r: 3, depth: 5, mode: '0', dx: -1, dy: 0, dz: 0 }
    ],
    cuts: [
      { type: '1', ptype: '3', w: 8, d: 6, traj: { ccw: true, elems: [{ t: 'line', p1: { x: 100, y: 50 }, p2: { x: 160, y: 50 } }] }, prof: rect(100, 10, 108, 16) }
    ]
  };
}

test('hole side: by entry point z (lowZ=0 / highZ=thk), through = both, edge hole is side', () => {
  assert.equal(holeSide({ dx: 0, dy: 0, dz: 1, z: 0, depth: 8 }, 16), 'bottom');
  assert.equal(holeSide({ dx: 0, dy: 0, dz: -1, z: 16, depth: 8 }, 16), 'top');
  assert.equal(holeSide({ dx: 0, dy: 0, dz: 1, z: 0, depth: 16 }, 16), 'both');
  assert.equal(holeSide({ dx: -1, dy: 0, dz: 0 }, 16), 'side');
});

test('cut side from profile face', () => {
  assert.equal(cutSide({ prof: rect(0, 10, 8, 16) }, 16), 'top');
  assert.equal(cutSide({ prof: rect(0, 0, 8, 6) }, 16), 'bottom');
  assert.equal(cutSide({ prof: rect(0, 4, 8, 12) }, 16), 'both');
});

// R1: сторона паза — атрибут front (1=лицевая, 0=обратная). Профиль НЕ признак стороны:
// у выборки (type=2) профиль в абсолютных XY панели, у фрезы — во всю толщину.
test('cut side: приоритет атрибута front над геометрией профиля', () => {
  assert.equal(cutSide({ front: 0, prof: rect(0, 0, 10, 16) }, 16), 'bottom');
  assert.equal(cutSide({ front: 1, prof: rect(0, 0, 10, 16) }, 16), 'top');
  assert.equal(cutSide({ front: 1, prof: rect(0, 8, 10, 11) }, 16), 'top');
  assert.equal(cutSide({ front: 0, prof: rect(472, 861, 693, 1195) }, 19), 'bottom');
  // без front — по профилю (старый путь)
  assert.equal(cutSide({ prof: rect(0, 10, 8, 16) }, 16), 'top');
  assert.equal(cutSide({ prof: rect(0, 4, 8, 12) }, 16), 'both');
});

test('visibleOn: face shows own + through, side — проекция торца (своя везде)', () => {
  assert.equal(visibleOn('top', 'top'), true);
  assert.equal(visibleOn('top', 'bottom'), false);
  assert.equal(visibleOn('both', 'bottom'), true);
  assert.equal(visibleOn('side', 'left'), true);
  /* ИТЕРАЦИЯ A: торцевая операция — проекция торца, своя на обеих больших
     гранях (раньше visibleOn говорил «чужая», а opEditable — «своя»). */
  assert.equal(visibleOn('side', 'top'), true);
});

test('ops to sketch: hole circle and cut chain carry meta', () => {
  const sk = opsToSketch(panel(), 16);
  const holes = sk.entities.filter(e => e.meta && e.meta.role === 'hole');
  const cuts = sk.entities.filter(e => e.meta && e.meta.role === 'cut');
  assert.equal(holes.length, 2);
  assert.equal(cuts.length, 1);
  assert.equal(holes[0].type, 'circle');
  assert.equal(holes[0].r, 5);
  assert.equal(holes[0].meta.side, 'top');
  // торцевое отверстие видно проекцией на любой грани -> meta.side = 'both',
  // а в meta.kind = 'end' (рисуется прямоугольником, а не кругом)
  assert.equal(holes[1].meta.side, 'both');
  assert.equal(holes[1].meta.kind, 'end');
  assert.deepEqual(holes[1].meta.dir, { x: -1, y: 0 });
  assert.equal(cuts[0].meta.side, 'top');
  assert.equal(cuts[0].type, 'line');
});

test('round-trip: move hole and cut, width/depth kept', () => {
  const p = panel();
  const sk = opsToSketch(p, 16);
  const hole = sk.entities.find(e => e.meta && e.meta.role === 'hole' && e.meta.idx === 0);
  M.setPoint(sk, hole.c, 70, 60);
  hole.r = 7;
  const cut = sk.entities.find(e => e.meta && e.meta.role === 'cut');
  M.setPoint(sk, cut.p2, 190, 50);
  const out = sketchToOps(sk, p, 16);
  assert.ok(Math.abs(out.holes[0].x - 70) < 1e-9 && Math.abs(out.holes[0].y - 60) < 1e-9);
  assert.ok(Math.abs(out.holes[0].d - 14) < 1e-9);
  assert.ok(Math.abs(out.cuts[0].w - 8) < 1e-9 && Math.abs(out.cuts[0].d - 6) < 1e-9);
  assert.ok(Math.abs(out.cuts[0].traj.elems[0].p2.x - 190) < 1e-9);
});

test('solidOn: видимая на грани операция редактируема, чужая — нет', () => {
  const op = { meta: { role: 'cut', idx: 0, side: 'top' } };
  assert.equal(solidOn(op, 'top'), true);
  assert.equal(solidOn(op, 'bottom'), false);
  assert.equal(solidOn({ meta: { role: 'hole', idx: 0, side: 'both' } }, 'bottom'), true);
  /* ИТЕРАЦИЯ A: торцевая операция — проекция торца, своя на обеих больших гранях */
  assert.equal(solidOn({ meta: { role: 'hole', idx: 0, side: 'side' } }, 'bottom'), true);
  assert.equal(solidOn({ meta: { loop: 0, section: 1 } }, 'bottom'), true); // контур панели
  assert.equal(solidOn({}, 'bottom'), true); // обычная сущность
});

test('sketchToOps: операции чужой стороны не переписываются', () => {
  const p = panel();
  const sk = opsToSketch(p, 16);
  const hole = sk.entities.find(e => e.meta && e.meta.role === 'hole' && e.meta.idx === 0);
  M.setPoint(sk, hole.c, 70, 60);
  const other = sketchToOps(sk, p, 16, 'bottom'); // отверстие на 'top' — чужая сторона
  assert.ok(Math.abs(other.holes[0].x - 50) < 1e-9);
  const own = sketchToOps(sk, p, 16, 'top');
  assert.ok(Math.abs(own.holes[0].x - 70) < 1e-9);
});

/* СЕЧЕНИЕ паза с профилем (итерация 47). Роль у сечения СВОЯ — 'profile':
   у операции траектория важнее сечения (проход траектории пишет cut.traj),
   поэтому сечение пишет отдельный проход и ролью, иначе оно легло бы поверх
   траектории. Плюс мир «cut:idx» общего назначения склеил бы сечение с
   вершинами траектории (они лежат на одной грани). */

function box(elems) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of elems) {
    for (const q of [e.p1, e.p2]) {
      if (!q) continue;
      if (q.x < x0) x0 = q.x;
      if (q.y < y0) y0 = q.y;
      if (q.x > x1) x1 = q.x;
      if (q.y > y1) y1 = q.y;
    }
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

const profEnts = sk => sk.entities.filter(e => e.meta && e.meta.role === 'profile');
const cutEnts = sk => sk.entities.filter(e => e.meta && e.meta.role === 'cut');

test('opsToSketch: сечение паза с профилем выходит на чертеж ролью profile', () => {
  const p = panel();
  const sk = opsToSketch(p, 16);
  assert.equal(cutEnts(sk).length, 1);      // траектория — один отрезок
  const prof = profEnts(sk);
  assert.equal(prof.length, 4);             // сечение 8×6 — четыре стороны
  assert.ok(prof.every(e => e.meta.idx === 0));
  /* Грань сечения (y1 = 16 при thk 16) ⇒ сторона 'top' — на ней сечение и правится. */
  assert.ok(prof.every(e => e.meta.side === 'top'));
});

test('sketchToOps: сечение пишет prof, а траектория остаётся траекторией', () => {
  const p = panel();
  const out = sketchToOps(opsToSketch(p, 16), p, 16);
  const c = out.cuts[0];
  assert.equal(c.traj.elems.length, 1);
  assert.equal(c.traj.elems[0].p1.x, 100);
  assert.equal(c.traj.elems[0].p2.x, 160);
  assert.equal(c.traj.elems[0].p1.y, 50);   // не 10 ⇒ prof поверх traj не лёг
  const b = box(c.prof.elems);
  assert.equal(c.prof.elems.length, 4);
  assert.equal(b.x0, 0, 'X сечения локальный (поперёк траектории) — как в эталоне');
  assert.equal(b.y1, 16);                   // грань сохранена
  assert.equal(c.w, 8);
  assert.equal(c.d, 6);
  assert.equal(c.ptype, '1');               // своё сечение ⇒ параметры у профиля
});

test('sketchToOps: правка сечения — w/d пересчитаны, грань возвращена', () => {
  const p = panel();
  p.cuts[0].prof = rect(100, 4, 108, 10);   // середина толщины ⇒ сторона 'both'
  assert.equal(cutSide(p.cuts[0], 16), 'both');
  const sk = opsToSketch(p, 16);
  const prof = profEnts(sk);
  // верхняя сторона сечения — на 4 мм ниже: было 4..10 (h 6), станет 4..14 (h 10)
  for (const e of prof) {
    for (const id of [e.p1, e.p2]) {
      const q = M.pointOf(sk, id);
      if (Math.abs(q.y - 10) < 1e-9) M.setPoint(sk, id, q.x, 14);
    }
  }
  const out = sketchToOps(sk, p, 16);
  const c = out.cuts[0];
  const b = box(c.prof.elems);
  assert.equal(c.d, 10);
  assert.equal(c.w, 8);
  /* placeProfileToFace для 'mid' держит СЕРЕДИНУ прежнего сечения (7 мм):
     h 10 ⇒ 2..12, а не 4..14, куда сечение утащил правкой. */
  assert.ok(Math.abs(b.y0 - 2) < 1e-9, 'y0 ' + b.y0);
  assert.ok(Math.abs(b.y1 - 12) < 1e-9, 'y1 ' + b.y1);
});

test('sketchToOps: окружность в сечении — не сторона (в prof не попадает)', () => {
  const p = panel();
  const sk = opsToSketch(p, 16);
  M.addCircle(sk, M.addPoint(sk, 200, 60), 5, { role: 'profile', idx: 0, side: 'top', kind: 'groove' });
  const out = sketchToOps(sk, p, 16);
  const c = out.cuts[0];
  assert.equal(c.prof.elems.length, 4);
  assert.ok(c.prof.elems.every(e => e.t !== 'circle'));
});

test('sketchToOps: оторванный сегмент сечения отцепляется и предупреждает', () => {
  const p = panel();
  const sk = opsToSketch(p, 16);
  const strayId = M.addLine(sk, M.addPoint(sk, 400, 60), M.addPoint(sk, 460, 60),
    { role: 'profile', idx: 0, side: 'top', kind: 'groove', seg: 9 });
  const stray = sk.entities.find(e => e.id === strayId);
  const warn = [];
  const out = sketchToOps(sk, p, 16, undefined, warn);
  assert.equal(out.cuts[0].prof.elems.length, 4);   // замкнутый профиль — без баллыша
  assert.equal(stray.meta.role, undefined);         // свободная геометрия
  assert.equal(stray.meta.idx, undefined);
  assert.equal(stray.meta.seg, undefined);
  assert.ok(warn.some(t => t.includes('Сегмент сечения отсоединён')), warn.join(' | '));
});

test('sketchToOps: сечение чужой стороны не переписывается', () => {
  const p = panel();
  const sk = opsToSketch(p, 16);
  const prof = profEnts(sk);
  M.setPoint(sk, prof[0].p1, 120, 10);
  const out = sketchToOps(sk, p, 16, 'bottom');     // сечение на 'top' — чужая грань
  assert.equal(out.cuts[0].ptype, '3');
  assert.equal(box(out.cuts[0].prof.elems).x0, 100);
  assert.equal(out.cuts[0].w, 8);
});

test('sketchToOps: своё (не прямоугольное) сечение ⇒ вид «паз с профилем»', () => {
  const p = panel();
  p.cuts[0].prof = {
    ccw: true,
    elems: [
      { t: 'line', p1: { x: 100, y: 10 }, p2: { x: 108, y: 10 } },
      { t: 'line', p1: { x: 108, y: 10 }, p2: { x: 104, y: 16 } },
      { t: 'line', p1: { x: 104, y: 16 }, p2: { x: 100, y: 10 } }
    ]
  };
  const out = sketchToOps(opsToSketch(p, 16), p, 16);
  const c = out.cuts[0];
  assert.equal(c.prof.elems.length, 3);
  assert.equal(c.ptype, '1');
  assert.equal(c.w, 8);
  assert.equal(c.d, 6);
  assert.equal(kindOfCut(c), 'profileGroove');
  /* Углы дуг выходят из точек числами, а не строками — иначе modelxml.js
     пишет a1="undefined" и Базис файл не принимает. */
  for (const e of c.prof.elems) {
    assert.equal(typeof e.p1.x, 'number');
  }
});

test('sketchToOps: выборка (prof без traj) — роль остаётся cut, сечение не трогаем', () => {
  const p = panel();
  p.cuts[0] = { type: '2', ptype: '0', w: 0, d: 0, prof: rect(40, 60, 120, 90) };
  const sk = opsToSketch(p, 16);
  assert.equal(profEnts(sk).length, 0);             // область выборки — не сечение
  assert.equal(cutEnts(sk).length, 4);
  const out = sketchToOps(sk, p, 16);
  assert.equal(out.cuts[0].prof.elems.length, 4);
  assert.equal(out.cuts[0].ptype, '0');             // не стал «своим профилем»
  assert.equal(box(out.cuts[0].prof.elems).x0, 40);
});

// Правка координат отверстия переносится только со СВОЕЙ стороны; на чужой —
// блокируется, но НЕ МОЛЧА: пользователь перемещал окружность и должен увидеть
// причину («пропавшая связь» скриптовых отверстий Фасады_мастер).
test('sketchToOps: перемещение отверстия на чужой стороне не применяется и предупреждает', () => {
  const p = panel();
  // отверстие входит с обратной стороны (z=0, сверло из Z0) — сторона bottom
  p.holes = [{ x: 50, y: 40, z: 0, dz: 1, dx: 0, dy: 0, d: 8, r: 4, depth: 6, mode: '0' }];
  const sk = opsToSketch(p, 16);
  const circ = sk.entities.find((e) => e.meta && e.meta.role === 'hole' && e.type === 'circle');
  M.pointOf(sk, circ.c).x = 90;                     // пользователь перетащил центр
  const warns = [];
  const blocked = { ...p, holes: [JSON.parse(JSON.stringify(p.holes[0]))] };
  sketchToOps(sk, blocked, 16, 'top', warns);       // лицевая грань — не его сторона
  assert.equal(blocked.holes[0].x, 50, 'координата не перезаписана');
  assert.ok(warns.some((w) => w.includes('другой стороне')), warns.join('; '));
  // СВОЯ сторона (обратная) — переносится
  const own = { ...p, holes: [JSON.parse(JSON.stringify(p.holes[0]))] };
  const warnsOwn = [];
  sketchToOps(sk, own, 16, 'bottom', warnsOwn);
  assert.equal(own.holes[0].x, 90, 'координата перенесена со своей стороны');
  assert.equal(warnsOwn.length, 0);
});
