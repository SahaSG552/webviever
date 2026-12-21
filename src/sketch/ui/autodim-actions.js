// autodim-actions.js — действия «авторазмеры» (place/clear) с hist.sync().
// Вынесено из src/sketch/ui.js (P0-4, gap #8 аудита 2d-tool-audit.md):
// placeAutoDims/clearAutoDims изменяют sk.dims, но не фиксировали снимок
// истории — undo/redo не охватывали эти действия. Теперь каждый вызов
// завершается hist.sync() ПОСЛЕ изменения sk.dims и ДО draw().
//
// createAutoDimActions(deps) принимает явный deps-интерфейс хоста и
// возвращает { placeAutoDims, clearAutoDims, autoDimCount }.
// Поведение не меняется, кроме добавления hist.sync().

/**
 * @param {object} deps
 * @param {() => object} deps.sk живой скетч (let в ui.js)
 * @param {object} deps.hist undo-стек (const)
 * @param {Function} deps.autoDims построитель авторазмеров (из autodim.js)
 * @param {object} deps.autoDimOpts настройки авторазмеров (const)
 * @param {() => string} deps.face активная грань ('top' | 'bottom') (let)
 * @param {() => void} deps.draw перерисовка холста
 * @param {() => void} deps.refreshPanel обновление панели
 * @param {(msg: string, kind?: string) => void} deps.toast уведомления
 * @returns {{ placeAutoDims: () => number, clearAutoDims: () => number, autoDimCount: () => number }}
 */
export function createAutoDimActions(deps) {
  const { sk, hist, autoDims, autoDimOpts, face, draw, refreshPanel, toast } = deps;

  /**
   * Проставить размеры по БАЗИС. Прежние авторазмеры заменяются.
   * Цепочки к отверстиям — ближе к детали, габаритные — внешним уровень.
   * Фиксирует снимок истории (hist.sync) после замены sk.dims.
   */
  function placeAutoDims() {
    const s = sk();
    const res = autoDims(s, { ...autoDimOpts, face: face() });
    if (!res.dims.length) { toast('Нет отверстий — цепочки строить нечего'); return 0; }
    s.dims = (s.dims || []).filter(d => !d || !d.auto);
    let maxId = 0;
    for (const d of s.dims) if (d && d.id > maxId) maxId = d.id;
    for (const d of res.dims) { d.id = ++maxId; s.dims.push(d); }
    hist.sync();
    draw();
    refreshPanel();
    return res.dims.length;
  }

  /**
   * Убрать авторазмеры (обычные размеры остаются).
   * Фиксирует снимок истории (hist.sync) после фильтрации sk.dims.
   */
  function clearAutoDims() {
    const s = sk();
    const before = (s.dims || []).length;
    s.dims = (s.dims || []).filter(d => !d || !d.auto);
    const n = before - s.dims.length;
    hist.sync();
    draw();
    refreshPanel();
    return n;
  }

  function autoDimCount() {
    return (sk().dims || []).filter(d => d && d.auto).length;
  }

  return { placeAutoDims, clearAutoDims, autoDimCount };
}
