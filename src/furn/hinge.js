// hinge.js — геометрия петли: чашка в фасаде + ответная планка в боковине.
//
// Источник чисел — `dims` из Fasteners.config (у петель нет Plane1/Plane2 и
// Furniture.Param, поэтому прежний buildInfo отдавал пустую форму):
//
//   D, H, Y     — чашка: диаметр, глубина, центр от кромки фасада;
//   D2, H2, X2  — планка: диаметр/глубина отверстий и межцентровое;
//   Y1          — отступ отверстий планки от кромки боковины;
//   D1, H1      — монтажные отверстия (если заданы);
//   A1, A2      — вылет/база планки (для паспорта, не для сверления).
//
// Модуль чистый: используется info.js, preview.js и редактором каталога.

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Петля ли это (по роли или техническому классу 4/12). */
export function isHinge(src) {
  if (!src) return false;
  const role = src.role || (src.info && src.info.role) || '';
  if (role === 'hinge') return true;
  const cls = Number(src.class ?? src.Class);
  return cls === 4 || cls === 12;
}

/**
 * Разобранные параметры петли из dims. Нули означают «в файле нет» —
 * никаких выдуманных значений: preview/UI сами решают, что рисовать.
 */
export function hingeSpec(src) {
  if (!isHinge(src)) return null;
  const d = (src && src.dims) || {};
  return {
    source: 'dims',
    cup: {
      d: num(d.D),
      depth: num(d.H),
      edge: num(d.Y),
    },
    plate: {
      d: num(d.D2),
      depth: num(d.H2),
      spacing: num(d.X2),
      edge: num(d.Y1),
      offset: num(d.A1),
      width: num(d.A2),
    },
    pilot: {
      d: num(d.D1),
      depth: num(d.H1),
    },
  };
}

function validForm(f) {
  return !!(f && num(f.d) > 0 && num(f.depth) > 0);
}

function plateForms(plate) {
  if (!validForm(plate)) return [];
  const spacing = num(plate.spacing);
  const xs = spacing > 0 ? [-spacing / 2, spacing / 2] : [0];
  return xs.map((x) => ({
    d: plate.d,
    depth: plate.depth,
    x,
    y: num(plate.edge),
    kind: 'plate',
  }));
}

/**
 * Формы сверления для двух панелей: panel1 — чашка (фасад), panel2 — планка
 * (боковина). Позиции: x — вдоль кромки, y — отступ от кромки.
 */
export function hingeDrilling(spec) {
  if (!spec) return { panel1: [], panel2: [] };
  const cup = validForm(spec.cup)
    ? [{ d: spec.cup.d, depth: spec.cup.depth, x: 0, y: num(spec.cup.edge), kind: 'cup' }]
    : [];
  return { panel1: cup, panel2: plateForms(spec.plate) };
}

/** Записать правки редактора обратно в dims (локальный слой каталога). */
export function applyHingeDims(src, spec) {
  if (!src || !spec) return src;
  const d = src.dims && typeof src.dims === 'object' ? src.dims : (src.dims = {});
  const put = (key, value) => { d[key] = num(value); };
  put('D', spec.cup && spec.cup.d);
  put('H', spec.cup && spec.cup.depth);
  put('Y', spec.cup && spec.cup.edge);
  put('D2', spec.plate && spec.plate.d);
  put('H2', spec.plate && spec.plate.depth);
  put('X2', spec.plate && spec.plate.spacing);
  put('Y1', spec.plate && spec.plate.edge);
  if (spec.pilot) {
    put('D1', spec.pilot.d);
    put('H1', spec.pilot.depth);
  }
  return src;
}
