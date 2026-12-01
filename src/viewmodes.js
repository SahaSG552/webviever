/**
 * viewmodes.js — РЕЖИМЫ ОТОБРАЖЕНИЯ и СВОЁ ВЫДЕЛЕНИЕ для каждого режима.
 *
 * Каждый режим задаёт четыре вещи:
 *   • mesh   — как выглядит обычный объект (материал: заливка/каркас/прозрачность);
 *   • sel    — как выглядит ВЫДЕЛЕННЫЙ объект (свой цвет, своя прозрачность);
 *   • edges  — как рисуются рёбра обычных объектов:
 *               'none'    — не рисуются,
 *               'visible' — сплошные (видимые),
 *               'xray'    — сплошные видимые + серый пунктир скрытых;
 *   • selEdges — то же для ВЫДЕЛЕННОГО объекта ('none' | 'visible' | 'xray' | 'sel').
 *
 * Зачем: раньше выделение было ОДНИМ общим материалом, который перенастраивался
 * при смене режима. Из-за этого выделение «залипало» в стиле прошлого режима
 * (после рентгена оставалось полупрозрачным и т.д.). Теперь у каждого режима
 * свой стиль выделения, а переключение режима переприменяет стиль к текущему
 * выделению.
 *
 * Модуль — чистые данные (без three), поэтому тестируется в node без DOM.
 */

/** Канонический порядок режимов (как в панели «Режим отображения»). */
export const VIEW_MODES = ['shade', 'edges', 'wire', 'xray', 'tech'];

/** Цвет рёбер выделенного объекта (неизменный для всех режимов). */
export const SEL_EDGE_COLOR = 0x8fd8ff;

/** Технический режим: бумага/чёрные рёбра (§render3d-plan R3). */
export const TECH_FACE_COLOR = 0xf1f1ee;
export const TECH_EDGE_COLOR = 0x1a1a1a;

export const MODE_STYLE = {
  shade: {
    title: 'Заливка',
    mesh: { wireframe: false, transparent: false, opacity: 1, depthWrite: true },
    sel: {
      color: 0x66ccff, emissive: 0x225577, roughness: 0.4, metalness: 0,
      wireframe: false, transparent: false, opacity: 1, depthWrite: true,
    },
    edges: 'none',
    selEdges: 'none',
    // цвет рёбер выделенного (используется в режимах, где рёбра рисуются)
    selEdgeColor: SEL_EDGE_COLOR,
  },
  edges: {
    title: 'С гранями',
    mesh: { wireframe: false, transparent: false, opacity: 1, depthWrite: true },
    sel: {
      color: 0x66ccff, emissive: 0x225577, roughness: 0.4, metalness: 0,
      wireframe: false, transparent: false, opacity: 1, depthWrite: true,
    },
    edges: 'visible',
    selEdges: 'visible',
    selEdgeColor: SEL_EDGE_COLOR,
  },
  wire: {
    title: 'Каркас',
    mesh: { wireframe: true, transparent: false, opacity: 1, depthWrite: true },
    sel: {
      color: 0x9fe4ff, emissive: 0x2b6a94, roughness: 0.4, metalness: 0,
      wireframe: true, transparent: false, opacity: 1, depthWrite: true,
    },
    edges: 'none',
    selEdges: 'none',
    selEdgeColor: SEL_EDGE_COLOR,
  },
  xray: {
    title: 'Рентген',
    mesh: { wireframe: false, transparent: true, opacity: 0.35, depthWrite: false },
    sel: {
      color: 0x8fd8ff, emissive: 0x2a5f88, roughness: 0.4, metalness: 0,
      wireframe: false, transparent: true, opacity: 0.7, depthWrite: false,
    },
    edges: 'xray',
    // у выделенного объекта СВОЯ линия скрытых рёбер (не серая) — иначе
    // выделение теряется в общем «сером» шуме
    selEdges: 'xray',
    selEdgeColor: SEL_EDGE_COLOR,
    selHiddenColor: 0x2f6f9f,   // скрытые рёбра выделенного — синие
  },
  tech: {
    // Технический (ч/б): белая заливка, чёрные сплошные рёбра, скрытые —
    // серым пунктиром (как на чертеже); цвет детали и текстуры гасятся
    // (см. viewstate.js → applyObjectState, TECH_FACE_COLOR).
    title: 'Технический',
    mesh: { wireframe: false, transparent: false, opacity: 1, depthWrite: true },
    sel: {
      color: 0x66ccff, emissive: 0x225577, roughness: 0.4, metalness: 0,
      wireframe: false, transparent: false, opacity: 1, depthWrite: true,
    },
    edges: 'xray',
    selEdges: 'visible',
    selEdgeColor: SEL_EDGE_COLOR,
    selHiddenColor: 0x2f6f9f,
  },
};

/** Стиль режима (с запасным вариантом на случай неизвестного режима). */
export function styleOf(mode) {
  return MODE_STYLE[mode] || MODE_STYLE.shade;
}

// ─────────────────────── ЕДИНОЕ ПРАВИЛО ПРИМЕНЕНИЯ РЕЖИМА ───────────────────────
//
// Проблема, которую это правило закрывает: раньше режим применялся к узлам
// ПО-РАЗНОМУ —
//   • объёмные узлы (панели, профили, тела) — через applyModeProps;
//   • чертёжные узлы (limits/line3d/size3d/contour3d/auxline) — это ЛИНИИ,
//     их applyViewMode вообще не трогал (там `if (!o.isMesh) return`), поэтому
//     они оставались с собственной заливкой в любом режиме;
//   • подписи размеров — спрайты, тоже мимо;
//   • рёбра строились только для `n.panel || n.type === 'extrusion'`, т.е.
//     тела/фурнитура/блоки в режиме «С гранями» выглядели иначе, чем панели.
//
// Теперь правило ОДНО: функция modeMaterialProps() по (режим, тип узла)
// возвращает полный набор свойств материала. Различия между типами узлов
// касаются только ВОЗМОЖНОСТЕЙ примитива (у линии нет заливки, у спрайта
// нет рёбер), а не самого решения «как рисовать в этом режиме».

/**
 * Тип узла по способу отрисовки.
 *   SOLID — объёмный узел (панель, профиль, тело, фурнитура, блок): есть
 *           заливка и рёбра;
 *   DRAFT — чертёжный узел (limits/line3d/size3d/contour3d/auxline): рисуется
 *           линиями, заливки нет;
 *   TEXT  — подпись размера (спрайт).
 */
export const NODE_KIND = { SOLID: 'solid', DRAFT: 'draft', TEXT: 'text' };

/** Типы узлов, которые рисуются ЛИНИЯМИ (без заливки). */
export const DRAFT_NODE_TYPES = ['limits', 'size3d', 'line3d', 'contour3d', 'auxline'];

/**
 * Тип узла по его model-узлу. Всё, что не чертёжное, — объёмное.
 */
export function kindOfNode(node) {
  if (!node) return NODE_KIND.SOLID;
  if (node.type === 'size3d' && node.text) return NODE_KIND.TEXT;
  if (DRAFT_NODE_TYPES.includes(node.type)) return NODE_KIND.DRAFT;
  return NODE_KIND.SOLID;
}

/**
 * Тип СЦЕНЕВОГО объекта three по его виду (не по model-узлу).
 *
 * Нужен, чтобы единое правило применялось ко всем объектам сцены одинаково:
 *   • mesh  (панель, профиль, тело, фурнитура, блок) → SOLID;
 *   • line/lineSegments (limits/line3d/size3d/contour3d/auxline) → DRAFT;
 *   • sprite (подпись размера) → TEXT.
 *
 * Работает duck typing-ом (без импорта three) — тестируется в node.
 */
export function kindOfSceneObject(obj) {
  if (!obj) return NODE_KIND.SOLID;
  if (obj.isSprite) return NODE_KIND.TEXT;
  if (obj.isLine || obj.isLineSegments) return NODE_KIND.DRAFT;
  return NODE_KIND.SOLID;
}

/**
 * ЕДИНЫЙ набор свойств материала по режиму отображения.
 *
 * Одинаков для всех типов узлов: заливка/каркас, прозрачность, глубина и
 * политика рёбер определяются ТОЛЬКО режимом. Различие типов — в флагах
 * hasFill/hasEdges (у линии нет заливки, у спрайта нет рёбер).
 *
 * @param {string} mode  shade | edges | wire | xray
 * @param {string} kind  NODE_KIND.*
 * @param {{selected?:boolean}} [opts]
 */
export function modeMaterialProps(mode, kind = NODE_KIND.SOLID, opts = {}) {
  const st = styleOf(mode);
  const selected = !!opts.selected;
  const p = selected ? st.sel : st.mesh;
  const edgePolicy = selected ? st.selEdges : st.edges;
  return {
    mode: MODE_STYLE[mode] ? mode : 'shade',
    kind,
    selected,
    // заливка/каркас — одинаково для всех типов узлов
    wireframe: !!p.wireframe,
    transparent: !!p.transparent,
    opacity: p.opacity === undefined ? 1 : p.opacity,
    depthWrite: p.depthWrite === undefined ? true : !!p.depthWrite,
    depthTest: p.depthTest === undefined ? true : !!p.depthTest,
    // рёбра — одинаково для всех типов узлов
    edges: edgePolicy,
    edgeColor: selected ? (st.selEdgeColor === undefined ? null : st.selEdgeColor) : null,
    hiddenEdgeColor: selected ? (st.selHiddenColor === undefined ? 0x9aa3ad : st.selHiddenColor) : 0x9aa3ad,
    // возможности примитива
    hasFill: kind === NODE_KIND.SOLID,
    hasEdges: kind === NODE_KIND.SOLID,
  };
}

/**
 * Перенести набор свойств (modeMaterialProps) на материал three.js.
 * Работает с любым объектом-«материалом» (duck typing) — тестируется без DOM.
 */
export function applyModePropsTo(material, props) {
  if (!material || !props) return material;
  material.wireframe = !!props.wireframe;
  material.transparent = !!props.transparent;
  material.opacity = props.opacity === undefined ? 1 : props.opacity;
  material.depthWrite = !!props.depthWrite;
  material.depthTest = props.depthTest !== false;
  if ('colorWrite' in material && props.colorWrite !== undefined) material.colorWrite = !!props.colorWrite;
  material.needsUpdate = true;
  return material;
}

/** Название режима для подписей. */
export function modeTitle(mode) {
  return styleOf(mode).title;
}

/**
 * План перерисовки рёбер по режиму: какие линии рисуем и каким цветом.
 * @returns {{solid:boolean, hidden:boolean, color:number|null, hiddenColor:number}}
 */
export function edgePlan(mode, selected, nodeEdgeColor) {
  const st = styleOf(mode);
  const policy = selected ? st.selEdges : st.edges;
  const hidden = policy === 'xray';
  // технический режим: рёбра ВСЕГДА чёрные, цвет детали/таблицы игнорируется
  const tech = mode === 'tech' && !selected;
  return {
    solid: policy === 'visible' || hidden,
    hidden,
    color: selected ? (st.selEdgeColor || null) : (tech ? TECH_EDGE_COLOR : (nodeEdgeColor || null)),
    hiddenColor: selected ? (st.selHiddenColor || 0x9aa3ad) : (tech ? 0x8a8a8a : 0x9aa3ad),
  };
}
