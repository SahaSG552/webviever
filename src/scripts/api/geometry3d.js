// api/geometry3d.js — namespace `geometry3d`: математика над векторами.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл): 24 вызова
// `geometry3d.*` в 3 скриптах:
//   * «Математические операции над векторами.js» — все 13 функций;
//   * «Определение ориентации панели относительно другой СК.js»;
//   * «Работа с векторами относительно СК объектов1.js».
//
// Контракт — bazis-api.d.ts:11412-11439. Вектор — запись с полями x/y/z
// (та же форма, что у `NewVector`, см. ./vectors.js), точность сравнения —
// 0.001. Модуль чистый: ни состояния, ни зависимостей от модели.

const EPS = 0.001;

/** Число из значения (строки/NaN ⇒ 0). */
function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Вектор из чего угодно ({x,y,z} или числа). */
function vec(v) {
  if (v && typeof v === 'object') return { x: num(v.x), y: num(v.y), z: num(v.z) };
  return { x: 0, y: 0, z: 0 };
}

/**
 * @returns {object} namespace `geometry3d`
 */
export function createGeometry3dApi() {
  return {
    /** Проверить равенство чисел (допуск 0.001). */
    ValueEqual(a, b) {
      return Math.abs(num(a) - num(b)) < EPS;
    },

    /** Сложить два вектора. */
    VectorAdd(v1, v2) {
      const a = vec(v1), b = vec(v2);
      return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
    },

    /** Векторное произведение векторов. */
    VectorCross(v1, v2) {
      const a = vec(v1), b = vec(v2);
      return {
        x: a.y * b.z - a.z * b.y,
        y: a.z * b.x - a.x * b.z,
        z: a.x * b.y - a.y * b.x,
      };
    },

    /** Скалярное произведение векторов. */
    VectorDot(v1, v2) {
      const a = vec(v1), b = vec(v2);
      return a.x * b.x + a.y * b.y + a.z * b.z;
    },

    /** Равенство векторов (допуск 0.001 по каждой координате). */
    VectorEqual(v1, v2) {
      const a = vec(v1), b = vec(v2);
      return Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS && Math.abs(a.z - b.z) < EPS;
    },

    /** Инвертировать вектор (сменить направление на противоположное). */
    VectorInvert(v) {
      const a = vec(v);
      return { x: -a.x, y: -a.y, z: -a.z };
    },

    /** Пустой (нулевой) ли вектор. */
    VectorIsEmpty(v) {
      const a = vec(v);
      return Math.abs(a.x) < EPS && Math.abs(a.y) < EPS && Math.abs(a.z) < EPS;
    },

    /** Длина вектора. */
    VectorLength(v) {
      const a = vec(v);
      return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
    },

    /** Создать вектор. */
    VectorMake(x, y, z) {
      return { x: num(x), y: num(y), z: num(z) };
    },

    /** Умножить вектор на число. */
    VectorMul(v, a) {
      const s = num(a);
      const p = vec(v);
      return { x: p.x * s, y: p.y * s, z: p.z * s };
    },

    /**
     * Нормализовать вектор. Нулевой вектор остаётся копией исходного
     * (как в Базисе — чтобы не получить NaN).
     */
    VectorNormalize(v) {
      const a = vec(v);
      const len = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
      if (!(len > EPS)) return { ...a };
      return { x: a.x / len, y: a.y / len, z: a.z / len };
    },

    /** Коллинеарность векторов (знак направления не важен). */
    VectorsAreColinear(v1, v2) {
      const a = vec(v1), b = vec(v2);
      const la = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
      const lb = Math.sqrt(b.x * b.x + b.y * b.y + b.z * b.z);
      if (!(la > EPS) || !(lb > EPS)) return false;
      const cross = {
        x: a.y * b.z - a.z * b.y,
        y: a.z * b.x - a.x * b.z,
        z: a.x * b.y - a.y * b.x,
      };
      const cl = Math.sqrt(cross.x * cross.x + cross.y * cross.y + cross.z * cross.z);
      return cl / (la * lb) < EPS;
    },

    /** Вычесть второй вектор из первого. */
    VectorSub(v1, v2) {
      const a = vec(v1), b = vec(v2);
      return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
    },
  };
}
