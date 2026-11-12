// src/profiles.js — ОБЩИЙ СЛОВАРЬ ПРОФИЛЕЙ ПАЗА (2D ↔ 3D).
//
// Владелец модуля — 3D-сторона (как src/entities.js). Пользуются обе стороны:
//   2D-редактор — библиотека профилей, редактор профиля, «паз с профилем»;
//   3D-структура — подпись операции и инфо-панель детали.
//
// КОНТРАКТ (согласован с 2D-сессией, docs/agents/cuts.md «Паз с профилем»):
//   PROFILE_KINDS      — виды ПРОФИЛЯ (не операции!): rect | corner | chamfer |
//                        fillet | custom. У каждого вида — params: дескрипторы
//                        полей {key,label,unit,min,max,default} (2D рисует по
//                        ним панель параметров);
//   PROFILE_LIBRARY    — именованные профили {id,title,kind,params,build?};
//   profileGeom(kind, params, thk) — сечение профиля РОВНО в формате cut.prof:
//                        {ccw, elems:[{t:'line',p1,p2} | {t:'arc',c,p1,p2,r,dir,a1,a2}]};
//                        у дуг a1/a2 обязательны (иначе modelxml.js запишет
//                        "undefined" и parse.js не восстановит дугу);
//   profileKindOf(prof, thk) — вид профиля ПО ГЕОМЕТРИИ;
//   profileParamsOf(prof, thk) — параметры, восстановленные из геометрии;
//   profileNameOf(prof, libId?) — имя профиля (из библиотеки или запрошенное);
//   profileMatches(prof, libId?) — совпадает ли сечение с библиотечным;
//   profileById(id) — запись библиотеки.
//
// ГЕОМЕТРИЯ СЕЧЕНИЙ — снята с эталонных записей model.xml (см. прежние
// строители в src/sketch/opassign.js, которые 2D-сторона переводит на этот
// модуль):
//   • rect   — прямоугольник 0..w × 0..d (X поперёк паза, Y по толщине);
//   • corner — угловой паз: треугольник (0;thk)→(0;0)→(thk·tan ang;thk);
//   • chamfer— скос: прямоугольный треугольник (0;0)→(0;d)→(d/tan ang;0);
//   • fillet — четверть-круг радиуса r у грани;
//   • custom — произвольное сечение (берётся из данных операции).
//
// Модуль — чистый ESM без DOM и без node:-API (браузер и node-тесты).

import { arcXmlAngles, isCcw } from '../geom/contour.js';

const EPS = 1e-9;
// Допуск геометрии сечения, мм — тот же, что у sameGeometry.
const LEG_TOL = 0.05;
const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const r3 = v => Math.round(v * 1000) / 1000;
const P = (x, y) => ({ x, y });

// ── ВИДЫ ПРОФИЛЯ ─────────────────────────────────────────────────────────────
// kind ПРОФИЛЯ ≠ kind ОПЕРАЦИИ: слот (прямой паз) строится профилем rect,
// угловой паз — профилем corner, «паз с профилем» — профилем custom.
export const PROFILE_KINDS = {
  rect: {
    id: 'rect',
    title: 'Прямоугольный',
    params: [
      { key: 'w', label: 'Ширина', unit: 'мм', min: 0.1, max: 200, default: 10 },
      { key: 'd', label: 'Глубина', unit: 'мм', min: 0.1, max: 200, default: 10 },
    ],
  },
  corner: {
    id: 'corner',
    title: 'Угловой',
    params: [
      { key: 'ang', label: 'Угол', unit: '°', min: 0.1, max: 89.9, default: 45 },
    ],
  },
  chamfer: {
    id: 'chamfer',
    title: 'Скос',
    params: [
      { key: 'd', label: 'Глубина', unit: 'мм', min: 0.1, max: 200, default: 5 },
      { key: 'ang', label: 'Угол', unit: '°', min: 0.1, max: 89.9, default: 45 },
    ],
  },
  fillet: {
    id: 'fillet',
    title: 'Скругление',
    params: [
      { key: 'r', label: 'Радиус', unit: 'мм', min: 0.1, max: 100, default: 6 },
    ],
  },
  custom: { id: 'custom', title: 'Произвольный', params: [] },
};

/**
 * Вид ОПЕРАЦИИ → вид ПРОФИЛЯ.
 * slot → rect, corner → corner, chamfer → chamfer, fillet → fillet,
 * profileGroove (паз с профилем) → custom.
 */
export const PROFILE_KIND_BY_OPERATION = {
  groove: 'rect',
  slot: 'rect',
  corner: 'corner',
  chamfer: 'chamfer',
  fillet: 'fillet',
  profileGroove: 'custom',
  pocket: 'custom',
  mill: 'custom',
};

/** Именованные профили (библиотека). build? — свой построитель записи. */
export const PROFILE_LIBRARY = [
  { id: 'rect-10x10', title: 'Паз 10×10', kind: 'rect', params: { w: 10, d: 10 } },
  { id: 'rect-12x10', title: 'Паз 12×10', kind: 'rect', params: { w: 12, d: 10 } },
  { id: 'rect-17x7', title: 'Паз 17×7', kind: 'rect', params: { w: 17, d: 7 } },
  { id: 'chamfer-5x45', title: 'Скос 5×45°', kind: 'chamfer', params: { d: 5, ang: 45 } },
  { id: 'corner-45', title: 'Угловой 45°', kind: 'corner', params: { ang: 45 } },
  { id: 'fillet-6', title: 'R6', kind: 'fillet', params: { r: 6 } },
  { id: 'fillet-10', title: 'R10', kind: 'fillet', params: { r: 10 } },
];

/** Запись библиотеки по id. */
export function profileById(id) {
  return PROFILE_LIBRARY.find(p => p.id === id) || null;
}

/** Значения по умолчанию для вида профиля. */
export function profileDefaults(kind) {
  const k = PROFILE_KINDS[kind];
  if (!k) return {};
  const out = {};
  for (const f of k.params) out[f.key] = f.default;
  return out;
}

// ── ГЕОМЕТРИЯ ────────────────────────────────────────────────────────────────
const line = (p1, p2) => ({ t: 'line', p1: P(p1.x, p1.y), p2: P(p2.x, p2.y) });
const poly = pts => pts.map((p, i) => line(p, pts[(i + 1) % pts.length]));
const rect = (x, y, w, h) => poly([P(x, y), P(x + w, y), P(x + w, y + h), P(x, y + h)]);

/** Прямоугольное сечение w×d (лицевая грань — снизу, глубина вверх). */
export function rectProfile(w, d) {
  const W = Math.abs(num(w)), D = Math.abs(num(d));
  return {
    ccw: true,
    elems: [
      line(P(0, 0), P(W, 0)),
      line(P(W, 0), P(W, D)),
      line(P(W, D), P(0, D)),
      line(P(0, D), P(0, 0)),
    ],
  };
}

/** Угловой паз: треугольник под углом ang, сечение во всю толщину. */
export function cornerProfile(ang, thk) {
  const t = Math.abs(num(thk, 16)) || 16;
  const a = (num(ang, 45) || 45) * Math.PI / 180;
  const x1 = r3(t * Math.tan(a));
  return {
    ccw: true,
    elems: [
      line(P(0, t), P(0, 0)),
      line(P(0, 0), P(x1, t)),
      line(P(x1, t), P(0, t)),
    ],
  };
}

/** Скос: прямоугольный треугольник глубины d под углом ang. */
export function chamferProfile(d, ang = 45) {
  const D = Math.abs(num(d));
  const a = (num(ang, 45) || 45) * Math.PI / 180;
  const w = r3(D / Math.tan(a));
  return {
    ccw: false,
    elems: [
      line(P(0, 0), P(0, D)),
      line(P(0, D), P(w, 0)),
      line(P(w, 0), P(0, 0)),
    ],
  };
}

/** Скругление: четверть-круг радиуса r у грани (сечение во всю толщину). */
export function filletProfile(r, thk) {
  const t = Math.abs(num(thk, 16)) || 16;
  const R = Math.abs(num(r));
  const arc = { t: 'arc', c: P(R, t - R), p1: P(R, t), p2: P(0, t - R), r: R, dir: 1 };
  const a = arcXmlAngles(arc);
  return {
    ccw: false,
    elems: [
      line(P(0, t), P(R, t)),
      { t: 'arc', c: arc.c, p1: arc.p1, p2: arc.p2, r: R, dir: 1, a1: a.a1, a2: a.a2 },
      line(P(0, t - R), P(0, t)),
    ],
  };
}

/**
 * Сечение профиля — в формате cut.prof.
 *
 * Выход ВСЕГДА нормализован (`profileNormalize`): у каждой дуги проставлены
 * `a1`/`a2` в градусах. Без них `modelxml.js → serContour` запишет
 * `a1="undefined"`, а `parse.js → parseContour` дугу не восстановит — файл
 * Базис не примет. Поэтому редактор профиля (2D), рисующий дуги без угловых
 * полей, проходит через этот же выход.
 *
 * @param {string} kind вид профиля: rect | corner | chamfer | fillet | custom
 * @param {object} params {w,d,ang,r} (для custom — не используются)
 * @param {number} thk толщина панели (нужна угловому пазу и скруглению)
 * @param {object} [opts] {prof} — готовое сечение для kind='custom'
 * @returns {{ccw:boolean, elems:Array}|null}
 */
export function profileGeom(kind, params, thk, opts = {}) {
  const p = { ...profileDefaults(kind), ...(params || {}) };
  switch (kind) {
    case 'rect': return profileNormalize(rectProfile(p.w, p.d));
    case 'corner': return profileNormalize(cornerProfile(p.ang, thk));
    case 'chamfer': return profileNormalize(chamferProfile(p.d, p.ang));
    case 'fillet': return profileNormalize(filletProfile(p.r, thk));
    case 'custom': return profileNormalize(profOf(opts.prof));
    default: return null;
  }
}

/** Контур сечения → {ccw, elems} (принимает и массив элементов, и объект). */
function profOf(prof) {
  const elems = elemsOf(prof);
  if (!elems.length) return null;
  return { ccw: prof && prof.ccw !== undefined ? prof.ccw : true, elems: elems.map(e => ({ ...e })) };
}

/**
 * Контур профиля в XML-готовом виде: у дуг без числовых `a1`/`a2` они
 * вычисляются по центру, концам и направлению обхода (`arcXmlAngles`).
 *
 * @param {object|Array} prof сечение
 * @returns {{ccw:boolean, elems:Array}|null}
 */
export function profileNormalize(prof) {
  const base = profOf(prof);
  if (!base) return null;
  return { ...base, elems: base.elems.map(e => {
    if (!e || e.t !== 'arc') return e;
    if (Number.isFinite(Number(e.a1)) && Number.isFinite(Number(e.a2))) return e;
    if (!e.c || !e.p1 || !e.p2) return e;
    const a = arcXmlAngles(e);
    return { ...e, a1: a.a1, a2: a.a2 };
  }) };
}

/**
 * Зеркалирование сечения относительно середины толщины: Y → thk − Y.
 *
 * Грань сечения — точка (0;0) (конвенция docs/agents/cuts.md, «Паз с
 * профилем»), поэтому отражение переносит её на противоположную сторону
 * толщины: каноническое сечение Y[0…d] становится Y[thk−d…thk]. Именно так
 * Базис хранит паз с профилем на верхней грани — в эталонном XML
 * (public/samples/MEBCOM1245.model.xml) одна и та же операция «Четверть
 * 4х10» даёт:
 *   front="0" → prof ccw="1" (0;0)→(4;0)→(4;12)→(0;12)   Y[0;12]
 *   front="1" → prof ccw="0" (0;16)→(4;16)→(4;4)→(0;4)   Y[4;16]
 * Точки и порядок обхода зеркальны (обход разворачивается, знак ccw меняется).
 *
 * @param {object} prof сечение {ccw, elems}
 * @param {number} thk толщина панели
 * @returns {object|null} зеркальное сечение
 */
export function mirrorProfileY(prof, thk) {
  const base = profOf(prof);
  if (!base) return null;
  const t = Math.abs(num(thk, 16)) || 16;
  const elems = base.elems.map(e => {
    if (!e) return e;
    const out = { ...e };
    for (const k of ['p1', 'p2', 'c']) {
      if (out[k]) out[k] = { ...out[k], y: t - num(out[k].y) };
    }
    if (e.t === 'arc') {
      out.dir = !isCcw(e);            // отражение меняет направление обхода
      delete out.a1; delete out.a2;  // углы пересчитаются по центру и концам
    }
    return out;
  });
  const ccw = base.ccw === undefined ? true : !base.ccw;
  return profileNormalize({ ccw, elems });
}

/** Сечение записи библиотеки. */
export function profileGeomOf(lib, thk) {
  if (!lib) return null;
  const build = typeof lib.build === 'function' ? lib.build : null;
  if (build) return profileNormalize(build(thk));
  return profileGeom(lib.kind, lib.params, thk);
}

// ── РАСПОЗНАВАНИЕ ПО ГЕОМЕТРИИ ──────────────────────────────────────────────
const elemsOf = prof => {
  if (!prof) return [];
  if (Array.isArray(prof)) return prof;
  return Array.isArray(prof.elems) ? prof.elems : [];
};

/** Габарит сечения {x0,y0,x1,y1}. */
export function profileBounds(prof) {
  const elems = elemsOf(prof);
  if (!elems.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const put = p => {
    if (!p) return;
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  };
  for (const e of elems) {
    if (e.t === 'circle') {
      const r = num(e.r);
      put(P(num(e.c.x) - r, num(e.c.y) - r));
      put(P(num(e.c.x) + r, num(e.c.y) + r));
      continue;
    }
    put(e.p1); put(e.p2);
    if (e.t === 'arc' && e.c && e.r) {
      const r = num(e.r);
      put(P(num(e.c.x) - r, num(e.c.y) - r));
      put(P(num(e.c.x) + r, num(e.c.y) + r));
    }
  }
  if (!Number.isFinite(x0)) return null;
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

/**
 * Вид профиля ПО ГЕОМЕТРИИ сечения.
 *
 * Угловой паз и скос различаются БЕЗ толщины: по положению горизонтального
 * ребра сечения (см. triangleKind). Толщина нужна только как уточнение.
 *
 * @param {object} prof контур сечения
 * @param {number} [thk] толщина панели (не обязательна)
 * @returns {'rect'|'corner'|'chamfer'|'fillet'|'custom'|null}
 */
export function profileKindOf(prof, thk) {
  const elems = elemsOf(prof);
  if (!elems.length) return null;
  const lines = elems.filter(e => e.t === 'line');
  const arcs = elems.filter(e => e.t === 'arc');
  if (lines.length === 4 && arcs.length === 0) return 'rect';
  if (lines.length === 2 && arcs.length === 1) return 'fillet';
  if (lines.length === 3 && arcs.length === 0) return triangleKind(prof, lines, thk);
  return 'custom';
}

/**
 * треугольник из трёх прямых — угловой паз или скос.
 *
 * Угловой паз: горизонтальное ребро (катет) лежит на ВЕРХНЕЙ границе сечения
 * (y = габарит.max) — сечение идёт во всю толщину, грань панели это верх
 * профиля. Скос: горизонтальное ребро на НИЖНЕЙ границе (y = min) — профиль
 * стоит на грани, а глубина d меньше толщины.
 *
 * Сравнение с габаритом (а не с 0/thk) инвариантно к переносу: placement
 * профиля на грань (panelops.resizeCut, opassign.placeProfileToFace) только
 * сдвигает сечение, не отражает его.
 */
function triangleKind(prof, lines, thk) {
  const b = profileBounds(prof);
  if (!b) return 'custom';
  const leg = horizontalLeg(lines);
  if (!leg) {
    // горизонтального ребра нет (сечение повёрнуто) — остаётся старый признак:
    // катет равен толщине ⇒ угловой
    const t = Math.abs(num(thk, 0));
    if (t > 0 && Math.abs(Math.max(b.w, b.h) - t) <= LEG_TOL) return 'corner';
    return 'chamfer';
  }
  if (Math.abs(leg.y - b.y0) <= LEG_TOL) return 'chamfer';
  const t = Math.abs(num(thk, 0));
  if (t > 0 && Math.abs(b.h - t) > LEG_TOL) return 'chamfer';
  return 'corner';
}

/** Горизонтальное ребро (наименьший |Δy|) или null, если его нет. */
function horizontalLeg(lines) {
  let best = null;
  for (const e of lines) {
    const dy = Math.abs(num(e.p1.y) - num(e.p2.y));
    if (!best || dy < best.dy) best = { dy, y: (num(e.p1.y) + num(e.p2.y)) / 2 };
  }
  return best && best.dy <= LEG_TOL ? best : null;
}

/**
 * Параметры профиля, восстановленные из геометрии сечения.
 * @returns {object} {w,d,ang,r} — только те, что восстанавливаются
 */
export function profileParamsOf(prof, thk) {
  const kind = profileKindOf(prof, thk);
  const b = profileBounds(prof);
  if (!kind || !b) return {};
  if (kind === 'rect') return { w: r3(b.w), d: r3(b.h) };
  if (kind === 'fillet') {
    const arc = elemsOf(prof).find(e => e.t === 'arc');
    return { r: r3(num(arc && arc.r)) };
  }
  if (kind === 'corner') {
    // угловой: вертикальный катет = толщина, горизонтальный = t·tan(ang)
    return { ang: r3(Math.atan2(b.w, b.h) * 180 / Math.PI) };
  }
  if (kind === 'chamfer') {
    // скос: катет по Y = глубина d, катет по X = d / tan(ang)
    return { d: r3(b.h), ang: r3(Math.atan2(b.h, b.w) * 180 / Math.PI) };
  }
  return {};
}

/**
 * Совпадение сечения с библиотечным профилем.
 *
 * @param {object} prof контур сечения
 * @param {string} [libId] id записи библиотеки; без него ищется любая подходящая
 * @param {number} [thk] толщина панели (для углового профиля)
 * @param {number} [tol] допуск, мм
 * @returns {object|null} запись библиотеки
 */
export function profileMatches(prof, libId, thk, tol = 0.05) {
  const elems = elemsOf(prof);
  if (!elems.length) return null;
  const cands = libId ? [profileById(libId)].filter(Boolean) : PROFILE_LIBRARY;
  for (const lib of cands) {
    const ref = profileGeomOf(lib, thk);
    if (!ref) continue;
    if (sameGeometry(prof, ref, tol)) return lib;
  }
  return null;
}

/** Точки контура (дуги дискретизуются). */
function pointsOf(prof, arcSteps = 24) {
  const pts = [];
  for (const e of elemsOf(prof)) {
    if (e.t === 'line') {
      pts.push(P(num(e.p1.x), num(e.p1.y)));
      pts.push(P(num(e.p2.x), num(e.p2.y)));
    } else if (e.t === 'arc') {
      const c = e.c, r = num(e.r) || Math.hypot(num(e.p1.x) - num(e.c.x), num(e.p1.y) - num(e.c.y));
      const a1 = Math.atan2(num(e.p1.y) - num(e.c.y), num(e.p1.x) - num(e.c.x));
      let a2 = Math.atan2(num(e.p2.y) - num(e.c.y), num(e.p2.x) - num(e.c.x));
      if (e.dir === true || e.dir === 1 || e.dir === '1') { while (a2 <= a1 + EPS) a2 += Math.PI * 2; }
      else { while (a2 >= a1 - EPS) a2 -= Math.PI * 2; }
      for (let i = 0; i <= arcSteps; i++) {
        const a = a1 + (a2 - a1) * i / arcSteps;
        pts.push(P(num(c.x) + r * Math.cos(a), num(c.y) + r * Math.sin(a)));
      }
    } else if (e.t === 'circle') {
      const r = num(e.r);
      for (let i = 0; i < 32; i++) {
        const a = Math.PI * 2 * i / 32;
        pts.push(P(num(e.c.x) + r * Math.cos(a), num(e.c.y) + r * Math.sin(a)));
      }
    }
  }
  return pts;
}

/** Совпадают ли два сечения (по набору точек, с допуском). */
export function sameGeometry(a, b, tol = 0.05) {
  const pa = pointsOf(a), pb = pointsOf(b);
  if (!pa.length || !pb.length) return false;
  if (Math.abs(pa.length - pb.length) > 2) return false;
  const used = new Array(pb.length).fill(false);
  for (const p of pa) {
    let best = -1, bd = Infinity;
    for (let i = 0; i < pb.length; i++) {
      if (used[i]) continue;
      const d = Math.hypot(p.x - pb[i].x, p.y - pb[i].y);
      if (d < bd) { bd = d; best = i; }
    }
    if (best < 0 || bd > tol) return false;
    used[best] = true;
  }
  return true;
}

/**
 * Имя профиля.
 * @param {object} prof контур сечения
 * @param {string} [libId] запрошенная запись библиотеки
 * @param {number} [thk] толщина панели
 * @returns {string|null}
 */
export function profileNameOf(prof, libId, thk) {
  if (libId) {
    const lib = profileById(libId);
    return lib ? lib.title : null;
  }
  const m = profileMatches(prof, null, thk);
  return m ? m.title : null;
}

// ── ПОДПИСИ ДЛЯ 3D-СТОРОНЫ ───────────────────────────────────────────────────
/**
 * Имя/обозначение профиля ИЗ ДАННЫХ операции (pname → sign → null).
 * Это то, что Базис пишет в model.xml: <cut pname="…" psign="…" sign="…">.
 */
export function cutProfileName(cut) {
  if (!cut) return null;
  const n = cut.pname || cut.sign || null;
  return n ? String(n) : null;
}

/**
 * Краткий текст параметров профиля операции («12×10», «R6», «45°»).
 * @param {object} cut операция
 * @param {string} [kind] вид профиля (если известен — правило выбора берётся
 *        по нему, иначе по наличию чисел)
 */
export function cutProfileText(cut, kind) {
  if (!cut) return null;
  const w = num(cut.w), d = num(cut.d), ang = num(cut.ang), r = num(cut.r), off = num(cut.off);
  if (kind === 'rect') return w && d ? `${w}×${d}` : null;
  if (kind === 'corner') return ang ? `${ang}°` : null;
  if (kind === 'chamfer') return d ? (ang ? `${d}×${ang}°` : `${d}`) : null;
  if (kind === 'fillet') return r ? `R${r}` : null;
  if (r) return `R${r}`;
  if (ang && !w && !d) return `${ang}°`;
  if (w && d) return `${w}×${d}`;
  if (off) return `${off}×${ang || ''}`.replace('×°', '°');
  return null;
}

/**
 * Подпись профиля операции для интерфейса: имя + параметры.
 * Пример: «Четверть 4х10 (4×12)», «R6».
 */
export function cutProfileLabel(cut, kind) {
  const name = cutProfileName(cut);
  const text = cutProfileText(cut, kind);
  if (name && text) return `${name} (${text})`;
  return name || text || null;
}

// ── ПРИЗНАК СТАНДАРТНОГО СЕЧЕНИЯ ────────────────────────────────────────────
/**
 * Стандартное сечение = прямоугольник из 4 прямых. Всё остальное (дуги,
 * ломаная) — нестандартный профиль.
 *
 * Правило совпадает с entities.js → hasCustomProfile: там «нестандартный» =
 * сечение не из 4 прямых. Здесь — обратная сторона того же правила, поэтому
 * обе функции не должны расходиться (сверка — tools/profiles.test.mjs).
 */
export function isStandardProfile(prof) {
  const elems = elemsOf(prof);
  if (!elems.length) return false;
  return elems.length === 4 && elems.every(e => e && e.t === 'line');
}

/** Нестандартное сечение (есть контур и он не прямоугольный). */
export function hasCustomProfileShape(prof) {
  const elems = elemsOf(prof);
  if (!elems.length) return false;
  return !isStandardProfile(prof);
}
