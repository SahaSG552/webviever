// stubs.js — непрописанные namespace'ы API Базиса.
//
// Скрипт не должен «падать с молотка» на первой строке, которая обращается к API
// ещё не реализованной фазы: обращение даёт **понятную ошибку с номером фазы**
// (`API «UI.components.NewStringGrid» ещё не реализован (фаза Ф3)`), а сам объект
// существует, его можно проверить (`if (Model) …`), и цепочка свойств не рвётся.
//
// Косметические константы — значения, не функции: скрипты подставляют их в свойства
// форм. В движке они ни на что не влияют ⇒ отдаём имя ступени (строкоподобное).
// ВАЖНО: цепочка бывает **двух и более** ступеней (замер по Sudden):
//   UI.constants.formPosition.screenCenter, UI.constants.gridOption.rowSelect,
//   UI.constants.gridOption.horzLine, UI.constants.fontStyle.bold, …
// Поэтому ступень возвращает не строку (у строки следующая ступень = undefined),
// а строкоподобный узел: `String(UI.constants.gridOption.rowSelect) === 'rowSelect'`.
function makeCosmetic(name) {
  const asText = () => String(name);
  const fn = function cosmetic() { return String(name); };
  return new Proxy(fn, {
    get(_t, prop) {
      if (typeof prop === 'symbol') return undefined;
      if (prop === 'toString' || prop === 'valueOf') return asText;
      if (prop === 'then') return undefined;
      return makeCosmetic(String(prop));        // цепочка любой глубины
    },
    set() { return true; },
    apply() { return String(name); },
    construct() { return {}; },
  });
}

// Фаза, в которой namespace появляется по-настоящему (см. docs/agents/script-engine.md).
export const API_PHASE = {
  // Реализованы в Ф1 — настоящими объектами из ./api/model.js, которые runtime.js
  // навешивает ПОСЛЕ этих заглушек. Здесь они только перечень «что вообще есть».
  Model: 'Ф1',
  Action: 'Ф1',
  currentFileData: 'Ф1',
  NewHoleDrilling: 'Ф2',       // мост движка сверления (buildPanelInfo зовит его)
  interaction: 'Ф3',
  UI: 'Ф3',
  // Запись модели — Ф6, чтение модели из файла — Ф7 (реализованы: объекты из
  // ./api/writing.js, которые runtime.js навешивает ПОСЛЕ этих заглушек);
  // остальные члены namespace'ов — заглушка с номером фазы.
  objects3d: 'Ф6',
  panelOperations: 'Ф6',
  historyOperations: 'Ф6',
  modelIOOperations: 'Ф6',
  materialData: 'Ф6',
  // Часть fastenerOperations **настоящая с Ф2** (NewHoleDrilling,
  // FindConnectedFasteners, holeDrillMode) — см. makePartialNamespace ниже;
  // в заглушке остаётся то, что появится в Ф6 (запись/удаление крепёжа).
  fastenerOperations: 'Ф6',
  // Эластичность структурного объекта — Ф8 (ветка feature/elastic):
  // `ObjectIsElasticBlock`, `Load/SaveElasticParameters`, `ResizeObject`,
  // `GetObjectLocalSize/MinLocalPoint` (src/scripts/api/elastic.js).
  elasticTransformation: 'Ф8',
};

const COSMETIC_ROOTS = ['UI.constants'];

function isCosmetic(path) {
  return COSMETIC_ROOTS.some((root) => path === root || path.startsWith(root + '.'));
}

/** Узел-заглушка: любая цепочка свойств жива, любой вызов — ошибка с фазой. */
function makeNode(path, root, host) {
  const phase = API_PHASE[root] || 'следующая фаза';
  const fail = () => {
    const msg = `API «${path}» ещё не реализован (фаза ${phase})`;
    if (host && host.warn) host.warn(msg);
    throw new Error(msg);
  };
  const fn = function stub() { fail(); };
  return new Proxy(fn, {
    get(_t, prop) {
      if (typeof prop === 'symbol') return undefined;
      if (prop === 'then') return undefined;          // не принимать за Promise
      if (isCosmetic(path)) return makeCosmetic(String(prop));   // константы — значения
      return makeNode(`${path}.${String(prop)}`, root, host);
    },
    set(_t, prop, value) { host && host.warn && host.warn(`запись в ${path}.${String(prop)} — игнорируется`); return true; },
    apply() { fail(); },
    construct() { fail(); },
  });
}

/** Все заглушки одним объектом: { Model, Action, UI, … }. */
export function createApiStubs(host) {
  const out = {};
  for (const name of Object.keys(API_PHASE)) out[name] = makeNode(name, name, host);
  return out;
}

/**
 * Namespace, реализованный **частично**: известные члены (`real`) — настоящие,
 * остальное — заглушка своей фазы. Нужен для `fastenerOperations`: методы
 * сверления живут уже в Ф2, а запись крепёжа — в Ф6, и «заглушить весь
 * namespace» означало бы выключить то, что работает.
 *
 * Свойства `real` **не перекрываются**: `prop in t` проверяется первым, поэтому
 * функция-член вызывается, а неизвестная — бросает с номером фазы из API_PHASE.
 */
export function makePartialNamespace(name, real, host) {
  const target = Object.assign(Object.create(null), real);
  return new Proxy(target, {
    get(_t, prop) {
      if (typeof prop === 'symbol') return undefined;
      if (prop in _t) return _t[prop];
      if (prop === 'then') return undefined;              // не принимать за Promise
      return makeNode(`${name}.${String(prop)}`, name, host);
    },
    set(_t, prop, value) { _t[prop] = value; return true; },
  });
}
