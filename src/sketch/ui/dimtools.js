// dimtools.js — dim-ветки downInner 2D-редактора (все input-типы размера).
// Вынесено из src/sketch/ui.js (Ф1 декомпозиция, восьмой инкремент):
// input flow для размеров `linear`, `aligned`, `radius`, `diameter`, `angle`
// (пicks → положение размерной линии → createDim).
//
// createDimToolsHandler(deps) принимает явный deps-интерфейс хоста
// (src/sketch/ui.js) и возвращает функцию handleDimTool(ev, raw, p) → boolean:
// true, если ветка dim отработала (downInner должен вернуться),
// false, если активен chain mode
// (downInner падает в inline dim-блок, который обрабатывает только chain mode).
//
// Поведение не меняется: state.dimState picks, выбор type,
// cmd.param callbacks, создание/rebind размеров, solveNow/hist/draw/refreshPanel/toast/fail
// и правило стороны сохранены.
// `return` из downInner заменён на `return true` (ветка отработала).
//
// state — const хоста, передаётся по ссылке (mutable-поля dimState/dimType/
// dimChainMode читаются в месте использования).
// Host-функции (nearestPointId, pickEntity, createDim, fail, draw) — function
// declarations хоста (hoisted) или const, объявленные до вызова фабрики;
// передаются по ссылке без TDZ-проблем. nearestPointId/pickEntity/createDim
// замыкаются на sk хоста, поэтому всегда видят актуальное значение.
// cmd — const хоста (командная строка), передаётся по ссылке.

/**
 * Создать обработчик dim-веток downInner (linear/aligned/radius/diameter/angle).
 *
 * @param {object} deps явный интерфейс сессии (src/sketch/ui.js):
 * @param {object} deps.state общее состояние 2D-редактора (const, mutable-поля)
 * @param {object} deps.cmd командная строка (const хоста)
 * @param {Function} deps.nearestPointId ближайшая вершина скетча к курсору
 * @param {Function} deps.pickEntity элемент скетча под курсором
 * @param {Function} deps.createDim создание размера по picks
 * @param {Function} deps.fail сообщение об ошибке
 * @param {Function} deps.draw перерисовка
 * @returns {(ev: object, raw: object, p: object) => boolean} handleDimTool(ev, raw, p)
 */
export function createDimToolsHandler(deps) {
  const {
    state,
    cmd,
    nearestPointId,
    pickEntity,
    createDim,
    fail,
    draw,
  } = deps;

  return function handleDimTool(ev, raw, p) {
    if (state.tool !== 'dim') return false;
    // chain mode не трогаем — падаем в inline dim-блок downInner
    if (state.dimChainMode && state.dimChainMode !== 'single') return false;

    const type = state.dimType || 'linear';
    const D = state.dimState || (state.dimState = { picks: [] });

    if (type === 'radius' || type === 'diameter') {
      if (D.picks.length === 0) {
        // первая точка — окружность или дуга
        const e = pickEntity(raw);
        if (!e || (e.type !== 'circle' && e.type !== 'arc')) { fail('Укажите окружность или дугу'); draw(); return true; }
        D.picks.push(e.id);
        cmd.set(1, 'Укажите положение размера (размерная линия)');
        draw(); return true;
      }
      // последний шаг — положение размерной линии
      createDim(type, D, p);
      return true;
    }
    if (type === 'angle') {
      if (D.picks.length === 0) {
        // первый отрезок угла
        const e = pickEntity(raw);
        if (!e || e.type !== 'line') { fail('Укажите отрезок'); draw(); return true; }
        D.picks.push(e.id);
        cmd.set(1, 'Укажите второй отрезок');
        draw(); return true;
      }
      if (D.picks.length === 1) {
        // второй отрезок угла
        const e = pickEntity(raw);
        if (!e || e.type !== 'line') { fail('Укажите второй отрезок'); draw(); return true; }
        D.picks.push(e.id);
        cmd.set(2, 'Укажите положение размера (размерная линия)');
        draw(); return true;
      }
      // последний шаг — положение размерной линии
      createDim(type, D, p);
      return true;
    }
    // linear/aligned
    if (D.picks.length === 0) {
      // первая точка (вершина детали)
      const vid = nearestPointId(raw, 6);
      if (vid == null) { fail('Укажите точку (вершину) детали — привяжитесь к ней'); draw(); return true; }
      D.picks.push(vid);
      cmd.set(1, 'Укажите вторую точку');
      draw(); return true;
    }
    if (D.picks.length === 1) {
      // вторая точка (вершина детали)
      const vid = nearestPointId(raw, 6);
      if (vid == null) { fail('Укажите вторую точку (вершину) детали'); draw(); return true; }
      D.picks.push(vid);
      cmd.set(2, 'Укажите положение размера (размерная линия)');
      draw(); return true;
    }
    // последний шаг — положение размерной линии
    createDim(type, D, p);
    return true;
  };
}
