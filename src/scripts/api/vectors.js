// api/vectors.js — векторы Базиса: `NewVector` и оси `AxisX/AxisY/AxisZ`.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`):
//   * `NewVector` — 11 скриптов: «Двери купе2.js»:198 (`BotNap.Position =
//     NewVector(Right - 1, Bottom, NapZ)`), «Панели по списку.js»:14
//     (`Pan.Position = NewVector(Action.Pos3.x, …)`), «Стол произвольный.js».
//   * `AxisX/AxisY/AxisZ` — 10 скриптов: «Двери купе2.js»:196 (`BotNap.Rotate(AxisY, -90)`),
//     :305 (`ProfCL.Rotate(AxisX, -90)`), «Угловые полки со скосом.js»:3 (`GetEdge(…, AxisY)`).
//
// В Базисе `TVector3d` — запись с полями `x/y/z` (bazis-api.d.ts:11167-11173 —
// `declare const AxisX: TVector3d`). Движок отдаёт обычный объект с теми же
// полями: скрипты читают `v.x` и кладут такой объект в `Position`.

/**
 * @returns {{NewVector:(x?:number,y?:number,z?:number)=>{x:number,y:number,z:number},
 *            AxisX:object, AxisY:object, AxisZ:object}}
 */
export function createVectorApi() {
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);
  const vec = (x, y, z) => ({ x: num(x), y: num(y), z: num(z) });

  return {
    /** `NewVector(x, y, z)` — вектор по координатам. */
    NewVector(x, y, z) {
      return vec(x, y, z);
    },
    /**
     * `NewPoint(x, y)` — точка `T2DPoint` (d.ts:10970-10977: поля `x`/`y`).
     * Замер: «Многоугольники.js»:6 (`p1 = NewPoint(-radius, 0)`),
     * «в раскрой.js»:130.
     */
    NewPoint(x, y) {
      return { x: num(x), y: num(y) };
    },
    /** Класс `Vector` (легаси Базиса) — см. модуль ниже. */
    Vector,
    // Оси — константы (в Базисе тоже константы, а не функции).
    AxisX: vec(1, 0, 0),
    AxisY: vec(0, 1, 0),
    AxisZ: vec(0, 0, 1),
    // Обратные оси (d.ts:11157-11165: `Axis_X` — вектор −X и т.д.).
    // Замер: «Aventos HF.js»:562 зовёт `AddSymmetry(…, Axis_X)`.
    Axis_X: vec(-1, 0, 0),
    Axis_Y: vec(0, -1, 0),
    Axis_Z: vec(0, 0, -1),
  };
}

/**
 * Класс `Vector` — вектор с методами (legacy-API Базиса; в d.ts его нет).
 *
 * Замер по боевым скриптам:
 *   * «leica disto.js»:7-22 — `new Vector(x, y, z)`, `v.subtract(u)`,
 *     `v.cross(u)`; результат кладут в `panel.Position` ⇒ нужны поля x/y/z;
 *   * «Панель по 3 точкам в цикле.js»:5-10 — то же + `panel.Orient(normal, v1)`.
 *
 * Методы: `add`, `subtract`, `cross`, `dot`, `length`, `normalize`, `scale`.
 */
export class Vector {
  constructor(x = 0, y = 0, z = 0) {
    this.x = Number(x) || 0;
    this.y = Number(y) || 0;
    this.z = Number(z) || 0;
  }

  /** Сумма векторов. */
  add(v) {
    const o = v || {};
    return new Vector(this.x + (Number(o.x) || 0), this.y + (Number(o.y) || 0), this.z + (Number(o.z) || 0));
  }

  /** Разность векторов (уменьшаемый). */
  subtract(v) {
    const o = v || {};
    return new Vector(this.x - (Number(o.x) || 0), this.y - (Number(o.y) || 0), this.z - (Number(o.z) || 0));
  }

  /** Векторное произведение. */
  cross(v) {
    const o = v || {};
    const ox = Number(o.x) || 0, oy = Number(o.y) || 0, oz = Number(o.z) || 0;
    return new Vector(
      this.y * oz - this.z * oy,
      this.z * ox - this.x * oz,
      this.x * oy - this.y * ox,
    );
  }

  /** Скалярное произведение. */
  dot(v) {
    const o = v || {};
    return this.x * (Number(o.x) || 0) + this.y * (Number(o.y) || 0) + this.z * (Number(o.z) || 0);
  }

  /** Длина вектора. */
  length() {
    return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
  }

  /** Единичный вектор (нулевой остаётся нулевым). */
  normalize() {
    const l = this.length();
    if (!(l > 1e-12)) return new Vector(this.x, this.y, this.z);
    return new Vector(this.x / l, this.y / l, this.z / l);
  }

  /** Умножение на число. */
  scale(k) {
    const s = Number(k) || 0;
    return new Vector(this.x * s, this.y * s, this.z * s);
  }
}
