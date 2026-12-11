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
    if (entry.fileNameTemplate || entry.material || entry.enabled === false) out[pid] = entry;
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
    sheets: normalizeSheets(raw.sheets),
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
  return { groups, assignment };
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
    if (!storage || typeof storage.getItem !== 'function') return { groups: [], assignment: {} };
    try {
      const raw = storage.getItem(NESTING_GROUPS_KEY);
      return raw ? normalizeGroupsState(JSON.parse(raw)) : { groups: [], assignment: {} };
    } catch {
      return { groups: [], assignment: {} };
    }
  }
  function persist() {
    if (!storage || typeof storage.setItem !== 'function') return false;
    try {
      storage.setItem(NESTING_GROUPS_KEY, JSON.stringify({ version: 1, ...state }));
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
    return { ...base, configured: false, groupId: null, groupName: null, postprocessor: 'dxf', postprocessors: [], postSettings: {}, strategies: [...DEFAULT_STRATEGIES], spacing: 0, cutType: null, packAxis: 'optimal' };
  }
  const sheets = normalizeSheets(group.sheets);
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
    postSettings: JSON.parse(JSON.stringify(group.postSettings || {})),
    strategies: (group.strategies && group.strategies.length) ? [...group.strategies] : [...DEFAULT_STRATEGIES],
    packAxis: group.packAxis || 'optimal',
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
