// scene.js — примитивы сцены чертежа.
// Единицы — миллиметры ЛИСТА (бумаги). Начало координат — левый верхний угол листа,
// Y вниз (как в SVG/PDF). Внутренняя геометрия детали строится в системе панели
// (мм, Y вверх) и переводится в лист аффинным преобразованием.

export const DEFAULT_STROKE = '#111';

/** Отрезок. */
export function line(x1, y1, x2, y2, o = {}) {
  return {
    t: 'line', x1, y1, x2, y2,
    w: o.w != null ? o.w : 0.2,
    s: o.s || DEFAULT_STROKE,
    dash: o.dash || null,
    cap: o.cap || 'butt',
    tag: o.tag || null
  };
}

/** Ломаная (points: [{x,y}]). */
export function poly(pts, o = {}) {
  return {
    t: 'poly', pts: pts.map(p => ({ x: p.x, y: p.y })),
    close: !!o.close,
    w: o.w != null ? o.w : 0.2,
    s: o.s || DEFAULT_STROKE,
    fill: o.fill || null,
    dash: o.dash || null,
    tag: o.tag || null
  };
}

/** Дуга: центр, радиус, начальный и конечный угол (радианы, в системе панели). */
export function arc(cx, cy, r, a1, a2, o = {}) {
  return {
    t: 'arc', cx, cy, r, a1, a2,
    w: o.w != null ? o.w : 0.2,
    s: o.s || DEFAULT_STROKE,
    dash: o.dash || null
  };
}

/** Окружность. */
export function circle(cx, cy, r, o = {}) {
  return {
    t: 'circle', cx, cy, r,
    w: o.w != null ? o.w : 0.2,
    s: o.s || DEFAULT_STROKE,
    fill: o.fill || null,
    dash: o.dash || null
  };
}

/** Прямоугольник (x, y — левый верхний угол). */
export function rect(x, y, w, h, o = {}) {
  return {
    t: 'rect', x, y, w, h,
    lw: o.lw != null ? o.lw : 0.2,
    s: o.s || DEFAULT_STROKE,
    fill: o.fill || null,
    dash: o.dash || null
  };
}

/**
 * Знак диаметра в тексте.
 *
 * В Roboto нет U+2300 (⌀) и U+2205 (∅) — в PDF они рисуются пустым местом.
 * БАЗИС пишет Ø (U+00D8) — приводим к нему на уровне сцены: и SVG, и PDF
 * показывают один и тот же знак, а ширина текста считается по нему же.
 */
export function normalizeGlyphs(s) {
  return String(s == null ? '' : s).replace(/[⌀∅]/g, 'Ø');
}

/** Текст. anchor: start | middle | end; rot — в градусах (90 — вертикальный). */
export function text(x, y, s, o = {}) {
  return {
    t: 'text', x, y, s: normalizeGlyphs(s),
    size: o.size != null ? o.size : 3,
    anchor: o.anchor || 'start',
    rot: o.rot || 0,
    bold: !!o.bold,
    italic: !!o.italic,
    color: o.color || '#000',
    // метка назначения: размеры и таблицы выглядят одинаково (числа), без неё
    // их не различить — ни редактору, ни проверкам наложений
    dim: o.dim || null,
    tag: o.tag || null
  };
}

/** Растр (снимок 3D-сцены на титульном листе). */
export function image(x, y, w, h, href, o = {}) {
  return { t: 'img', x, y, w, h, href, opacity: o.opacity != null ? o.opacity : 1 };
}

/**
 * Дуга → кубические кривые Безье (для общих рендереров).
 * Углы в радианах, направление — от a1 к a2.
 */
export function arcToCubics(cx, cy, r, a1, a2) {
  const span = a2 - a1;
  if (!r || !span) return [];
  const n = Math.max(1, Math.ceil(Math.abs(span) / (Math.PI / 2)));
  const step = span / n;
  const k = 4 / 3 * Math.tan(step / 4);
  const out = [];
  let th = a1;
  for (let i = 0; i < n; i++) {
    const th2 = th + step;
    const p0 = { x: cx + r * Math.cos(th), y: cy + r * Math.sin(th) };
    const p1 = { x: cx + r * Math.cos(th2), y: cy + r * Math.sin(th2) };
    out.push({
      c1: { x: p0.x - k * r * Math.sin(th), y: p0.y + k * r * Math.cos(th) },
      c2: { x: p1.x + k * r * Math.sin(th2), y: p1.y - k * r * Math.cos(th2) },
      p: p1
    });
    th = th2;
  }
  return out;
}

/**
 * Оценка ширины строки по метрикам Roboto (в em).
 * Грубая оценка «0.52 em на знак» давала занижение на тексте вида
 * «MEBCOM1221.01.05» — колонки таблиц наезжали друг на друга.
 */
const CHAR_W = {
  ' ': 0.26, '.': 0.26, ',': 0.26, ':': 0.27, ';': 0.27, '!': 0.28, '|': 0.26, '-': 0.33,
  // Ø (U+00D8) — знак диаметра БАЗИС; × (U+00D7) — «D×H»; * — звёздочка
  // справочного размера. Ширины — из метрик Roboto.
  'Ø': 0.69, '×': 0.53, '*': 0.43,
  'i': 0.24, 'j': 0.24, 'l': 0.24, 't': 0.35, 'f': 0.32, 'r': 0.34, 'I': 0.28, '(': 0.31, ')': 0.31,
  'm': 0.83, 'w': 0.72, 'M': 0.86, 'W': 0.89, 'Ж': 0.83, 'Ш': 0.99, 'Щ': 0.99, 'Ю': 0.99, 'Я': 0.60, 'Ф': 0.80,
  'А': 0.67, 'Б': 0.62, 'В': 0.65, 'Г': 0.54, 'Д': 0.68, 'Е': 0.60, 'З': 0.60, 'И': 0.68, 'К': 0.63,
  'Л': 0.67, 'Н': 0.68, 'О': 0.70, 'П': 0.68, 'Р': 0.60, 'С': 0.64, 'Т': 0.60, 'У': 0.61, 'Х': 0.64,
  'Ц': 0.70, 'Ч': 0.64, 'Ъ': 0.74, 'Ы': 0.80, 'Ь': 0.60, 'Э': 0.60,
  'а': 0.54, 'б': 0.56, 'в': 0.53, 'г': 0.42, 'д': 0.55, 'е': 0.53, 'ж': 0.70, 'з': 0.47, 'и': 0.55,
  'к': 0.48, 'л': 0.55, 'м': 0.72, 'н': 0.55, 'о': 0.56, 'п': 0.55, 'р': 0.56, 'с': 0.50, 'т': 0.47,
  'у': 0.51, 'ф': 0.80, 'х': 0.50, 'ц': 0.57, 'ч': 0.52, 'ш': 0.80, 'щ': 0.80, 'ъ': 0.60, 'ы': 0.70,
  'ь': 0.52, 'э': 0.49, 'ю': 0.85, 'я': 0.53
};

/** Ширина одного символа (em). */
function charWidth(ch) {
  const w = CHAR_W[ch];
  if (w != null) return w;
  if (ch >= '0' && ch <= '9') return 0.56;         // цифры
  if (ch >= 'A' && ch <= 'Z') return 0.66;         // латиница заглавная
  if (ch >= 'a' && ch <= 'z') return 0.55;         // латиница строчная
  return 0.55;
}

/** Оценка ширины строки с запасом; для моноширинных шрифтов учитываем их фиксированную ширину знака. */
export function textWidth(s, size, font = 'roboto') {
  const value = normalizeGlyphs(s);
  if (font === 'jetbrains' || font === 'robotomono') return [...value].length * 0.62 * size * 1.06;
  if (font === 'gost') return [...value].length * 0.72 * size * 1.06;
  let em = 0;
  for (const ch of value) em += charWidth(ch);
  return em * size * 1.06;
}

/** Высота строки текста. */
export function textHeight(size) { return size * 1.25; }
