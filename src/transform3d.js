/**
 * transform3d.js — чистая математика команд над мультивыбором в 3D:
 * выравнивание, распределение, массив, зеркальная плоскость.
 *
 * Работает по мировым габаритным параллелепипедам {min:[x,y,z], max:[x,y,z]}
 * (их даёт worldBoxOf в main.js). Оси: 0=X, 1=Y, 2=Z (или 'x'/'y'/'z').
 * Дельты — мировые векторы [dx,dy,dz]; перевод в систему родителя узла и
 * запись в историю делает вызывающий код (main.js), как в handleElasticMove.
 */

export function axisIndex(axis) {
  if (axis === 0 || axis === 1 || axis === 2) return axis;
  const m = { x: 0, y: 1, z: 2, '0': 0, '1': 1, '2': 2 };
  const v = m[String(axis).toLowerCase()];
  return v === undefined ? 0 : v;
}

/** Общий габарит списка {uid, box}. null — пустой список. */
export function selectionBBox(items) {
  if (!items || !items.length) return null;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const it of items) {
    if (!it || !it.box) continue;
    for (let a = 0; a < 3; a++) {
      if (it.box.min[a] < min[a]) min[a] = it.box.min[a];
      if (it.box.max[a] > max[a]) max[a] = it.box.max[a];
    }
  }
  return Number.isFinite(min[0]) ? { min, max } : null;
}

const deltaOn = (axis, v) => { const d = [0, 0, 0]; d[axis] = v; return d; };

/**
 * Выравнивание: каждый объект целиком сдвигается так, чтобы его грань/центр
 * по оси совпал с общей гранью/центром габарита выделения.
 * mode: 'min' | 'center' | 'max'. @returns {Map<uid, [dx,dy,dz]>}
 */
export function alignDeltas(items, axis, mode) {
  const ax = axisIndex(axis);
  const out = new Map();
  const bb = selectionBBox(items);
  if (!bb || !items) return out;
  const target = mode === 'max' ? bb.max[ax]
    : mode === 'center' ? (bb.min[ax] + bb.max[ax]) / 2
      : bb.min[ax];
  for (const it of items) {
    if (!it || !it.box) continue;
    const cur = mode === 'max' ? it.box.max[ax]
      : mode === 'center' ? (it.box.min[ax] + it.box.max[ax]) / 2
        : it.box.min[ax];
    out.set(String(it.uid), deltaOn(ax, target - cur));
  }
  return out;
}

/**
 * Распределение (Rhino Distribute): равные промежутки между габаритами
 * объектов внутри общего габарита; крайние объекты неподвижны.
 * Нужно ≥3 объекта без взаимного перекрытия по оси.
 * @returns {{ok:boolean, error?:string, deltas?:Map<string,[number,number,number]>}}
 */
export function distributeDeltas(items, axis) {
  const ax = axisIndex(axis);
  const list = (items || []).filter(it => it && it.box);
  if (list.length < 3) return { ok: false, error: 'нужно не менее 3 объектов' };
  const sorted = list.slice().sort((a, b) => a.box.min[ax] - b.box.min[ax]);
  const total0 = sorted[0].box.min[ax];
  const total1 = sorted[sorted.length - 1].box.max[ax];
  const sumW = sorted.reduce((s, it) => s + (it.box.max[ax] - it.box.min[ax]), 0);
  const gap = (total1 - total0 - sumW) / (sorted.length - 1);
  if (gap < -1e-9) return { ok: false, error: 'объекты перекрываются — некуда распределять' };
  const deltas = new Map();
  let cursor = total0;
  for (const it of sorted) {
    deltas.set(String(it.uid), deltaOn(ax, cursor - it.box.min[ax]));
    cursor += (it.box.max[ax] - it.box.min[ax]) + gap;
  }
  return { ok: true, deltas };
}

/**
 * Массив: смещения копий вдоль оси (без оригинала): шаг, 2·шаг, …
 * count — сколько всего в ряду включая оригинал.
 * @returns {[number,number,number][]}
 */
export function arrayOffsets(count, axis, step) {
  const ax = axisIndex(axis);
  const n = Math.max(0, Math.round(Number(count) || 0) - 1);
  const s = Number(step) || 0;
  const out = [];
  for (let i = 1; i <= n; i++) out.push(deltaOn(ax, s * i));
  return out;
}

/** Зеркальное отражение координаты точки относительно плоскости axis = c. */
export function mirrorCoord(p, axis, c) {
  const ax = axisIndex(axis);
  const out = [p[0], p[1], p[2]];
  out[ax] = 2 * c - p[ax];
  return out;
}

/** Центр габарита выделения по оси — плоскость зеркала по умолчанию. */
export function mirrorPlaneCoord(items, axis) {
  const bb = selectionBBox(items);
  if (!bb) return null;
  const ax = axisIndex(axis);
  return (bb.min[ax] + bb.max[ax]) / 2;
}
