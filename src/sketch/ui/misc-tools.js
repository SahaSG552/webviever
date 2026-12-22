// misc-tools.js — «прочие» ветки downInner 2D-редактора.
// Вынесено из src/sketch/ui.js (Ф1 декомпозиция, шестой инкремент):
// rubber (резиновая нить), convert (эллипс/сплайн → линии/дуги).
//
// createMiscToolsHandler(deps) принимает явный deps-интерфейс хоста
// (src/sketch/ui.js) и возвращает функцию handleMiscTool(ev, raw, p) → boolean:
// true, если ветка инструмента отработала (downInner должен вернуться),
// false, если ни одна ветка не подошла (downInner падает в конец).
//
// rubber: фазы окна → база → смещение, подсказки cmd, числовые Dx/Dy,
// ghost деформации на клоне и hist.sync при коммите. convert-параметры
// (fitArcs tolerances) и правило стороны сохранены.
// `return` из downInner заменён на `return true` (ветка отработала).
//
// sk — let хоста, читается через deps.getSk() в месте использования —
// избегаем staleness и TDZ-проблем.
// state — const хоста, передаётся по ссылке.
// Host-функции (pickEntity, ellipsePts, catmull, clearNonDriving, solveNow,
// draw, refreshPanel, toast) — function declarations хоста (hoisted)
// или const, объявленные до вызова фабрики; передаются по ссылке.
// Модульные зависимости (M, fitArcs, rubberLinear) импортируются напрямую.

import * as M from '../model.js';
import { fitArcs } from '../../geom/curves.js';
import { rubberLinear, rubberLinearPreview } from '../rubber.js';

/**
 * Создать обработчик «прочие» веток downInner (rubber/convert).
 *
 * @param {object} deps явный интерфейс сессии (src/sketch/ui.js):
 * @param {object} deps.state общее состояние 2D-редактора (const, mutable-поля)
 * @param {object} deps.cmd панель подсказок и параметров команды
 * @param {object} deps.hist undo-история (sync после коммита rubber)
 * @param {Function} deps.getSk getter текущего скетча (sk — let хоста)
 * @param {Function} deps.pickEntity сущность под курсором
 * @param {Function} deps.ellipsePts точки эллипса (локальная функция хоста)
 * @param {Function} deps.catmull сглаживание сплайна (локальная функция хоста)
 * @param {Function} deps.clearNonDriving снять ведущие ограничения
 * @param {Function} deps.solveNow пересчёт решателя
 * @param {Function} deps.draw перерисовка
 * @param {Function} deps.refreshPanel обновить панель
 * @param {Function} deps.toast всплывающее сообщение
 * @returns {(ev: object, raw: object, p: object) => boolean} handleMiscTool(ev, raw, p)
 */
export function createMiscToolsHandler(deps) {
  const {
    state,
    cmd,
    hist,
    getSk,
    pickEntity,
    ellipsePts,
    catmull,
    clearNonDriving,
    solveNow,
    draw,
    refreshPanel,
    toast,
  } = deps;

  const RUBBER_PROMPTS = [
    'Укажите первый угол окна',
    'Укажите второй угол окна',
    'Укажите базовую точку смещения',
    'Укажите конечную точку смещения (или введите Dx и Dy)',
  ];
  const rubberEntities = sk => sk.entities.filter(e => e.meta && e.meta.loop != null);
  const rubberNumber = v => {
    const n = parseFloat(String(v == null ? '' : v).replace(',', '.'));
    return isFinite(n) ? n : null;
  };

  /** Ghost деформации на клоне скетча + вектор базовой точки. */
  function updateRubberGhost(R, vec) {
    const sk = getSk();
    const ghost = rubberLinearPreview(sk, R.box, vec, rubberEntities(sk));
    state.previewPolys = ghost.polys.length ? ghost.polys : null;
    state.preview = R.base && vec
      ? [R.base, { x: R.base.x + vec.x, y: R.base.y + vec.y }]
      : null;
    draw();
  }

  /** Коммит резиновой нити с обязательной записью в undo-историю. */
  function commitRubber(R, vec) {
    const sk = getSk();
    const res = rubberLinear(sk, R.box, vec, rubberEntities(sk));
    state.rubber = { phase: 0 };
    state.preview = null;
    state.previewPolys = null;
    if (cmd) { cmd.setParams(null); cmd.set(0, RUBBER_PROMPTS[0]); }
    if (!res.ok || !res.changed) { toast('Резиновая нить: нечего смещать'); draw(); return; }
    clearNonDriving();
    solveNow();
    hist.sync();
    draw();
    refreshPanel();
    toast('Резиновая нить: смещено фрагментов — ' + res.changed);
  }

  /** Dx/Dy — числовая альтернатива конечной точки (Enter применяет вектор). */
  function setupRubberVectorParams(R) {
    if (!cmd) return;
    const field = (key, label) => ({
      key, label, unit: 'мм',
      value: R[key] != null ? String(R[key]) : '',
      onChange: v => {
        R[key] = rubberNumber(v);
        const vec = { x: R.dx || 0, y: R.dy || 0 };
        R.vec = vec;
        updateRubberGhost(R, vec);
      },
      onEnter: v => {
        const n = rubberNumber(v);
        if (n == null) { toast('Нужно число — Dx/Dy', 'err'); return; }
        R[key] = n;
        if (R.dx != null && R.dy != null) {
          commitRubber(R, { x: R.dx, y: R.dy });
        } else {
          const vec = { x: R.dx || 0, y: R.dy || 0 };
          R.vec = vec;
          updateRubberGhost(R, vec);
          toast('Задайте Dx и Dy', 'info');
        }
      },
    });
    cmd.setParams([field('dx', 'Dx'), field('dy', 'Dy')]);
  }

  return function handleMiscTool(ev, raw, p) {
    const sk = getSk();

    /* --- резиновая нить (БАЗИС §10.1.8): окно → базовая точка → смещение --- */
    if (state.tool === 'rubber') {
      const R = state.rubber || (state.rubber = { phase: 0 });
      if (R.phase === 0) {
        R.corner = p;
        R.phase = 1;
        state.previewPolys = null;
        if (cmd) { cmd.set(1, RUBBER_PROMPTS[1]); cmd.setParams(null); }
        draw(); return true;
      }
      if (R.phase === 1) {
        R.box = {
          x0: Math.min(R.corner.x, p.x), y0: Math.min(R.corner.y, p.y),
          x1: Math.max(R.corner.x, p.x), y1: Math.max(R.corner.y, p.y)
        };
        R.phase = 2;
        state.previewPolys = null;
        if (cmd) { cmd.set(2, RUBBER_PROMPTS[2]); cmd.setParams(null); }
        draw(); return true;
      }
      if (R.phase === 2) {
        R.base = p;
        R.phase = 3;
        R.vec = null;
        R.dx = null;
        R.dy = null;
        if (cmd) { cmd.set(3, RUBBER_PROMPTS[3]); setupRubberVectorParams(R); }
        draw(); return true;
      }
      commitRubber(R, { x: p.x - R.base.x, y: p.y - R.base.y });
      return true;
    }

    /* --- convert: эллипс/сплайна → линии и дуги (fitArcs) ---
       GHOST-PREVIEW: не требуется. CONVERT — одношаговая операция:
       клик сразу преобразует выбранные эллипсы/сплайны в линии и дуги.
       Промежуточного состояния нет; результат зависит от fitArcs-толеранса
       и не может быть предсказан статическим ghost до клика.
       Зафиксировано в тесте tools/sketch.operation-ghost.test.mjs. */
    if (state.tool === 'convert') {
      if (!state.sel.size) { const e = pickEntity(raw); if (e) state.sel.add(e.id); }
      for (const id of [...state.sel]) {
        const e = M.entityOf(sk, id);
        if (!e || (e.type !== 'ellipse' && e.type !== 'spline')) continue;
        const poly = e.type === 'ellipse' ? ellipsePts(sk, e) : catmull(e.pts.map(q => M.pointOf(sk, q)), e.closed);
        const prims = fitArcs(poly, e.type === 'ellipse' ? true : !!e.closed, e.type === 'ellipse' ? 0.05 : 0.1);
        const made = [];
        for (const pr of prims) {
          if (pr.type === 'line') { const l = M.addLine(sk, M.addPoint(sk, pr.a.x, pr.a.y), M.addPoint(sk, pr.b.x, pr.b.y)); if (l) made.push(l); }
          else {
            const p1 = M.addPoint(sk, pr.c.x + pr.r * Math.cos(pr.a1), pr.c.y + pr.r * Math.sin(pr.a1));
            const p2 = M.addPoint(sk, pr.c.x + pr.r * Math.cos(pr.a2), pr.c.y + pr.r * Math.sin(pr.a2));
            const a = M.addArc(sk, M.addPoint(sk, pr.c.x, pr.c.y), p1, p2, pr.r, pr.dir);
            /* Вершина дуги (итерация 46): своя точка-вершина — её можно
               перетащить (инверсия четверти). */
            if (a) {
              const ae = M.entityOf(sk, a);
              if (ae) M.setArcApex(sk, ae, null);
              made.push(a);
            }
          }
        }
        M.removeEntity(sk, id);
      }
      state.sel.clear();
      state.selGranular = false;
      solveNow();
      draw();
      return true;
    }

    return false;
  };
}
