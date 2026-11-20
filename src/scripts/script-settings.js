// src/scripts/script-settings.js — настройки панелей скриптов (persist).
//
// Что хранится (один JSON в localStorage, ключ `bv.scripts.settings`):
//   * `scriptDir`   — выбранная папка скриптов (префикс, как он зашит в скриптах);
//   * `favorites`   — панель быстрого запуска: [{path, name, icon, order}];
//   * `scriptParams`— параметры скрипта (по пути): {path: {access: [{prefix, writable}]}};
//   * `mounts`      — подключённые папки: [{prefix, writable, kind}].
//
// Параметры скрипта — это ПАПКИ/ФАЙЛЫ, к которым скрипту нужен доступ на
// файловой системе (например, «Фасады_мастер.js» читает заказы из
// `E:\Работа\YandexDisk\bazis_import\ORD`). Выбранные пути запоминаются здесь,
// а `DirectoryHandle` — в IndexedDB (./directory-store.js), поэтому после
// перезагрузки страницы панель восстанавливает доступ одним кликом.
//
// Модуль не зависит от DOM: хранилище передаётся снаружи (в браузере —
// `localStorage`, в тестах — подставной объект).

const KEY = 'bv.scripts.settings';
const VERSION = 1;

const DEFAULTS = {
  version: VERSION,
  scriptDir: '',
  favorites: [],
  scriptParams: {},
  mounts: [],
  // кэш папки скриптов в OPFS (folder-snapshot); галочка в панели
  // переключает его на лету (mount.createMounts → snapshotEnabled)
  cacheFolder: true,
};

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

/** Привести произвольный объект к форме настроек (битые поля — отбрасываем). */
export function normalize(raw) {
  const out = clone(DEFAULTS);
  if (!raw || typeof raw !== 'object') return out;
  if (typeof raw.scriptDir === 'string') out.scriptDir = raw.scriptDir;
  if (raw.cacheFolder !== undefined) out.cacheFolder = !!raw.cacheFolder;
  if (Array.isArray(raw.favorites)) {
    out.favorites = raw.favorites
      .filter((f) => f && typeof f.path === 'string' && f.path)
      .map((f, i) => ({
        path: f.path,
        name: typeof f.name === 'string' && f.name ? f.name : f.path.split('/').pop(),
        // Пустая иконка — знак по умолчанию (SVG scriptFile в панели).
        // Старое сохранённое эмодзи мигрируем в пустое.
        icon: typeof f.icon === 'string' && f.icon !== '📜' ? f.icon : '',
        order: Number.isFinite(Number(f.order)) ? Number(f.order) : i,
      }));
  }
  if (raw.scriptParams && typeof raw.scriptParams === 'object') {
    for (const [path, p] of Object.entries(raw.scriptParams)) {
      if (!p || typeof p !== 'object') continue;
      const access = Array.isArray(p.access)
        ? p.access
          .filter((a) => a && typeof a.prefix === 'string' && a.prefix)
          .map((a) => ({ prefix: a.prefix, writable: a.writable !== false }))
        : [];
      out.scriptParams[path] = { access };
    }
  }
  if (Array.isArray(raw.mounts)) {
    out.mounts = raw.mounts
      .filter((m) => m && typeof m.prefix === 'string' && m.prefix)
      .map((m) => ({
        prefix: m.prefix,
        writable: m.writable !== false,
        kind: typeof m.kind === 'string' ? m.kind : 'data',
      }));
  }
  return out;
}

/**
 * @param {object} [opts] { storage } — объект с getItem/setItem (localStorage).
 * @returns API настроек: get/update/subscribe + операции с избранным и параметрами.
 */
export function createScriptSettings(opts = {}) {
  const storage = opts.storage || null;
  let state = load();
  const listeners = new Set();

  function load() {
    if (!storage || typeof storage.getItem !== 'function') return clone(DEFAULTS);
    try {
      const raw = storage.getItem(KEY);
      if (!raw) return clone(DEFAULTS);
      return normalize(JSON.parse(raw));
    } catch (e) {
      return clone(DEFAULTS);   // битые настройки — начинаем с нуля, а не падаем
    }
  }

  function persist() {
    if (!storage || typeof storage.setItem !== 'function') return false;
    try {
      storage.setItem(KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      return false;   // приватный режим/переполнение — работаем без persistence
    }
  }

  function notify() {
    for (const fn of listeners) { try { fn(state); } catch (e) { /* слушатель не роняет */ } }
  }

  function update(mutator) {
    const next = clone(state);
    mutator(next);
    state = normalize(next);
    persist();
    notify();
    return state;
  }

  const api = {
    /** Текущие настройки (копия). */
    get: () => clone(state),

    /** Изменить настройки (мутатор получает копию). */
    update,

    /** Подписаться на изменения; возвращает функцию отписки. */
    subscribe(fn) {
      if (typeof fn !== 'function') return () => {};
      listeners.add(fn);
      return () => listeners.delete(fn);
    },

    /** Заменить папку скриптов. */
    setScriptDir(prefix) {
      return update((s) => { s.scriptDir = prefix == null ? '' : String(prefix); });
    },

    /** Добавить скрипт в быстрый запуск (без дублей). */
    addFavorite(path, name, icon) {
      return update((s) => {
        if (s.favorites.some((f) => f.path === path)) return;
        s.favorites.push({
          path,
          name: name || path.split('/').pop(),
          icon: icon || '',
          order: s.favorites.length,
        });
      });
    },

    /** Убрать скрипт из быстрого запуска. */
    removeFavorite(path) {
      return update((s) => { s.favorites = s.favorites.filter((f) => f.path !== path); });
    },

    /** Переместить избранный скрипт (сдвиг на ±1) — сортировка панели. */
    moveFavorite(path, delta) {
      return update((s) => {
        const i = s.favorites.findIndex((f) => f.path === path);
        if (i < 0) return;
        const j = i + (delta < 0 ? -1 : 1);
        if (j < 0 || j >= s.favorites.length) return;
        const tmp = s.favorites[i];
        s.favorites[i] = s.favorites[j];
        s.favorites[j] = tmp;
        s.favorites.forEach((f, k) => { f.order = k; });
      });
    },

    /** Назначить иконку избранному скрипту. */
    setFavoriteIcon(path, icon) {
      return update((s) => {
        const hit = s.favorites.find((f) => f.path === path);
        if (hit) hit.icon = icon || '📜';
      });
    },

    /** Параметры скрипта (пустые, если их нет). */
    paramsOf(path) {
      const p = state.scriptParams[path];
      return p && Array.isArray(p.access) ? clone(p.access) : [];
    },

    /** Добавить/обновить путь доступа к параметрам скрипта (без дублей). */
    addAccess(path, prefix, writable) {
      return update((s) => {
        const p = s.scriptParams[path] || (s.scriptParams[path] = { access: [] });
        const key = String(prefix).toLowerCase();
        const hit = p.access.find((a) => a.prefix.toLowerCase() === key);
        if (hit) hit.writable = writable !== false;
        else p.access.push({ prefix: String(prefix), writable: writable !== false });
      });
    },

    /** Убрать путь доступа из параметров скрипта. */
    removeAccess(path, prefix) {
      return update((s) => {
        const p = s.scriptParams[path];
        if (!p) return;
        p.access = p.access.filter((a) => a.prefix.toLowerCase() !== String(prefix).toLowerCase());
      });
    },

    /** Запомнить/обновить подключённую папку (режим мог измениться). */
    rememberMount(prefix, writable, kind) {
      return update((s) => {
        const key = String(prefix).toLowerCase();
        const hit = s.mounts.find((m) => m.prefix.toLowerCase() === key);
        if (hit) {
          hit.writable = writable !== false;
          if (kind) hit.kind = kind;
        } else {
          s.mounts.push({ prefix: String(prefix), writable: writable !== false, kind: kind || 'data' });
        }
      });
    },

    /** Забыть подключённую папку. */
    forgetMount(prefix) {
      return update((s) => {
        s.mounts = s.mounts.filter((m) => m.prefix.toLowerCase() !== String(prefix).toLowerCase());
      });
    },
  };

  return api;
}