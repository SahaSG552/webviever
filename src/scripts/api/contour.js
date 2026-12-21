// src/scripts/api/contour.js — обёртка контура Базиса (T2DElemList / T2DElement)
// поверх нашего формата {ccw, elems}. Сюда приходят и panel.Contour, и NewContour().
//
// РЕШЕНИЯ, зафиксированные замером по скриптам (Sudden/DXF_to_CNC.js), а не догадками:
//
// * ElType — ЧИСЛА (line=1, arc=2, circle=3, list=4). bazis-api.d.ts:11045 объявляет
//   строковый union, но скрипты делают `Number(e.ElType) === 1..4`; строка дала бы NaN
//   и элемент молча пропал бы из DXF.
// * Корневой контур — это T2DElemList (d.ts :865/:1056 «Contour2D: T2DElemList») ⇒
//   ElType 4 и IsList() == true. Скрипт ElType корня не читает, но 4 семантически верно.
// * Вложенный {t:'list'} — ЭЛЕМЕНТ САМ является коллекцией: splitChains (:561) и
//   recordsFromContour (:1376) рекурсируются, передав элемент вместо списка ⇒ один
//   объект отвечает и ElType 4, и .Count, и числовой индекс.
// * Pos1/Pos2/Center — настоящие точки {x,y} либо null: проверка
//   `type === 1 && element.Pos1 && element.Pos2` (contourSegments :3340) должна
//   отваливаться сама, а не бросать. Это ГЕТТЕРЫ над живыми e.p1/e.p2/e.c —
//   снимок показывал бы старые координаты после Move/Rotate.
// * Pos1Angle()/Pos2Angle() — РАДИАНЫ (скрипт сам умножает на 180/π, :1372),
//   Rotate(cx, cy, угол) — ГРАДУСЫ (замер: rot = 90, в DXF печатается «поворот 90°»).
//   Расхождение оставлено как в Базисе.
// * Дугам, созданным или повёрнутым здесь, a1/a2 пишутся СТРОКАМИ градусов:
//   src/modelxml.js → serContour копирует их в XML как есть, а дуга без них делает
//   файл нечитаемым (a1="undefined" — §50.6 и §3D-1).
// * Обёртка мутирует исходный {ccw, elems} ⇒ правка контура скриптом доходит до
//   модели, и Ф6 (запись) сможет её выгрузить.
//
// Модуль — чистый ESM без node:-API: работает в браузере и в node-тестах.

import { D2R, arcSweepRad, arcXmlAngles, chainElems, contourArea, isCcw, near } from '../../contour.js';
import { parseFrw } from '../../geom/frw.js';
import { pointInPolygon } from '../../b3d/xform.js';
import polygonClipping from 'polygon-clipping';
import { throwIfCancelled } from './execution.js';

/** Числовые коды ElType — как их видит скрипт (см. шапку). */
export const ELTYPE = { line: 1, arc: 2, circle: 3, list: 4 };

function num(v, d = 0) { const n = Number(v); return Number.isFinite(n) ? n : d; }
const hasOwn = (o, p) => Object.prototype.hasOwnProperty.call(o, p);
const dupPt = (p) => ({ x: p.x, y: p.y });

function dupElem(e) {
  if (!e) return e;
  if (e.t === 'line') return { t: 'line', p1: dupPt(e.p1), p2: dupPt(e.p2) };
  if (e.t === 'arc') return { t: 'arc', c: dupPt(e.c), p1: dupPt(e.p1), p2: dupPt(e.p2), dir: isCcw(e), r: num(e.r), a1: e.a1, a2: e.a2 };
  if (e.t === 'circle') return { t: 'circle', c: dupPt(e.c), r: num(e.r) };
  if (e.t === 'list') return { t: 'list', contour: dupContour(e.contour) };
  return { ...e };
}

/** Глубокая копия контура — MakeCopy() и AddList() работают на копиях. */
export function dupContour(c) {
  return { ccw: !c || c.ccw !== false, elems: (((c || {}).elems) || []).map(dupElem),
    // флаг инверсии ccw (ArtPos 3/4, native-doc.js) переживает копию,
    // иначе IsCounterClockWise у копии даст ответ, отличный от оригинала
    ...(c && c.ccwInverted ? { ccwInverted: true } : {}) };
}

/** Обход всех точек элемента (вложенные списки — рекурсивно), m — (pt) => pt. */
function mapPoints(e, m) {
  if (!e) return;
  if (e.t === 'list') { for (const x of (e.contour && e.contour.elems) || []) mapPoints(x, m); return; }
  for (const k of ['c', 'p1', 'p2']) if (e[k]) e[k] = m(e[k]);
}

/** a1/a2 дуги — градусами-строками (формат XML), пересчёт по фактическим точкам. */
function refreshArcAngles(e) {
  if (!e || e.t !== 'arc') return;
  const a = arcXmlAngles(e);
  e.a1 = a.a1.toFixed(3);
  e.a2 = a.a2.toFixed(3);
}

function arcRadiusOf(e) {
  return e.r > 0 ? num(e.r) : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
}

function elemStart(e) { return e.t === 'circle' ? null : e.p1; }
function elemEnd(e) { return e.t === 'circle' ? { x: e.c.x + e.r, y: e.c.y } : e.p2; }

/** Центр окружности через три точки; null — точки коллинеарны. */
function circumcenter(a, b, c) {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
  return {
    x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d,
    y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d,
  };
}

const ccwSweep = (from, to) => ((to - from) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);

/** Полигон цепи (дуги — ломаная с шагом π/36, как в src/b3d/xform.js). */
function chainPolygon(ch) {
  const pts = [];
  for (const e of ch.elems) {
    if (e.t === 'line') { pts.push(e.p1, e.p2); continue; }
    if (e.t !== 'arc') continue;
    const { a1, a2, r } = arcSweepRad(e);
    const steps = Math.max(2, Math.ceil(Math.abs(a2 - a1) / (Math.PI / 36)));
    for (let i = 0; i <= steps; i++) {
      const t = a1 + (a2 - a1) * (i / steps);
      pts.push({ x: e.c.x + r * Math.cos(t), y: e.c.y + r * Math.sin(t) });
    }
  }
  return pts;
}

/**
 * Примитивы контура «плоско»: вложенные {t:'list'} (вырезы, острова) разворачиваются
 * в свои элементы — иначе цепь выреза не попала бы в closedChains и IsPointInside()
 * считала бы деталь сплошной.
 */
function flatPrims(elems) {
  const out = [];
  for (const e of elems || []) {
    if (!e) continue;
    if (e.t === 'list') out.push(...flatPrims(e.contour && e.contour.elems));
    else out.push(e);
  }
  return out;
}

/** Замкнутые цепи контура, по убыванию |площади|: первая — наружный контур. */
function closedChains(elems) {
  const out = [];
  for (const ch of chainElems(flatPrims(elems))) {
    if (ch.circle || ch.elems.length < 3) continue;
    const first = ch.elems[0], last = ch.elems[ch.elems.length - 1];
    if (!near(elemEnd(last), elemStart(first))) continue;   // незамкнутая цепь — не контур
    out.push({ ch, area: contourArea(ch.elems) });
  }
  out.sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
  return out;
}

/**
 * Прямоугольный контур: одна замкнутая цепь из 4 прямых, соседние — взаимно
 * перпендикулярны. Порядок хранения не важен (цепь собирает chainElems) — как в
 * Базисе. Контур с вырезом даёт две цепи ⇒ false, и это верно: он не прямоугольный.
 */
function isRectangle(elems) {
  const chains = closedChains(elems);
  if (chains.length !== 1) return false;
  const L = chains[0].ch.elems;
  if (L.length !== 4 || !L.every((e) => e.t === 'line')) return false;
  // цепь может идти в обратном порядке ⇒ концы берём через elemStart/elemEnd
  const seg = L.map((e) => {
    const a = elemStart(e), b = elemEnd(e);
    return { ax: a.x, ay: a.y, bx: b.x, by: b.y, len: Math.hypot(b.x - a.x, b.y - a.y) };
  });
  if (seg.some((s) => s.len < 1e-6)) return false;
  for (let i = 0; i < 4; i++) {
    const cur = seg[i], nxt = seg[(i + 1) % 4];
    const d1x = (cur.bx - cur.ax) / cur.len, d1y = (cur.by - cur.ay) / cur.len;
    const d2x = (nxt.bx - nxt.ax) / nxt.len, d2y = (nxt.by - nxt.ay) / nxt.len;
    if (Math.abs(d1x * d2x + d1y * d2y) > 1e-3) return false;
  }
  return true;
}

/** Запись в «передачу по ссылке» (ReferenceObject у Базиса): объект или {Value}. */
function assignRef(ref, value) {
  if (!ref || typeof ref !== 'object') return false;
  if ('Value' in ref) { ref.Value = value; return true; }
  if (value && typeof value === 'object') { ref.x = value.x; ref.y = value.y; return true; }
  return false;
}

/** Точка из аргументов: объект {x,y} либо пара чисел. */
function pointArg(a, b) {
  if (a && typeof a === 'object') return { x: num(a.x), y: num(a.y) };
  return { x: num(a), y: num(b) };
}

/**
 * Фабрика обёрток контура. Одна на движок: host нужен для внятной ошибки
 * на невызовемое свойство (вместо «undefined is not a function»).
 */
export function createContourFactory(host = {}) {
  const fail = (what) => {
    const msg = `API «Contour.${what}» ещё не реализован (фаза Ф1)`;
    if (host.warn) host.warn(msg);
    throw new Error(msg);
  };

  const unwrap = (x) => (x && x.$raw) || x;

  /* ---------------- булевы операции (Addition/Subtraction) ---------------- */

  /**
   * Смещение кольца многоугольника на расстояние `dist` (мит на стыках).
   * Знак `dist` задаёт сторону смещения (положительный — «наружу» по обходу).
   */
  function offsetRing(ring, dist) {
    const n = ring.length;
    if (n < 3 || !(Math.abs(dist) > 1e-9)) return ring.slice();
    const out = [];
    for (let i = 0; i < n; i++) {
      const prev = ring[(i - 1 + n) % n];
      const cur = ring[i];
      const next = ring[(i + 1) % n];
      // Нормали к рёбрам (внутрь для положительного смещения при обходе против
      // часовой стрелки) — усредняем на стыке (мит).
      const e1 = norm2(cur[0] - prev[0], cur[1] - prev[1]);
      const e2 = norm2(next[0] - cur[0], next[1] - cur[1]);
      let nx = (e1.y + e2.y), ny = -(e1.x + e2.x);
      const l = Math.hypot(nx, ny);
      if (!(l > 1e-9)) { nx = e2.y; ny = -e2.x; }
      else { nx /= l; ny /= l; }
      // Масштаб мита: 1/cos(θ/2) — для прямого угла √2.
      const cos = nx * e2.y - ny * e2.x;
      const scale = Math.abs(cos) > 0.2 ? 1 / Math.abs(cos) : 1;
      out.push([cur[0] + nx * dist * scale, cur[1] + ny * dist * scale]);
    }
    return out;
  }

  /** Единичный вектор направления отрезка. */
  function norm2(dx, dy) {
    const l = Math.hypot(dx, dy);
    if (!(l > 1e-12)) return { x: 0, y: 0 };
    return { x: dx / l, y: dy / l };
  }

  /** Контур (elems) → кольцо полигона для polygon-clipping. */
  function toRing(elems) {
    const pts = [];
    for (const e of elems || []) {
      if (e.t === 'line' || e.t === 'arc') {
        pts.push([e.p1.x, e.p1.y]);
        pts.push([e.p2.x, e.p2.y]);
      } else if (e.t === 'circle') {
        // Круг как 24-угольник (окружность в булевой операции — редкость).
        const r = e.r || 0, c = e.c || { x: 0, y: 0 };
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2;
          pts.push([c.x + r * Math.cos(a), c.y + r * Math.sin(a)]);
        }
      }
    }
    // Убираем повторы подряд (нулевая длина) и замыкающую точку.
    const out = [];
    for (const p of pts) {
      const last = out[out.length - 1];
      if (last && Math.abs(last[0] - p[0]) < 1e-9 && Math.abs(last[1] - p[1]) < 1e-9) continue;
      out.push(p);
    }
    if (out.length > 1) {
      const a = out[0], b = out[out.length - 1];
      if (Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9) out.pop();
    }
    return out;
  }

  /** Кольцо полигона → элементы контура (прямые). */
  function ringToElems(ring) {
    const elems = [];
    for (let i = 0; i + 1 < ring.length; i++) {
      elems.push({ t: 'line', p1: { x: ring[i][0], y: ring[i][1] }, p2: { x: ring[i + 1][0], y: ring[i + 1][1] } });
    }
    const n = ring.length;
    if (n > 2) {
      elems.push({ t: 'line', p1: { x: ring[n - 1][0], y: ring[n - 1][1] }, p2: { x: ring[0][0], y: ring[0][1] } });
    }
    return elems;
  }

  /* ---------------- элемент ---------------- */

  function wrapElem(e) {
    if (!e) return null;
    if (e.t === 'list') return wrapList(e.contour, ELTYPE.list);   // элемент = коллекция

    const isLine = e.t === 'line', isArc = e.t === 'arc', isCircle = e.t === 'circle';
    const el = {
      $raw: e,
      ElType: isLine ? ELTYPE.line : isArc ? ELTYPE.arc : isCircle ? ELTYPE.circle : 0,

      // Pos1/Pos2/Center/ArcDir — ГЕТТЕРЫ, а не снимки: mapPoints ЗАМЕНЯЕТ объекты
      // точек (и InvertDirection меняет e.dir), поэтому обёртка, кешированная
      // скриптом, иначе докладывала бы координаты «до» Move/Rotate.
      // Точки мутируем не на месте — соседние элементы контура могут держать ОБЩИЙ
      // объект точки, и инкремент правился бы дважды.
      // У окружности нет концов ⇒ Pos1/Pos2 = null (скрипт проверяет их на truthy,
      // и contourSegments :3340-3360 сам отбрасывает окружность).
      get Pos1() { return isLine || isArc ? e.p1 : null; },
      get Pos2() { return isLine || isArc ? e.p2 : null; },
      get Center() { return isArc || isCircle ? e.c : null; },

      // ArcDir — тоже геттер: скрипт читает его как ЗНАЧЕНИЕ (!!e.ArcDir,
      // recordsFromContour :1372-1374), функция была бы вечно истинной.
      get ArcDir() { return isArc && isCcw(e); },
      ArcRadius: () => (isArc ? arcRadiusOf(e) : 0),
      get CirRadius() { return isCircle ? num(e.r) : undefined; },
      get Radius() { return isCircle ? num(e.r) : undefined; },  // :3355 читает его как запасной путь

      // Углы — НАСТОЯЩИЕ atan2 p1/p2 вокруг центра, в радианах (без ±2π-расширения:
      // их делает arcSweepRad для обхода, а скрипт сам сравнивает a1/a2 и меняет
      // местами при !ArcDir — recordsFromContour :1372-1374).
      Pos1Angle: () => (isArc ? Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x) : 0),
      Pos2Angle: () => (isArc ? Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x) : 0),

      IsLine: () => isLine,
      IsArc: () => isArc,
      IsCircle: () => isCircle,
      IsList: () => false,

      // Типовые проекции (d.ts): AsLine()/AsArc()/AsCircle() возвращают ТОТ ЖЕ
      // элемент, когда тип совпадает, иначе null. Замер: «Проверка на вогнутость
      // панелей.js»:88-97 (`elem.AsLine()`, дальше GetAngle читает Pos1/Pos2).
      AsLine: () => (isLine ? el : null),
      AsArc: () => (isArc ? el : null),
      AsCircle: () => (isCircle ? el : null),

      ObjLength: () => {
        if (isLine) return Math.hypot(e.p2.x - e.p1.x, e.p2.y - e.p1.y);
        if (isArc) { const { a1, a2, r } = arcSweepRad(e); return Math.abs(a2 - a1) * r; }
        if (isCircle) return 2 * Math.PI * num(e.r);
        return 0;
      },
      // Size() у Базиса — МЕТОД (d.ts :536), не свойство.
      Size: () => {
        if (isCircle) return { x: 2 * num(e.r), y: 2 * num(e.r) };
        const dx = Math.abs(e.p2.x - e.p1.x), dy = Math.abs(e.p2.y - e.p1.y);
        return { x: dx, y: dy };
      },
      Gabarits: (Min, Max) => {
        if (isCircle) return assignRef(Min, { x: e.c.x - e.r, y: e.c.y - e.r }) && assignRef(Max, { x: e.c.x + e.r, y: e.c.y + e.r });
        const lo = { x: Math.min(e.p1.x, e.p2.x), y: Math.min(e.p1.y, e.p2.y) };
        const hi = { x: Math.max(e.p1.x, e.p2.x), y: Math.max(e.p1.y, e.p2.y) };
        return assignRef(Min, lo) && assignRef(Max, hi);
      },
      DistanceToPoint: (P) => {
        const p = pointArg(P, P);
        if (isLine) return distToSegment(p, e.p1, e.p2);
        if (isCircle) return Math.abs(Math.hypot(p.x - e.c.x, p.y - e.c.y) - num(e.r));
        const { a1, a2, r } = arcSweepRad(e);
        const ang = Math.atan2(p.y - e.c.y, p.x - e.c.x);
        const between = (x) => (a2 >= a1 ? x >= a1 - 1e-9 && x <= a2 + 1e-9 : x <= a1 + 1e-9 && x >= a2 - 1e-9);
        const d = Math.hypot(p.x - e.c.x, p.y - e.c.y);
        return between(ang) ? Math.abs(d - r)
          : Math.min(Math.hypot(p.x - e.p1.x, p.y - e.p1.y), Math.hypot(p.x - e.p2.x, p.y - e.p2.y));
      },
      ClosestPoint: (P) => {
        const p = pointArg(P, P);
        if (isLine) return closestOnSegment(p, e.p1, e.p2);
        const c = isCircle || isArc ? e.c : e.p1;
        const r = isCircle ? num(e.r) : isArc ? arcRadiusOf(e) : 0;
        const d = Math.hypot(p.x - c.x, p.y - c.y) || 1;
        return { x: c.x + ((p.x - c.x) / d) * r, y: c.y + ((p.y - c.y) / d) * r };
      },
      Move: (a, b) => mapPoints(e, (p) => { const d = pointArg(a, b); return { x: p.x + d.x, y: p.y + d.y }; }),
      InvertDirection: () => {
        if (isLine) { const t = e.p1; e.p1 = e.p2; e.p2 = t; }
        else if (isArc) { const t = e.p1; e.p1 = e.p2; e.p2 = t; e.dir = !isCcw(e); refreshArcAngles(e); }
      },
      NormalOn: (Param, N) => tangentOn(e, Param, N, true),
      TangentOn: (Param, N) => tangentOn(e, Param, N, false),
      PointOn: (Param, P) => {
        const p = pointAt(e, num(Param));
        return p ? assignRef(P, p) : false;
      },
    };
    return el;
  }

  function distToSegment(p, a, b) {
    const q = closestOnSegment(p, a, b);
    return Math.hypot(p.x - q.x, p.y - q.y);
  }
  function closestOnSegment(p, a, b) {
    const ex = b.x - a.x, ey = b.y - a.y, l2 = ex * ex + ey * ey;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / l2)) : 0;
    return { x: a.x + ex * t, y: a.y + ey * t };
  }
  function pointAt(e, param) {
    const t = Math.max(0, Math.min(1, param));
    if (e.t === 'line') return { x: e.p1.x + (e.p2.x - e.p1.x) * t, y: e.p1.y + (e.p2.y - e.p1.y) * t };
    if (e.t === 'arc') {
      const { a1, a2, r } = arcSweepRad(e);
      const ang = a1 + (a2 - a1) * t;
      return { x: e.c.x + r * Math.cos(ang), y: e.c.y + r * Math.sin(ang) };
    }
    if (e.t === 'circle') return { x: e.c.x + e.r, y: e.c.y };
    return null;
  }
  function tangentOn(e, param, ref, isNormal) {
    const t = Math.max(0, Math.min(1, num(param)));
    let dx = 0, dy = 1;
    if (e.t === 'line') { const L = Math.hypot(e.p2.x - e.p1.x, e.p2.y - e.p1.y) || 1; dx = (e.p2.x - e.p1.x) / L; dy = (e.p2.y - e.p1.y) / L; }
    else if (e.t === 'arc') {
      const { a1, a2 } = arcSweepRad(e);
      const ang = a1 + (a2 - a1) * t;
      dx = -Math.sin(ang); dy = Math.cos(ang);
    } else if (e.t === 'circle') {
      // У окружности в данных Базиса нет начального угла: pointAt() при любом
      // Param отдаёт (c.x + r, c.y), поэтому и касательная — в этой же точке.
      dx = 0; dy = 1;
    }
    return assignRef(ref, isNormal ? { x: -dy, y: dx } : { x: dx, y: dy });
  }

  /* ---------------- список (контур) ---------------- */

  function wrapList(raw, elType = ELTYPE.list) {
  /** Булева операция с ДРУГИМ контуром: union (Addition) / difference (Subtraction). */
  function booleanOp(other, op) {
    throwIfCancelled();   // ponytail: сам polygonClipping не прерывается; отмена ловится на входе следующей операции цикла
    const src = unwrap(other);
    const otherRaw = src && src.elems ? src : (src && src.contour && src.contour.elems ? src.contour : null);
    const a = toRing(raw.elems);
    const b = otherRaw ? toRing(otherRaw.elems) : [];
    if (a.length < 3 || b.length < 3) return methods.Count;
    let res;
    try {
      res = polygonClipping[op]([a], [b]);
    } catch (e) {
      if (host.warn) host.warn('Contour: булева операция не удалась — ' + (e && e.message));
      return methods.Count;
    }
    const out = [];
    for (const poly of res || []) {
      for (const ring of poly) out.push(...ringToElems(ring));
    }
    raw.elems.length = 0;
    for (const e of out) raw.elems.push(e);
    return methods.Count;
  }


    if (!raw || !Array.isArray(raw.elems)) raw = { ccw: true, elems: [] };
    const target = {};

    const push = (e) => { raw.elems.push(e); return wrapElem(e); };

    // $raw / ElType / Items / Objects отдаёт trap прокси (ниже) — держать их здесь
    // нельзя: trap срабатывает первым, и эти значения стали бы мёртвым кодом.
    // Count оставляем: он нужен внутренним методам (AddRectangle/AddRoundRect/AddList
    // возвращают methods.Count), а trap перехватывает только чтение извне.
    const methods = {
      get Count() { return raw.elems.length; },

      Add(Obj) { const e = unwrap(Obj); return push(e && e.t ? e : dupElem(e)); },
      AddCopy(Obj) { return push(dupElem(unwrap(Obj))); },

      AddLine(a, b, c, d) {
        // две сигнатуры: (x1, y1, x2, y2) — как в DXF_to_CNC.js:1029, и
        // (точка, точка) — как внутри AddRectangle/AddRoundRect.
        const p1 = pointArg(a, b), p2 = typeof c === 'undefined' ? pointArg(b) : pointArg(c, d);
        return push({ t: 'line', p1, p2 });
      },
      AddArc(p1, p2, Center, Dir) {
        const e = { t: 'arc', p1: pointArg(p1), p2: pointArg(p2), c: pointArg(Center), dir: !!Dir };
        e.r = arcRadiusOf(e);
        refreshArcAngles(e);
        return push(e);
      },
      AddArc3(p1, p2, p3) {
        // дуга через три точки: центр — описанная окружность, направление — по тому,
        // встречаем ли p3, идя из p1 против часовой раньше, чем p2.
        const a = pointArg(p1), b = pointArg(p2), c = pointArg(p3);
        const C = circumcenter(a, b, c);
        if (!C) return null;
        const ang = (p) => Math.atan2(p.y - C.y, p.x - C.x);
        const dir = ccwSweep(ang(a), ang(c)) < ccwSweep(ang(a), ang(b));
        return methods.AddArc(a, b, C, dir);
      },
      AddCircle(a, b, c) {
        const hasThree = typeof c !== 'undefined';
        const C = hasThree ? { x: num(a), y: num(b) } : pointArg(a);
        const r = num(hasThree ? c : b);
        return push({ t: 'circle', c: C, r });
      },
      AddRectangle(a, b, c, d) {
        let p1, p2;
        if (typeof c === 'undefined') { p1 = pointArg(a); p2 = pointArg(b); }
        else { p1 = { x: num(a), y: num(b) }; p2 = { x: num(c), y: num(d) }; }
        const lo = { x: Math.min(p1.x, p2.x), y: Math.min(p1.y, p2.y) };
        const hi = { x: Math.max(p1.x, p2.x), y: Math.max(p1.y, p2.y) };
        const cs = [{ x: lo.x, y: lo.y }, { x: hi.x, y: lo.y }, { x: hi.x, y: hi.y }, { x: lo.x, y: hi.y }];
        for (let i = 0; i < 4; i++) methods.AddLine(cs[i], cs[(i + 1) % 4]);
        return methods.Count;
      },
      AddRoundRect(a, b, c, d, r) {
        let p1, p2, rad;
        if (typeof c === 'undefined') { p1 = pointArg(a); p2 = pointArg(b); rad = num(d); }
        else { p1 = { x: num(a), y: num(b) }; p2 = { x: num(c), y: num(d) }; rad = num(r); }
        const lo = { x: Math.min(p1.x, p2.x), y: Math.min(p1.y, p2.y) };
        const hi = { x: Math.max(p1.x, p2.x), y: Math.max(p1.y, p2.y) };
        rad = Math.max(0, Math.min(rad, (hi.x - lo.x) / 2, (hi.y - lo.y) / 2));
        // радиус 0 ⇒ четвертьдуги вырождаются (p1 == p2 == центр, r = 0 и NaN в a1/a2),
        // а Базис при r=0 даёт обычный прямоугольник.
        if (rad <= 0) return methods.AddRectangle(lo, hi);
        const R = rad;
        // против часовой: низ, право, верх, лево; между сторонами — четвертьдуги
        const pts = [
          { x: lo.x + R, y: lo.y }, { x: hi.x - R, y: lo.y },
          { x: hi.x, y: lo.y + R }, { x: hi.x, y: hi.y - R },
          { x: hi.x - R, y: hi.y }, { x: lo.x + R, y: hi.y },
          { x: lo.x, y: hi.y - R }, { x: lo.x, y: lo.y + R },
        ];
        const centers = [
          { x: hi.x - R, y: lo.y + R }, { x: hi.x - R, y: hi.y - R },
          { x: lo.x + R, y: hi.y - R }, { x: lo.x + R, y: lo.y + R },
        ];
        const seg = [0, 2, 4, 6];
        for (let i = 0; i < 4; i++) {
          methods.AddLine(pts[seg[i]], pts[seg[i] + 1]);
          methods.AddArc(pts[seg[i] + 1], pts[(seg[i] + 2) % 8], centers[i], true);
        }
        return methods.Count;
      },

      /**
       * `Contour.Symmetry(x1, y1, x2, y2, add)` — достроить контур зеркальной
       * половиной относительно прямой (x1,y1)-(x2,y2). Боевые скрипты строят
       * половину профиля/столешницы и зовут `Symmetry(..., false)`; результат —
       * ОДИН замкнутый контур (объединение исходного и отражения).
       */
      Symmetry(a, b, c, d, add) {
        const p1 = pointArg(a, b);
        const p2 = pointArg(c, d);
        const dx = p2.x - p1.x, dy = p2.y - p1.y;
        const l2 = dx * dx + dy * dy;
        if (!(l2 > 1e-12)) return methods.Count;
        const reflect = (p) => {
          const vx = p.x - p1.x, vy = p.y - p1.y;
          const k = (dx * vx + dy * vy) / l2;
          const px = p1.x + k * dx, py = p1.y + k * dy;
          return { x: 2 * px - p.x, y: 2 * py - p.y };
        };
        const mirrorElem = (e) => {
          if (!e) return e;
          if (e.t === 'line') return { t: 'line', p1: reflect(e.p1), p2: reflect(e.p2) };
          if (e.t === 'arc') {
            const m = { t: 'arc', p1: reflect(e.p1), p2: reflect(e.p2), c: reflect(e.c), dir: !isCcw(e), r: num(e.r) };
            refreshArcAngles(m);
            return m;
          }
          if (e.t === 'circle') return { t: 'circle', c: reflect(e.c), r: num(e.r) };
          if (e.t === 'list') return { t: 'list', contour: { ccw: !(e.contour && e.contour.ccw !== false), elems: ((e.contour && e.contour.elems) || []).map(mirrorElem) } };
          return e;
        };
        // Кольца для union: цепи сэмплируем (дуги — ломаной), иначе polygon-clipping
        // потеряет кривые. Исходник и отражение объединяем в один контур.
        const rings = [];
        for (const ch of closedChains(raw.elems)) {
          const pts = chainPolygon(ch.ch).map(p => [p.x, p.y]);
          if (pts.length >= 3) rings.push(pts);
        }
        if (rings.length) {
          const mirrored = rings.map(r => r.map(([x, y]) => {
            const q = reflect({ x, y }); return [q.x, q.y];
          }));
          try {
            const res = polygonClipping.union(rings, mirrored);
            if (res && res.length) {
              const out = [];
              for (const poly of res) for (const ring of poly) out.push(...ringToElems(ring));
              raw.elems.length = 0;
              for (const e of out) raw.elems.push(e);
              return methods.Count;
            }
          } catch (e) {
            if (host.warn) host.warn('Contour.Symmetry: union не удался — ' + (e && e.message));
          }
        }
        // fallback: добавить отражённые элементы (незамкнутые контуры, редкие формы)
        for (const e of raw.elems.slice()) raw.elems.push(mirrorElem(e));
        return methods.Count;
      },
      /**
       * `Contour.Rounding(x, y, radius)` — скруглить ближайший к (x,y) угол.
       * Замер: «Столешница.js» строит прямоугольник и скругляет углы у
       * координат (1,1)/(Width-1,1)/…; `A1 = C.Rounding(...)` используют как
       * элемент кромки (`AddButt(L3, A1, L4)`).
       */
      Rounding(a, b, c) {
        const hasThree = typeof c !== 'undefined';
        const P = hasThree ? { x: num(a), y: num(b) } : pointArg(a);
        const rad = Math.max(0, num(hasThree ? c : b));
        if (!(rad > 1e-9)) return null;
        // ближайшая вершина к запрошенной точке (углы прямоугольника)
        let v = null, best = Infinity;
        for (const e of raw.elems) {
          if (e.t !== 'line') continue;
          for (const q of [e.p1, e.p2]) {
            const d = Math.hypot(q.x - P.x, q.y - P.y);
            if (d < best) { best = d; v = q; }
          }
        }
        if (!v) return null;
        const incident = [];
        for (let i = 0; i < raw.elems.length; i++) {
          const e = raw.elems[i];
          if (e.t !== 'line') continue;
          const starts = near(e.p1, v), ends = near(e.p2, v);
          if (!starts && !ends) continue;
          const other = starts ? e.p2 : e.p1;
          const len = Math.hypot(other.x - v.x, other.y - v.y);
          if (len < 1e-9) continue;
          incident.push({
            e, i, starts, ends, len,
            u: { x: (other.x - v.x) / len, y: (other.y - v.y) / len },
          });
        }
        if (incident.length < 2) return null;
        // Входящая сторона заканчивается в вершине, исходящая — начинается.
        let A = incident.find(x => x.ends && !x.starts) || null;
        let B = incident.find(x => x.starts && !x.ends) || null;
        if (!A || !B) {
          incident.sort((p, q) => q.len - p.len);
          A = incident[0]; B = incident[1];
        }
        if (A === B) return null;
        const r = Math.min(rad, A.len / 2, B.len / 2);
        const tIn = { x: v.x + A.u.x * r, y: v.y + A.u.y * r };
        const tOut = { x: v.x + B.u.x * r, y: v.y + B.u.y * r };
        const dot = Math.max(-1, Math.min(1, A.u.x * B.u.x + A.u.y * B.u.y));
        const theta = Math.acos(dot);
        if (theta < 1e-6 || Math.abs(theta - Math.PI) < 1e-6) return null;
        const bis = { x: A.u.x + B.u.x, y: A.u.y + B.u.y };
        const bl = Math.hypot(bis.x, bis.y);
        if (bl < 1e-9) return null;
        const dist = r / Math.sin(theta / 2);
        const ctr = { x: v.x + (bis.x / bl) * dist, y: v.y + (bis.y / bl) * dist };
        // подрезать стороны до касательных точек
        if (A.ends) A.e.p2 = tIn; else A.e.p1 = tIn;
        if (B.starts) B.e.p1 = tOut; else B.e.p2 = tOut;
        // Для CCW-контура дуга идёт от входящей касательной к исходящей против
        // часовой; для CW — наоборот. Ориентацию берём по площади контура.
        const ccw = contourArea(raw.elems) >= 0;
        const arc = { t: 'arc', p1: tIn, p2: tOut, c: ctr, dir: ccw, r };
        refreshArcAngles(arc);
        // вставить дугу после входящей стороны (порядок массива не важен — chainElems соберёт)
        raw.elems.splice(Math.max(A.i, B.i), 0, arc);
        return wrapElem(arc);
      },
      AddList(List, Copy) {
        // ВСЕГДА глубокая копия: скрипт зовёт AddList(h.Contour.MakeCopy()) (:1326),
        // но может передать и живой panel.Contour — ссылки на него попали бы в
        // временный контур, и последующий con.Move() (:1327) сдвинул бы саму деталь.
        const src = unwrap(List);
        for (const e of (src && src.elems) || []) push(dupElem(e));
        return methods.Count;
      },
      Clear() { raw.elems.length = 0; },
      Delete(IndexOrObj) {
        const i = typeof IndexOrObj === 'number' ? IndexOrObj : methods.IndexOf(IndexOrObj);
        if (i >= 0 && i < raw.elems.length) raw.elems.splice(i, 1);
      },
      Exchange(i, j) {
        i = num(i); j = num(j);
        if (i < 0 || j < 0 || i >= raw.elems.length || j >= raw.elems.length) return;
        const t = raw.elems[i]; raw.elems[i] = raw.elems[j]; raw.elems[j] = t;
      },
      IndexOf(Obj) {
        const e = unwrap(Obj);
        return raw.elems.indexOf(e);
      },
      MakeCopy() { return wrapList(dupContour(raw), elType); },

      /**
       * `Contour.Load(path)` — загрузить контур из бинарного `.frw` Базиса
       * (формат — src/geom/frw.js). Замер: «Двери купе.js»:238
       * (`BotNap.Contour.Load('Направляющая нижняя.frw')`), «Секция1.js»:2988.
       * Файл читается из виртуальной ФС хоста (относительный путь — от папки
       * скрипта, фолбэк по имени — как у `fs`). Нет файла / формат не распознан
       * ⇒ честная ошибка (не тихий пустой контур: молчание дало бы неверную
       * геометрию сечения в сохранённом .b3d).
       * @returns {boolean} true при успешной загрузке
       */
      Load(path) {
        let bytes = null;
        try {
          bytes = host.readFileBytes ? host.readFileBytes(path) : null;
        } catch (e) {
          if (host.warn) host.warn(`Contour.Load: не удалось прочитать «${path}» — ${e && e.message}`);
          throw new Error(`Contour.Load: файл «${path}» не найден`);
        }
        const parsed = bytes ? parseFrw(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)) : null;
        if (!parsed) {
          if (host.warn) host.warn(`Contour.Load: «${path}» не является контуром .frw (формат не распознан)`);
          throw new Error(`Contour.Load: «${path}» не является контуром .frw Базиса`);
        }
        for (const e of parsed.elems) if (e.t === 'arc') refreshArcAngles(e);
        raw.elems.length = 0;
        for (const e of parsed.elems) raw.elems.push(e);
        raw.ccw = parsed.ccw;
        return true;
      },

      /**
       * Булевы операции с контуром (Базис):
       *   * `Addition(contour)` — объединение с ДРУГИМ контуром;
       *   * `Subtraction(contour)` — вычитание другого контура.
       * Замер: «Многоугольники.js», «Выделение прямоугольных панелей с
       * вырезами внутри.js»:10-15 (`PContour.Addition(Panel.Contour)`,
       * `Contour.Subtraction(PContour)`).
       *
       * Считаем по контуру-полигону (polygon-clipping — та же машина, что в
       * чертежном слое): дуги идут по конечным точкам. Результат — контур из
       * прямых (внешний контур + вырезы).
       */
      Addition(other) { return booleanOp(other, 'union'); },
      Subtraction(other) { return booleanOp(other, 'difference'); },

      // Move: и T2DPoint, и пара чисел (скрипт зовёт con.Move(pos.x, pos.y) — :1327,
      // а d.ts :525 объявляет один аргумент-точку).
      Move(a, b) {
        const d = pointArg(a, b);
        for (const e of raw.elems) mapPoints(e, (p) => ({ x: p.x + d.x, y: p.y + d.y }));
      },
      // Rotate — ГРАДУСЫ (замер по скрипту), вокруг (cx; cy).
      Rotate(cx, cy, deg) {
        const o = { x: num(cx), y: num(cy) }, a = num(deg) * D2R;
        const cos = Math.cos(a), sin = Math.sin(a);
        for (const e of raw.elems) {
          mapPoints(e, (p) => {
            const dx = p.x - o.x, dy = p.y - o.y;
            return { x: o.x + dx * cos - dy * sin, y: o.y + dx * sin + dy * cos };
          });
          if (e.t === 'arc') refreshArcAngles(e);
        }
      },
      LineTo(x, y) {
        // продолжение «текущей точки»: последний конец контура → новая точка
        let from = null;
        for (let i = raw.elems.length - 1; i >= 0 && !from; i--) from = elemEnd(raw.elems[i]);
        const to = pointArg(x, y);
        return push({ t: 'line', p1: from || { x: 0, y: 0 }, p2: to });
      },

      IsClosedContour: () => closedChains(raw.elems).length > 0 || raw.elems.some((e) => e.t === 'circle'),
      IsContourRectangle: () => isRectangle(raw.elems),
      IsCounterClockWise: () => {
        // Контур из окружностей: направление в тегах блоба (REA 21.12:
        // 0x14 → ccw=1, 0x11 → ccw=0; 218/218 по MEBCOM1169/LERCOM1059/MEBCOM1222).
        const ce = raw.elems || [];
        let res;
        if (ce.length && ce.every((e) => e.t === 'circle' && e.tag)) {
          const tag = ce[0].tag;
          if (ce.every((e) => e.tag === tag)) {
            if (tag === 0x14) res = true;
            else if (tag === 0x11) res = false;
          }
        }
        // Ориентация по внешнему замкнутому ходу: элементы в файле не
        // упорядочены (MEBCOM1217 uid 18955), наивный contourArea по ним даёт
        // неверный знак. closedChains собирает цепь с разворотом сегментов
        // и сортирует по |площадь| — первая цепь это внешний контур.
        // Без замкнутой цепи (открытый контур, одни окружности) — старый путь.
        if (res === undefined) {
          const chains = closedChains(raw.elems);
          res = chains.length ? chains[0].area > 0 : contourArea(raw.elems) > 0;
        }
        // ArtPos="3"/"4" + line-only контур extrusion (REA 21.12): нативный
        // ридер (src/b3d/native-doc.js) инвертирует ccw и ставит флаг
        // ccwInverted — API отражает ту же инверсию, иначе выгрузка скриптом
        // (export_model_xml.js использует IsCounterClockWise) расходится
        // с эталоном Базиса на рамочных профилях.
        return raw.ccwInverted ? !res : res;
      },
      IsList: () => true,
      IsArc: () => false, IsLine: () => false, IsCircle: () => false,

      IsPointInside(a, b) {
        const p = pointArg(a, b);
        const chains = closedChains(raw.elems);
        if (!chains.length) return false;
        if (!pointInPolygon(chainPolygon(chains[0].ch), p.x, p.y)) return false;
        for (let i = 1; i < chains.length; i++) {   // вырезы (дырки) — точка вне детали
          if (pointInPolygon(chainPolygon(chains[i].ch), p.x, p.y)) return false;
        }
        return true;
      },
      InvertDirection() {
        raw.elems = raw.elems.reverse().map((e) => {
          if (e.t === 'line') { const t = e.p1; e.p1 = e.p2; e.p2 = t; return e; }
          if (e.t === 'arc') { const t = e.p1; e.p1 = e.p2; e.p2 = t; e.dir = !isCcw(e); refreshArcAngles(e); return e; }
          return e;
        });
        raw.ccw = !raw.ccw;
      },
      /**
       * `IsClockOtherWise()` — развернуть обход контура («по часовой ↔ против
       * часовой») и сообщить, что направление изменено. Замер:
       * «Проверка на вогнутость кромок.js».
       */
      IsClockOtherWise() {
        methods.InvertDirection();
        return true;
      },
      /**
       * `AddEquidistant(trajectory, offset, …)` — ЭКВИДИСТАНТНЫЙ контур:
       * смещение траектории на расстояние `offset` и добавление результата в
       * данный контур. Замер: «CNC DXF.js»:612
       * (`c.AddEquidistant(trajectory, offset, false, false)`).
       *
       * Смещение считаем по контуру-полигону (мит на стыках): дуги идут по
       * конечным точкам — как и в булевых операциях.
       */
      AddEquidistant(trajectory, offset) {
        const src = unwrap(trajectory);
        const srcRaw = src && src.elems ? src : (src && src.contour && src.contour.elems ? src.contour : null);
        if (!srcRaw) return methods.Count;
        const ring = toRing(srcRaw.elems);
        if (ring.length < 3) return methods.Count;
        const off = offsetRing(ring, num(offset));
        if (!off.length) return methods.Count;
        for (const e of ringToElems(off)) raw.elems.push(e);
        return methods.Count;
      },
      /**
       * `DistanceToPoint(P)` — расстояние от точки до КОНТУРА (d.ts:547,
       * TContour): минимум по элементам контура. На элементах метод был
       * (`TLine/TCircle/TArc.DistanceToPoint`), на самом контуре — нет;
       * без него падал Lite_Check_7.3.6_by_kaban21.js.
       */
      DistanceToPoint: (P) => {
        const p = pointArg(P, P);
        if (!raw.elems.length) return Infinity;
        let best = Infinity;
        for (const e of raw.elems) best = Math.min(best, wrapElem(e).DistanceToPoint(p));
        return best;
      },
      ObjLength: () => raw.elems.reduce((s, e) => s + (wrapElem(e).ObjLength()), 0),
      Size: () => {
        let lo = null, hi = null;
        const feed = (p) => {
          if (!lo) { lo = { x: p.x, y: p.y }; hi = { x: p.x, y: p.y }; return; }
          lo.x = Math.min(lo.x, p.x); lo.y = Math.min(lo.y, p.y);
          hi.x = Math.max(hi.x, p.x); hi.y = Math.max(hi.y, p.y);
        };
        for (const e of raw.elems) e.t === 'circle' ? (feed({ x: e.c.x - e.r, y: e.c.y - e.r }), feed({ x: e.c.x + e.r, y: e.c.y + e.r })) : mapPoints(e, (p) => { feed(p); return p; });
        return lo ? { x: hi.x - lo.x, y: hi.y - lo.y } : { x: 0, y: 0 };
      },
      Gabarits: (Min, Max) => {
        let lo = null, hi = null;
        const feed = (p) => {
          if (!lo) { lo = { x: p.x, y: p.y }; hi = { x: p.x, y: p.y }; return; }
          lo.x = Math.min(lo.x, p.x); lo.y = Math.min(lo.y, p.y);
          hi.x = Math.max(hi.x, p.x); hi.y = Math.max(hi.y, p.y);
        };
        for (const e of raw.elems) e.t === 'circle' ? (feed({ x: e.c.x - e.r, y: e.c.y - e.r }), feed({ x: e.c.x + e.r, y: e.c.y + e.r })) : mapPoints(e, (p) => { feed(p); return p; });
        return lo ? assignRef(Min, lo) && assignRef(Max, hi) : false;
      },
      // Порядок контуров: наружный уже первый (так его отдаёт импорт Базиса) ⇒ no-op.
      OrderContours: () => true,
      FindNearestObject(Pos, Distance, Obj) {
        const p = pointArg(Pos);
        let best = null, bestD = Infinity;
        for (const e of raw.elems) {
          const w = wrapElem(e);
          const d = w.DistanceToPoint(p);
          if (d < bestD) { bestD = d; best = w; }
        }
        if (!best) return false;
        assignRef(Distance, bestD);
        assignRef(Obj, best);
        return true;
      },
    };

    const proxy = new Proxy(target, {
      get(t, prop) {
        if (typeof prop === 'symbol') return Reflect.get(t, prop);
        if (prop === 'then') return undefined;              // заглушку нельзя принять за Promise
        if (prop === '$raw') return raw;
        if (prop === 'ElType') return elType;
        if (prop === 'Count') return raw.elems.length;
        if (prop === 'Items' || prop === 'Objects') return proxy;   // идиомы Базиса: .Items[i], .Objects[i], .Items.Clear()
        if (/^\d+$/.test(prop)) {
          throwIfCancelled();   // внешняя отмена: цикл по элементам контура — точка проверки
          const i = Number(prop);
          return i < raw.elems.length ? wrapElem(raw.elems[i]) : undefined;
        }
        if (hasOwn(methods, prop)) { const v = methods[prop]; return typeof v === 'function' ? v.bind(methods) : v; }
        // toString / valueOf / constructor берём НАСТОЯЩИЕ, с Object.prototype:
        // «prop in methods» истинно и для унаследованных, а bind(methods) превратил бы
        // constructor в «bound Object» и скрыл прототип.
        const inherited = Reflect.get(t, prop);
        if (inherited !== undefined) return inherited;
        return function unknown() { fail(String(prop)); };
      },
      set(t, prop, value) {
        if (prop === '$raw') { return true; }
        methods[prop] = value;
        return true;
      },
      has(t, prop) { return hasOwn(methods, prop) || prop === 'Count' || prop === 'ElType' || /^\d+$/.test(String(prop)); },
    });
    return proxy;
  }

  /** NewContour() — пустой контур, как в Базисе. */
  function NewContour() { return wrapList({ ccw: true, elems: [] }, ELTYPE.list); }

  return { wrap: (c) => wrapList(c, ELTYPE.list), wrapElem, wrapList, NewContour, dupContour };
}
