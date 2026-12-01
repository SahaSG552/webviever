/**
 * render-scheduler.js — планировщик кадра (§render3d-plan R4).
 *
 * Рендер по dirty-флагу: пока сцена и камера не меняются, кадр не рисуется
 * (постоянный setAnimationLoop 60 fps в простое — пустой расход батареи/GPU).
 *
 * Использование:
 *   markRenderDirty()  — «нужен новый кадр» (смена камеры/сцены/hover/режима);
 *   consumeRenderDirty() — цикл анимации спрашивает перед renderer.render().
 *
 * Модуль без DOM/three — работает в node-тестах.
 */

let dirty = true;

/** Пометить: сцена/камера изменились — нужен кадр. */
export function markRenderDirty() { dirty = true; }

/** Цикл анимации: снять и вернуть флаг. */
export function consumeRenderDirty() {
  const d = dirty;
  dirty = false;
  return d;
}

/** Сброс в «нужен кадр» (после пересборок сцены). */
export function forceRenderDirty() { dirty = true; }
