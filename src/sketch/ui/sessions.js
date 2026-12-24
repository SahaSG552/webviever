/**
 * Сессии команд построения — мост реестра команд (commands.js) и машины
 * сессии GetPoint (../session.js) в ui.js. Каждая команда описывается
 * очередью шагов (промптов) с ограничениями, числовыми альтернативами
 * и опциями — вместо кустарных if-каскадов в down/move
 * (docs/agents/2d-refactor-plan.md §Ф5, контракт Rhino:
 * RhinoMCP/research/rhino_2d_param_map.md).
 *
 * Пилотный набор Ф5а: line, polyline, spline, rect (все варианты),
 * circle (CR/2pt/3pt). P1-1 аудита 2D-инструментов: dim linear/aligned
 * (две вершины → положение размерной линии → createDim). P1-2: dim
 * radius/diameter/angle (object-шаги по окружности/дуге или отрезкам →
 * положение → createDim). Chain mode и остальные команды переходят
 * на сессии в Ф5б–Ф5г.
 */
import { createSession, GET, parseLength, syncSessionPreview } from '../session.js';
import { alignEntities, distributeEntities, setPointAxis } from '../modify.js';
import * as M from '../model.js';
import { entityRadius } from '../dims.js';
import { primsOf } from '../shapeops.js';
import { chamferPreviewPolys, connectPreviewPolys, offsetPreviewPolys } from './session-previews.js';

/**
 * Запустить сессию для инструмента (с вариантом) или null — инструмент
 * остаётся на легаси-пути.
 *
 * @param {string} tool id инструмента (state.tool)
 * @param {string|null} variant id варианта построения (state.variant)
 * @param {object} ctx замыкание ui.js: state, cmd, commit*, parse*, fail
 * @returns {object|null} сессия (уже запущена, первый промпт показан)
 */
/** Живой скетч (ui.js пересоздаёт sk при применении правок — берём из ctx). */
function skSessionSk(ctx) { return ctx.sk; }

/** Примитив одного entity для чистого geometry-preview. */
function sessionEntityPrim(ctx, e) {
  if (!e) return null;
  return primsOf(skSessionSk(ctx), [e])[0] || null;
}

/** Entity под курсором — для preview до второго клика object-шага. */
function sessionHoverEntity(ctx, s) {
  if (!s.cursorPt || typeof ctx.pickEntity !== 'function') return null;
  return ctx.pickEntity(s.cursorPt);
}

function clearSessionGhost(s) {
  s.preview = null;
  s.previewShape = null;
  s.previewPolys = null;
}

/**
 * Точка числовой альтернативы текущего шага (line: L → конец отрезка,
 * rect: Ш×В → противоположный угол) по незакоммиченному draft-значению.
 * null — альтернатива не заполнена или шаг её не имеет.
 */
function draftNumberPoint(s) {
  const st = s.def.steps[s.idx];
  if (!st || !st.number || s.done) return null;
  const v = s.draft[st.number.key];
  if (v == null) return null;
  const q = st.number.to(s, v);
  return q && isFinite(q.x) && isFinite(q.y) ? q : null;
}

/* ------------------------------------------------------------------ *
 * P2: params after commit для сессионных операций (chamfer, connect,
 * offsetMultiple). Коммит записывает снимок скетча ДО операции
 * (state.sessionCommitted); правка параметров на первом шаге
 * перезапущенной сессии пересобирает геометрию из снимка — как
 * reapplyFillet/reapplyOffset в ui.js (P2-2, tools/sketch.postcommit.test.mjs).
 * ------------------------------------------------------------------ */

/** Поля параметров комммитнутой операции для панели (пусто — параметров нет). */
function committedFields(ctx) {
  const C = ctx.state && ctx.state.sessionCommitted;
  if (!C) return [];
  const P = C.params || {};
  const numField = (key, label, value, hint, parse, min) => ({
    key, label, unit: 'мм', value: String(value),
    onEnter: v => {
      const n = parse ? parse(v) : parseLength(v);
      if (n == null || (min != null && n < min)) { ctx.fail(hint); return; }
      reapplySessionCommit(ctx, { [key]: n });
    }
  });
  if (C.tool === 'chamfer') {
    return [numField('d', 'D', P.d, 'Нужно число — отступ фаски', null, 0.05)];
  }
  if (C.tool === 'offsetMultiple') {
    return [
      numField('n', 'N', P.n, 'Нужно целое число слоёв (N)',
        raw => { const v = parseInt(raw, 10); return v >= 1 ? v : null; }, 1),
      numField('d', 'Dl', P.d, 'Нужно число — шаг эквидистанты', null, 0.05),
      {
        key: 'corners', label: 'Углы', value: P.corners,
        options: [
          { v: 'round', t: 'Сглаженная' }, { v: 'sharp', t: 'Угловая' },
          { v: 'chamfer', t: 'Фаска' }
        ],
        onChange: v => reapplySessionCommit(ctx, { corners: v })
      }
    ];
  }
  return [];   // connect: редактируемых параметров нет — панель не меняем
}

/** Перерисовать панель параметров коммита (после reapply — новые значения). */
function showCommittedParams(ctx) {
  const fields = committedFields(ctx);
  if (fields.length) ctx.cmd.setParams(fields);
}

/**
 * P2: пересобрать комммитнутую сессионную операцию с новыми параметрами.
 * Восстанавливаем скетч из снимка ДО операции и применяем заново.
 * @param {object} patch изменения параметров ({d} для chamfer,
 *   {n?, d?, corners?} для offsetMultiple)
 */
function reapplySessionCommit(ctx, patch) {
  const C = ctx.state && ctx.state.sessionCommitted;
  if (!C) return;
  const next = { ...C.params, ...patch };
  /* Восстанавливаем скетч ДО операции */
  ctx.restoreSk(C.beforeJson);
  const sk = ctx.sk;
  let res = { ok: true };
  if (C.tool === 'chamfer') {
    ({ res } = ctx.withDimRebind(() =>
      ctx.applyChamferBetween(sk, C.ids[0], C.ids[1], next.d)));
    if (!res.ok) { ctx.fail('Фаска: ' + res.error); ctx.draw(); return; }
    ctx.afterEdit();
    ctx.state.sessionCommitted = { ...C, params: next };
    showCommittedParams(ctx);
    ctx.toast('Фаска пересобрано: D' + next.d.toFixed(2), 'ok');
    return;
  }
  if (C.tool === 'offsetMultiple') {
    const idx = ctx.loopsOf(sk).findIndex(l => l.entities.some(x => x.id === C.entityId));
    if (idx < 0) { ctx.fail('Эквидистанта: контур не найден'); ctx.draw(); return; }
    const n = Math.max(1, Math.round(next.n));
    const corners = next.corners || 'round';
    for (let i = 1; i <= n; i++) {
      ({ res } = ctx.withDimRebind(() =>
        ctx.applyOffset(sk, idx, next.d * i, true, { mode: 'free', corners })));
      if (!res.ok) break;
    }
    if (!res.ok) { ctx.fail('Эквидистанта: ' + res.error); ctx.draw(); return; }
    ctx.afterEdit();
    ctx.state.sessionCommitted = { ...C, params: { ...next, n } };
    showCommittedParams(ctx);
    ctx.toast('Эквидистанта пересобрано: слоёв ' + n + ', Dl ' + next.d.toFixed(2), 'ok');
  }
}

export function startSketchSession(tool, variant, ctx) {
  const { state, cmd, fail } = ctx;
  const def = buildDef(tool, variant, ctx);
  if (!def) return null;
  def.tool = tool;
  def.variant = variant || null;

  /** Пересчитать ghost после изменения курсора, числа или опции. */
  function refreshDynamic(s) {
    if (!def.onDynamic || s.done) return;
    /* Live ghost по числовому draft (L у line, Ш×В у rect): точка ввода
       заменяет курсор, иначе ghost обновился бы только на следующем
       mousemove. Для шагов без числовой альтернативы draftNumberPoint = null
       — поведение как раньше (только по позиции курсора). */
    const p = draftNumberPoint(s) || s.cursorPt;
    if (!p) return;
    def.onDynamic(s, p);
    if (ctx.state && ctx.state.session === s) {
      syncSessionPreview(ctx.state);
      if (typeof ctx.draw === 'function') ctx.draw();
    }
  }

  /** Панель шага: промпт + числовое поле + опции (генерически из контракта). */
  function stepUi(s) {
    const st = s.def.steps[s.idx];
    cmd.set(s.idx, s.prompt());
    const fields = [];
    /* P2: params after commit (chamfer/offsetMultiple) — на первом шаге
       перезапущенной сессии панель показывает параметры комммитнутой
       операции вместо полей шага; их правка пересобирает геометрию из
       снимка ДО операции (reapplySessionCommit). Как только сессия берёт
       новые элементы (шаг > 0), комммит снимается с панели. */
    const C = ctx.state && ctx.state.sessionCommitted;
    if (s.idx > 0 && C) ctx.state.sessionCommitted = null;
    const committed = (s.idx === 0 && C && C.tool === s.def.tool)
      ? committedFields(ctx) : [];
    if (committed.length) {
      fields.push(...committed);
      cmd.setParams(fields);
      refreshDynamic(s);
      return;
    }
    /* P2-3: rectRounded — params после коммита легаси drawing tool.
       На первом шаге перезапущенной сессии показываем комммитнутый R
       вместо полей шага; правка пересобирает геометрию из снимка.
       Как только сессия берёт новые точки (шаг > 0), комммит снимается. */
    const RC = ctx.state && ctx.state.rectRoundedCommitted;
    if (s.idx > 0 && RC) ctx.state.rectRoundedCommitted = null;
    if (s.idx === 0 && s.def.tool === 'rect' && (s.def.variant === 'rectRounded' || !s.def.variant)
      && RC) {
      cmd.set(0, 'Скруглённый прямоугольник построен. Измените R — геометрия пересчитается, или укажите первый угол');
      cmd.setParams([{
        key: 'R', label: 'R', unit: 'мм',
        value: RC.r.toFixed(2),
        onEnter: v => {
          const r = ctx.parseRadius(v);
          if (r == null || r <= 0) { ctx.fail('Нужен радиус скругления'); return; }
          if (ctx.reapplyRectRounded) ctx.reapplyRectRounded({ r });
        }
      }]);
      return;
    }
    /* числовая альтернатива точечного шага — st.number; сам NUMBER-шаг —
       своя спецификация (label/parse/min прямо на шаге) */
    const num = st && st.get === GET.NUMBER ? st : (st && st.number);
    if (num) {
      const derivedAlias = num.alias
        || (num.label ? num.label.toLowerCase()
          : (num.key ? num.key.charAt(0).toLowerCase() : null));
      fields.push({
        key: num.key, label: num.label || num.key.toUpperCase(),
        alias: derivedAlias,
        unit: num.unit || 'мм',
        value: num.default != null ? String(num.default) : '',
        onEnter: v => {
          if (!s.text(v)) fail(num.hint || 'Нужно число');
        },
        onChange: v => {
          // Ни NUMBER-шаг, ни числовая альтернатива точечного шага не
          // коммитятся при каждом символе: draft используется только для
          // живого ghost, а Enter по-прежнему вызывает s.text().
          const parsed = num.parse ? num.parse(v) : parseLength(v);
          if (parsed == null) return;
          s.draft[num.key] = parsed;
          refreshDynamic(s);
        }
      });
    }
    /* ENUM-шаг — выпадающий список (Rhino GetOption как отдельный шаг) */
    if (st && st.get === GET.ENUM) {
      const titles = st.titles || {};
      fields.push({
        key: st.key, label: st.label || st.key,
        alias: st.alias || (st.label ? st.label.toLowerCase() : null),
        options: (st.values || []).map(v => ({ v, t: titles[v] || String(v) })),
        value: s.results[st.key] != null ? s.results[st.key] : (st.values || [])[0],
        onChange: v => {
          if (!s.choose(v)) fail(st.hint || 'Выберите значение');
        }
      });
    }
    for (const o of s.def.options || []) {
      if (o.type === 'enum' || o.type === 'boolean' || o.type === 'flag') {
        const values = o.type === 'enum' ? o.values : ['вкл', 'выкл'];
        fields.push({
          key: o.name, label: o.name,
          alias: o.alias || o.name.charAt(0).toLowerCase(),
          options: values.map(v => ({ v, t: String(v) })),
          value: o.type === 'enum' ? s.opts[o.name] : (s.opts[o.name] ? 'вкл' : 'выкл'),
          onChange: v => {
            const val = o.type === 'enum' ? v : (v === 'вкл');
            s.option(o.name, val);
          }
        });
      } else if (o.type === 'number') {
        fields.push({
          key: o.name, label: o.name,
          alias: o.alias || o.name.charAt(0).toLowerCase(),
          unit: o.unit || 'мм',
          value: s.opts[o.name] != null ? String(s.opts[o.name]) : '',
          onEnter: v => {
            const n = parseFloat(String(v).replace(',', '.'));
            if (isFinite(n)) s.option(o.name, n);
          }
        });
      }
    }
    cmd.setParams(fields.length ? fields : null);
    refreshDynamic(s);
  }

  return createSession(def, {
    onStep: stepUi,
    onDone: s => {
      /* команда остаётся активной — перезапуск сессии для следующей фигуры
         (легаси: commit* вызывал cmd.set(0, 'Укажите …') и ждал новых кликов) */
      state.session = (state.tool === s.def.tool)
        ? startSketchSession(s.def.tool, state.variant, ctx)
        : null;
      /* P2: params after commit — перезапущенная сессия показывает на первом
         шаге параметры коммита; подсказка сообщает о пересчёте геометрии. */
      const C = state.sessionCommitted;
      if (state.session && C && C.tool === s.def.tool && committedFields(ctx).length) {
        cmd.set(0, state.session.prompt()
          + ' · параметры коммита в панели пересчитывают геометрию');
      }
    },
    onCancel: () => { state.session = null; },
    /* Числовой шаг с fromPoint (окружность R/D) обновляет поле во время
       движения курсора. Раньше сессионная ветка pointer.move возвращалась
       раньше легаси-обновления cmd.paramValue, и поле оставалось пустым. */
    onCursor: (s, p) => {
      const st = s.def.steps[s.idx];
      const num = st && (st.get === GET.NUMBER ? st : st.number);
      if (!num || typeof num.fromPoint !== 'function' || !p) return;
      const value = num.fromPoint(s, p);
      cmd.paramValue(Number.isFinite(value) ? value.toFixed(2) : '', num.key);
    },
    /* отклонение object-шага по filter (dim radius/angle) — сообщение, как в легаси */
    onReject: msg => fail(msg)
  });
}

/**
 * Ghost размерной линии для onDynamic dim-сессии: выносные линии из вершин
 * к курсору и размерная линия между их проекциями — та же геометрия offset,
 * что в makeLinearDim (src/sketch/dims.js). Возвращает полилини
 * [выносная p1, выносная p2, размерная линия] или null (вырожденный отрезок).
 */
function dimGhostPolys(p1, p2, cursor, axis) {
  const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  let a1, a2;
  if (axis === 'x') {
    a1 = { x: p1.x, y: cursor.y }; a2 = { x: p2.x, y: cursor.y };
  } else if (axis === 'y') {
    a1 = { x: cursor.x, y: p1.y }; a2 = { x: cursor.x, y: p2.y };
  } else {
    const dx = p2.x - p1.x, dy = p2.y - p1.y, len = Math.hypot(dx, dy);
    if (len < 1e-9) return null;
    const nx = -dy / len, ny = dx / len;
    const off = (cursor.x - mid.x) * nx + (cursor.y - mid.y) * ny;
    a1 = { x: p1.x + nx * off, y: p1.y + ny * off };
    a2 = { x: p2.x + nx * off, y: p2.y + ny * off };
  }
  return [[p1, a1], [p2, a2], [a1, a2]];
}

/** Пересечение двух прямых (вершина угла для ghost углового размера);
 *  null — параллельные. */
function lineIsect(p1, p2, q1, q2) {
  const d1x = p2.x - p1.x, d1y = p2.y - p1.y;
  const d2x = q2.x - q1.x, d2y = q2.y - q1.y;
  const den = d1x * d2y - d1y * d2x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((q1.x - p1.x) * d2y - (q1.y - p1.y) * d2x) / den;
  return { x: p1.x + d1x * t, y: p1.y + d1y * t };
}

/** Описание сессии по инструменту/варианту (или null — легаси-путь). */
function buildDef(tool, variant, ctx) {
  const {
    commitLine, commitRect, commitRectC, commitRect3, commitRectRounded,
    commitCircle, commitCircle2, commitCircle3, finishChain,
    commitPoint, commitText, commitHatch,
    parseRadius, parseWH, fail,
    applyChamferBetween, applyConnect, applyOffset, loopsOf
  } = ctx;

  /* --- Примитивы (Rhino: Point, Text, Hatch) --- */
  if (tool === 'point') {
    return {
      steps: [
        { get: GET.POINT, key: 'p', prompt: 'Укажите положение точки' }
      ],
      onDone: s => commitPoint(s.results.p),
      onDynamic: s => {
        // Точка не рисуется как preview — только маркер при наведении
      }
    };
  }

  if (tool === 'text') {
    return {
      steps: [
        { get: GET.POINT, key: 'p', prompt: 'Укажите положение текста' }
      ],
      onDone: s => {
        const text = window.prompt('Введите текст:', '');
        if (text && text.trim()) commitText(s.results.p, text.trim(), {});
      },
      onDynamic: s => {
        if (s.results.p && s.cursorPt) s.preview = [s.results.p, s.cursorPt];
      }
    };
  }

  if (tool === 'hatch') {
    return {
      steps: [
        { get: GET.OBJECT, key: 'contour', prompt: 'Выберите замкнутый контур для штриховки',
          filter: oe => oe && oe.type === 'contour' }
      ],
      onDone: s => {
        const oe = s.results.contour;
        if (oe) commitHatch([oe.id], {});
      },
      onDynamic: s => {}
    };
  }

  if (tool === 'line') {
    return {
      steps: [
        { get: GET.POINT, key: 'a', prompt: 'Укажите начало отрезка' },
        {
          get: GET.POINT, key: 'b', prompt: 'Укажите конец отрезка или введите длину (L)',
          number: {
            key: 'L', label: 'L',
            to: (s, L) => ({ x: s.results.a.x + L, y: s.results.a.y }),
            hint: 'Нужна длина отрезка (L)'
          }
        }
      ],
      onDone: s => commitLine(s.results.a, s.results.b),
      onDynamic: (s, p) => {
        /* p — точка шага: позиция курсора или draft числовой альтернативы
           (L), поданная refreshDynamic при live-вводе в поле L. */
        const pt = p || s.cursorPt;
        if (s.results.a && pt) s.preview = [s.results.a, pt];
      }
    };
  }

  if (tool === 'polyline' || tool === 'spline') {
    return {
      steps: [{
        get: GET.POINTS, key: 'pts', min: 2,
        prompt: s => {
          const n = (s.results.pts || []).length;
          const verb = tool === 'polyline' ? 'вершину' : 'точку сплайна';
          return n === 0 ? 'Укажите первую точку' : `Укажите следующую ${verb} (Enter — завершить, точек: ${n})`;
        }
      }],
      onDone: s => finishChain(s.results.pts),
      onDynamic: s => {
        const pts = s.results.pts || [];
        // Накопленная геометрия: все уже поставленные точки + текущий сегмент
        // до курсора. Для polyline — ломаная; для spline — контрольный
        // многоугольник (гладкая кривая строится при коммите).
        if (pts.length && s.cursorPt) {
          s.preview = [...pts, s.cursorPt];
        } else if (pts.length) {
          s.preview = [...pts];
        } else {
          s.preview = null;
        }
      }
    };
  }

  if (tool === 'circle') {
    const V = variant || 'circleCR';
    /* касательные варианты — object-шаги, остаются на легаси-пути
       (downInner: выбор сторон, курсор выбирает решение) */
    if (V === 'circle2tan' || V === 'circle3tan') return null;
    if (V === 'circle2pt') {
      return {
        steps: [
          { get: GET.POINT, key: 'p1', prompt: 'Укажите первую точку (диаметр)' },
          { get: GET.POINT, key: 'p2', prompt: 'Укажите вторую точку (диаметр)' }
        ],
        onDone: s => commitCircle2(s.results.p1, s.results.p2),
        onDynamic: s => {
          if (!s.results.p1) return;
          const c = { x: (s.results.p1.x + s.cursorPt.x) / 2, y: (s.results.p1.y + s.cursorPt.y) / 2 };
          const r = Math.hypot(s.cursorPt.x - s.results.p1.x, s.cursorPt.y - s.results.p1.y) / 2;
          if (r > 0.05) { s.previewShape = { kind: 'circle', c, r }; s.preview = null; }
        }
      };
    }
    if (V === 'circle3pt') {
      return {
        steps: [
          { get: GET.POINT, key: 'p1', prompt: 'Укажите первую точку окружности' },
          { get: GET.POINT, key: 'p2', prompt: 'Укажите вторую точку окружности' },
          { get: GET.POINT, key: 'p3', prompt: 'Укажите третью точку окружности' }
        ],
        onDone: s => commitCircle3(s.results.p1, s.results.p2, s.results.p3),
        onDynamic: s => {
          if (!s.results.p1 || !s.results.p2) { if (s.results.p1) s.preview = [s.results.p1, s.cursorPt]; return; }
          const cc = ctx.circumcircle3(s.results.p1, s.results.p2, s.cursorPt);
          if (cc) { s.previewShape = { kind: 'circle', c: { x: cc.x, y: cc.y }, r: cc.r }; s.preview = null; }
          else s.preview = [s.results.p1, s.results.p2, s.cursorPt];
        }
      };
    }
    /* circleCR: центр + радиус (числом R/D, кликом или курсором) */
    return {
      steps: [
        { get: GET.POINT, key: 'c', prompt: 'Укажите центр окружности' },
        {
          get: GET.NUMBER, key: 'r', label: 'R', min: 0.05,
          prompt: 'Задайте радиус (R) или диаметр (D): ведите мышь или введите значение',
          parse: parseRadius,
          fromPoint: (s, p) => Math.hypot(p.x - s.results.c.x, p.y - s.results.c.y),
          hint: 'Нужно число (радиус) или D<диаметр>'
        }
      ],
      onDone: s => commitCircle(s.results.c, s.results.r),
      onDynamic: s => {
        if (!s.results.c || !s.cursorPt) return;
        const r = Math.hypot(s.cursorPt.x - s.results.c.x, s.cursorPt.y - s.results.c.y);
        if (r > 0.05) { s.previewShape = { kind: 'circle', c: s.results.c, r }; s.preview = null; }
      }
    };
  }

  if (tool === 'rect') {
    const V = variant || 'rect2pt';
    if (V === 'rect3pt') {
      return {
        steps: [
          { get: GET.POINT, key: 'p0', prompt: 'Укажите первый угол' },
          { get: GET.POINT, key: 'p1', prompt: 'Укажите второй угол (сторону)' },
          { get: GET.POINT, key: 'p2', prompt: 'Укажите точку на противоположной стороне' }
        ],
        onDone: s => commitRect3(s.results.p0, s.results.p1, s.results.p2),
        onDynamic: s => {
          const t = s.results.p0 && s.results.p1 ? s.cursorPt : null;
          if (!t) { if (s.results.p0) s.preview = [s.results.p0, s.cursorPt]; return; }
          const g = ctx.FAM.rectThreePoint(s.results.p0, s.results.p1, t);
          s.preview = g ? g.pts.concat([g.pts[0]]) : [s.results.p0, s.results.p1, t];
        }
      };
    }
    if (V === 'rectC') {
      return {
        steps: [
          { get: GET.POINT, key: 'c', prompt: 'Укажите центр прямоугольника' },
          { get: GET.POINT, key: 'p', prompt: 'Укажите угол прямоугольника' }
        ],
        onDone: s => commitRectC(s.results.c, s.results.p),
        onDynamic: s => {
          if (!s.results.c) return;
          const c = s.results.c, t = s.cursorPt;
          s.preview = [
            { x: 2 * c.x - t.x, y: 2 * c.y - t.y }, { x: t.x, y: 2 * c.y - t.y },
            { x: t.x, y: t.y }, { x: 2 * c.x - t.x, y: t.y }, { x: 2 * c.x - t.x, y: 2 * c.y - t.y }
          ];
        }
      };
    }
    if (V === 'rectRounded') {
      return {
        steps: [
          { get: GET.POINT, key: 'a', prompt: 'Укажите первый угол' },
          { get: GET.POINT, key: 'b', prompt: 'Укажите противоположный угол' },
          {
            get: GET.NUMBER, key: 'r', label: 'R', min: 0.05,
            prompt: 'Задайте радиус скругления (R) и Enter',
            parse: parseRadius,
            hint: 'Нужно число — радиус скругления'
          }
        ],
        onDone: s => commitRectRounded(s.results.a, s.results.b, s.results.r),
        onDynamic: s => {
          if (!s.results.a) return;
          const b = s.results.b || s.cursorPt;
          s.preview = [
            { x: s.results.a.x, y: s.results.a.y }, { x: b.x, y: s.results.a.y },
            { x: b.x, y: b.y }, { x: s.results.a.x, y: b.y }, { x: s.results.a.x, y: s.results.a.y }
          ];
        }
      };
    }
    /* rect2pt: угол + противоположный угол; числа — «Ш*В» */
    return {
      steps: [
        { get: GET.POINT, key: 'a', prompt: 'Укажите угол прямоугольника' },
        {
          get: GET.POINT, key: 'b',
          prompt: 'Укажите противоположный угол или введите размеры (Ш*В)',
          number: {
            key: 'wh', label: 'Ш×В',
            parse: parseWH,
            to: (s, wh) => ({ x: s.results.a.x + wh.w, y: s.results.a.y + wh.h }),
            hint: 'Нужно два числа: Ш*В (например 300*200)'
          }
        }
      ],
      onDone: s => commitRect(s.results.a, s.results.b),
      onDynamic: (s, p) => {
        /* p — точка шага: курсор или draft числовой альтернативы (Ш×В). */
        if (!s.results.a) return;
        const a = s.results.a, b = p || s.cursorPt;
        if (!b) return;
        s.preview = [
          { x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y },
          { x: a.x, y: b.y }, { x: a.x, y: a.y }
        ];
      }
    };
  }

  /* --- Параметричные размеры (P1-1/P1-2 аудита 2D-инструментов): ВСЕ типы —
     сессионный контракт. linear/aligned — две вершины → положение размерной
     линии; radius/diameter — окружность/дуга → положение; angle — два
     отрезка → положение. Chain mode остаётся на легаси-пути (inline dim-блок
     downInner). Коммит — createDim хоста (solveNow + hist.sync + draw +
     refreshPanel — undo/redo и dim editing helpers сохраняются). --- */
  if (tool === 'dim') {
    if (ctx.state.dimChainMode && ctx.state.dimChainMode !== 'single') return null;  // chain — легаси
    const V = variant || 'dimlinear';
    if (V === 'dimlinear' || V === 'dimaligned') {
      const type = V === 'dimaligned' ? 'aligned' : 'linear';
      return {
        steps: [
          { get: GET.POINT, key: 'p1', prompt: 'Укажите первую точку (вершину детали)' },
          { get: GET.POINT, key: 'p2', prompt: 'Укажите вторую точку (вершину детали)' },
          { get: GET.POINT, key: 'at', prompt: 'Укажите положение размера (размерная линия)' }
        ],
        onDynamic: s => {
          const c = s.cursorPt, p1 = s.results.p1, p2 = s.results.p2;
          if (!c || !p1) return;
          if (!p2) { s.preview = [p1, c]; s.previewPolys = null; return; }
          const axis = type === 'aligned' ? 'aligned' : (ctx.state.dimAxis || 'x');
          const polys = dimGhostPolys(p1, p2, c, axis);
          if (polys) { s.previewPolys = polys; s.preview = null; }
        },
        onDone: s => {
          /* Вершины резолвятся по координатам (ctx.nearestPointId — тот же
             nearestPointId хоста, 6 px: оснап попал ровно в вершину, свободный
             клик — в пределах pickbox, как в легаси-потоке размеров). */
          const id1 = ctx.nearestPointId(s.results.p1);
          const id2 = ctx.nearestPointId(s.results.p2);
          if (id1 == null || id2 == null) { fail('Укажите точку (вершину) детали — привяжитесь к ней'); return; }
          /* createDim хоста выполняет solveNow + hist.sync + draw + refreshPanel
             + toast — undo/redo и dim editing helpers сохраняются. */
          ctx.createDim(type, { picks: [id1, id2] }, s.results.at);
        }
      };
    }
    if (V === 'dimradius' || V === 'dimdiameter') {
      const kind = V === 'dimradius' ? 'radius' : 'diameter';
      return {
        steps: [
          {
            get: GET.OBJECT, key: 'e', prompt: 'Укажите окружность или дугу',
            filter: e => e.type === 'circle' || e.type === 'arc',
            reject: 'Укажите окружность или дугу'
          },
          { get: GET.POINT, key: 'at', prompt: 'Укажите положение размера (размерная линия)' }
        ],
        onDynamic: s => {
          /* ghost выносной линии: от точки окружности в сторону курсора —
             к курсору (геометрия off {angle,len} makeRadiusDim) */
          const e = s.results.e, c = s.cursorPt;
          if (!e || !c) return;
          const sk = skSessionSk(ctx);
          const ce = M.entityOf(sk, e.id);
          const cc = ce && M.pointOf(sk, ce.c);
          const r = ce ? entityRadius(sk, ce) : 0;
          if (!cc || !(r > 0)) return;
          const dx = c.x - cc.x, dy = c.y - cc.y, d = Math.hypot(dx, dy);
          if (d < 1e-9) return;
          s.preview = [{ x: cc.x + dx / d * r, y: cc.y + dy / d * r }, c];
        },
        onDone: s => ctx.createDim(kind, { picks: [s.results.e.id] }, s.results.at)
      };
    }
    if (V === 'dimangle') {
      return {
        steps: [
          {
            get: GET.OBJECT, key: 'e1', prompt: 'Укажите первый отрезок',
            filter: e => e.type === 'line', reject: 'Укажите отрезок'
          },
          {
            get: GET.OBJECT, key: 'e2', prompt: 'Укажите второй отрезок',
            filter: e => e.type === 'line', reject: 'Укажите второй отрезок'
          },
          { get: GET.POINT, key: 'at', prompt: 'Укажите положение размера (размерная линия)' }
        ],
        onDynamic: s => {
          /* ghost дуги угла у вершины (пересечение отрезков), на сторону курсора:
             дуга от направления первой прямой к направлению второй */
          const { e1, e2 } = s.results, c = s.cursorPt;
          if (!e1 || !e2 || !c) return;
          const sk = skSessionSk(ctx);
          const a = M.entityOf(sk, e1.id), b = M.entityOf(sk, e2.id);
          if (!a || !b || a.type !== 'line' || b.type !== 'line') return;
          const pa = M.pointOf(sk, a.p1), pb = M.pointOf(sk, a.p2);
          const qa = M.pointOf(sk, b.p1), qb = M.pointOf(sk, b.p2);
          if (!pa || !pb || !qa || !qb) return;
          const v = lineIsect(pa, pb, qa, qb);
          if (!v) return;   // параллельные — вершины угла нет
          const TAU = Math.PI * 2;
          const norm = ang => { ang %= TAU; if (ang <= -Math.PI) ang += TAU; if (ang > Math.PI) ang -= TAU; return ang; };
          const t1 = Math.atan2(pb.y - pa.y, pb.x - pa.x);
          const t2 = Math.atan2(qb.y - qa.y, qb.x - qa.x);
          const d = norm(t2 - t1);
          if (Math.abs(d) < 1e-6) return;   // сонаправленные прямые — угол 0/180°
          const rel = norm(Math.atan2(c.y - v.y, c.x - v.x) - t1);
          /* дуга t1→t2, содержащая курсор; иначе — противоположная сторона */
          const onSide = d >= 0 ? (rel >= 0 && rel <= d) : (rel <= 0 && rel >= d);
          const sweep = onSide ? d : (d > 0 ? d - TAU : d + TAU);
          const rho = Math.min(Math.max(Math.hypot(c.x - v.x, c.y - v.y), 8), 100);
          const N = 16, pts = [];
          for (let i = 0; i <= N; i++) {
            const ang = t1 + sweep * (i / N);
            pts.push({ x: v.x + Math.cos(ang) * rho, y: v.y + Math.sin(ang) * rho });
          }
          s.preview = pts;
        },
        onDone: s => ctx.createDim('angle', { picks: [s.results.e1.id, s.results.e2.id] }, s.results.at)
      };
    }
    if (V === 'dimordinate') {
      return {
        steps: [
          { get: GET.POINT, key: 'p', prompt: 'Укажите точку (вершину детали)' },
          {
            get: GET.ENUM, key: 'axis', label: 'Ось', values: ['x', 'y'],
            titles: { x: 'X', y: 'Y' },
            prompt: 'Ось ординаты (X или Y)', hint: 'Выберите ось'
          },
          { get: GET.POINT, key: 'at', prompt: 'Укажите положение размера' }
        ],
        onDynamic: s => {
          const p = s.results.p, c = s.cursorPt;
          if (!p || !c) return;
          const axis = s.results.axis || 'x';
          if (axis === 'x') {
            s.preview = [{ x: p.x, y: p.y }, { x: p.x, y: c.y }, { x: c.x, y: c.y }];
          } else {
            s.preview = [{ x: p.x, y: p.y }, { x: c.x, y: p.y }, c];
          }
        },
        onDone: s => {
          const id = ctx.nearestPointId(s.results.p);
          if (id == null) { fail('Укажите точку (вершину) детали — привяжитесь к ней'); return; }
          ctx.createDim('ordinate', { picks: [id], axis: s.results.axis }, s.results.at);
        }
      };
    }
    if (V === 'leader') {
      return {
        steps: [
          { get: GET.POINT, key: 'from', prompt: 'Укажите точку выноски (на элементе)' },
          { get: GET.POINT, key: 'to', prompt: 'Укажите положение текста выноски' }
        ],
        onDynamic: s => {
          const from = s.results.from, c = s.cursorPt;
          if (!from || !c) return;
          s.preview = [from, c];
        },
        onDone: s => {
          const id = ctx.nearestPointId(s.results.from);
          if (id == null) { fail('Укажите точку на элементе — привяжитесь к ней'); return; }
          ctx.createLeader({ picks: [id] }, s.results.to);
        }
      };
    }
    return null;
  }

  if (tool === 'chamfer') {
    return {
      steps: [
        { get: GET.OBJECT, key: 'a', prompt: 'Укажите первый элемент фаски' },
        { get: GET.OBJECT, key: 'b', prompt: 'Укажите второй элемент фаски' },
        {
          get: GET.NUMBER, key: 'd', label: 'D', min: 0.05,
          prompt: 'Задайте отступ фаски (D) и Enter',
          hint: 'Нужно число — отступ фаски'
        }
      ],
      onDynamic: s => {
        clearSessionGhost(s);
        const sk = skSessionSk(ctx);
        const a = s.results.a ? M.entityOf(sk, s.results.a.id) : null;
        let b = s.results.b ? M.entityOf(sk, s.results.b.id) : null;
        // До второго клика показываем фаску с entity под курсором;
        // после него — с уже выбранным вторым элементом и текущим D.
        if (a && !b) {
          const hover = sessionHoverEntity(ctx, s);
          if (hover && hover.id !== a.id) b = hover;
        }
        if (!a || !b || a.id === b.id) return;
        const pa = sessionEntityPrim(ctx, a), pb = sessionEntityPrim(ctx, b);
        const d = s.draft.d != null ? s.draft.d
          : (s.results.d != null ? s.results.d : 8);
        const polys = chamferPreviewPolys(pa, pb, d);
        if (polys) s.previewPolys = polys;
      },
      onDone: s => {
        /* P2: params after commit — снимок ДО операции и запись коммита;
           правка D на первом шаге перезапущенной сессии пересобирает
           геометрию из снимка (reapplySessionCommit). */
        const beforeJson = JSON.stringify(skSessionSk(ctx));
        const { res } = ctx.withDimRebind(() =>
          applyChamferBetween(skSessionSk(ctx), s.results.a.id, s.results.b.id, s.results.d));
        if (!res.ok) { fail('Фаска: ' + res.error); return; }
        if (ctx.state) ctx.state.sessionCommitted = {
          tool: 'chamfer', ids: [s.results.a.id, s.results.b.id],
          params: { d: s.results.d }, beforeJson
        };
        ctx.afterEdit();
        ctx.toast('Фаска построена: D' + s.results.d.toFixed(2), 'ok');
      }
    };
  }

  if (tool === 'connect') {
    return {
      steps: [
        { get: GET.OBJECT, key: 'a', prompt: 'Укажите первый элемент' },
        { get: GET.OBJECT, key: 'b', prompt: 'Укажите второй элемент' }
      ],
      onDynamic: s => {
        clearSessionGhost(s);
        const sk = skSessionSk(ctx);
        const a = s.results.a ? M.entityOf(sk, s.results.a.id) : null;
        let b = s.results.b ? M.entityOf(sk, s.results.b.id) : null;
        if (a && !b) {
          const hover = sessionHoverEntity(ctx, s);
          if (hover && hover.id !== a.id) b = hover;
        }
        if (a && b && a.id !== b.id) {
          const polys = connectPreviewPolys(sessionEntityPrim(ctx, a), sessionEntityPrim(ctx, b));
          if (polys) { s.previewPolys = polys; return; }
        }
        // Пока второй элемент не наведён — резиновая полоса от ближайшего
        // конца первого отрезка к курсору (продление носителя).
        const pa = sessionEntityPrim(ctx, a);
        if (pa && pa.type === 'line' && s.cursorPt) {
          const da = Math.hypot(pa.a.x - s.cursorPt.x, pa.a.y - s.cursorPt.y);
          const db = Math.hypot(pa.b.x - s.cursorPt.x, pa.b.y - s.cursorPt.y);
          s.preview = [da <= db ? pa.a : pa.b, s.cursorPt];
        }
      },
      onDone: s => {
        /* P2: params after commit — снимок ДО операции записывается для
           единого контракта (редактируемых параметров у connect нет,
           панель не меняется). */
        const beforeJson = JSON.stringify(skSessionSk(ctx));
        const { res } = ctx.withDimRebind(() =>
          applyConnect(skSessionSk(ctx), s.results.a.id, s.results.b.id));
        if (!res.ok) { fail('Соединение: ' + res.error); return; }
        if (ctx.state) ctx.state.sessionCommitted = {
          tool: 'connect', ids: [s.results.a.id, s.results.b.id],
          params: {}, beforeJson
        };
        ctx.afterEdit();
        ctx.toast('Элементы соединены в угол', 'ok');
      }
    };
  }

  if (tool === 'offsetMultiple') {
    return {
      steps: [
        { get: GET.OBJECT, key: 'e', prompt: 'Укажите контур (клик по его ребру)',
          filter: e => e.meta && e.meta.loop != null },
        { get: GET.NUMBER, key: 'n', label: 'N', min: 1,
          prompt: 'Сколько слоёв эквидистанты (N) и Enter',
          parse: raw => { const v = parseInt(raw, 10); return v >= 1 ? v : null; },
          hint: 'Нужно целое число слоёв (N)' },
        { get: GET.NUMBER, key: 'd', label: 'Dl', min: 0.05,
          prompt: 'Шаг между слоями (Dl) и Enter',
          hint: 'Нужно число — шаг эквидистанты' }
      ],
      options: [
        { name: 'Углы', type: 'enum', values: ['round', 'sharp', 'chamfer'], value: 'round' }
      ],
      onDynamic: s => {
        clearSessionGhost(s);
        const e = s.results.e ? M.entityOf(skSessionSk(ctx), s.results.e.id) : null;
        if (!e || !s.cursorPt) return;
        const sk = skSessionSk(ctx);
        const loops = loopsOf(sk);
        const idx = loops.findIndex(l => l.entities.some(x => x.id === e.id));
        if (idx < 0) return;
        const L = loops[idx];
        const n = Math.max(1, Math.round(s.draft.n != null ? s.draft.n : (s.results.n || 1)));
        const d = s.draft.d != null ? s.draft.d
          : (s.results.d != null ? s.results.d : 20);
        const corners = s.opts['Углы'] || 'round';
        const polys = [];
        for (let i = 1; i <= n; i++) {
          const part = offsetPreviewPolys(L.prims, d * i, corners);
          if (part) polys.push(...part);
        }
        if (polys.length) s.previewPolys = polys;
      },
      onDone: s => {
        const sk = skSessionSk(ctx);
        /* P2: params after commit — снимок ДО операции (до первого слоя);
           правка N/Dl/углов на первом шаге перезапущенной сессии
           пересобирает геометрию из снимка (reapplySessionCommit). */
        const beforeJson = JSON.stringify(sk);
        const idx = loopsOf(sk).findIndex(l => l.entities.some(x => x.id === s.results.e.id));
        if (idx < 0) { fail('Эквидистанта: контур не найден'); return; }
        const n = Math.max(1, Math.round(s.results.n));
        const corners = s.opts['Углы'] || 'round';
        let done = 0;
        for (let i = 1; i <= n; i++) {
          const { res } = ctx.withDimRebind(() =>
            applyOffset(sk, idx, s.results.d * i, true, { mode: 'free', corners }));
          if (!res.ok) { fail('Слой ' + i + ': ' + res.error); break; }
          done = i;
        }
        if (done) {
          if (ctx.state) ctx.state.sessionCommitted = {
            tool: 'offsetMultiple', entityId: s.results.e.id,
            params: { n: done, d: s.results.d, corners }, beforeJson
          };
          ctx.afterEdit();
          ctx.toast('Эквидистанта: слоёв ' + done, 'ok');
        }
      }
    };
  }

  /* --- Трансформы выделения: Rhino SetPt / Align / Distribute (Ф5в).
     Работают по ТЕКУЩЕМУ выделению (как в Rhino: pre-select); шаги —
     выбор оси/края, у setpt — ещё координата.

     GHOST-PREVIEW: не требуется (зафиксировано явно).
     Причина: все три инструмента оперируют ПРЕДВЫБРАННЫМ выделением
     (pre-select), а не точками, picked во время сессии. Параметры
     (ось/край/координата) вводятся через enum/number-поля панели или
     командной строки, а не кликом по холсту. Следовательно:
       - distribute — ОДНОШАГОВАЯ операция (axis enum → onDone сразу);
         промежуточного состояния с курсором нет.
       - setpt/align — двухшаговые, но оба шага — enum/number ввод
         через панель; onDynamic получает курсор, который на ввод не
         влияет. Промежуточный ghost был бы артефактом без смысла.
     Если в будущем появится интерактивный ввод параметров мышью
     (например, drag-handle для координаты setpt), ghost можно будет
     добавить через onDynamic — см. session-previews.js для паттерна. --- */
  const selIds = () => (typeof ctx.selIds === 'function' ? ctx.selIds() : []);
  const AXIS_STEP = {
    get: GET.ENUM, key: 'axis', label: 'Ось', values: ['x', 'y'],
    titles: { x: 'X', y: 'Y' }, prompt: 'Ось', hint: 'Выберите ось'
  };

  if (tool === 'setpt') {
    return {
      steps: [
        { ...AXIS_STEP },
        { get: GET.NUMBER, key: 'v', label: 'Значение',
          prompt: 'Координата (мм) и Enter', hint: 'Нужно число — координата' }
      ],
      onDone: s => {
        const ids = selIds();
        if (!ids.length) { fail('Задать координату: сначала выделите объекты'); return; }
        const { res } = ctx.withDimRebind(() =>
          setPointAxis(skSessionSk(ctx), ids, s.results.axis, s.results.v));
        if (!res.ok) { fail('Задать координату: ' + res.error); return; }
        ctx.afterEdit();
        ctx.toast('Координата задана: точек ' + res.points.length, 'ok');
      }
    };
  }

  if (tool === 'align') {
    return {
      steps: [
        { ...AXIS_STEP },
        { get: GET.ENUM, key: 'mode', label: 'Край', values: ['min', 'center', 'max'],
          titles: { min: 'Лев/Низ', center: 'Центр', max: 'Прав/Верх' },
          prompt: 'Край выравнивания', hint: 'Выберите край' }
      ],
      onDone: s => {
        const ids = selIds();
        if (!ids.length) { fail('Выравнивание: сначала выделите объекты'); return; }
        const { res } = ctx.withDimRebind(() =>
          alignEntities(skSessionSk(ctx), ids, s.results.axis, s.results.mode));
        if (!res.ok) { fail('Выравнивание: ' + res.error); return; }
        ctx.afterEdit();
        ctx.toast('Выровнено: точек ' + res.points.length, 'ok');
      }
    };
  }

  if (tool === 'distribute') {
    return {
      steps: [{ ...AXIS_STEP }],
      onDone: s => {
        const ids = selIds();
        if (!ids.length) { fail('Распределение: сначала выделите объекты'); return; }
        const { res } = ctx.withDimRebind(() =>
          distributeEntities(skSessionSk(ctx), ids, s.results.axis));
        if (!res.ok) { fail('Распределение: ' + res.error); return; }
        ctx.afterEdit();
        ctx.toast('Распределено по оси ' + s.results.axis.toUpperCase(), 'ok');
      }
    };
  }

  /* --- Команды анализа (эталон Rhino: Analyze) ---
     Работают с геометрией: точки, элементы, контуры.
     Результат показывается в cmdbar/toast, не создаёт геометрию. --- */

  if (tool === 'distance') {
    return {
      steps: [
        { get: GET.POINT, key: 'p1', prompt: 'Укажите первую точку' },
        { get: GET.POINT, key: 'p2', prompt: 'Укажите вторую точку' }
      ],
      onDynamic: s => {
        const p1 = s.results.p1, c = s.cursorPt;
        if (!p1 || !c) return;
        s.preview = [p1, c];
      },
      onDone: s => {
        const d = Math.hypot(s.results.p2.x - s.results.p1.x, s.results.p2.y - s.results.p1.y);
        const dx = Math.abs(s.results.p2.x - s.results.p1.x);
        const dy = Math.abs(s.results.p2.y - s.results.p1.y);
        const ang = Math.atan2(s.results.p2.y - s.results.p1.y, s.results.p2.x - s.results.p1.x) * 180 / Math.PI;
        ctx.toast(`Расстояние: ${d.toFixed(2)} мм (ΔX=${dx.toFixed(2)}, ΔY=${dy.toFixed(2)}, ∠=${ang.toFixed(1)}°)`, 'ok');
      }
    };
  }

  if (tool === 'area') {
    return {
      steps: [
        {
          get: GET.OBJECT, key: 'e', prompt: 'Укажите замкнутый контур',
          filter: e => e.meta && e.meta.loop != null,
          reject: 'Укажите контур (замкнутую геометрию)'
        }
      ],
      onDone: s => {
        const sk = skSessionSk(ctx);
        const loops = loopsOf(sk);
        const idx = loops.findIndex(l => l.entities.some(x => x.id === s.results.e.id));
        if (idx < 0) { fail('Площадь: контур не найден'); return; }
        const L = loops[idx];
        const area = ctx.polygonArea ? ctx.polygonArea(L.prims) : 0;
        ctx.toast(`Площадь: ${area.toFixed(2)} мм²`, 'ok');
      }
    };
  }

  if (tool === 'length') {
    return {
      steps: [
        { get: GET.OBJECT, key: 'e', prompt: 'Укажите элемент или контур' }
      ],
      onDone: s => {
        const sk = skSessionSk(ctx);
        const e = M.entityOf(sk, s.results.e.id);
        if (!e) { fail('Длина: элемент не найден'); return; }
        let len = 0;
        if (e.type === 'line') {
          const p1 = M.pointOf(sk, e.p1), p2 = M.pointOf(sk, e.p2);
          if (p1 && p2) len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        } else if (e.type === 'arc' || e.type === 'circle') {
          const r = entityRadius(sk, e);
          if (e.type === 'circle') len = 2 * Math.PI * r;
          else {
            const c = M.pointOf(sk, e.c), p1 = M.pointOf(sk, e.p1), p2 = M.pointOf(sk, e.p2);
            if (c && p1 && p2) {
              const a1 = Math.atan2(p1.y - c.y, p1.x - c.x);
              const a2 = Math.atan2(p2.y - c.y, p2.x - c.x);
              let da = a2 - a1;
              if (da < 0) da += 2 * Math.PI;
              len = r * da;
            }
          }
        } else if (e.type === 'spline') {
          const pts = (e.pts || []).map(id => M.pointOf(sk, id)).filter(Boolean);
          for (let i = 1; i < pts.length; i++) {
            len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
          }
        }
        ctx.toast(`Длина: ${len.toFixed(2)} мм`, 'ok');
      }
    };
  }

  if (tool === 'boundingbox') {
    return {
      steps: [
        { get: GET.OBJECT, key: 'e', prompt: 'Укажите элемент (или выделите несколько)' }
      ],
      onDone: s => {
        const sk = skSessionSk(ctx);
        const ids = selIds().length ? selIds() : [s.results.e.id];
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const id of ids) {
          const e = M.entityOf(sk, id);
          if (!e) continue;
          for (const pid of M.entityPoints(e)) {
            const p = M.pointOf(sk, pid);
            if (!p) continue;
            if (p.x < x0) x0 = p.x;
            if (p.x > x1) x1 = p.x;
            if (p.y < y0) y0 = p.y;
            if (p.y > y1) y1 = p.y;
          }
        }
        if (!isFinite(x0)) { fail('Габарит: нет геометрии'); return; }
        const w = x1 - x0, h = y1 - y0;
        ctx.toast(`Габарит: ${w.toFixed(2)} × ${h.toFixed(2)} мм (X: ${x0.toFixed(2)}…${x1.toFixed(2)}, Y: ${y0.toFixed(2)}…${y1.toFixed(2)})`, 'ok');
      }
    };
  }

  if (tool === 'areacentroid') {
    return {
      steps: [
        {
          get: GET.OBJECT, key: 'e', prompt: 'Укажите замкнутый контур',
          filter: e => e.meta && e.meta.loop != null,
          reject: 'Укажите контур (замкнутую геометрию)'
        }
      ],
      onDone: s => {
        const sk = skSessionSk(ctx);
        const loops = loopsOf(sk);
        const idx = loops.findIndex(l => l.entities.some(x => x.id === s.results.e.id));
        if (idx < 0) { fail('Центроид: контур не найден'); return; }
        const L = loops[idx];
        const c = ctx.polygonCentroid ? ctx.polygonCentroid(L.prims) : null;
        if (!c) { fail('Центроид: не удалось вычислить'); return; }
        ctx.toast(`Центроид: X=${c.x.toFixed(2)}, Y=${c.y.toFixed(2)}`, 'ok');
      }
    };
  }

  return null;
}

