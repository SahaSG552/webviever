// brep-worker.js — smlibwasm живёт здесь. Главный поток получает только тесселляцию.
// Протокол: {id, op, payload} -> {id, ok, result?, error?} (буферы — transferable)
// ops: buildPanel {uid, panel} | exportStep {items:[{uid, matrix16}]} | dispose {uid} | clear
import * as S from '@classcad/smlibwasm';

const D2R = Math.PI / 180;
const parts = new Map(); // uid -> Part (ЛСК панели)

// сырой bbox элементов (без семантики — для ширины профиля/капсулы)
function rawBBox(elems) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const dot = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  for (const e of elems) {
    if (e.t === 'line') { dot(e.p1.x, e.p1.y); dot(e.p2.x, e.p2.y); }
    else if (e.t === 'arc' || e.t === 'circle') {
      const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
      dot(e.c.x - r, e.c.y - r); dot(e.c.x + r, e.c.y + r);
    } else if (e.t === 'list' && e.contour) {
      const b = rawBBox(e.contour.elems);
      if (b) { dot(b.x0, b.y0); dot(b.x1, b.y1); }
    }
  }
  if (!(x1 > x0)) return null;
  return { x0, x1, y0, y1 };
}

// ---------- разбивка элементов контура на замкнутые цепочки (общая с three-initial) ----------
import { chainElems, chainArea, isCcw } from './contour.js';
import { holeCylinder } from './ops/edit.js';
import { profBBox, loftStations } from './opgeom.js';

// одна цепочка элементов → S.Wire (микроразрывы между элементами закрываются линиями).
// close=false — открытый провод (пути траекторий: замыкание добавляло бы хорду и ломало sweep)
function wireOfChain(chain, close = true) {
  if (chain.circle) {
    const e = chain.elems[0], r = e.r;
    const w = new S.Wire([
      S.ThreePointArc([e.c.x + r, e.c.y], [e.c.x, e.c.y + r], [e.c.x - r, e.c.y]),
      S.ThreePointArc([e.c.x - r, e.c.y], [e.c.x, e.c.y - r], [e.c.x + r, e.c.y])
    ]);
    if (!close) return w;
    return w.close();
  }
  if (chain.circle) {
    const e = chain.elems[0], r = e.r;
    return new S.Wire([
      S.ThreePointArc([e.c.x + r, e.c.y], [e.c.x, e.c.y + r], [e.c.x - r, e.c.y]),
      S.ThreePointArc([e.c.x - r, e.c.y], [e.c.x, e.c.y - r], [e.c.x + r, e.c.y])
    ]).close();
  }
  // Микроразрывы (B3D округляет координаты до ~5e-5 мм): притягиваем
  // начало элемента к концу предыдущего и замыкаем последний→первый, иначе
  // Wire получается НЕзамкнутым (extrude failed SM_ERR / needs closed wires).
  const es = chain.elems.map(e => ({ ...e, p1: e.p1 && { ...e.p1 }, p2: e.p2 && { ...e.p2 } }));
  for (let i = 1; i < es.length; i++) {
    const a = es[i].p1, b = es[i - 1].p2;
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d > 1e-9 && d <= 0.005) es[i].p1 = { x: b.x, y: b.y };
  }
  if (close && es.length) {
    const a = es[es.length - 1].p2, b = es[0].p1;
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d > 1e-9 && d <= 0.005) es[es.length - 1].p2 = { x: b.x, y: b.y };
  }
  const edges = [];
  let prev = null;
  // Концы элементов уже сшиты выше; разрыв > 0.005 мм (битый контур)
  // закрываем соединительной линией, как раньше.
  for (const e of es) {
    if (e.t === 'line') {
      if (prev) {
        const d = Math.hypot(e.p1.x - prev.x, e.p1.y - prev.y);
        if (d > 0.005) edges.push(S.Line([prev.x, prev.y], [e.p1.x, e.p1.y]));
      }
      edges.push(S.Line([e.p1.x, e.p1.y], [e.p2.x, e.p2.y]));
      prev = e.p2;
    } else if (e.t === 'arc') {
      if (prev) {
        const d = Math.hypot(e.p1.x - prev.x, e.p1.y - prev.y);
        if (d > 0.005) edges.push(S.Line([prev.x, prev.y], [e.p1.x, e.p1.y]));
      }
      const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
      let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x), a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
      if (isCcw(e) && a2 < a1) a2 += 2 * Math.PI;
      if (!isCcw(e) && a2 > a1) a2 -= 2 * Math.PI;
      const am = (a1 + a2) / 2;
      edges.push(S.ThreePointArc([e.p1.x, e.p1.y], [e.c.x + r * Math.cos(am), e.c.y + r * Math.sin(am)], [e.p2.x, e.p2.y]));
      prev = e.p2;
    }
  }
  if (!edges.length) return null;
  let w;
  try { w = new S.Wire(edges, { sort: false }); } catch (e) { w = new S.Wire(edges); }
  if (!close) return w;
  try { w = w.close(); } catch (e) {}
  return w;
}

// контур панели (может быть несколько замкнутых петель) → { outer, holes[] } wire'ы
function contourWires(elems) {
  const direct = elems.filter(e => e.t !== 'list');
  const lists = elems.filter(e => e.t === 'list');
  const chains = chainElems(direct);
  let outer = null, outerA = -1;
  const holes = [];
  for (const ch of chains) {
    const a = Math.abs(chainArea(ch.elems));
    if (a > outerA) { outerA = a; outer = ch; }
  }
  for (const ch of chains) if (ch !== outer) holes.push(ch);
  for (const l of lists) if (l.contour) for (const ch of chainElems(l.contour.elems)) holes.push(ch);
  return {
    outer: outer ? wireOfChain(outer) : null,
    holes: holes.map(ch => wireOfChain(ch)).filter(Boolean)
  };
}

// все провода одного контура (для сечений пазов — берём первую/наибольшую петлю)
function wireFromElems(elems, close = true) {
  const chains = chainElems(elems);
  if (!chains.length) return null;
  let best = chains[0], bestA = -1;
  for (const ch of chains) { const a = Math.abs(chainArea(ch.elems)); if (a > bestA) { bestA = a; best = ch; } }
  return wireOfChain(best, close);
}

function orientZtoDir(shape, d) {
  const len = Math.hypot(d.x, d.y, d.z) || 1;
  const dir = { x: d.x / len, y: d.y / len, z: d.z / len };
  if (Math.abs(dir.z) > 0.9999) return shape;
  const cross = { x: -dir.y, y: dir.x, z: 0 };
  const cl = Math.hypot(cross.x, cross.y, cross.z);
  const angle = Math.acos(Math.max(-1, Math.min(1, dir.z)));
  const ax = cl > 1e-6 ? [cross.x / cl, cross.y / cl, cross.z / cl] : [1, 0, 0];
  return shape.rotate(new S.Axis([0, 0, 0], ax), angle / D2R);
}

// точный bbox профиля и станции пути — в общем модуле opgeom (их же считает оверлей выделения)

// sweep-паз (фрезеровка профилем фрезы по траектории, DXF-классы contour/frax):
// prof — профиль ФРЕЗЫ в локальных координатах (Y вне [0,thk]), traj — путь на пласти.
// Правило: верх профиля (ymax) — ровно на обрабатываемой пласти, кончик уходит вглубь
// на высоту профиля. Сторона — по front (1→HighZ, 0→LowZ): для траекторных пазов
// флаг достоверен (эталон: f=1 режет от HighZ).
function cutterBBox(prof, t) {
  const bb = profBBox(prof);
  if (!bb) return null;
  if (bb.y0 < -0.5 || bb.y1 > t + 0.5) return bb;
  return null;
}

// экструд профиля поперёк пути: локальные X→поперёк (N), Y→вверх (Z), экструд вдоль пути (D).
// nudge (мм) — сдвиг инструмента ПОПЕРЁК пути (локальный X): нужен, когда инструмент
// касается грани детали (SM_ERR: «operands may touch only along an edge»).
function profileExtrude(face, p1, p2, zoff, nudge) {
  const dx = p2.x - p1.x, dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 0)) return null;
  const D = [dx / len, dy / len, 0];
  const N = [-D[1], D[0], 0];
  const n = nudge || 0;
  return S.extrude(face, len).moved(new S.Location([
    [N[0], 0, D[0], p1.x + N[0] * n],
    [N[1], 0, D[1], p1.y + N[1] * n],
    [0, 1, 0, zoff],
    [0, 0, 0, 1]
  ]));
}

// один паз → вычитаемое тело (или null = пропустить). Бросает исключение при ошибке построения.
// Поднять ВЕРХ профиля (вершины прямых на y = ymax) на up мм — «хвост» над пластью.
// Грань инструмента перестаёт быть копиланарной грани детали ⇒ boolean не падает
// на «operands may touch only along an edge». Объём ВНУТРИ детали не меняется:
// добавка целиком выше обрабатываемой грани.
function raiseTop(prof, up, ymax) {
  if (!up) return prof;
  const out = [];
  for (const e of prof) {
    if (e.t !== 'line') { out.push(e); continue; }
    const p1 = (Math.abs(e.p1.y - ymax) < 1e-6) ? { x: e.p1.x, y: e.p1.y + up } : e.p1;
    const p2 = (Math.abs(e.p2.y - ymax) < 1e-6) ? { x: e.p2.x, y: e.p2.y + up } : e.p2;
    out.push({ ...e, p1, p2 });
  }
  return out;
}

// Расширить границу сечения, лежащую точно на наружной пласти панели.
// Без небольшого выхода инструмента за грань OCCT может посчитать совпадающие
// поверхности касанием, а не объёмным пересечением (особенно на пазах с поворотом).
function extendPanelFaceEdges(prof, thickness, epsilon = 0.05) {
  const ys = prof.flatMap(e => e.t === 'line' ? [e.p1.y, e.p2.y] : []);
  if (!ys.length) return prof;
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  const move = p => {
    if (Math.abs(p.y - y0) < 1e-6 && Math.abs(y0) < 0.5) return { x: p.x, y: p.y - epsilon };
    if (Math.abs(p.y - y1) < 1e-6 && Math.abs(y1 - thickness) < 0.5) return { x: p.x, y: p.y + epsilon };
    return p;
  };
  return prof.map(e => e.t === 'line' ? { ...e, p1: move(e.p1), p2: move(e.p2) } : e);
}

function cutSolid(cut, t, nudge, extend, contourElems) {
  const traj = cut.traj && cut.traj.elems;
  const prof = cut.prof && cut.prof.elems;
  if (!prof || !prof.length) return null;
  // выборка (type=2): prof — область в ЛСК ПАНЕЛИ; глубина |thick|; thick<0 → от HighZ (эталон CNC: Thickness<0 ? HIGH : LOW)
  if (String(cut.type) === '2') {
    const d = Math.abs(cut.thick || 0) || cut.d || 0;
    if (!d) return null;
    const w = wireFromElems(prof);
    if (!w) return null;
    let solid = S.extrude(S.makeFace(w), d);
    if ((cut.thick || 0) < 0) solid = solid.translate(0, 0, t - d);
    return solid;
  }
  if (!traj || !traj.length) return null;
  // sweep-паз профилем фрезы: верх профиля на пласти, кончик вглубь на высоту профиля
  const cbb = cutterBBox(prof, t);
  if (cbb) {
    const faceZ = String(cut.front) === '1' ? t : 0;
    const zoff = faceZ - cbb.y1;
    // верх тела — на пласть (sweep центрирует профиль на пути, нормализуем по факту)
    const topAtFace = s => {
      if (!s) return s;
      try {
        const b = s.bbox();
        const dz = faceZ - b.max.z;
        if (Math.abs(dz) > 0.01) return s.translate(0, 0, dz);
      } catch (e) {}
      return s;
    };
    const w = wireFromElems(raiseTop(prof, extend, cbb.y1));
    if (!w) return null;
    const face = S.makeFace(w);
    if (traj.length === 1 && traj[0].t === 'line') {
      return topAtFace(profileExtrude(face, traj[0].p1, traj[0].p2, zoff, nudge));
    }
    // криволинейный путь: ОДИН ruled-loft профиля по станциям пути (без стыков инструментов:
    // любые два стыкующихся тела с вогнутым профилем дают не-многообразие на стыке).
    const stations = loftStations(traj);
    if (stations.length < 2) return null;
    // секции — явной матрицей (как profileExtrude): X→поперёк N, Y→вверх, origin=станция
    const sections = stations.map(s => {
      const N = [-s.d.y, s.d.x, 0];
      const n = nudge || 0;
      return S.makeFace(wireFromElems(raiseTop(prof, extend, cbb.y1))).moved(new S.Location([
        [N[0], 0, 0, s.p.x + N[0] * n],
        [N[1], 0, 0, s.p.y + N[1] * n],
        [0, 1, 0, zoff],
        [0, 0, 0, 1]
      ]));
    });
    return topAtFace(S.loft(sections, { ruled: true }));
  }
  // призмовые пазы по эталону DXF_to_CNC: сечение (X_s=поперёк от линии траектории, Y_s=толщина: 0→LowZ, thk→HighZ).
  // Сторона и глубина — чистая геометрия сечения, флаг FrontSide игнорируется (он врёт, probe8).
  // extend=-1 — последняя попытка без выхода профиля за пласть (SM_ERR/0 у ядра на косом торце)
  const w = wireFromElems(extendPanelFaceEdges(prof, t, extend === -1 ? 0 : 0.05));
  if (!w) return null;
  const face = S.makeFace(w);
  let solid = null;
  if (traj.length === 1 && traj[0].t === 'line') {
    const p1 = traj[0].p1, p2 = traj[0].p2;
    const dx = p2.x - p1.x, dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy);
    if (!(len > 0)) return null;
    const D = [dx / len, dy / len, 0];
    const N = [-D[1], D[0], 0];
    // экструд идёт вдоль локального +Z: origin=p1, локальная Z → D → тело покрывает p1..p2.
    // nudge нужен и здесь: CUT_TRIES обходит касание инструмента с гранью панели,
    // а без сдвига призмовая ветка повторяла бы один и тот же неудачный boolean.
    const n = nudge || 0;
    solid = S.extrude(face, len).moved(new S.Location([
      [N[0], 0, D[0], p1.x + N[0] * n],
      [N[1], 0, D[1], p1.y + N[1] * n],
      [0, 1, 0, 0],
      [0, 0, 0, 1]
    ]));
  } else {
    // криволинейная траектория: sweep с профилем, поставленным перпендикулярно пути в его начале
    const path = wireFromElems(traj, false);
    if (!path) return null;
    const e0 = traj[0];
    const st = (e0.t === 'line' || e0.t === 'arc') ? e0.p1 : (e0.c ? { x: e0.c.x + (e0.r || 0), y: e0.c.y } : null);
    if (!st) return null;
    let tan;
    if (e0.t === 'line') tan = [e0.p2.x - e0.p1.x, e0.p2.y - e0.p1.y];
    else if (e0.t === 'arc') {
      const rx = e0.p1.x - e0.c.x, ry = e0.p1.y - e0.c.y;
      tan = e0.dir ? [-ry, rx] : [ry, -rx];
    } else return null;
    const tl = Math.hypot(tan[0], tan[1]);
    if (!(tl > 0)) return null;
    const D = [tan[0] / tl, tan[1] / tl, 0];
    const N = [-D[1], D[0], 0];
    const plane = new S.Plane([st.x, st.y, 0], N, D);
    try {
      solid = S.sweep(face.on(plane), path, { sharpCorners: true });
    } catch (es) {
      // профиль велик для радиуса поворота: фолбэк-капсула шириной профиля (канон CNC: контурная фрезеровка Ø инструмента)
      const bb = rawBBox(prof);
      if (!bb) throw es;
      const w = bb.x1 - bb.x0;
      const depth = (bb.y1 > t + 0.5) ? (t - bb.y0) : (bb.y0 < 0.5 ? bb.y1 : bb.y1 - bb.y0);
      if (!(w > 0) || !(depth > 0)) throw es;
      let cap = S.extrude(S.Stroke(path, w), depth);
      if (bb.y1 > t + 0.5) cap = cap.translate(0, 0, t - depth);
      solid = cap;
    }
  }
  return solid;
}

// Вырезать паз из детали. При SM_ERR (инструмент КАСАЕТСЯ грани/ребра детали —
// «the operands may touch only along an edge…») повторяем cut со сдвигом инструмента
// ПОПЕРЁК траектории и «хвостом» профиля над пластью:
//   [сдвиг наружу, мм; хвост над пластью, мм]
// Сдвиг «наружу» = вдоль −N (материал профиля лежит в +N, т.е. стенка инструмента —
// сторона кромки детали). Пример: АР261, панель «10 Дверь1», паз «R4» — стенка
// инструмента в 0.0005 мм от кромки детали, kernel считал касанием.
const CUT_TRIES = [
  { nudge: 0, extend: 0 },
  { nudge: -0.05, extend: 1 },
  { nudge: -0.2, extend: 1 },
  { nudge: -0.5, extend: 2 },
  { nudge: 0.05, extend: 1 },
  { nudge: 0, extend: 0.05 },
  { nudge: 0, extend: 0.2 },
  { nudge: 0, extend: -1 },
];
function applyCut(part, cut, t, contourElems) {
  let last = null;
  for (const tr of CUT_TRIES) {
    try {
      const res = cutSolid(cut, t, tr.nudge, tr.extend, contourElems);
      if (!res) return { ok: true, part };
      const list = Array.isArray(res) ? res : [res];
      if (list.length > 1) {
        // стыкующиеся инструменты одного паза: сначала fuse в один, потом один cut
        try {
          const tool = list[0].fuse(list.slice(1));
          const next = saneCut(part, tool);
          for (const item of list) { try { item.dispose && item.dispose(); } catch (e) {} }
          return { ok: true, part: next, tools: [tool] };
        } catch (e) { return { ok: true, part: saneCut(part, list), tools: list }; }
      }
      return { ok: true, part: saneCut(part, list[0]), tools: [list[0]] };
    } catch (e) {
      last = e;
      const msg = String((e && e.message) || e);
      if (!/SM_ERR|touch|overlap|manifold|подозрительный/i.test(msg)) break;   // не касание/мусор — сдвиг не поможет
    }
  }
  return { ok: false, err: last && last.message ? last.message : String(last) };
}

// ближайшая точка контура (в XY) к заданной точке + расстояние до неё
function nearestContourPoint(elems, x, y) {
  let best = null, bestD = Infinity;
  for (const e of elems) {
    if (e.t !== 'line' || !e.p1 || !e.p2) continue;
    const p1 = e.p1, p2 = e.p2;
    const vx = p2.x - p1.x, vy = p2.y - p1.y;
    const L2 = vx * vx + vy * vy;
    if (!(L2 > 1e-9)) continue;
    let tt = ((x - p1.x) * vx + (y - p1.y) * vy) / L2;
    tt = Math.max(0, Math.min(1, tt));
    const px = p1.x + tt * vx, py = p1.y + tt * vy;
    const d = Math.hypot(x - px, y - py);
    if (d < bestD) { bestD = d; best = { x: px, y: py, d }; }
  }
  return best;
}

// цилиндр сверла: сверло идёт ОТ входа вглубь на depth, вылет ±1 мм
function drillCylinder(c) {
  let cyl = S.Cylinder(c.r, c.depth + 2);
  cyl = orientZtoDir(cyl, c.dir);
  return cyl.moved(S.Pos(c.center.x, c.center.y, c.center.z));
}

/**
 * Вырезать отверстие с устойчивостью к краю панели.
 *
 * Обычный boolean падает у края (замерено на АР263.b3d, панель «Стеллаж_Зад_Ст»):
 *  - касание (расстояние от центра до контура = радиусу) → OCCT «not a closed,
 *    manifold solid; the operands may touch only along an edge…»;
 *  - выход за контур → цилиндр пересекает ребро панели, результат не manifold.
 * Обход: (1) отодвинуть инструмент на ε внутрь панели; (2) ограничить инструмент
 * плитой (intersect) — получается вырез в краю, как в Базисе; (3) в крайнем
 * случае — уменьшить радиус, чтобы круг не выходил за контур.
 */
// Касание с уже вырезанным пазом: стенка паза совпадает с образующей
// цилиндра (например, отверстие Ø10 ровно упирается в паз). OCCT считает это
// касанием, а не объёмным пересечением. Сдвиг на 0.05 мм в любую сторону
// разрывает касание; смещение меньше точности станка.
const HOLE_NUDGES = [
  { x: 0.05, y: 0 }, { x: -0.05, y: 0 }, { x: 0, y: 0.05 }, { x: 0, y: -0.05 },
  { x: 0.05, y: 0.05 }, { x: 0.05, y: -0.05 }, { x: -0.05, y: 0.05 }, { x: -0.05, y: -0.05 },
];

/** Сдвиги «в сторону уже вырезанного паза» — чтобы отверстие открывалось в паз,
 *  а не оставляло 0.05 мм перемычку. */
function nudgesTowardCuts(c, cutTools) {
  const out = [];
  for (const tool of cutTools || []) {
    let b = null;
    try { b = tool.bbox(); } catch (e) { continue; }
    if (!b || !b.min || !b.max) continue;
    const nx = Math.max(b.min.x, Math.min(c.entry.x, b.max.x));
    const ny = Math.max(b.min.y, Math.min(c.entry.y, b.max.y));
    const dx = c.entry.x - nx, dy = c.entry.y - ny;
    const dist = Math.hypot(dx, dy);
    if (dist > 1e-6 && Math.abs(dist - c.r) < 0.2) {
      out.push({ x: -dx / dist * 0.05, y: -dy / dist * 0.05 });
    }
  }
  return out;
}

/**
 * Boolean с проверкой результата. Кернел в конфигурации «инструмент частично
 * залезает в пустоту ранее вырезанного паза» кроме SM_ERR умеет и МОЛЧА
 * возвращать мусор: замер LERCOM1053, диск Ø35 z12..13.5 у паза «Профиль I» →
 * v=0 без ошибки. Контракт: результат валиден по объёму (не пуст и не больше
 * исходника) — иначе исключение, чтобы сработал следующий обход.
 */
function saneCut(part, tool) {
  const v0 = part.volume;
  const r = Array.isArray(tool) ? part.cut(...tool) : part.cut(tool);
  const v1 = r.volume;
  const tol = Math.max(1e-6, Math.abs(v0) * 1e-9);
  if (!(v1 > tol) || v1 > v0 + tol) {
    try { r.dispose && r.dispose(); } catch (e) {}
    throw new Error('boolean: подозрительный результат (v ' + v0.toFixed(1) + ' → ' + v1.toFixed(1) + ')');
  }
  return r;
}

/** Призма-«цилиндр» с n гранями в позиции сверла (см. faceted fallback в cutHole). */
function facetedDrill(c, n) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = 2 * Math.PI * i / n;
    pts.push([c.r * Math.cos(a), c.r * Math.sin(a)]);
  }
  // центр призмы в нуле (как у S.Cylinder): вращение orientZtoDir вокруг
  // происхождения, затем перенос в точку сверла
  let pr = S.extrude(S.Polygon(pts), c.depth + 2).moved(S.Pos(0, 0, -(c.depth + 2) / 2));
  pr = orientZtoDir(pr, c.dir);
  return pr.moved(S.Pos(c.center.x, c.center.y, c.center.z));
}

function cutWithDrill(part, c) {
  const tool = drillCylinder(c);
  try { return saneCut(part, tool); }
  finally { try { tool.dispose && tool.dispose(); } catch (e) {} }
}

/**
 * Рецепт кернела из текста ошибки: «a tool overlaps an earlier cut or boss
 * along a parallel face (combine the tools first and apply them at once:
 * part.cut(tool1.fuse(tool2)))». Инструмент отверстия после трима копланарен
 * стенке/дну паза (SM: degenerate touch), без трима — залезает в объём паза
 * (SM: parallel face). Обход: обрезать инструмент по пазам, склеить (fuse)
 * с инструментами пересекающихся пазов и вырезать ОДНИМ boolean.
 * Возвращает новую деталь или null (если пересечений нет/не вышло).
 */
function fusedWithCuts(part, trimmed, cutTools) {
  let tb = null;
  try { tb = trimmed.bbox(); } catch (e) { return null; }
  const ovl = [];
  for (const ct of cutTools || []) {
    let cb = null;
    try { cb = ct.bbox(); } catch (e) { continue; }
    if (bboxOverlaps(tb, cb)) ovl.push(ct);
  }
  if (!ovl.length) return null;
  let fused = null;
  try {
    fused = trimmed.fuse(ovl);
    return saneCut(part, fused);
  } catch (e) {
    return null;
  } finally {
    try { fused && fused.dispose && fused.dispose(); } catch (e) {}
  }
}

function cutHole(part, prism, c, contourElems, cutTools = []) {
  try {
    return cutWithDrill(part, c);
  } catch (e1) {
    const near = (c.vertical && contourElems.length)
      ? nearestContourPoint(contourElems, c.entry.x, c.entry.y)
      : null;
    if (near) {
      const EPS = 0.05;
      if (Math.abs(near.d - c.r) < 0.05) {
        // касание края — отодвигаем инструмент от него (внутрь панели)
        const nx = c.entry.x - near.x, ny = c.entry.y - near.y;
        const len = Math.hypot(nx, ny) || 1;
        const c2 = Object.assign({}, c, {
          entry: { x: c.entry.x + nx / len * EPS, y: c.entry.y + ny / len * EPS, z: c.entry.z },
          center: { x: c.center.x + nx / len * EPS, y: c.center.y + ny / len * EPS, z: c.center.z },
        });
        try { return cutWithDrill(part, c2); } catch (e2) { /* дальше — intersect */ }
      }
      if (near.d < c.r) {
        // отверстие выходит за контур — вырезаем пересечение с плитой (вырез в краю)
        try {
          // трим о пазы и здесь: инструмент не должен лезть в уже пустой объём
          let tool = drillCylinder(c);
          tool = trimTool(tool, cutTools);
          if (!tool || tool.volume < 1e-5) throw new Error('пустой инструмент');
          const limited = tool.intersect(prism);
          try { tool.dispose && tool.dispose(); } catch (e) {}
          const r = part.cut(limited);
          try { limited.dispose && limited.dispose(); } catch (e2) {}
          return r;
        } catch (e3) { /* не вышло — уменьшенный радиус */ }
        const r2 = Math.max(0.5, near.d - EPS);
        try { return cutWithDrill(part, Object.assign({}, c, { r: r2 })); } catch (e4) { /* не вышло */ }
      }
    }
    // Отверстие касается стенки ранее вырезанного паза/отверстия. Сперва —
    // рецепт кернела (fusedWithCuts): trim+fuse и один boolean. Только потом
    // сдвиги сверла на доли миллиметра.
    try {
      const trimmed = trimTool(drillCylinder(c), cutTools);
      if (trimmed && trimmed.volume > 1e-5) {
        const rf = fusedWithCuts(part, trimmed, cutTools);
        try { trimmed.dispose && trimmed.dispose(); } catch (e) {}
        if (rf) return rf;
      } else {
        try { trimmed && trimmed.dispose && trimmed.dispose(); } catch (e) {}
      }
    } catch (e) { /* ниже — сдвиги */ }
    // Точный цилиндр против поверхностей sweep-паза валит кернел (замер:
    // LERCOM1053, Ø35 у паза «Профиль I»: SM_ERR на любых сдвигах/триме/fuse,
    // при этом многогранная призма режет ту же зону без проблем). Пробуем
    // 96-гранную призму (погрешность радиуса ~0.01 мм — на экране круг).
    if (c.r >= 2) {
      try {
        const fp = facetedDrill(c, 96);
        try { return saneCut(part, fp); }
        finally { try { fp.dispose && fp.dispose(); } catch (e) {} }
      } catch (e) { /* ниже — сдвиги */ }
    }
    const nudges = nudgesTowardCuts(c, cutTools);
    for (const d of HOLE_NUDGES) nudges.push(d);
    for (const d of nudges) {
      const c2 = {
        ...c,
        entry: { x: c.entry.x + d.x, y: c.entry.y + d.y, z: c.entry.z },
        center: { x: c.center.x + d.x, y: c.center.y + d.y, z: c.center.z },
      };
      try { return cutWithDrill(part, c2); } catch (e5) { /* следующий сдвиг */ }
    }
    throw e1;
  }
}

// ---------- кэш плиты-призмы (после пазов, до сверловки) ----------
// Правка отверстий — самая частая точечная правка (gumball, Ø/глубина, adopt):
// плита и пазы при этом не меняются. Замер: плита 600×400 + 20 отв. — полный
// прогон 117 мс, от кэшированной базы 7 мс. `part.cut` не мутирует приёмник
// (проверено probe-ом), поэтому кэшированную базу можно резать многократно.
const preDrills = new Map(); // uid → { key, prism, plate }
const PRE_DRILL_MAX = 16;    // LRU: держим базу у последних правимых панелей

// сигнатура ВСЕГО кроме отверстий: толщина + контур + пазы (в порядке применения)
function plateKey(panel) {
  return JSON.stringify({
    t: Math.abs(panel.thickness || 16),
    c: panel.contour && panel.contour.elems,
    cuts: panel.cuts || [],
  });
}

// Утилизация шейпа один раз: plate/prism/tools и постоянная Part могут быть
// ОДНИМ объектом (панель без отверстий) — двойной dispose валит wasm целиком.
function disposeOne(obj, seen) {
  if (seen) { if (seen.has(obj)) return; seen.add(obj); }
  try { obj.dispose && obj.dispose(); } catch (e) {}
}

/** Постоянная Part uid — она может совпадать с кэшированной плитой. */
function livePartFor(k) { return parts.get(k) ?? parts.get(Number(k)) ?? null; }

/**
 * Утилизировать запись кэша. `seen` — уже диспоузнутые; `keep` — объект,
 * который НЕ утилизируем (живая Part в parts перенимает владение).
 */
function disposePlateRec(rec, seen, keep) {
  for (const sh of [rec.plate, rec.prism !== rec.plate ? rec.prism : null]) {
    if (!sh || sh === keep) continue;
    disposeOne(sh, seen);
  }
  for (const tl of (rec.tools || [])) disposeOne(tl, seen);
}

function flushPreDrills(seen) {
  for (const [k, rec] of preDrills) disposePlateRec(rec, seen, livePartFor(k));
  preDrills.clear();
}

/** Утилизация панели целиком: постоянная Part + запись кэша плиты того же uid. */
function disposeUid(uid) {
  const k = String(uid);
  const seen = new Set();
  const part = parts.get(uid) ?? parts.get(k);
  const rec = preDrills.get(k);
  if (part) { parts.delete(k); parts.delete(Number(k)); disposeOne(part, seen); }
  if (rec) { preDrills.delete(k); disposePlateRec(rec, seen, part); }
}

function cachePlate(uid, key, prism, plate, tools) {
  if (uid == null) return;
  const k = String(uid);
  const live = livePartFor(k);
  const prev = preDrills.get(k);
  if (prev) { // старые шейпы больше не нужны (cut-результаты уже независимы)
    preDrills.delete(k);
    disposePlateRec(prev, null, live);
  }
  while (preDrills.size >= PRE_DRILL_MAX) {
    const oldest = preDrills.keys().next().value;
    const ev = preDrills.get(oldest);
    preDrills.delete(oldest);
    disposePlateRec(ev, null, livePartFor(oldest));
  }
  // владение tools переходит кэшу: их НЕ диспоузим в конце buildPanel
  preDrills.set(k, { key, prism, plate, tools: tools || [] });
}

// bbox-предпроверка трима: boolean «отверстие×паз» дорого, а пересекаются
// обычно 0–2 пары из holes×cuts — несовпадающие по bbox пропускаем
function bboxOverlaps(a, b, eps = 0.5) {
  if (!a || !b || !a.min || !b.min) return true; // нет габарита — режем как раньше
  return a.min.x - eps <= b.max.x && b.min.x - eps <= a.max.x &&
         a.min.y - eps <= b.max.y && b.min.y - eps <= a.max.y &&
         a.min.z - eps <= b.max.z && b.min.z - eps <= a.max.z;
}

/** Отрезать от инструмента отверстия объём уже вырезанных пазов (с bbox-гейтом). */
function trimTool(tool, cutTools) {
  try {
    for (const cutTool of cutTools) {
      if (!tool || tool.volume < 1e-5) break;
      let tb = null, cb = null;
      try { tb = tool.bbox(); } catch (e) {}
      try { cb = cutTool.bbox(); } catch (e) {}
      if (!bboxOverlaps(tb, cb)) continue;
      const residual = tool.cut(cutTool);
      try { tool.dispose && tool.dispose(); } catch (e) {}
      tool = residual;
    }
  } catch (e) {
    try { tool?.dispose && tool.dispose(); } catch (e2) {}
    return null;
  }
  return tool;
}

function buildPanel(panel, uid) {
  const cutFails = [];
  const holeFails = [];
  const c = panel.contour;
  if (!c || !c.elems || !c.elems.length) throw new Error('нет контура');
  const t = Math.abs(panel.thickness || 16);

  // Кэш плиты (см. preDrills): при правке только отверстий базу не строим заново.
  // На cache-hit переносим и инструменты пазов (cutTools): без них трим цилиндра
  // отверстия о стенку паза пропускается — результат для отверстий у паза
  // становился бы зависимым от истории вызовов (аудит cad2, P1-1).
  const key = uid != null ? plateKey(panel) : null;
  const cached = key ? preDrills.get(String(uid)) : null;
  let part = null;
  let prism = null;       // плита до вырезов — ограничивает инструмент контуром панели
  let cutTools = [];
  let cacheHit = false;

  if (cached && cached.key === key) {
    try {
      cached.plate.volume; // шейп мог быть утилизирован msg 'dispose' — проверка (P0-1)
      part = cached.plate;
      prism = cached.prism;
      cutTools = cached.tools || [];
      cacheHit = true;
      // LRU: свежий uid — в конец очереди вытеснения
      preDrills.delete(String(uid));
      preDrills.set(String(uid), cached);
    } catch (e) { preDrills.delete(String(uid)); } // шейп мёртв (msg dispose) — запись уже не годится
  }

  if (!cacheHit) {
    const { outer, holes: holeWires } = contourWires(c.elems);
    if (!outer) throw new Error('нет замкнутого контура');
    try {
      part = S.extrude(S.makeFace(outer, ...holeWires), t);
    } catch (e) { throw new Error('extrude: ' + e.message); }
    prism = part;   // плита до вырезов

    for (const cut of (panel.cuts || [])) {
      const res = applyCut(part, cut, t, c.elems);
      if (res.ok) { part = res.part; cutTools.push(...(res.tools || [])); continue; }
      cutFails.push({ name: cut.name || cut.sign || '?', err: res.err });
      console.error('brep: паз не вырезан', cut.name || cut.sign, res.err);
    }

    if (key) cachePlate(uid, key, prism, part, cutTools.slice());
  }

  const holes = panel.holes || [];
  if (holes.length) {
    const contourElems = panel.contour?.elems || [];
    const prepared = [];
    for (const h of holes) {
      let tool = null;
      try {
        const c = holeCylinder(h, t);
        if (!c.r) continue;
        tool = drillCylinder(c);
        if (cutTools.length) {
          const tool2 = trimTool(tool, cutTools);
          if (!tool2) {
            part = cutHole(part, prism, c, contourElems, cutTools);
            continue;
          }
          tool = tool2;
          if (!tool || tool.volume < 1e-5) {
            try { tool?.dispose && tool.dispose(); } catch (e) {}
            continue;
          }
        }
        prepared.push({ h, c, tool });
      } catch (e) {
        try { tool?.dispose && tool.dispose(); } catch (e2) {}
        holeFails.push({ x: h.x, y: h.y, d: h.d, err: String(e && e.message || e) });
        console.error('brep: отверстие не вырезано', h, e);
      }
    }

    // Батч-вычитание всех подготовленных отверстий одним boolean-проходом.
    // Если батч падает или даёт невалидный объём — откат на поштучный путь с обходами.
    let batchedOk = false;
    if (prepared.length > 1) {
      try {
        const v0 = part.volume;
        const r = part.cut(...prepared.map(p => p.tool));
        const v1 = r.volume;
        const tol = Math.max(1e-6, Math.abs(v0) * 1e-9);
        if (v1 > tol && v1 <= v0 + tol) {
          part = r;
          batchedOk = true;
        } else {
          try { r.dispose && r.dispose(); } catch (e) {}
        }
      } catch (e) { /* фолбэк на поштучный вырез ниже */ }
    }

    if (!batchedOk) {
      for (const { h, c, tool } of prepared) {
        try {
          try { part = saneCut(part, tool); }
          catch (e) {
            const rf = cutTools.length ? fusedWithCuts(part, tool, cutTools) : null;
            if (rf) part = rf;
            else part = cutHole(part, prism, c, contourElems, cutTools);
          }
        } catch (e) {
          holeFails.push({ x: h.x, y: h.y, d: h.d, err: String(e && e.message || e) });
          console.error('brep: отверстие не вырезано', h, e);
        }
      }
    }
    for (const { tool } of prepared) {
      try { tool?.dispose && tool.dispose(); } catch (e) {}
    }
  }

  // Инструменты пазов в кэше (uid != null) живут до следующего cachePlate/dispose —
  // не диспоузим здесь; при построении без uid — только здесь.
  if (!cacheHit && uid == null) for (const tool of cutTools) { try { tool.dispose && tool.dispose(); } catch (e) {} }
  return { part, cutFails, holeFails };
}

// matrix16 (three column-major) -> Location (row-by-row 4x4, та же конвенция)
function locFromMatrix16(e) {
  return new S.Location([
    [e[0], e[4], e[8], e[12]],
    [e[1], e[5], e[9], e[13]],
    [e[2], e[6], e[10], e[14]],
    [e[3], e[7], e[11], e[15]]
  ]);
}

/**
 * CSG-булева операция над телами (Obj/1004): объединение (csgType=1) или
 * вычитание. Операнды — экструзии и вложенные CSG:
 *   {elems, thick, matrix}            — контур в ЛСК операнда, протяжка (знак =
 *                                       направление, как в extrudeMesh build.js),
 *                                       matrix — операнд → СК CSG (column-major 16);
 *   {nested: {csgType, ops}, matrix}  — вложенная булева (класс 1004 в 1004):
 *                                       вычисляется рекурсивно в BREP, результат
 *                                       — тело-операнд в своей СК, matrix — в СК CSG.
 * Первый операнд — база: fuse(csgType=1) добавляет остальные,
 * cut — вычитает их из базы. Возвращает тесселляцию {verts, tris, volume, valid}.
 * Чистая функция — экспортируется для node-тестов.
 */
function buildCsg(csgType, ops) {
  if (!Array.isArray(ops) || ops.length < 2) throw new Error('булева операция требует ≥2 операндов');
  const fails = [];
  const res = csgSolve(csgType, ops, fails, '');
  if (!res) throw new Error('операндов не построено: ' + JSON.stringify(fails));
  const m = res.mesh(0.1);
  const verts = new Float64Array(m.vertices);
  const tris = new Uint32Array(m.triangles);
  let valid = null;
  try { valid = res.isValid(); } catch (e) {}
  const volume = res.volume;
  try { res.dispose && res.dispose(); } catch (e) {}
  return { verts, tris, volume, valid, opFails: fails };
}

/** Булево решение как BREP-тело (для вложенных операндов): строит тела из
 *  операндов (экструзия или рекурсивный nested), fuse/cut, возвращает Part.
 *  fails — сюда складываются отказы операндов (индекс/путь + причина). */
function csgSolve(csgType, ops, fails, path) {
  const solids = [];
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i];
    const at = path + i;
    try {
      let s = null;
      if (o.nested) {
        // вложенная булева: её отказ — отказ операнда, тело не строится
        s = csgSolve(o.nested.csgType, o.nested.ops, fails, at + '.');
        if (s && o.matrix) s = s.moved(locFromMatrix16(o.matrix));
      } else {
        const { outer, holes } = contourWires(o.elems);
        if (!outer) throw new Error('нет замкнутого контура');
        const th = o.thick || 0;
        s = Math.abs(th) < 1e-9 ? null : S.extrude(S.makeFace(outer, ...holes), Math.abs(th));
        if (s && th < 0) s = s.moved(S.Pos(0, 0, th));      // отрицательная протяжка — в −Z
        if (s && o.matrix) s = s.moved(locFromMatrix16(o.matrix));
      }
      if (s) solids.push(s);
      else fails.push(at);
    } catch (e) {
      fails.push({ i: at, err: String(e && e.message || e) });
    }
  }
  if (solids.length < 2) {
    for (const s of solids) { try { s.dispose && s.dispose(); } catch (e) {} }
    return null;
  }
  try {
    return csgType === 1 ? solids[0].fuse(...solids.slice(1)) : solids[0].cut(...solids.slice(1));
  } catch (e) {
    for (const s of solids) { try { s.dispose && s.dispose(); } catch (e2) {} }
    fails.push({ err: 'boolean failed: ' + (e && e.message || e) });
    return null;
  }
}

// Сторож и кэш плиты: чистые функции экспортируются для node-тестов
// (в браузере экспорт воркера не используется).
export { buildPanel, plateKey, disposeUid, buildCsg };

if (typeof self !== 'undefined') self.onmessage = async ev => {
  const { id, op, payload } = ev.data;
  try {
    if (op === 'wireDebug') {
      const elems = payload.elems;
      const chains = chainElems(elems);
      const info = [];
      for (const ch of chains) {
        const w = wireOfChain(ch);
        if (!w) { info.push({ err: 'no wire' }); continue; }
        const r = { edges: w.edges().length, isClosed: w.isClosed, len: w.length };
        try { r.bbox = w.bbox(); } catch (e) {}
        try {
          const f = S.makeFace(w);
          r.faceArea = f.area;
          f.dispose && f.dispose();
        } catch (e) { r.faceErr = e.message; }
        info.push(r);
      }
      self.postMessage({ id, ok: true, result: { info } });
    } else if (op === 'chainDebug') {
      const chains = chainElems(payload.elems);
      const dbg = chains.map(ch => ch.elems.map(e => {
        if (e.t === 'line') return { t: 'line', a: [e.p1.x, e.p1.y], b: [e.p2.x, e.p2.y] };
        if (e.t === 'arc') {
          const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
          let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x), a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
          if (isCcw(e) && a2 < a1) a2 += 2 * Math.PI;
          if (!isCcw(e) && a2 > a1) a2 -= 2 * Math.PI;
          const am = (a1 + a2) / 2;
          return { t: 'arc', a: [e.p1.x, e.p1.y], b: [e.p2.x, e.p2.y], c: [e.c.x, e.c.y], r, dir: isCcw(e) ? 1 : 0, mid: [e.c.x + r * Math.cos(am), e.c.y + r * Math.sin(am)], sweep: +((a2 - a1) * 180 / Math.PI).toFixed(1) };
        }
        return { t: e.t };
      }));
      self.postMessage({ id, ok: true, result: { dbg } });
    } else if (op === 'panelDebug') {
      // панель после всех вырезов БЕЗ тесселяции: volume + isValid (поиск не-многообразия)
      try {
        const { part, cutFails, holeFails } = buildPanel(payload.panel);
        let valid = null;
        try { valid = part.isValid(); } catch (e) { valid = 'err:' + String(e.message).slice(0, 80); }
        const r = { volume: part.volume, valid, cutFails, holeFails };
        try { part.dispose && part.dispose(); } catch (e) {}
        self.postMessage({ id, ok: true, result: r });
      } catch (e) { self.postMessage({ id, ok: true, result: { buildErr: String(e.message).slice(0, 120) } }); }
    } else if (op === 'loftDebug') {
      // диагностика loft: станции + какие префиксы секций loftятся
      const cut = payload.cut, t = Math.abs(payload.thick || 16);
      const cbb = cutterBBox(cut.prof.elems, t);
      const out = { cbb, stations: 0, tries: [] };
      try {
        const faceZ = String(cut.front) === '1' ? t : 0;
        const zoff = faceZ - cbb.y1;
        const stations = loftStations(cut.traj.elems);
        out.stations = stations.length;
        out.first = stations.length ? [stations[0].p.x, stations[0].p.y] : null;
        out.last = stations.length ? [stations[stations.length - 1].p.x, stations[stations.length - 1].p.y] : null;
        const mkFaces = n => stations.slice(0, n).map(s => {
          const N = [-s.d.y, s.d.x, 0];
          return S.makeFace(wireFromElems(cut.prof.elems)).moved(new S.Location([
            [N[0], 0, 0, s.p.x],
            [N[1], 0, 0, s.p.y],
            [0, 1, 0, zoff],
            [0, 0, 0, 1]
          ]));
        });
        for (const n of [2, 3, 5, 10, stations.length]) {
          if (n > stations.length) continue;
          try {
            const s = S.loft(mkFaces(n), { ruled: true });
            out.tries.push({ n, vol: +s.volume.toFixed(0) });
            try { s.dispose && s.dispose(); } catch (e) {}
          } catch (e) { out.tries.push({ n, err: String(e.message).slice(0, 80) }); }
        }
      } catch (e) { out.err = String(e.message).slice(0, 120); }
      self.postMessage({ id, ok: true, result: out });
    } else if (op === 'cutDebug') {
      // диагностика пазов: что вычитает каждый cut (объём+bbox тела, bbox prof/traj)
      const t = Math.abs(payload.panel.thickness || 16);
      const out = [];
      for (const cut of (payload.panel.cuts || [])) {
        const info = { name: cut.name || cut.sign, type: cut.type, ptype: cut.ptype, front: cut.front, off: cut.off, frag: cut.frag || '' };
        const pb = rawBBox((cut.prof && cut.prof.elems) || []);
        if (pb) info.profBBox = [pb.x0, pb.y0, pb.x1, pb.y1].map(v => +v.toFixed(2));
        try {
          const pw = wireFromElems((cut.prof && cut.prof.elems) || []);
          if (pw) { try { info.profArea = +S.makeFace(pw).area.toFixed(0); } catch (e) { info.profAreaErr = String(e.message).slice(0, 60); } }
        } catch (e) {}
        try {
          const tw = wireFromElems((cut.traj && cut.traj.elems) || [], false);
          if (tw && tw.length) info.trajLen = +tw.length.toFixed(1);
        } catch (e) {}
        const tb = rawBBox((cut.traj && cut.traj.elems) || []);
        if (tb) info.trajBBox = [tb.x0, tb.y0, tb.x1, tb.y1].map(v => +v.toFixed(2));
        try {
          const res = cutSolid(cut, t, 0, 0, payload.panel.contour?.elems || []);
          const list = res ? (Array.isArray(res) ? res : [res]) : [];
          if (!list.length) info.solid = 'null';
          else {
            let vol = 0;
            const bb = { x0: Infinity, y0: Infinity, z0: Infinity, x1: -Infinity, y1: -Infinity, z1: -Infinity };
            for (const s of list) {
              vol += s.volume;
              try {
                const b = s.bbox();
                if (b.min.x < bb.x0) bb.x0 = b.min.x; if (b.min.y < bb.y0) bb.y0 = b.min.y; if (b.min.z < bb.z0) bb.z0 = b.min.z;
                if (b.max.x > bb.x1) bb.x1 = b.max.x; if (b.max.y > bb.y1) bb.y1 = b.max.y; if (b.max.z > bb.z1) bb.z1 = b.max.z;
              } catch (e) { info.bboxErr = String(e.message).slice(0, 60); }
              try { s.dispose && s.dispose(); } catch (e) {}
            }
            info.vol = +vol.toFixed(0);
            if (bb.x1 > bb.x0) info.bbox = [bb.x0, bb.y0, bb.z0, bb.x1, bb.y1, bb.z1].map(v => +v.toFixed(1));
          }
        } catch (e) { info.err = String(e.message).slice(0, 120); }
        out.push(info);
      }
      self.postMessage({ id, ok: true, result: { cuts: out, thick: t } });
    } else if (op === 'ping') {
      self.postMessage({ id, ok: true, result: { pong: true } });
    } else if (op === 'buildPanel' || op === 'buildPanelMesh') {
      const { part, cutFails, holeFails } = buildPanel(payload.panel, payload.uid);
      // утечка wasm-кучи: постоянную Part панели затираем только через dispose
      // (buildPanelMesh свою Part не хранит — сам dispose ниже)
      if (op === 'buildPanel') {
        const prev = parts.get(payload.uid);
        if (prev && prev !== part) { try { prev.dispose(); } catch (e) {} }
        parts.set(payload.uid, part);
      }
      const m = part.mesh(0.1);
      const verts = new Float64Array(m.vertices);
      const tris = new Uint32Array(m.triangles);
      let valid = null;
      try { valid = part.isValid(); } catch (e) {}
      const result = { verts, tris, volume: part.volume, valid, cutFails, holeFails };
      if (op === 'buildPanelMesh') { try { part.dispose && part.dispose(); } catch (e) {} }
      self.postMessage({ id, ok: true, result }, [verts.buffer, tris.buffer]);
    } else if (op === 'buildCsg') {
      const r = buildCsg(payload.csgType, payload.ops);
      self.postMessage({ id, ok: true, result: r }, [r.verts.buffer, r.tris.buffer]);
    } else if (op === 'exportStep') {
      const worldParts = [];
      for (const it of payload.items) {
        let part = parts.get(it.uid);
        if (!part && it.panel) {
          part = buildPanel(it.panel, it.uid).part;
          parts.set(it.uid, part);
        }
        if (part) worldParts.push(part.moved(locFromMatrix16(it.matrix)));
      }
      const step = S.toStep(worldParts);
      worldParts.forEach(p => { try { p.dispose && p.dispose(); } catch (e) {} });
      self.postMessage({ id, ok: true, result: { step, count: worldParts.length } });
    } else if (op === 'exportMesh') {
      // STL/GLB в мировом расположении: payload {format:'stl'|'glb', items:[{uid, matrix}]}
      const worldParts = [];
      for (const it of payload.items) {
        let part = parts.get(it.uid);
        if (!part && it.panel) {
          part = buildPanel(it.panel, it.uid).part;
          parts.set(it.uid, part);
        }
        if (part) worldParts.push(part.moved(locFromMatrix16(it.matrix)));
      }
      let data, mime;
      if (payload.format === 'glb') { data = S.toGlb(worldParts); mime = 'model/gltf-binary'; }
      else { data = S.toStl(worldParts); mime = 'model/stl'; }
      worldParts.forEach(p => { try { p.dispose && p.dispose(); } catch (e) {} });
      self.postMessage({ id, ok: true, result: { data, mime, count: worldParts.length } }, [data.buffer]);
    } else if (op === 'dispose') {
      disposeUid(payload.uid);
      self.postMessage({ id, ok: true, result: {} });
    } else if (op === 'clear') {
      const seen = new Set();
      for (const p of parts.values()) disposeOne(p, seen);
      parts.clear();
      flushPreDrills(seen);
      self.postMessage({ id, ok: true, result: {} });
    } else {
      self.postMessage({ id, ok: false, error: 'unknown op ' + op });
    }
  } catch (e) {
    self.postMessage({ id, ok: false, error: e.message });
  }
};
// Готовность к приёму сообщений: main не шлёт вызовы до этого сигнала (сообщения,
// отправленные до загрузки модуля воркера, Chrome может потерять — первый ping
// «пропадал», и warmWorker ждал вечно, если воркер создан заново).
if (typeof self !== 'undefined') self.postMessage({ ready: true });
