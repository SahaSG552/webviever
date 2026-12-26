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

/**
 * Ключи поиска материала: основной, без «ё» и без пробелов.
 *
 * Базы Базиса и корпус пишут одно и то же по-разному:
 * «ЛДСП 25мм U899 ST9 Нежный чёрный» ↔ «ЛДСП 25мм U899 ST9 Нежный черный»,
 * «ЛДСП 16мм» ↔ «ЛДСП 16 мм». Без этих вариантов материал не находился
 * (замер по корпусу: 71 материал, 59 найдено — остальные расходились из-за
 * «ё» и пробелов).
 */
export function lookupKeys(s) {
  // В модели материал хранится как «Описание\rАртикул», а карта ключуется
  // описанием без артикула. Служебный \v в выгрузке Базиса — пробел.
  const source = s === null || s === undefined ? '' : String(s);
  const description = source.split('\r')[0].replace(/\v/g, ' ');
  const base = normalizeName(description);
  if (!base) return [];
  const keys = [base];
  const noYo = base.replace(/ё/g, 'е');
  if (noYo !== base) keys.push(noYo);
  const noSp = noYo.replace(/\s+/g, '');
  if (noSp !== noYo) keys.push(noSp);
  return keys;
}

/** Декоративные коды вида 8685BS/0166: только 4–5 цифр, без кодов толщины. */
export function decorCodes(s) {
  const source = s === null || s === undefined ? '' : String(s).split('\r')[0];
  const out = new Set();
  for (const token of source.toUpperCase().match(/[A-Z]{0,3}\d{3,5}[A-Z]{0,3}/g) || []) {
    const digits = token.match(/\d{3,5}/)?.[0] || '';
    if (digits.length >= 4) out.add(digits);
  }
  return [...out];
}

/** Единственный материал карты с тем же декоративным кодом; null при неоднозначности. */
function uniqueDecorMatch(map, name) {
  const codes = new Set(decorCodes(name));
  if (!codes.size || !map || !map.entries) return null;
  const hits = [];
  for (const [key, entry] of Object.entries(map.entries)) {
    if (!entry) continue;
    const keyCodes = decorCodes(key);
    if (keyCodes.some(code => codes.has(code))) hits.push(entry);
  }
  return hits.length === 1 ? hits[0] : null;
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

const mapPromises = new Map(); // url → Promise<карты>

/**
 * Загрузка карты материалов (кэш на сессию: повторные точечные перетекстуривания
 * после правок не парсят 1.2 МБ JSON заново). Отсутствующий или битый файл — НЕ
 * ошибка: возвращается пустая карта.
 * @returns {Promise<{entries:Object, byName:Map<string,Object>, root:string}>}
 */
export function loadMaterialMap(url = '/materials-tex.json') {
  const key = String(url);
  const hit = mapPromises.get(key);
  if (hit) return hit;
  const p = loadMaterialMapFetch(key).then((m) => {
    // пустую карту не кэшируем: файл мог ещё не раздаться/временно недоступен
    if (!m || !m.byName || !m.byName.size) mapPromises.delete(key);
    return m;
  });
  mapPromises.set(key, p);
  return p;
}

async function loadMaterialMapFetch(url) {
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
    if (!e) continue;
    // индекс по всем вариантам имени: «ё/е», с пробелами и без
    for (const key of lookupKeys(k)) {
      if (!byName.has(key)) byName.set(key, e);
    }
  }
  return { entries, byName, root: (json && json.root) || '' };
}

/**
 * Поиск материала по имени.
 * @returns {{url:string|null, color:string|null, name:string}} name — исходное имя (обрезанное).
 */
export function resolveMaterial(map, name) {
  const raw = name === null || name === undefined ? '' : String(name).trim();
  const byName = map && map.byName ? map.byName : null;
  let e = null;
  if (byName) {
    for (const key of lookupKeys(name)) {
      e = byName.get(key);
      if (e) break;
    }
  }
  if (!e) e = uniqueDecorMatch(map, name);
  if (!e) return { url: null, color: null, name: raw, texW: null, texH: null };
  const url = e.hasTexture && e.tex ? texUrl(e.tex, map && map.root) : null;
  return { url, color: e.color || null, name: raw, texW: e.texW || null, texH: e.texH || null };
}
