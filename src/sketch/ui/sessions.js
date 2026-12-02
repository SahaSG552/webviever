/**
 * Сессии команд построения — мост реестра команд (commands.js) и машины
 * сессии GetPoint (../session.js) в ui.js. Каждая команда описывается
 * очередью шагов (промптов) с ограничениями, числовыми альтернативами
 * и опциями — вместо кустарных if-каскадов в down/move
 * (docs/agents/2d-refactor-plan.md §Ф5, контракт Rhino:
 * RhinoMCP/research/rhino_2d_param_map.md).
 *
 * Пилотный набор Ф5а: line, polyline, spline, rect (все варианты),
 * circle (CR/2pt/3pt). Остальные команды переходят на сессии в Ф5б–Ф5г.
 */
import { createSession, GET } from '../session.js';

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

export function startSketchSession(tool, variant, ctx) {
  const { state, cmd, fail } = ctx;
  const def = buildDef(tool, variant, ctx);
  if (!def) return null;
  def.tool = tool;
  def.variant = variant || null;

  /** Панель шага: промпт + числовое поле + опции (генерически из контракта). */
  function stepUi(s) {
    const st = s.def.steps[s.idx];
    cmd.set(s.idx, s.prompt());
    const fields = [];
    /* числовая альтернатива точечного шага — st.number; сам NUMBER-шаг —
       своя спецификация (label/parse/min прямо на шаге) */
    const num = st && st.get === GET.NUMBER ? st : (st && st.number);
    if (num) {
      fields.push({
        key: num.key, label: num.label || num.key.toUpperCase(),
        unit: num.unit || 'мм',
        value: num.default != null ? String(num.default) : '',
        onEnter: v => {
          if (!s.text(v)) fail(num.hint || 'Нужно число');
        }
      });
    }
    for (const o of s.def.options || []) {
      if (o.type === 'enum' || o.type === 'boolean' || o.type === 'flag') {
        const values = o.type === 'enum' ? o.values : ['вкл', 'выкл'];
        fields.push({
          key: o.name, label: o.name,
          options: values.map(v => ({ v, t: String(v) })),
          value: o.type === 'enum' ? s.opts[o.name] : (s.opts[o.name] ? 'вкл' : 'выкл'),
          onChange: v => {
            const val = o.type === 'enum' ? v : (v === 'вкл');
            s.option(o.name, val);
          }
        });
      } else if (o.type === 'number') {
        fields.push({
          key: o.name, label: o.name, unit: o.unit || 'мм',
          value: s.opts[o.name] != null ? String(s.opts[o.name]) : '',
          onEnter: v => {
            const n = parseFloat(String(v).replace(',', '.'));
            if (isFinite(n)) s.option(o.name, n);
          }
        });
      }
    }
    cmd.setParams(fields.length ? fields : null);
  }

  return createSession(def, {
    onStep: stepUi,
    onDone: s => {
      /* команда остаётся активной — перезапуск сессии для следующей фигуры
         (легаси: commit* вызывал cmd.set(0, 'Укажите …') и ждал новых кликов) */
      state.session = (state.tool === s.def.tool)
        ? startSketchSession(s.def.tool, state.variant, ctx)
        : null;
    },
    onCancel: () => { state.session = null; }
  });
}

/** Описание сессии по инструменту/варианту (или null — легаси-путь). */
function buildDef(tool, variant, ctx) {
  const {
    commitLine, commitRect, commitRectC, commitRect3, commitRectRounded,
    commitCircle, commitCircle2, commitCircle3, finishChain,
    parseRadius, parseWH, fail,
    applyChamferBetween, applyConnect, applyOffset, loopsOf
  } = ctx;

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
      onDynamic: s => {
        if (s.results.a) s.preview = [s.results.a, s.cursorPt];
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
        if (pts.length) s.preview = [pts[pts.length - 1], s.cursorPt];
      }
    };
  }

  if (tool === 'circle') {
    const V = variant || 'circleCR';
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
      onDynamic: s => {
        if (!s.results.a) return;
        const a = s.results.a, b = s.cursorPt;
        s.preview = [
          { x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y },
          { x: a.x, y: b.y }, { x: a.x, y: a.y }
        ];
      }
    };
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
      onDone: s => {
        const { res } = ctx.withDimRebind(() =>
          applyChamferBetween(skSessionSk(ctx), s.results.a.id, s.results.b.id, s.results.d));
        if (!res.ok) { fail('Фаска: ' + res.error); return; }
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
      onDone: s => {
        const { res } = ctx.withDimRebind(() =>
          applyConnect(skSessionSk(ctx), s.results.a.id, s.results.b.id));
        if (!res.ok) { fail('Соединение: ' + res.error); return; }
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
      onDone: s => {
        const sk = skSessionSk(ctx);
        const idx = loopsOf(sk).findIndex(l => l.entities.some(x => x.id === s.results.e.id));
        if (idx < 0) { fail('Эквидистанта: контур не найден'); return; }
        const n = Math.max(1, Math.round(s.results.n));
        let done = 0;
        for (let i = 1; i <= n; i++) {
          const { res } = ctx.withDimRebind(() =>
            applyOffset(sk, idx, s.results.d * i, true,
              { mode: 'free', corners: s.opts['Углы'] || 'round' }));
          if (!res.ok) { fail('Слой ' + i + ': ' + res.error); break; }
          done = i;
        }
        if (done) { ctx.afterEdit(); ctx.toast('Эквидистанта: слоёв ' + done, 'ok'); }
      }
    };
  }

  return null;
}

