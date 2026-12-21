// dimtools.js — dim-ветки downInner 2D-редактора (линейные/выравненные размеры).
// Вынесено из src/sketch/ui.js (Ф1 декомпозиция, седьмой инкремент):
// input flow для размеров `linear` и `aligned` (первая точка → вторая точка →
// положение размерной линии).
//
// createDimToolsHandler(deps) принимает явный deps-интерфейс хоста
// (src/sketch/ui.js) и возвращает функцию handleDimTool(ev, raw, p) → boolean:
// true, если ветка dim (linear/aligned) отработала (downInner должен вернуться),
// false, если тип размера другой (radius/diameter/angle) или активен chain mode
// (downInner падает в inline dim-блок).
//
// Поведение не меняется: state.dimState picks, cmd.param callbacks,
// создание/rebind размеров, solveNow/hist/draw/refreshPanel/toast/fail
// и правило стороны сохранены.
// `return` из downInner заменён на `return true` (ветка отработала).
//
// state — const хоста, передаётся по ссылке (mutable-поля dimState/dimType/
// dimChainMode читаются в месте использования).
// Host-функции (nearestPointId, createDim, fail, draw) — function declarations
// хоста (hoisted) или const, объявленные до вызова фабрики; передаются по
// ссылке без TDZ-проблем. nearestPointId/createDim замыкаются на sk хоста,
// поэтому всегда видят актуальное значение.
// cmd — const хоста (командная строка), передаётся по ссылке.

/**
 * Создать обработчик dim-веток downInner (linear/aligned).
 *
 * @param {object} deps явный интерфейс сессии (src/sketch/ui.js):
 * @param {object} deps.state общее состояние 2D-редактора (const, mutable-поля)
 * @param {object} deps.cmd командная строка (const хоста)
 * @param {Function} deps.nearestPointId ближайшая вершина скетча к курсору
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
    createDim,
    fail,
    draw,
  } = deps;

  return function handleDimTool(ev, raw, p) {
    if (state.tool !== 'dim') return false;
    const type = state.dimType || 'linear';
    // только linear/aligned — остальные типы (radius/diameter/angle)
    // остаются в inline dim-блоке downInner
    if (type !== 'linear' && type !== 'aligned') return false;
    // chain mode не трогаем — падаем в inline dim-блок
    if (state.dimChainMode && state.dimChainMode !== 'single') return false;

    const D = state.dimState || (state.dimState = { picks: [] });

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
