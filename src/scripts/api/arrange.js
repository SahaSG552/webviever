// src/scripts/api/arrange.js — namespace `arrangePositions`: расстановка позиций
// и обозначений по объектам модели (bazis-api.d.ts:11195-11222; класс
// ObjectArranger — :10944; настройки ArrangeOptions — :10723).
//
// Кто зовёт (замер по боевым скриптам папки `Bazis8\Скрипты`):
//
// * `Lite_Check_7.3.6_by_kaban21.js:13395-13434` (`arrangePositionsNow`):
//   NewArranger() БЕЗ аргументов → `parameters.arrangeMode =
//   arrangePositions.ArrangeMode.allObjects` → `parameters.list = Model` →
//   `parameters.designationPrefix = Article.ShortSign` →
//   `parameters.options.LoadFromSettings()` → `recursivePositions = true` →
//   `assemblyUnitDigitsCount = 2` → `objectDigitsCount = 2` →
//   `selectedOnly = false` → `arranger.ArrangeObjects()`; false ⇒ скрипт падает
//   («Расстановка вернула false»).
// * Примеры БазисЦентра («Расстановка позиций»): тот же вызов, но `list =
//   currentFileData.model`; ещё два примера — `options.LoadFromJSON(
//   'arrangeOptions.json')` и `options.SaveToJSON('arrangeOptions.json')`.
//
// ПРАВИЛА, ЗАФИКСИРОВАННЫЕ ЗАМЕРОМ по эталонным экспортам Базиса
// (`public/samples/*.model.xml`, снято в `tmp/probe-*.mjs`):
//
// * Формат обозначения — `ПРЕФИКС.NN.PP`: номер СЕ (`assemblyUnitDigitsCount`
//   знаков) + номер позиции (`objectDigitsCount` знаков), например
//   `MEBCOM1221.01.05`. У корня модели — `ПРЕФИКС.00.00`, у самой СЕ —
//   `ПРЕФИКС.NN.00`.
// * Область нумерации — СЕ (сборка): панели внутри СЕ нумеруются 1..N В
//   ПРЕДЕЛАХ СЕ (MEBCOM1221: СЕ №1 → 1..23, СЕ №2 → 2..7, СЕ №3 → 3..14).
//   Номер СЕ — порядковый номер сборки в модели (1682 → 1, 1684 → 2, 1686 → 3).
// * Порядок — сначала материал, внутри материала площадь панели по убыванию,
//   одинаковые детали идут подряд (замер: `tmp/probe-unit-order.mjs`,
//   `tmp/probe-order-diag.mjs`).
// * Номер позиции уникален для КАЖДОГО объекта: в 5 экспортах Базиса 17 групп
//   из «полностью одинаковых» пар панелей получили РАЗНЫЕ artPos ⇒ группировка
//   одинаковых деталей в спецификации — отдельный механизм, а не позиция.
//   Это же требует Lite_Check: одинаковые позиции он считает ОШИБКОЙ
//   (:14398-14417), а «группировка» живёт в спецификации, которую движок не
//   строит.
// * Крепёж, габариты, размеры и контуры позиций не получают (в экспортах у них
//   artPos нет) ⇒ по умолчанию расставляются только ПАНЕЛИ.
//
// ОГРАНИЧЕНИЯ (осознанные, задокументированы здесь):
//
// * Флаги сравнения (`comparePanel*`, `compareUserProperties`, …) ПРИНИМАЮТСЯ и
//   хранятся, но на результат не влияют: движок не группирует объекты в
//   общую позицию (см. выше — это требует Lite_Check), поэтому сравнивать
//   нечего. `comparisonAccuracyType`, `designationArrangeAlgorithm` —
//   тоже без влияния на нумерацию.
// * Порядок материалов внутри СЕ — по первому появлению в дереве: в экспортах
//   Базиса он идёт по списку материалов проекта, которого у нас нет
//   (замер `tmp/probe-order-diag.mjs`: порядок материалов в экспорте не
//   совпадает ни с деревом, ни с алфавитом).
// * `LoadFromSettings()` — no-op: настроек приложения Базиса в движке нет,
//   применяются значения по умолчанию.

const DEFAULTS = {
  arrangeAlgorithm: 'byMaterial',
  arrangeAssemblies: false,
  arrangeFasteners: false,
  arrangeObjectsFirst: true,
  assemblyUnitDigitsCount: 2,
  compareFromAnotherAssemblyUnit: false,
  compareMaterialAttendance: false,
  comparePanelButtOrder: false,
  comparePanelButts: false,
  comparePanelCuts: false,
  comparePanelFaceType: false,
  comparePanelHoles: false,
  comparePanelNames: false,
  comparePanelPlastics: false,
  comparePanelTexture: false,
  comparePanelThickness: false,
  compareThroughHolesDir: false,
  compareUserProperties: false,
  comparisonAccuracyType: 'hundredth',
  continueNumeration: false,
  designationArrangeAlgorithm: 'simple',
  objectDigitsCount: 2,
  posGap: 0,
  recursivePositions: false,
  replaceSpace: false,
  replaceSpec: false,
  separator: '.',
  spaceRepStr: ' ',
  specRepStr: '',
  startPos: 1,
};

/** Типы объектов, которые получают позицию по умолчанию (панели). */
const PANEL_TYPES = new Set(['panel']);
/** Крепёж — по `arrangeFasteners`. */
const FASTENER_TYPES = new Set(['fastener']);
/** Сборки — по `arrangeAssemblies` (верхние СЕ номера получают всегда). */
const ASSEMBLY_TYPES = new Set(['asm', 'asmkit']);

const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const str = (v) => (v === undefined || v === null ? '' : String(v));

export function createArrangeApi({ model, host = {} } = {}) {
  const ArrangeAccuarcy = { hundredth: 'hundredth', tenth: 'tenth', thousandth: 'thousandth' };
  const ArrangeDesignationsAlgorithm = { simple: 'simple', strict: 'strict' };
  const ArrangeMode = { allObjects: 'allObjects', check: 'check', clear: 'clear', newObjects: 'newObjects' };
  const ArrangePositionsAlgorithm = { byMaterial: 'byMaterial', byOrder: 'byOrder' };

  /* ---------------- настройки ---------------- */

  /** Значения, которые можно принять из JSON (числа/строки/булевы). */
  function applyJson(options, data) {
    if (!data || typeof data !== 'object') return;
    for (const key of Object.keys(DEFAULTS)) {
      if (!(key in data)) continue;
      const v = data[key];
      const def = DEFAULTS[key];
      if (typeof def === 'number' && typeof v === 'number' && Number.isFinite(v)) options[key] = v;
      else if (typeof def === 'string' && typeof v === 'string') options[key] = v;
      else if (typeof def === 'boolean' && typeof v === 'boolean') options[key] = v;
    }
  }

  function makeOptions() {
    const options = { ...DEFAULTS };
    /* Настроек приложения Базиса в движке нет ⇒ применяются значения по
       умолчанию (вызов не падает — Lite_Check зовёт его без try/catch в
       примерах БазисЦентра). */
    options.LoadFromSettings = function LoadFromSettings() { /* no-op */ };
    options.LoadFromJSON = function LoadFromJSON(filename) {
      let text;
      try { text = host.readTextFile(str(filename)); }
      catch (e) { host.warn(`arrangePositions: не удалось прочитать ${filename}: ${e && e.message}`); return; }
      let data;
      try { data = JSON.parse(text); }
      catch (e) { host.warn(`arrangePositions: ${filename} — не JSON: ${e && e.message}`); return; }
      applyJson(options, data);
    };
    options.SaveToJSON = function SaveToJSON(filename) {
      const plain = {};
      for (const key of Object.keys(DEFAULTS)) plain[key] = options[key];
      try { host.writeTextFile(str(filename), JSON.stringify(plain, null, 2)); }
      catch (e) { host.warn(`arrangePositions: не удалось записать ${filename}: ${e && e.message}`); }
    };
    return options;
  }

  /* ---------------- обход модели ---------------- */

  /** Узлы в области расстановки: модель целиком, поддерево или список объектов. */
  function scopeNodes(list) {
    if (!list) return [];
    if (list === model.Model) return model.allNodes();
    const node = model.nodeOfArg(list);
    if (node) return model.descendants(node);
    if (Array.isArray(list)) {
      const out = [];
      for (const item of list) {
        const n = model.nodeOfArg(item);
        if (!n) continue;
        for (const d of model.descendants(n)) out.push(d);
      }
      return out;
    }
    return [];
  }

  /** Родитель → ребёнок (карта по дереву модели). */
  function parentMap(root) {
    const map = new Map();
    const visit = (n) => {
      for (const c of (n.children || [])) {
        if (!c) continue;
        map.set(c, n);
        visit(c);
      }
    };
    if (root) visit(root);
    return map;
  }

  /** Верхние сборки модели (СЕ) — по порядку дерева. */
  function topUnits(root) {
    const out = [];
    if (!root) return out;
    for (const c of (root.children || [])) {
      if (!c) continue;
      if (c.type === 'block' || c.type === 'asm' || c.type === 'asmkit') out.push(c);
    }
    return out;
  }

  /** Площадь панели для порядка (габарит × габарит; контур не нужен). */
  function areaOf(node) {
    const g = node.gsize;
    if (g && (g.x || g.y)) return Math.abs(num(g.x) * num(g.y));
    if (node.gmin && node.gmax) {
      return Math.abs((num(node.gmax.x) - num(node.gmin.x)) * (num(node.gmax.y) - num(node.gmin.y)));
    }
    return 0;
  }

  /** Ключ материала: имя + толщина (одинаковое имя при разной толщине — разные группы). */
  function materialKey(node) {
    const p = node.panel || {};
    const f = node.fast || {};
    const mat = PANEL_TYPES.has(node.type) ? str(p.mat) : str(f.mat);
    const thick = PANEL_TYPES.has(node.type) ? num(p.thickness, 16) : 0;
    return `${mat} ${thick}`;
  }

  /**
   * Порядок объектов внутри области: по алгоритму `arrangeAlgorithm`.
   * `byMaterial` — группами материала (порядок групп — по первому появлению),
   * внутри группы площадь по убыванию; `byOrder` — порядок дерева.
   */
  function orderNodes(nodes, algorithm) {
    if (algorithm !== ArrangePositionsAlgorithm.byMaterial) return nodes.slice();
    const groups = new Map();
    for (const n of nodes) {
      const key = materialKey(n);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(n);
    }
    const order = new Map(nodes.map((n, i) => [n, i]));
    const out = [];
    let groupIndex = 0;
    for (const group of groups.values()) {
      group.sort((a, b) => (areaOf(b) - areaOf(a)) || (order.get(a) - order.get(b)));
      out.push(...group);
      groupIndex++;
    }
    return out;
  }

  /* ---------------- обозначения ---------------- */

  /** Номер с ведущими нулями (`2` → «02»). */
  function pad(value, digits) {
    const n = Math.max(0, Math.trunc(num(value)));
    const s = String(n);
    return s.length >= digits ? s : '0'.repeat(digits - s.length) + s;
  }

  /** Префикс обозначения с учётом замены пробелов и спецсимволов. */
  function prefixOf(prefix, options) {
    let p = str(prefix);
    if (options.replaceSpace) p = p.replace(/\s/g, str(options.spaceRepStr));
    if (options.replaceSpec) p = p.replace(/[^\w.\-]/g, str(options.specRepStr));
    return p;
  }

  /* ---------------- расстановка ---------------- */

  function arrange(arranger) {
    const params = arranger.parameters || {};
    const options = params.options || makeOptions();
    const mode = str(params.arrangeMode) || ArrangeMode.allObjects;
    const root = model.rootNode();
    const nodes = scopeNodes(params.list);
    const parents = parentMap(root);
    const units = topUnits(root);
    const unitNumbers = new Map();
    units.forEach((u, i) => unitNumbers.set(u, i + 1));

    /** Сборка (СЕ), которой принадлежит объект; null — объект вне СЕ. */
    const unitOf = (node) => {
      let p = parents.get(node);
      while (p && p !== root) {
        if (unitNumbers.has(p)) return p;
        p = parents.get(p);
      }
      return null;
    };

    /** Объекты к расстановке: панели (+ крепёж/сборки по настройкам). */
    const wanted = [];
    for (const n of nodes) {
      const t = str(n.type);
      if (PANEL_TYPES.has(t)) { wanted.push({ node: n, kind: 'panel' }); continue; }
      if (FASTENER_TYPES.has(t)) {
        if (options.arrangeFasteners) wanted.push({ node: n, kind: 'fastener' });
        continue;
      }
      if (ASSEMBLY_TYPES.has(t)) {
        /* Верхние СЕ получают номер СЕ (ниже), вложенные сборки — позицию. */
        if (options.arrangeAssemblies && !unitNumbers.has(n)) wanted.push({ node: n, kind: 'assembly' });
      }
    }
    if (!options.arrangeObjectsFirst) wanted.reverse();

    const selected = params.selectedOnly ? new Set(model.selectionItems()) : null;
    const prefix = prefixOf(params.designationPrefix, options);
    if (selected) {
      for (let i = wanted.length - 1; i >= 0; i--) if (!selected.has(wanted[i].node)) wanted.splice(i, 1);
    }

    /* Режим clear — снять позиции и обозначения. */
    if (mode === ArrangeMode.clear) {
      for (const { node } of wanted) { node.artPos = ''; node.desig = ''; }
      for (const u of units) { u.artPos = ''; u.desig = ''; }
      if (root) { root.artPos = ''; root.desig = ''; }
      return true;
    }

    /* Группы областей нумерации: по СЕ (иерархическая расстановка) либо одна
       общая на весь список. */
    const scopes = [];
    if (options.recursivePositions) {
      for (const [u, number] of unitNumbers) {
        scopes.push({ unit: u, number, items: wanted.filter((w) => unitOf(w.node) === u) });
      }
      scopes.push({ unit: null, number: 0, items: wanted.filter((w) => !unitOf(w.node)) });
    } else {
      scopes.push({ unit: null, number: 0, items: wanted.slice() });
    }

    /* Порядок объектов и нумерация. */
    const plan = [];                       // [{node, position, designation}]
    let position = num(options.startPos, 1);
    for (const scope of scopes) {
      const items = options.recursivePositions
        ? scope.items
        : (scope === scopes[0] ? scope.items : []);
      if (!items.length) continue;
      const ordered = orderNodes(items.map((w) => w.node), options.arrangeAlgorithm);
      const byNode = new Map(items.map((w) => [w.node, w]));
      let groupPrev = null;
      for (const node of ordered) {
        const kind = byNode.get(node).kind;
        const matGroup = materialKey(node);
        if (options.posGap && groupPrev !== null && matGroup !== groupPrev) position += num(options.posGap);
        groupPrev = matGroup;
        plan.push({
          node, kind, position,
          designation: designationOf(options, scope.number, position, prefix),
        });
        position++;
      }
      if (!options.continueNumeration && options.recursivePositions) {
        position = num(options.startPos, 1);
      }
    }

    /* Режим newObjects — не трогаем уже расставленные объекты. */
    const toWrite = mode === ArrangeMode.newObjects
      ? plan.filter((p) => p.node.artPos === undefined || p.node.artPos === '')
      : plan;

    /* Режим check — ничего не пишем, только ищем конфликты. */
    if (mode === ArrangeMode.check) {
      const seen = new Map();
      for (const p of plan) {
        const key = p.designation || String(p.position);
        if (seen.has(key)) {
          arranger.errors.push({
            firstObject: model.objectOf(seen.get(key)),
            secondObject: model.objectOf(p.node),
            message: `обозначение ${key} встречается дважды`,
          });
        } else seen.set(key, p.node);
      }
      return arranger.errors.length === 0;
    }

    for (const p of toWrite) {
      p.node.artPos = p.position;
      p.node.desig = p.designation;
    }

    /* Номера СЕ и обозначения самих сборок + корень модели. */
    for (const [u, number] of unitNumbers) {
      u.artPos = number;
      u.desig = designationOf(options, number, 0, prefix);
    }
    if (root) {
      root.artPos = 0;
      root.desig = designationOf(options, 0, 0, prefix);
    }
    return true;
  }

  /** Обозначение объекта: `ПРЕФИКС.NN.PP` (иерархическая) или `ПРЕФИКС.PP`. */
  function designationOf(options, unitNumber, position, prefix) {
    const sep = str(options.separator);
    const objDigits = Math.max(0, Math.trunc(num(options.objectDigitsCount, 2)));
    const unitDigits = Math.max(0, Math.trunc(num(options.assemblyUnitDigitsCount, 2)));
    const pos = pad(position, objDigits);
    if (!options.recursivePositions) return `${prefix}${sep}${pos}`;
    return `${prefix}${sep}${pad(unitNumber, unitDigits)}${sep}${pos}`;
  }

  /* ---------------- расстановщик ---------------- */

  function NewArranger(parameters) {
    const params = {
      arrangeMode: ArrangeMode.allObjects,
      designationPrefix: '',
      list: model.Model,
      options: makeOptions(),
      selectedOnly: false,
    };
    if (parameters && typeof parameters === 'object') {
      for (const key of ['arrangeMode', 'designationPrefix', 'list', 'selectedOnly']) {
        if (parameters[key] !== undefined) params[key] = parameters[key];
      }
      if (parameters.options && typeof parameters.options === 'object') {
        applyJson(params.options, parameters.options);
      }
    }
    const arranger = {
      parameters: params,
      errors: [],
      ArrangeObjects() {
        try {
          return arrange(arranger) !== false;
        } catch (e) {
          arranger.errors.push({ firstObject: undefined, secondObject: undefined, message: String(e && e.message || e) });
          host.warn(`arrangePositions: ${e && e.message || e}`);
          return false;
        }
      },
    };
    return arranger;
  }

  return {
    NewArranger,
    ArrangeAccuarcy,
    ArrangeDesignationsAlgorithm,
    ArrangeMode,
    ArrangePositionsAlgorithm,
  };
}
