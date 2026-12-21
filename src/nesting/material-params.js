// material-params.js — параметры раскроя по материалу детали (фазы N2/N3
// docs/agents/nesting-cam-plan.md). Чистый ESM без DOM: база материалов
// приходит аргументом (loadMaterials() или сырой JSON публикации), хранилище
// локальных переопределений инжектируется (в браузере — localStorage).
//
// Резолв строки базы (материал детали -> строка public/db/materials.json) —
// тот же, что у сметы (src/draw/estimate.js: normalizeDb/buildIndex/matchRow,
// матч по артикулу/имени + толщина-тайбрейк, только листовой тип '2').
// Конвенция размеров (владелец): первый размер — высота (Y, вверх),
// второй — ширина (X, вправо). Формат листа всегда {w: ширина X, h: высота Y}.
// Из строки базы берём WIDTH x LENGTH (ЛДСП: высота LENGTH=2800, ширина
// WIDTH=2070); нет строки/размеров — fallback {w:1220, h:2440}.

import { normalizeDb, rowGet, buildIndex, matchRow } from '../draw/estimate.js';
import { lookupKeys, normalizeName } from '../mattex.js';

export const NESTING_MATERIALS_KEY = 'bv.nesting.materials.v1';
export const FALLBACK_SHEET = { w: 1220, h: 2440 };
export const DEFAULT_TRIM_MM = 10;
export const DEFAULT_KERF_MM = 4;
export const ROTATIONS = ['free', 'grain', 'fixed'];

const num = (v) => {
  const n = Number(typeof v === 'string' ? v.replace(',', '.') : v);
  return Number.isFinite(n) ? n : 0;
};
const clean = (v) => String(v == null ? '' : v).split(/[\r\n]/)[0].replace(/\v/g, ' ').trim();
const fmtThick = (v) => String(Math.round((num(v) || 0) * 100) / 100);

/** Артикул детали: явный matArt, иначе вторая строка «Имя\rАртикул». */
export function partArticle(part) {
  if (part && part.matArt) return String(part.matArt).trim();
  const lines = String((part && part.material) || '').split(/[\r\n]/);
  return (lines[1] || '').trim();
}

/** Имя материала без артикульной части («Имя\rАртикул» -> «Имя»). */
export function partMaterialName(part) {
  return clean(part && part.material);
}

/**
 * Ключ материала раскроя: артикул, если есть, иначе нормализованное имя;
 * толщина всегда в ключе — один декор разной толщины кроится с разных листов.
 */
export function materialKeyOf(part) {
  const th = fmtThick(part && part.thickness);
  const art = normalizeName(partArticle(part));
  if (art) return `art:${art}|t${th}`;
  const keys = lookupKeys(partMaterialName(part));
  const nameKey = keys[0] || normalizeName(partMaterialName(part));
  return `name:${nameKey}|t${th}`;
}

/**
 * Формат листа из строки базы, канонически {w: WIDTH, h: LENGTH}:
 * w — ширина вдоль X, h — высота вдоль Y (первый размер — высота).
 * Строка-массив требует db (карту полей) вторым аргументом; строка-объект
 * читается по именам полей. Нет положительных размеров — null.
 */
export function sheetFormatOfDbRow(row, db) {
  if (!row) return null;
  let length;
  let width;
  if (Array.isArray(row)) {
    const norm = normalizeDb(db);
    if (!norm) return null;
    length = num(rowGet(norm, row, 'LENGTH'));
    width = num(rowGet(norm, row, 'WIDTH'));
  } else {
    length = num(row.LENGTH ?? row.length);
    width = num(row.WIDTH ?? row.width);
  }
  return length > 0 && width > 0 ? { w: width, h: length } : null;
}

// Индекс базы строим один раз на её rows (loadMaterials кэширует объект,
// сырой JSON в тестах — новый объект с теми же rows).
const indexCache = new WeakMap();
function dbWithIndex(dbInput) {
  const db = normalizeDb(dbInput);
  if (!db) return { db: null, idx: null };
  let cached = indexCache.get(db.rows);
  if (!cached || cached.db !== db) {
    cached = { db, idx: buildIndex(db) };
    indexCache.set(db.rows, cached);
  }
  return cached;
}

function normSheets(arr) {
  if (!Array.isArray(arr)) return null;
  const out = [];
  for (const s of arr) {
    const w = num(s && s.w);
    const h = num(s && s.h);
    if (w > 0 && h > 0) out.push({ w, h });
  }
  return out.length ? out : null;
}

/** Нормализация направления текстуры: 0=default, 1=горизонтально, 2=вертикально, 3=произвольное. */
export function parseTexOrientation(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'string') {
    if (/vert/i.test(v)) return 2;
    if (/horiz/i.test(v)) return 1;
  }
  const n = Number(v);
  return [0, 1, 2, 3].includes(n) ? n : null;
}

/** Направление текстуры листа из строки базы (TEXTURE_ORIENTATION). */
export function texOfDbRow(row, db) {
  if (!row) return null;
  if (Array.isArray(row)) {
    const norm = normalizeDb(db);
    if (!norm) return null;
    return parseTexOrientation(rowGet(norm, row, 'TEXTURE_ORIENTATION'));
  }
  return parseTexOrientation(row.TEXTURE_ORIENTATION ?? row.textureOrientation);
}

function normOverride(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const out = {};
  const sheets = normSheets(raw.sheets);
  if (sheets) out.sheets = sheets;
  if (Number.isFinite(Number(raw.trimMm)) && raw.trimMm !== '' && raw.trimMm != null) {
    const v = Number(raw.trimMm);
    if (v >= 0) out.trimMm = v;
  }
  if (Number.isFinite(Number(raw.kerf)) && raw.kerf !== '' && raw.kerf != null) {
    const v = Number(raw.kerf);
    if (v >= 0) out.kerf = v;
  }
  if (ROTATIONS.includes(raw.rotation)) out.rotation = raw.rotation;
  const tex = parseTexOrientation(raw.tex);
  if (tex != null) out.tex = tex;
  return out;
}

/** Привести сырьё хранилища к карте {materialKey: override}. */
export function normalizeOverrides(raw) {
  const src = raw && typeof raw === 'object' ? (raw.materials || raw) : {};
  const out = {};
  if (src && typeof src === 'object') {
    for (const [key, value] of Object.entries(src)) {
      const o = normOverride(value);
      if (key && Object.keys(o).length) out[key] = o;
    }
  }
  return out;
}

/**
 * Локальные переопределения параметров раскроя по материалу (образец —
 * src/scripts/script-settings.js): один JSON в инжектируемом storage под
 * ключом bv.nesting.materials.v1. Поле переопределения заменяет дефолт
 * целиком; пустой список форматов недопустим (normSheets -> fallback на БД).
 */
export function createMaterialOverrides(opts = {}) {
  const storage = opts.storage || null;
  const listeners = new Set();
  let state = load();

  function load() {
    if (!storage || typeof storage.getItem !== 'function') return {};
    try {
      const raw = storage.getItem(NESTING_MATERIALS_KEY);
      return raw ? normalizeOverrides(JSON.parse(raw)) : {};
    } catch {
      return {}; // битые настройки — начинаем с нуля, а не падаем
    }
  }

  function persist() {
    if (!storage || typeof storage.setItem !== 'function') return false;
    try {
      storage.setItem(NESTING_MATERIALS_KEY, JSON.stringify({ version: 1, materials: state }));
      return true;
    } catch {
      return false;
    }
  }

  function notify() {
    for (const fn of listeners) {
      try { fn(structuredCloneSafe(state)); } catch { /* слушатель не роняет */ }
    }
  }

  const api = {
    /** Вся карта переопределений (копия). */
    get: () => JSON.parse(JSON.stringify(state)),
    /** Переопределение одного материала ({} если нет). */
    getFor: (key) => (state[key] ? JSON.parse(JSON.stringify(state[key])) : {}),
    /** Подписка на изменения; возвращает отписку. */
    subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /**
     * Применить патч к материалу: присутствующие поля заменяют прежние,
     * null/пустой список — снимает поле (возврат к дефолту базы).
     */
    setMaterial(key, patch) {
      if (!key || !patch || typeof patch !== 'object') return api.get();
      const next = { ...(state[key] || {}) };
      if ('sheets' in patch) {
        const sheets = normSheets(patch.sheets);
        if (sheets) next.sheets = sheets;
        else delete next.sheets;
      }
      if ('trimMm' in patch) {
        const v = Number(patch.trimMm);
        if (patch.trimMm != null && Number.isFinite(v) && v >= 0) next.trimMm = v;
        else delete next.trimMm;
      }
      if ('kerf' in patch) {
        const v = Number(patch.kerf);
        if (patch.kerf != null && Number.isFinite(v) && v >= 0) next.kerf = v;
        else delete next.kerf;
      }
      if ('rotation' in patch) {
        if (ROTATIONS.includes(patch.rotation)) next.rotation = patch.rotation;
        else delete next.rotation;
      }
      if ('tex' in patch) {
        const tex = parseTexOrientation(patch.tex);
        if (tex != null) next.tex = tex;
        else delete next.tex;
      }
      if (Object.keys(next).length) state[key] = next;
      else delete state[key];
      persist();
      notify();
      return api.get();
    },
    /** Снять все переопределения материала. */
    removeMaterial(key) {
      delete state[key];
      persist();
      notify();
      return api.get();
    },
  };
  return api;
}

function structuredCloneSafe(v) {
  return JSON.parse(JSON.stringify(v));
}

function overrideFor(key, overrides) {
  if (!overrides) return {};
  if (typeof overrides.getFor === 'function') return normOverride(overrides.getFor(key));
  if (overrides.materials && typeof overrides.materials === 'object') {
    return normOverride(overrides.materials[key]);
  }
  if (overrides[key] && typeof overrides[key] === 'object') return normOverride(overrides[key]);
  // Прямой патч одного материала: {sheets|trimMm|kerf|rotation|tex}
  if ('sheets' in overrides || 'trimMm' in overrides || 'kerf' in overrides || 'rotation' in overrides || 'tex' in overrides) {
    return normOverride(overrides);
  }
  return {};
}

/** Поворот по умолчанию из зерна детали: tex 1|2 — по зерну, иначе свободный. */
export function defaultRotationOfPart(part) {
  const tex = Number(part && part.tex) || 0;
  return tex === 1 || tex === 2 ? 'grain' : 'free';
}

/**
 * Параметры раскроя материала детали: дефолты из строки базы (+ локальный
 * оверрайд по ключу материала поверх). db — результат loadMaterials() или
 * сырой JSON публикации; overrides — карта/стор createMaterialOverrides/патч.
 * @returns {{key:string,name:string,matArt:string,thickness:number,
 *            sheets:Array<{w:number,h:number}>,sheetSource:string,
 *            trimMm:number,kerf:number,rotation:string}}
 */
export function resolveMaterialParams(part, db, overrides) {
  const key = materialKeyOf(part);
  const name = partMaterialName(part);
  const matArt = partArticle(part);
  const thickness = num(part && part.thickness);
  const override = overrideFor(key, overrides);

  let sheets = null;
  let sheetSource = 'fallback';
  let dbTex = null;
  if (db) {
    const { db: norm, idx } = dbWithIndex(db);
    if (norm && idx) {
      const match = matchRow(norm, idx, { name, article: matArt, thick: thickness, types: ['2'] });
      if (match.row) {
        dbTex = texOfDbRow(match.row, norm);
        const fmt = sheetFormatOfDbRow(match.row, norm);
        if (fmt) {
          sheets = [fmt];
          sheetSource = 'db';
        }
      }
    }
  }
  if (!sheets) sheets = [{ ...FALLBACK_SHEET }];
  if (override.sheets) {
    sheets = override.sheets.map((s) => ({ ...s }));
    sheetSource = 'override';
  }
  // TEXTURE_ORIENTATION пуст во всех базах материалов (~131 879 NULL,
  // решение владельца 21.12): зерно листа берём из tex панели .b3d
  // (parts-json.js уже читает его 100% совпадением с XML-эталоном).
  // Если tex панели отсутствует (0) — дефолт vertical=2.
  let tex;
  let texSource;
  if (override.tex != null) {
    tex = override.tex;
    texSource = 'override';
  } else if (dbTex != null) {
    tex = dbTex;
    texSource = 'db';
  } else {
    const panelTex = Number(part && part.tex) || 0;
    tex = panelTex !== 0 ? panelTex : 2;
    texSource = 'panel';
  }
  // Текстура листа горизонтальная (tex=1): зерно вдоль ширины X, поэтому
  // автоматические форматы (база/fallback, записанные в вертикальной
  // ориентации высота×ширина) разворачиваются. Форматы из override —
  // вручную введённые w×h — НЕ трогаем: их ориентация задана пользователем.
  if (tex === 1 && sheetSource !== 'override') {
    sheets = sheets.map((s) => ({ w: s.h, h: s.w }));
  }

  return {
    key,
    name,
    matArt,
    thickness,
    sheets,
    sheetSource,
    trimMm: override.trimMm != null ? override.trimMm : DEFAULT_TRIM_MM,
    kerf: override.kerf != null ? override.kerf : DEFAULT_KERF_MM,
    rotation: override.rotation || defaultRotationOfPart(part),
    tex,
    texSource,
  };
}
