// groups-store.js — группы настроек раскроя (этап 2 воркспейса, аналог
// листов/материалов+постов оригинала wm-nesting, адаптированный под WV).
// Чистый ESM без DOM: storage инжектируется (образец material-params.js).
//
// Хранение: localStorage bv.nesting.groups.v1 =
// {version:1, groups:[{id,name,postprocessor,kerf,spacing,trimMm,rotation,sheets}],
//  assignment:{materialKey: groupId|null}}
//
// Приоритет эффективного конфига материала:
//   группа (postprocessor/kerf/spacing/trimMm/rotation) >
//   локальные переопределения материала (bv.nesting.materials.v1) > база.
// Форматы листов: из группы, fallback — per-material (resolveMaterialParams).
// Материал без группы => configured:false и в раскрой не идёт.

import { resolveMaterialParams, materialKeyOf, ROTATIONS } from './material-params.js';
import { groupParts } from './group.js';

export const NESTING_GROUPS_KEY = 'bv.nesting.groups.v1';

// Значения — из экспортеров/постов wm-nesting (exporters: filato_csv,
// selco_xml; bazis — пост-онли стратегия БАЗИС; dxf — обычный экспорт).
// Постпроцессоры БАЗИСА (wm-nesting exporters): filato_csv, selco_xml.
// «Базис» отдельным постпроцессором НЕ является — это стратегия раскроя ниже;
// «обычный DXF» тоже не пост: DXF-карты отдаёт экспорт этапа 4 всегда.
export const POSTPROCESSORS = [
  { id: 'filato_csv', label: 'Filato' },
  { id: 'selco_xml', label: 'Selco' },
];
const POST_IDS = POSTPROCESSORS.map((p) => p.id);

/**
 * Приватные настройки постов группы (порт полей nzPostBody оригинала
 * wm-nesting templates/index.html:1649 — машина пишет файл по-своему).
 * В WV существенны для файлового экспорта: fileNameTemplate (шаблон имени
 * файла, конвертируется из %O-%M… оригинала) и material (имя материала
 * в файле поста). enabled храним для совместимости схемы оригинала;
 * фактическое включение поста в группе — сам выбор чекбоксом.
 * output_dir/create_*_folder оригинала не переносим: WV отдаёт файлы
 * браузерной загрузкой/пикером папки, серверной ФС нет.
 * Общие числа пилы оригинала (NZ_COMMON_FIELDS: kerf/edge/limits) в WV —
 * kerf/spacing/trimMm группы выше; лимиты bazis-стратегии появятся с ней.
 */
export function normalizePostSettings(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const out = {};
  for (const pid of POST_IDS) {
    const p = raw[pid];
    if (!p || typeof p !== 'object') continue;
    const entry = {};
    if (p.fileNameTemplate != null || p.file_name_template != null) {
      entry.fileNameTemplate = String(p.fileNameTemplate ?? p.file_name_template).trim();
    }
    if (p.material != null) entry.material = String(p.material).trim();
    if ('enabled' in p) entry.enabled = !(p.enabled === false || p.enabled === 0 || p.enabled === '0');
    // nzPostBody оригинала: output_dir + папки заказа/материала (в WV — подпапки
    // выбранной папки сохранения; без пикера папки браузер качает плоско).
    if (p.outputDir != null || p.output_dir != null) {
      entry.outputDir = String(p.outputDir ?? p.output_dir).trim();
    }
    if ('createOrderFolder' in p || 'create_order_folder' in p) {
      entry.createOrderFolder = !!((p.createOrderFolder ?? p.create_order_folder) && String(p.createOrderFolder ?? p.create_order_folder) !== '0');
    }
    if ('createMaterialFolder' in p || 'create_material_folder' in p) {
      entry.createMaterialFolder = !!((p.createMaterialFolder ?? p.create_material_folder) && String(p.createMaterialFolder ?? p.create_material_folder) !== '0');
    }
    if (entry.fileNameTemplate || entry.material || entry.enabled === false || entry.outputDir || entry.createOrderFolder || entry.createMaterialFolder) out[pid] = entry;
  }
  return out;
}

// Стратегии раскроя (id совпадают с wm-nesting params.STRATEGIES и
// браузерными BROWSER_STRATEGIES). 'sparrow' в браузере — sparrow-lite:
// локальный поиск перестановок в духе sparrow, НЕ порт jagua-rs, поэтому
// подписи «(jagua-rs)» в UI нет.
export const NESTING_STRATEGIES = [
  { id: 'sparrow', label: 'Sparrow (локальный поиск)' },
  { id: 'extreme', label: 'Extreme Point' },
  { id: 'blf', label: 'BLF (NFP)' },
  { id: 'guillotine', label: 'Гильотина (2-stage saw)' },
  { id: 'linear', label: 'Линейный (1D)' },
];
const STRATEGY_IDS = NESTING_STRATEGIES.map((s) => s.id);
export const DEFAULT_STRATEGIES = ['sparrow', 'extreme', 'blf'];

// Движковые числа стратегий (порт params.py оригинала: seed — всем, variants
// для blf/extreme, time_limit_s — sparrow, allow_rotation — guillotine).
// jagua-специфика оригинала (workers/quadtree/free_rotation/exploration/
// compression) в sparrow-lite аналога не имеет — мёртвые поля не вешаем.
export const ENGINE_DEFAULTS = { seed: 0, variantsCount: 0, timeLimitS: 30, allowRotation: true };
export function normalizeEngine(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const num = (v, d) => (v == null || v === '' ? d : (Number.isFinite(Number(v)) ? Number(v) : d));
  return {
    seed: Math.max(0, Math.floor(num(s.seed, ENGINE_DEFAULTS.seed)) || 0),
    variantsCount: Math.max(0, Math.floor(num(s.variantsCount, 0)) || 0),
    timeLimitS: Math.max(0, num(s.timeLimitS, ENGINE_DEFAULTS.timeLimitS)),
    allowRotation: s.allowRotation === false ? false : true,
  };
}

// Общие числа пилы поста БАЗИСА (порт postsettings.py оригинала: COMMON_FIELDS
// + DEFAULTS из .cutconfig владельца). Filato/Selco — экспортёры БАЗИС-раскроя:
// критерии влияют на сам раскрой (solvers/bazis.py), а не на имя файла.
export const BAZIS_CRITERIA = [
  { id: 'kim', label: 'КИМ' },
  { id: 'size_setups', label: 'установки размеров' },
  { id: 'turns', label: 'повороты' },
  { id: 'cuts', label: 'число резов' },
  { id: 'cut_len', label: 'длина резов' },
  { id: 'sheets', label: 'карты' },
  { id: 'offcuts', label: 'обрезки' },
];
export const BAZIS_CRITERIA_IDS = BAZIS_CRITERIA.map((c) => c.id);
export const BAZIS_SORTS = [
  { id: 'auto', label: 'Авто — лучший по критериям' },
  { id: 'height_desc', label: 'Широкие первыми (FFD)' },
  { id: 'height_asc', label: 'Узкие первыми' },
  { id: 'area_desc', label: 'По площади детали' },
  { id: 'length_desc', label: 'По длине вдоль полосы' },
  { id: 'count_desc', label: 'По количеству одинаковых' },
  { id: 'wide_last', label: 'Широкая полоса последней' },
];
export const BAZIS_FIRST_CUTS = [
  { id: 'auto', label: 'Авто — как выгоднее' },
  { id: 'y', label: 'Полосы (первый рез вдоль Y)' },
  { id: 'x', label: 'Колонки (первый рез вдоль X)' },
];
export const SAW_DEFAULTS = {
  maxStripLen: 3000, maxPanelSize: 3200, maxCutLen: 3200, maxTurns: 99,
  variantsCount: 6, criteria: [...BAZIS_CRITERIA_IDS], bazisSort: 'auto',
  firstCut: 'y', glueWidth: 0, glueAllowance: 10, minOffcutLen: 400, minOffcutWidth: 80,
};

/** Нормализация saw-настроек группы; отсутствующие поля — DEFAULTS оригинала,
 *  явный null у maxTurns = без ограничения (∞), у лимитов null = 0 (без лимита). */
export function normalizeSaw(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const lim = (v, d) => (v === undefined ? d : (v == null ? 0 : (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d)));
  const crit = [];
  for (const id of Array.isArray(s.criteria) ? s.criteria : []) {
    if (BAZIS_CRITERIA_IDS.includes(id) && !crit.includes(id)) crit.push(id);
  }
  for (const id of BAZIS_CRITERIA_IDS) if (!crit.includes(id)) crit.push(id);
  return {
    maxStripLen: lim(s.maxStripLen, SAW_DEFAULTS.maxStripLen),
    maxPanelSize: lim(s.maxPanelSize, SAW_DEFAULTS.maxPanelSize),
    maxCutLen: lim(s.maxCutLen, SAW_DEFAULTS.maxCutLen),
    maxTurns: s.maxTurns === undefined ? SAW_DEFAULTS.maxTurns : (s.maxTurns == null ? null : (Number.isFinite(Number(s.maxTurns)) && Number(s.maxTurns) >= 0 ? Math.floor(Number(s.maxTurns)) : SAW_DEFAULTS.maxTurns)),
    variantsCount: Math.max(1, Math.floor(Number(s.variantsCount)) || SAW_DEFAULTS.variantsCount),
    criteria: crit,
    bazisSort: BAZIS_SORTS.some((x) => x.id === s.bazisSort) ? s.bazisSort : 'auto',
    firstCut: BAZIS_FIRST_CUTS.some((x) => x.id === s.firstCut) ? s.firstCut : 'y',
    glueWidth: lim(s.glueWidth, SAW_DEFAULTS.glueWidth),
    glueAllowance: lim(s.glueAllowance, SAW_DEFAULTS.glueAllowance),
    minOffcutLen: lim(s.minOffcutLen, SAW_DEFAULTS.minOffcutLen),
    minOffcutWidth: lim(s.minOffcutWidth, SAW_DEFAULTS.minOffcutWidth),
  };
}

const numOr = (v, fallback) => {
  if (v == null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

export function normalizeSheets(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const s of arr) {
    const w = Number(s && s.w);
    const h = Number(s && s.h);
    if (w > 0 && h > 0) out.push({ w, h });
  }
  return out;
}

export function normalizeGroup(raw, fallbackId) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || fallbackId || '').trim();
  if (!id) return null;
  return {
    id,
    name: String(raw.name || 'Группа').trim() || 'Группа',
    // null = не задано группой -> fallback на переопределение/базу
    postprocessors: (() => {
      const fromArr = Array.isArray(raw.postprocessors) ? raw.postprocessors.filter((x) => POST_IDS.includes(x)) : [];
      if (fromArr.length) return [...new Set(fromArr)];
      // легаси: одиночный postprocessor (filato/selco — сохранить; bazis/dxf — отбросить)
      return POST_IDS.includes(raw.postprocessor) ? [raw.postprocessor] : [];
    })(),
    strategies: Array.isArray(raw.strategies)
      ? [...new Set(raw.strategies.filter((x) => STRATEGY_IDS.includes(x)))]
      : [],
    kerf: numOr(raw.kerf, null),
    spacing: numOr(raw.spacing, null),
    trimMm: numOr(raw.trimMm ?? raw.trim_mm, null),
    rotation: ROTATIONS.includes(raw.rotation) ? raw.rotation : null,
    // Приватные настройки выбранных постов (шаблон имени файла/материал),
    // см. normalizePostSettings; пустой объект — дефолты экспорта.
    postSettings: normalizePostSettings(raw.postSettings),
    // Тип кроя группы: null — по кромкам детали (Базис clip/allow, как раньше),
    // 'finish' — чистовой (деталь в точный размер), 'rough' — черновой (минус кромка).
    cutType: raw.cutType === 'finish' || raw.cutType === 'rough' ? raw.cutType : null,
    // Ось формирования раскроя: 'x'/'y' — укладка преимущественно вдоль оси,
    // 'optimal' — перебрать обе и взять лучшую; null — оптимально (дефолт).
    packAxis: raw.packAxis === 'x' || raw.packAxis === 'y' || raw.packAxis === 'optimal' ? raw.packAxis : null,
    saw: normalizeSaw(raw.saw),
    engine: normalizeEngine(raw.engine),
    sheets: normalizeSheets(raw.sheets),
  };
}

/** Цеховые настройки (этап 2): приватные настройки постов + общие числа пилы
 *  БАЗИСА + движок стратегий. В оригинале это отдельные сущности (posts/
 *  bazis_settings), а не часть группы: пост настраивается один раз и
 *  назначается группам. sawSet/engineSet — приоритет над легаси-настройками
 *  группы (кто задан позже явной правкой, тот и действует). */
export function normalizeShop(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    saw: normalizeSaw(s.saw),
    sawSet: !!s.sawSet,
    engine: normalizeEngine(s.engine),
    engineSet: !!s.engineSet,
    posts: normalizePostSettings(s.posts || {}),
  };
}

export function normalizeGroupsState(raw) {
  const groups = [];
  const seen = new Set();
  for (const g of (raw && raw.groups) || []) {
    const ng = normalizeGroup(g);
    if (ng && !seen.has(ng.id)) { seen.add(ng.id); groups.push(ng); }
  }
  const assignment = {};
  const src = (raw && raw.assignment) || {};
  if (src && typeof src === 'object') {
    for (const [k, v] of Object.entries(src)) {
      if (k && v && seen.has(String(v))) assignment[k] = String(v);
    }
  }
  return { groups, assignment, shop: normalizeShop(raw && raw.shop) };
}

/**
 * Стор групп настроек. opts {storage, idgen} — idgen для тестов/детерминизма,
 * по умолчанию `g<ts36><n>`.
 */
export function createGroupsStore(opts = {}) {
  const storage = opts.storage || null;
  let seq = 0;
  const idgen = typeof opts.idgen === 'function'
    ? opts.idgen
    : () => `g${Date.now().toString(36)}${(seq += 1)}`;
  const listeners = new Set();
  let state = load();

  function load() {
    if (!storage || typeof storage.getItem !== 'function') return { groups: [], assignment: {}, shop: normalizeShop(null) };
    try {
      const txt = storage.getItem(NESTING_GROUPS_KEY);
      if (!txt) return { groups: [], assignment: {}, shop: normalizeShop(null) };
      const raw = JSON.parse(txt);
      // v1→v2: форматы листов в старых группах писались полями «ширина×высота» —
      // лист 2800×2070 (высота×ширина у владельца) лёг ландшафтом {w:2800,h:2070}.
      // Канонический формат {w: ширина X, h: высота Y}: ландшафтные записи
      // переворачиваем один раз (портретные из базы/fallback не трогаем).
      if ((Number(raw.version) || 0) < 2) {
        for (const g of raw.groups || []) {
          if (!Array.isArray(g.sheets)) continue;
          g.sheets = g.sheets.map((s) => {
            const w = Number(s && s.w); const h = Number(s && s.h);
            return w > 0 && h > 0 && h < w && !(w === 2440 && h === 1220) ? { w: h, h: w } : s;
          });
        }
      }
      return normalizeGroupsState(raw);
    } catch {
      return { groups: [], assignment: {}, shop: normalizeShop(null) };
    }
  }
  function persist() {
    if (!storage || typeof storage.setItem !== 'function') return false;
    try {
      storage.setItem(NESTING_GROUPS_KEY, JSON.stringify({ version: 2, ...state }));
      return true;
    } catch { return false; }
  }
  function notify() {
    for (const fn of listeners) {
      try { fn(api.get()); } catch { /* слушатель не роняет стор */ }
    }
  }
  function commit() { persist(); notify(); }

  const api = {
    get: () => JSON.parse(JSON.stringify(state)),
    groups: () => state.groups.map((g) => ({ ...g, sheets: normalizeSheets(g.sheets) })),
    groupFor: (materialKey) => {
      const gid = state.assignment[materialKey];
      return gid ? (state.groups.find((g) => g.id === gid) || null) : null;
    },
    assignment: () => ({ ...state.assignment }),
    subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    getShop: () => JSON.parse(JSON.stringify(normalizeShop(state.shop))),
    updateShopSaw(patch = {}) {
      state.shop = normalizeShop(state.shop);
      state.shop.saw = normalizeSaw({ ...state.shop.saw, ...patch });
      state.shop.sawSet = true;
      commit();
      return api.getShop();
    },
    updateShopEngine(patch = {}) {
      state.shop = normalizeShop(state.shop);
      state.shop.engine = normalizeEngine({ ...state.shop.engine, ...patch });
      state.shop.engineSet = true;
      commit();
      return api.getShop();
    },
    updateShopPost(pid, patch = {}) {
      if (!POST_IDS.includes(pid)) return api.getShop();
      state.shop = normalizeShop(state.shop);
      const merged = normalizePostSettings({ [pid]: { ...(state.shop.posts[pid] || {}), ...patch } });
      if (merged[pid]) state.shop.posts[pid] = merged[pid];
      else delete state.shop.posts[pid];
      commit();
      return api.getShop();
    },
    createGroup(name, patch = {}) {
      const g = normalizeGroup({
        id: idgen(),
        name: name || 'Новая группа',
        postprocessor: 'dxf', postprocessors: [], strategies: [...DEFAULT_STRATEGIES],
        kerf: 4, spacing: 0, trimMm: 10, rotation: 'free', sheets: [],
        ...patch,
      });
      if (!g) return null;
      state.groups.push(g);
      commit();
      return { ...g, sheets: [...g.sheets] };
    },
    updateGroup(id, patch = {}) {
      const i = state.groups.findIndex((g) => g.id === id);
      if (i < 0) return null;
      const merged = normalizeGroup({ ...state.groups[i], ...patch, id });
      if (!merged) return null;
      state.groups[i] = merged;
      commit();
      return { ...merged, sheets: [...merged.sheets] };
    },
    renameGroup(id, name) {
      return api.updateGroup(id, { name: String(name || '').trim() || 'Группа' });
    },
    removeGroup(id) {
      state.groups = state.groups.filter((g) => g.id !== id);
      for (const k of Object.keys(state.assignment)) {
        if (state.assignment[k] === id) delete state.assignment[k];
      }
      commit();
      return api.get();
    },
    /** Назначить материал в группу; groupId=null — снять назначение. */
    assign(materialKey, groupId) {
      if (!materialKey) return api.get();
      if (groupId == null || groupId === '') delete state.assignment[materialKey];
      else if (state.groups.some((g) => g.id === groupId)) state.assignment[materialKey] = groupId;
      else return api.get();
      commit();
      return api.get();
    },
  };
  return api;
}

function groupsStateOf(storeOrState) {
  if (!storeOrState) return { groups: [], assignment: {} };
  if (typeof storeOrState.get === 'function' && typeof storeOrState.groupFor === 'function') {
    return storeOrState.get();
  }
  return normalizeGroupsState(storeOrState);
}

/**
 * Эффективные параметры материала детали с приоритетом
 * группа > локальные переопределения > база (resolveMaterialParams).
 * Без группы (или группа исчезла) => configured:false; параметры базы всё
 * равно посчитаны (для seed форматов), но в запрос такой материал не идёт.
 */
export function effectiveMaterialParams(part, db, overrides, groupsStore) {
  const base = resolveMaterialParams(part, db, overrides);
  const st = groupsStateOf(groupsStore);
  const gid = st.assignment[base.key] || null;
  const group = gid ? st.groups.find((g) => g.id === gid) || null : null;
  if (!group) {
    return { ...base, configured: false, groupId: null, groupName: null, postprocessor: 'dxf', postprocessors: [], postSettings: {}, strategies: [...DEFAULT_STRATEGIES], spacing: 0, cutType: null, packAxis: 'optimal', saw: normalizeSaw(null), engine: normalizeEngine(null) };
  }
  const sheets = normalizeSheets(group.sheets);
  const shop = normalizeShop(st.shop);
  const mergedPostSettings = {};
  for (const pid of POST_IDS) {
    const m = { ...(shop.posts[pid] || {}), ...((group.postSettings || {})[pid] || {}) };
    if (Object.keys(m).length) mergedPostSettings[pid] = m;
  }
  return {
    ...base,
    sheets: sheets.length ? sheets.map((s) => ({ ...s })) : base.sheets,
    sheetSource: sheets.length ? 'group' : base.sheetSource,
    trimMm: group.trimMm != null ? group.trimMm : base.trimMm,
    kerf: group.kerf != null ? group.kerf : base.kerf,
    spacing: group.spacing != null ? group.spacing : 0,
    rotation: group.rotation || base.rotation,
    postprocessor: (group.postprocessors && group.postprocessors[0]) || 'dxf',
    postprocessors: [...(group.postprocessors || [])],
    postSettings: normalizePostSettings(mergedPostSettings),
    strategies: (group.strategies && group.strategies.length) ? [...group.strategies] : [...DEFAULT_STRATEGIES],
    packAxis: group.packAxis || 'optimal',
    saw: shop.sawSet ? shop.saw : normalizeSaw(group.saw),
    engine: shop.engineSet ? shop.engine : normalizeEngine(group.engine),
    cutType: group.cutType || null,
    configured: (sheets.length ? sheets : base.sheets).length > 0,
    groupId: group.id,
    groupName: group.name,
  };
}

/**
 * Материалы из деталей с эффективными параметрами (для этапов 2–3):
 * groupParts по ключу материала, params заменены на эффективные.
 * @returns {Array<{key,params,parts,instances,qty,blankArea,groupId,configured}>}
 */
export function materialsOfParts(parts, db, overrides, groupsStore) {
  const paramsByKey = new Map();
  for (const part of parts || []) {
    const p = effectiveMaterialParams(part, db, overrides, groupsStore);
    if (!paramsByKey.has(p.key)) paramsByKey.set(p.key, p);
  }
  return groupParts(parts, paramsByKey).map((g) => ({
    ...g,
    groupId: g.params.groupId,
    configured: Boolean(g.params.configured),
  }));
}

/** Ключ материала детали (реэкспорт для потребителей воркспейса). */
export { materialKeyOf };
