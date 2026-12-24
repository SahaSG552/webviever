/**
 * Сессия команды — порт контракта Rhino GetPoint/GetObject/GetOption
 * (research/rhino_2d_param_map.md; Ф5 плана docs/agents/2d-refactor-plan.md).
 *
 * Команда = ОЧЕРЕДЬ ШАГОВ (промптов). Шаг принимает точку (с ограничениями),
 * число (с единицами), выбор из списка или объект; опции команды доступны
 * на любом шаге (Rhino AddCommandOption: number/enum/flag/boolean/string).
 * Машина диспетчирует ввод (клик/число/опция/Enter/Esc) и хранит результаты
 * шагов — обработчики инструментов читают `session.results`, а не свой
 * кустарный state-объект.
 *
 * Ограничения точки — порт Rhino GetPoint-констрейнтов: OnLine (луч/отрезок),
 * OnCircle, Distance (фиксированное расстояние от точки), OrTho (H/V луч).
 *
 * Модуль чистый (без DOM) — покрывается юнит-тестами
 * (tools/sketch.session.test.mjs).
 */

/** Виды шагов (Rhino Get* методы). */
export const GET = {
  POINT: 'point',     // одна точка (клик или число-альтернатива)
  POINTS: 'points',   // серия точек до Enter (ломаная, сплайн)
  NUMBER: 'number',   // число с единицами (радиус, расстояние, счётчик)
  ENUM: 'enum',       // выбор из списка (опция)
  OBJECT: 'object'    // выбор объекта сцены (элемент/контур)
};

/* ------------------------------------------------------------------ *
 * Ограничения точки (Rhino GetPoint constraints)
 * ------------------------------------------------------------------ */

/** OnLine: луч из base по направлению dir — проекция p на луч. */
export function constrainRay(p, base, dir) {
  const L = Math.hypot(dir.x, dir.y);
  if (L < 1e-9) return { ...p };
  const d = ((p.x - base.x) * dir.x + (p.y - base.y) * dir.y) / (L * L);
  return { x: base.x + dir.x * d, y: base.y + dir.y * d };
}

/** OnLine по отрезку-носителю a→b: проекция p на прямую. */
export function constrainLine(p, a, b) {
  return constrainRay(p, a, { x: b.x - a.x, y: b.y - a.y });
}

/** OnCircle: p — на окружности (c, r), в сторону исходного p. */
export function constrainCircle(p, c, r) {
  const dx = p.x - c.x, dy = p.y - c.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-9) return { x: c.x + r, y: c.y };
  return { x: c.x + dx / d * r, y: c.y + dy / d * r };
}

/** Distance: p — на расстоянии d от from, в направлении p. */
export function constrainDistance(p, from, d) {
  return constrainCircle(p, from, d);
}

/** OrTho: H/V-луч из base — ось по большей проекции курсора. */
export function constrainOrtho(p, base) {
  const dx = Math.abs(p.x - base.x), dy = Math.abs(p.y - base.y);
  return dx >= dy ? { x: p.x, y: base.y } : { x: base.x, y: p.y };
}

/**
 * Применить цепочку ограничений последовательно (результат предыдущего —
 * вход следующего). Элемент-функция вызывается как fn(p, session).
 * @returns {{x:number,y:number}}
 */
export function applyConstraints(p, list, session) {
  // id — это ссылка на узел, полученный от osnap. Без неё commitLine и
  // другие commit* создают новую точку вместо общей вершины даже при пустом
  // списке ограничений. Сохраняем её только если координаты не изменились:
  // иначе constrained point ошибочно переиспользовал бы старый узел.
  let q = { ...p };
  for (const c of list || []) {
    const next = typeof c === 'function'
      ? c(q, session)
      : (c && typeof c.apply === 'function' ? c.apply(q, session) : null);
    if (next) q = { ...next };
  }
  if (p.id != null && q.x === p.x && q.y === p.y) q.id = p.id;
  else delete q.id;
  return q;
}

/* ------------------------------------------------------------------ *
 * Разбор значений с единицами (числовой ввод командной строки)
 * ------------------------------------------------------------------ */

const NUM_RE = /^\s*(-?\d+(?:[.,]\d+)?)\s*(мм|см|м|°|deg|град)?\s*$/i;

/** Длина в мм: '25', '25,5', '2.5см' → 25 / 25.5 / 25. Не число → null. */
export function parseLength(text) {
  const m = NUM_RE.exec(String(text == null ? '' : text));
  if (!m) return null;
  const v = parseFloat(m[1].replace(',', '.'));
  if (!isFinite(v)) return null;
  const u = (m[2] || '').toLowerCase();
  if (u === 'см') return v * 10;
  if (u === 'м') return v * 1000;
  return v;                       // мм (умолчание), °/deg — не длина
}

/** Угол в градусах: '45', '45°'. Не число → null. */
export function parseAngle(text) {
  const m = NUM_RE.exec(String(text == null ? '' : text));
  if (!m) return null;
  const v = parseFloat(m[1].replace(',', '.'));
  return isFinite(v) ? v : null;
}

/** Целое ≥ min (счётчики массива). Не число → null. */
export function parseCount(text, min = 1) {
  const m = /^\s*(\d+)\s*$/.exec(String(text == null ? '' : text));
  if (!m) return null;
  const v = parseInt(m[1], 10);
  return v >= min ? v : null;
}

/* ------------------------------------------------------------------ *
 * Машина сессии
 * ------------------------------------------------------------------ */

/**
 * Создать сессию команды.
 *
 * @param {object} def описание команды:
 *   steps: [{
 *     get: 'point'|'points'|'number'|'enum'|'object',
 *     key: string            — ключ результата,
 *     prompt: string|fn(s)   — подсказка шага,
 *     min?: number           — для points (точек до Enter) / number (минимум),
 *     constraints?: fn(s)=>list|list — ограничения точки,
 *     number?: { key, label, to:(s, v)=>point } — числовая альтернатива
 *               точечного шага (line: длина L → конец отрезка),
 *     fromPoint?: fn(s, p)=>number — число из точки (number-шаг кликом),
 *     values?: string[]      — для enum,
 *     filter?: fn(obj)=>bool — для object,
 *     reject?: string        — сообщение отклонения filter (hooks.onReject)
 *   }],
 *   options?: [{ name, type:'enum'|'flag'|'number'|'boolean'|'string',
 *                values?, value, onChange?(s, name, value) }],
 *   onDone?: fn(s), onOption?: fn(s, name)
 * @param {object} hooks { onStep(s), onDone(s), onCancel(s) }
 * @returns {object} session
 */
export function createSession(def, hooks = {}) {
  const s = {
    def,
    results: {},        // ключи шагов → значения
    opts: {},           // name → текущее значение опции
    draft: {},          // незакоммиченные значения NUMBER-полей для live preview
    idx: 0,             // индекс текущего шага
    done: false,
    cancelled: false,
    cursorPt: null,     // последняя позиция курсора (для onDynamic)
    preview: null,      // фантом (заполняет onDynamic)
    previewShape: null,
    previewPolys: null
  };
  for (const o of def.options || []) s.opts[o.name] = o.value;

  const step = () => (s.idx < (def.steps || []).length ? def.steps[s.idx] : null);

  /** Ограничения текущего шага (могут зависеть от результатов). */
  function constraintsOf(st) {
    if (!st) return [];
    const c = typeof st.constraints === 'function' ? st.constraints(s) : st.constraints;
    return c || [];
  }

  function fireStep() {
    const st = step();
    s.preview = null; s.previewShape = null; s.previewPolys = null;
    if (st && hooks.onStep) hooks.onStep(s);
  }

  function finish() {
    s.done = true;
    if (def.onDone) def.onDone(s);
    if (hooks.onDone) hooks.onDone(s);
  }

  /** Перейти к следующему шагу или завершить команду. */
  function advance() {
    const st = step();
    if (st) {
      delete s.draft[st.key];
      if (st.number && st.number.key) delete s.draft[st.number.key];
    }
    s.idx += 1;
    if (s.idx >= (def.steps || []).length) finish();
    else fireStep();
  }

  /**
   * Подать точку (уже после osnap). Ограничения шага применяются здесь.
   * @returns {boolean} шаг принят
   */
  s.point = function (p) {
    const st = step();
    if (!st || s.done) return false;
    /* number-шаг с fromPoint: клик поставляет число (окружность: радиус
       курсором — Rhino позволяет и ввод, и указание точки) */
    if (st.get === GET.NUMBER) {
      if (!st.fromPoint) return false;
      const v = st.fromPoint(s, p);
      return v != null ? s.number(v) : false;
    }
    if (st.get !== GET.POINT && st.get !== GET.POINTS) return false;
    const q = applyConstraints(p, constraintsOf(st), s);
    if (st.get === GET.POINTS) {
      const arr = s.results[st.key] || (s.results[st.key] = []);
      arr.push(q);
      if (hooks.onStep) hooks.onStep(s);      // обновить счётчик в промпте
    } else {
      s.results[st.key] = q;
      advance();
    }
    return true;
  };

  /**
   * Подать число (панель параметров или командная строка).
   * Точечный шаг с `number.to` — числовая альтернатива: число переводится
   * в точку (line: длина L → конец отрезка) и шаг завершается.
   * @returns {boolean} шаг принят
   */
  s.number = function (v) {
    const st = step();
    if (!st || s.done || !isFinite(v)) return false;
    if (st.get === GET.NUMBER) {
      if (st.min != null && v < st.min) return false;
      if (st.max != null && v > st.max) return false;
      s.results[st.key] = v;
      advance();
      return true;
    }
    if (st.get === GET.POINT && st.number) {
      const q = st.number.to(s, v);
      if (!q) return false;
      /* точка — результат ШАГА (results[st.key]), число — под своим ключом:
         обработчик читает results.b одинаково и для клика, и для ввода L */
      s.results[st.key] = q;
      if (st.number.key && st.number.key !== st.key) s.results[st.number.key] = q;
      advance();
      return true;
    }
    return false;
  };

  /**
   * Подать ТЕКСТ числового поля (панель параметров): шаг с `number.parse`
   * разбирает текст сам («300*200» → {w,h}, «D40» → радиус 20), иначе —
   * parseLength (мм/см/м). @returns {boolean} шаг принят
   */
  s.text = function (raw) {
    const st = step();
    if (!st || s.done) return false;
    const spec = st.get === GET.NUMBER ? st : (st.get === GET.POINT ? st.number : null);
    if (!spec) return false;
    const v = spec.parse ? spec.parse(raw) : parseLength(raw);
    if (v == null) return false;
    if (st.get === GET.NUMBER) return s.number(v);
    /* точечный шаг: to() может вернуть не точку-число, а составное значение
       (rect: {w,h} → угол) — общий путь s.number(v) не годится для объекта */
    const q = st.number.to(s, v);
    if (!q) return false;
    s.results[st.key] = q;
    if (st.number.key && st.number.key !== st.key) s.results[st.number.key] = q;
    advance();
    return true;
  };

  /**
   * Подать объект (элемент скетча) — шаг OBJECT (Rhino GetObject).
   * Шаг с filter отклоняет неподходящие объекты; `reject` — сообщение
   * отклонения (hooks.onReject, по умолчанию молча — как у chamfer/connect).
   * @returns {boolean} шаг принят
   */
  s.object = function (obj) {
    const st = step();
    if (!st || s.done || st.get !== GET.OBJECT) return false;
    if (st.filter && !st.filter(obj)) {
      if (st.reject && hooks.onReject) hooks.onReject(st.reject);
      return false;
    }
    s.results[st.key] = obj;
    advance();
    return true;
  };

  /** Выбор enum-значения (опция или отдельный шаг). */
  s.choose = function (value) {
    const st = step();
    if (st && st.get === GET.ENUM && !s.done) {
      s.results[st.key] = value;
      advance();
      return true;
    }
    return false;
  };

  /**
   * Опция команды (Rhino AddCommandOption): любое имя из def.options,
   * на любом шаге. enum/boolean/flag — значение выбирается; number — число.
   * @returns {boolean} опция найдена и установлена
   */
  s.option = function (name, value) {
    const o = (def.options || []).find(x => x.name === name);
    if (!o) return false;
    s.opts[name] = value;
    if (o.onChange) o.onChange(s, name, value);
    if (def.onOption) def.onOption(s, name);
    if (hooks.onStep && !s.done) hooks.onStep(s);   // промпт может зависеть от опции
    return true;
  };

  /** Enter: завершить многошаговый ввод (points) — если набран минимум. */
  s.enter = function () {
    const st = step();
    if (!st || s.done) return false;
    if (st.get === GET.POINTS) {
      const arr = s.results[st.key] || [];
      if (arr.length < (st.min == null ? 2 : st.min)) return false;
      advance();
      return true;
    }
    return false;
  };

  /** Шаг назад (Rhino «Undo» в сессии): результаты шага снимаются.
   *  Для GET.POINTS на первом шаге (idx=0) удаляет последнюю накопленную
   *  точку, не завершая сессию — Rhino Undo в Polyline. */
  s.back = function () {
    if (s.done) return false;
    const cur = step();
    if (s.idx === 0) {
      if (cur && cur.get === GET.POINTS) {
        const a = s.results[cur.key];
        if (a && a.length) { a.pop(); fireStep(); return true; }
      }
      return false;
    }
    s.idx -= 1;
    const st = step();
    if (st) {
      if (st.get === GET.POINTS) { const a = s.results[st.key]; if (a) a.pop(); }
      else delete s.results[st.key];
    }
    fireStep();
    return true;
  };

  /** Текущий шаг принял точку? (диспетчер ввода ui.js) */
  s.accepts = function (kind) {
    const st = step();
    if (!st || s.done) return false;
    if (kind === 'point') {
      return st.get === GET.POINT || st.get === GET.POINTS
        || (st.get === GET.NUMBER && !!st.fromPoint);
    }
    if (kind === 'number') return st.get === GET.NUMBER || (st.get === GET.POINT && !!st.number);
    return st.get === kind;
  };

  /** Подсказка текущего шага (строка или результат fn(s)). */
  s.prompt = function () {
    const st = step();
    if (!st) return '';
    return typeof st.prompt === 'function' ? st.prompt(s) : st.prompt;
  };

  /** Движение курсора — для динамического предпросмотра (OnDynamicDraw). */
  s.cursor = function (p) {
    s.cursorPt = p;
    if (def.onDynamic && !s.done) def.onDynamic(s, p);
    if (hooks.onCursor) hooks.onCursor(s, p);
    return s.preview != null || s.previewShape != null || s.previewPolys != null;
  };

  /** Отмена сессии. */
  s.cancel = function () {
    s.cancelled = true;
    s.done = true;
    if (hooks.onCancel) hooks.onCancel(s);
  };

  fireStep();
  return s;
}

/**
 * Мост preview сессии → state (P0-1 аудита 2D-инструментов).
 * onDynamic заполняет s.preview/s.previewShape/s.previewPolys, а draw() в
 * ui.js читает ТОЛЬКО state.preview* — без этого моста ghost preview
 * сессионных инструментов не доходит до экрана. Вызывается в точках
 * диспетчеризации входа сессии ПЕРЕД draw(): pointer.js move()/key(),
 * ui.js down()/cancelStep(). При неактивной (done) или отсутствующей
 * сессии state НЕ трогаем — легаси-инструменты владеют state.preview*.
 * Модуль остаётся чистым (без DOM).
 */
export function syncSessionPreview(state) {
  const s = state.session;
  if (!s || s.done) return;
  state.preview = s.preview;
  state.previewShape = s.previewShape;
  state.previewPolys = s.previewPolys;
}
