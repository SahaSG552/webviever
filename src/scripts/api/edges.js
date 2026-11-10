// api/edges.js — рёбра объектов модели в ГСК и форма `T3DEdge`.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`): 44 вызова `GetEdge` в 29 файлах.
//   * «Двери купе.js»:8-13 — `GetEdge('Укажите левую границу', AxisY).First.x`;
//     ребро выбирают КЛИКОМ по 3D, поэтому «левая/правая/верхняя» — это разные
//     рёбра одного контура, а не разные панели;
//   * «Полки.js» — «левая задняя»/«правая передняя» (разные углы ⇒ разные рёбра);
//   * 4 скрипта читают `.GFirst.x/.y` — это та же первая вершина, что `.First`.
//
// Форма ребра — `T3DEdge` (bazis-api.d.ts:1064-1077): `Count`, `GVertices`
// (`IndexedProperty<number, TVector3d>`, :12238-12241), `Length`, `Owner`, `Dir()`.
// Полей `First/Last/GFirst/GLast` в d.ts нет — это legacy-алиасы, которые читает
// корпус. Здесь `First = GFirst` и `Last = GLast`, обе — в ГСК (решение:
// координаты отдаём в мире, как `GVertices`).
//
// Геометрия — из `src/draft3d/geom.js`: `panelLocalEdges` даёт рёбра в ЛСК
// (контур снизу/сверху + вертикальные), `worldFrame`/`localToWorld` переводят их
// в ГСК. Модуль чистый: без three.js, без состояния — только геометрия и форма.

import { panelLocalEdges, worldFrame, localToWorld } from '../../draft3d/geom.js';

const EPS = 1e-6;

/** Единичный вектор (нулевой — если длина ≈ 0). */
export function unitVec(v) {
  const x = Number(v && v.x) || 0;
  const y = Number(v && v.y) || 0;
  const z = Number(v && v.z) || 0;
  const len = Math.sqrt(x * x + y * y + z * z);
  if (!(len > EPS)) return { x: 0, y: 0, z: 0 };
  return { x: x / len, y: y / len, z: z / len };
}

/** Скалярное произведение. */
export function dot(a, b) {
  return (Number(a && a.x) || 0) * (Number(b && b.x) || 0)
    + (Number(a && a.y) || 0) * (Number(b && b.y) || 0)
    + (Number(a && a.z) || 0) * (Number(b && b.z) || 0);
}

/**
 * Направление ребра: у прямого ребра — вдоль отрезка, у ломаной (дуги) — вдоль
 * ПЕРВОГО сегмента (дуга параллельна оси только в вырожденном случае, поэтому
 * ось её в выборку не пускает — см. `isParallelTo`).
 */
export function edgeDir(poly) {
  if (!poly || poly.length < 2) return { x: 0, y: 0, z: 0 };
  return unitVec({
    x: (poly[1].x || 0) - (poly[0].x || 0),
    y: (poly[1].y || 0) - (poly[0].y || 0),
    z: (poly[1].z || 0) - (poly[0].z || 0),
  });
}

/** Длина ломаной. */
export function polyLength(poly) {
  if (!poly || poly.length < 2) return 0;
  let sum = 0;
  for (let i = 0; i < poly.length - 1; i++) {
    const dx = (poly[i + 1].x || 0) - (poly[i].x || 0);
    const dy = (poly[i + 1].y || 0) - (poly[i].y || 0);
    const dz = (poly[i + 1].z || 0) - (poly[i].z || 0);
    sum += Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  return sum;
}

/**
 * Рёбра панели в ГСК: контур снизу/сверху + вертикальные рёбра.
 * @returns {Array<{kind:string, poly:Array<{x,y,z}>, dir:{x,y,z}, length:number, straight:boolean}>}
 */
export function worldPanelEdges(root, node) {
  if (!node) return [];
  const frame = worldFrame(root, node);
  const out = [];
  for (const e of panelLocalEdges(node)) {
    const poly = (e.poly || []).map((p) => localToWorld(frame, p));
    if (poly.length < 2) continue;
    out.push({
      kind: e.kind,
      poly,
      dir: edgeDir(poly),
      length: polyLength(poly),
      straight: poly.length === 2,
    });
  }
  return out;
}

/**
 * Ребро параллельно оси? (`axis` — вектор, как `AxisX/AxisY/AxisZ`.)
 * Параллельность — по НАПРАВЛЕНИЮ (|dot| ≈ 1): ось без знака, как в d.ts
 * («ребро, параллельное указанному вектору»). Ломаные (дуги) не параллельны
 * ни одной прямой оси ⇒ в выборку по оси не попадают.
 */
export function isParallelTo(edge, axis) {
  if (!edge || !edge.straight) return false;
  if (!axis) return false;
  return Math.abs(dot(unitVec(edge.dir), unitVec(axis))) >= 1 - EPS;
}

/** Две оси совпадают по направлению? (−AxisY и AxisY — одна ось.) */
export function sameAxis(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return Math.abs(dot(unitVec(a), unitVec(b))) >= 1 - EPS;
}

/**
 * Ребро → `T3DEdge`. `edge` — кандидат выбора ({uid, poly, dir, length}),
 * `owner` — объект-владелец (панель) или null.
 */
export function makeEdge(edge, owner = null) {
  const poly = (edge && edge.poly) || [];
  const pts = poly.map((p) => ({ x: Number(p.x) || 0, y: Number(p.y) || 0, z: Number(p.z) || 0 }));
  const dir = edge && edge.dir ? unitVec(edge.dir) : { x: 0, y: 0, z: 0 };
  const length = edge && Number.isFinite(Number(edge.length)) ? Number(edge.length) : polyLength(pts);
  const first = pts.length ? { ...pts[0] } : { x: 0, y: 0, z: 0 };
  const last = pts.length ? { ...pts[pts.length - 1] } : { x: 0, y: 0, z: 0 };
  return {
    /** Количество вершин в ребре. */
    Count: pts.length,
    /** Координаты вершин в ГСК по индексу. */
    GVertices: pts,
    /** Длина ребра. */
    Length: length,
    /** Объект, которому принадлежит ребро. */
    Owner: owner || null,
    /** Направление ребра из начальной точки. */
    Dir: () => ({ x: dir.x, y: dir.y, z: dir.z }),
    // Legacy-алиасы корпуса (в d.ts их нет): первая/последняя вершина в ГСК.
    First: first,
    GFirst: { ...first },
    Last: last,
    GLast: { ...last },
  };
}

/** Пустое ребро — когда выбирать нечего (нет вьювера/провайдера). */
export function emptyEdge() {
  return makeEdge({ poly: [], dir: { x: 0, y: 0, z: 0 }, length: 0 }, null);
}
