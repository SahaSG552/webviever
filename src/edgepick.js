// src/edgepick.js — выбор ребра кликом по 3D: «какое ребро под курсором».
//
// Модуль БЕЗ three.js: камера приходит снаружи функцией
// `project(world) → {x,y} | null`, поэтому логику можно проверять в node
// (tools/edgepick.test.mjs) — в three.js нужен WebGL-контекст.
//
// Кандидат — ровно тот объект, который движок отдаёт провайдеру выбора
// (`src/scripts/runtime.js` → `edgeCandidates`): `{uid, kind, poly, dir, length}`.
// `poly` — мировые точки (ГСК) ребра; `uid` — панель-владелец.
//
// Расстояние — ЭКРАННОЕ (px), как в `src/draft3d/tool.js` (`EDGE_PICK_PX`):
// «вцепиться за ребро» мышью, а не миллиметрами.

/** Допуск захвата ребра курсором, px (как в инструментах построения). */
export const EDGE_PICK_PX = 7;

/** Расстояние от точки до отрезка на экране, px. */
export function screenSegDistance(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  if (!(l2 > 1e-9)) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
}

/** Параметр точки на отрезке (0..1) — по экранным координатам. */
function segParam(p, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  if (!(l2 > 1e-9)) return 0;
  const t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2;
  return Math.max(0, Math.min(1, t));
}

/**
 * Экранная ломаная кандидата.
 * @returns {null|Array<{x:number,y:number}>} null — если хоть одна точка не
 *   спроецировалась (ребро за камерой ⇒ выбирать его нельзя).
 */
export function candidateScreenPoly(candidate, project) {
  const poly = (candidate && candidate.poly) || [];
  if (poly.length < 2 || typeof project !== 'function') return null;
  const out = [];
  for (const p of poly) {
    const s = project(p);
    if (!s || !Number.isFinite(Number(s.x)) || !Number.isFinite(Number(s.y))) return null;
    out.push({ x: Number(s.x), y: Number(s.y) });
  }
  return out;
}

/** Мировая точка ребра по параметру сегмента (ГСК). */
function worldPointAt(poly, i, t) {
  const a = poly[i] || { x: 0, y: 0, z: 0 };
  const b = poly[i + 1] || a;
  return {
    x: (Number(a.x) || 0) + ((Number(b.x) || 0) - (Number(a.x) || 0)) * t,
    y: (Number(a.y) || 0) + ((Number(b.y) || 0) - (Number(a.y) || 0)) * t,
    z: (Number(a.z) || 0) + ((Number(b.z) || 0) - (Number(a.z) || 0)) * t,
  };
}

/**
 * Ближайшее к курсору ребро-кандидат.
 * @param {Array} candidates кандидаты выбора (от движка)
 * @param {{x:number,y:number}} cursor координаты курсора (client)
 * @param {(p:{x,y,z}) => ({x,y}|null)} project мировая точка → экран
 * @param {number} threshold допуск, px
 * @returns {null|{candidate:object, point:{x,y,z}, dist:number}}
 */
export function nearestEdgeCandidate(candidates, cursor, project, threshold = EDGE_PICK_PX) {
  if (!candidates || !candidates.length || !cursor || typeof project !== 'function') return null;
  const cur = { x: Number(cursor.x) || 0, y: Number(cursor.y) || 0 };
  let best = null;
  let bestD = Infinity;
  for (const c of candidates) {
    const scr = candidateScreenPoly(c, project);
    if (!scr) continue;
    const poly = c.poly || [];
    for (let i = 0; i < scr.length - 1; i++) {
      const d = screenSegDistance(cur, scr[i], scr[i + 1]);
      if (d < bestD) {
        bestD = d;
        best = { candidate: c, point: worldPointAt(poly, i, segParam(cur, scr[i], scr[i + 1])), dist: d };
      }
    }
  }
  if (!best || bestD > threshold) return null;
  return best;
}

/**
 * Подпись оси: 'X' | 'Y' | 'Z' | '' (ось без направления — пусто).
 * Ось — вектор; берём доминирующую координату (знак не важен: −Y — та же ось).
 */
export function axisLabel(axis) {
  if (!axis) return '';
  const x = Math.abs(Number(axis.x) || 0);
  const y = Math.abs(Number(axis.y) || 0);
  const z = Math.abs(Number(axis.z) || 0);
  const m = Math.max(x, y, z);
  if (!(m > 1e-9)) return '';
  if (m === x) return 'X';
  if (m === y) return 'Y';
  return 'Z';
}

/**
 * Текст подсказки для вьювера: «Укажите левую границу (параллельно Y)».
 * Без подсказки — «Выберите ребро».
 */
export function pickPrompt(hint, axis) {
  const h = String(hint || '').trim();
  const lab = axisLabel(axis);
  const tail = lab ? ` (параллельно ${lab})` : '';
  return (h || 'Выберите ребро') + tail;
}

/**
 * Контроллер режима выбора ребра во вьювере.
 *
 * Движок (синхронный) не умеет ждать клика: `GetEdge` ставит скрипт на паузу,
 * а провайдер выбора возвращает `null`. Вьювер берёт на себя ожидание:
 *   * `begin(request)` — провайдер движка включил режим ожидания клика;
 *   * `hover(cursor)` — что под курсором (для подсветки);
 *   * `click(cursor)` — ребро выбрано ⇒ `runtime.resumePick(ребро)`;
 *   * `cancel()` — пользователь отменил выбор ⇒ `runtime.cancelPick()`.
 *
 * Порядок в `click` важен: состояние сбрасывается ДО `resumePick`, потому что
 * движок перезапускает скрипт, и тот может тут же спросить следующее ребро —
 * новый `begin` должен остаться в силе.
 *
 * @param {object} opts { runtime, project, onChange? }
 */
export function createEdgePickController(opts = {}) {
  const runtime = opts.runtime;
  const project = opts.project;
  const onChange = typeof opts.onChange === 'function' ? opts.onChange : () => {};
  let state = null;

  function set(next) {
    state = next;
    onChange(state);
    return state;
  }

  return {
    /** Текущее состояние выбора (null — выбора нет). */
    state() { return state; },
    /** Ждём ли сейчас клика по ребру. */
    active() { return !!state; },

    /** Провайдер движка: скрипт ждёт ребро — включаем режим выбора. */
    begin(request = {}) {
      const hint = String(request.hint || '');
      const axis = request.axis || null;
      return set({
        hint,
        axis,
        prompt: pickPrompt(hint, axis),
        candidates: request.candidates || [],
        hover: null,
      });
    },

    /** Курсор: ближайшее ребро под ним (или null). */
    hover(cursor) {
      if (!state) return null;
      const hit = nearestEdgeCandidate(state.candidates, cursor, project);
      state.hover = hit;
      onChange(state);
      return hit;
    },

    /** Клик: выбрать ребро под курсором и продолжить скрипт. */
    click(cursor) {
      if (!state) return null;
      const hit = nearestEdgeCandidate(state.candidates, cursor, project);
      if (!hit) return null;
      const candidate = hit.candidate;
      set(null);
      if (!runtime || typeof runtime.resumePick !== 'function') return null;
      return runtime.resumePick(candidate);
    },

    /** Сброс визуального режима без повторного вызова runtime (например, при
     * внешней отмене из панели скриптов). */
    clear() {
      if (!state) return null;
      return set(null);
    },

    /** Отмена выбора пользователем. */
    cancel() {
      if (!state) return null;
      set(null);
      if (!runtime || typeof runtime.cancelPick !== 'function') return null;
      return runtime.cancelPick();
    },
  };
}
