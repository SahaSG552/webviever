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
    // Оси — константы (в Базисе тоже константы, а не функции).
    AxisX: vec(1, 0, 0),
    AxisY: vec(0, 1, 0),
    AxisZ: vec(0, 0, 1),
  };
}
