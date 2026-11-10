// mattex.js — мост «материал панели → текстура/цвет» на стороне браузера.
//
// Карта готовится инструментом tools/mat-tex.mjs (пишет public/materials-tex.json):
//   { generated, root, entries: { "<нормализованное имя>": {tex, color, hasTexture, source} } }
// Здесь — только чтение и поиск; ни node:-API, ни console.log.
//
// Пример:
//   const map = await loadMaterialMap();          // '/materials-tex.json'
//   const m = resolveMaterial(map, panel.mat);     // {url, color, name}
//   if (m.url) tex = loader.load(m.url); else mat.color = new THREE.Color(m.color || DEFAULT_COLOR);

/** Цвет по умолчанию для листовых (как в build.js). */
export const DEFAULT_COLOR = '#b8a89a';

/** Нормализация ключа материала: trim + схлопывание пробелов + lower. */
export function normalizeName(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .replace(/\u00a0/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/** Путь карты → URL: абсолютные пути и file:// не трогаем, остальное — от корня сайта. */
function texUrl(tex, root) {
  if (!tex) return null;
  const t = String(tex).replace(/\\/g, '/');
  // абсолютный путь Windows → раздаём через dev-сервер /tex/<закодированный путь>
  if (/^[A-Za-z]:\//.test(t)) return '/tex/' + encodeURIComponent(String(tex).replace(/\\/g, '/'));
  if (t.startsWith('/') || /^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return t;
  const r = String(root || '').replace(/^\/+|\/+$/g, '');
  if (r && !t.startsWith(r + '/')) return '/' + r + '/' + t;
  return '/' + t;
}

/**
 * Загрузка карты материалов. Отсутствующий или битый файл — НЕ ошибка:
 * возвращается пустая карта.
 * @returns {Promise<{entries:Object, byName:Map<string,Object>, root:string}>}
 */
export async function loadMaterialMap(url = '/materials-tex.json') {
  const empty = { entries: {}, byName: new Map(), root: '' };
  let res;
  try {
    res = await fetch(url);
  } catch {
    return empty;
  }
  if (!res || !res.ok) return empty;
  let json;
  try {
    json = await res.json();
  } catch {
    return empty;
  }
  const entries = (json && json.entries) || {};
  const byName = new Map();
  for (const k of Object.keys(entries)) {
    const e = entries[k];
    if (e) byName.set(normalizeName(k), e);
  }
  return { entries, byName, root: (json && json.root) || '' };
}

/**
 * Поиск материала по имени.
 * @returns {{url:string|null, color:string|null, name:string}} name — исходное имя (обрезанное).
 */
export function resolveMaterial(map, name) {
  const raw = name === null || name === undefined ? '' : String(name).trim();
  const key = normalizeName(name);
  const byName = map && map.byName ? map.byName : null;
  const e = byName ? byName.get(key) : null;
  if (!e) return { url: null, color: null, name: raw };
  const url = e.hasTexture && e.tex ? texUrl(e.tex, map && map.root) : null;
  return { url, color: e.color || null, name: raw };
}
