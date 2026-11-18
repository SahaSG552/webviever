// src/scripts/fs-scan.js — статический поиск папок ФС в исходнике скрипта.
//
// Зачем: до первого запуска понять, какие папки скрипт будет искать
// (паттерн боевых скриптов Базиса: `CONFIG.yandexdisk` — абсолютный корень,
// плюс относительные литералы `bazis_import\\ORD\\`), и предложить
// подключить их ДО прогона, не дожидаясь «скрипту не хватило доступа».
//
// Как: из строковых литералов исходника вынимаются
//   * абсолютные пути диска (`E:\...`, `E:/...`) — корни кандидатов;
//   * относительные пути-литералы, похожие на папки (`a\b\`, `a/b`) —
//     комбинируются с каждым корнем.
// Потом кандидаты нормализуются и дублируются по регистру, далее сортируются
// от КОНКРЕТНОГО к общему (по убыванию длины пути). НЕ схлопываем к предкам:
// подключать ради папки ORD весь `E:/Работа/YandexDisk` — перебор.
// Например, `E:\\Работа\\YandexDisk\\` + `bazis_import\\ORD\\params\\` дают
// `.../ORD/params`, `.../ORD` и `.../YandexDisk` в этом порядке.

/** Строковые литералы одинарных/двойных кавычек (без переносов внутри). */
const LITERAL_RE = /(['"])((?:\\.|(?!\1)[^\\\n])*)\1/g;

function decodeEscapes(raw) {
  try { return raw.replace(/\\(.)/g, '$1'); } catch (e) { return raw; }
}

/** Нормализовать путь-кандидат: backslash → slash, схлопнуть слэши. */
function normSlashes(s) {
  return s.split('\\').join('/').replace(/\/{2,}/g, '/');
}

/**
 * Папка из пути: убрать завершающий слэш; если последний сегмент — файл
 * (есть расширение), взять родительскую папку.
 */
function dirOf(p) {
  let n = normSlashes(p).replace(/\/+$/, '');
  if (/(^|\/)[^/]*\.[A-Za-z0-9]{1,8}$/.test(n)) n = n.replace(/\/[^/]*$/, '');
  return n;
}

/** Похоже ли на путь «внутри корня» (для относительных литералов).
 *  Отсекаем и тексты UI-подсказок скриптов (двойной клик — …): в сегментах
 *  пути недопустимы ';=!?[]{}' и типографские знаки «—», «⚠», «…» и т.п. */
function isRelDirLike(s) {
  if (!s || s.length < 4) return false;
  if (!/[\\/]/.test(s)) return false;               // нет разделителей — не путь
  if (s.includes('://')) return false;              // URL
  if (/^[.\\/]/.test(s)) return false;              // './x', '/x'
  const n = normSlashes(s);
  if (/[<>:"|?*\n\r\t]/.test(n)) return false;      // запрещённые в путях Windows
  const last = n.replace(/\/+$/, '').split('/').pop();
  if (!last) return false;
  if (/\.[A-Za-z0-9]{1,8}$/.test(last)) return false; // похоже на файл
  for (const seg of n.replace(/\/+$/, '').split('/')) {
    if (!seg || seg.length > 80) return false;
    if (/[;=!?\[\]{}]/.test(seg)) return false;
    if (/[\u2010-\u205E\u2190-\u2BFF\u3000-\u303F\u00AB\u00BB\u2026]/.test(seg)) return false;
  }
  return true;
}

/**
 * Кандидаты-папки из исходника скрипта.
 * @param {string} source исходник (js)
 * @returns {string[]} нормализованные корни-кандидаты, от коротких к длинным
 */
export function fsNeeds(source) {
  const abs = new Set();
  const rels = new Set();
  LITERAL_RE.lastIndex = 0;
  let m;
  while ((m = LITERAL_RE.exec(String(source || ''))) !== null) {
    const s = decodeEscapes(m[2]);
    if (!s || s.length < 4 || s.includes('\n')) continue;
    const n = normSlashes(s);
    if (n.includes('://')) continue;
    if (/^[A-Za-z]:\//.test(n)) {
      const dirs = dirOf(n);
      // нужен хотя бы один сегмент на диске, кроме корня диска
      if (/^[A-Za-z]:\/.+/.test(dirs)) abs.add(dirs);
    } else if (isRelDirLike(s)) {
      rels.add(n.replace(/\/+$/, ''));
    }
  }
  const cand = new Map(); // lower → canonical
  const put = (p) => {
    const low = p.toLowerCase();
    if (!cand.has(low)) cand.set(low, p);
  };
  for (const a of abs) put(a);
  for (const r of rels) {
    for (const a of abs) put(a + '/' + r);
  }
  // От конкретного к общему: самые узкие кандидаты первыми —
  // пользователь подключает минимум нужного, filterUncovered отсекает
  // покрытое (подключённый предок покрывает и потомков).
  return [...cand.values()].sort((x, y) => y.length - x.length);
}

/**
 * Отфильтровать кандидатов, покрытых уже подключёнными папками или
 * заявленными доступами скрипта.
 * @param {string[]} needs кандидаты fsNeeds
 * @param {string[]} covered префиксы (`E:/...`) — монтирования + параметры скрипта
 */
export function filterUncovered(needs, covered) {
  const cov = (covered || []).map((p) => String(p || '').toLowerCase().replace(/\/+$/, '')).filter(Boolean);
  return (needs || []).filter((p) => {
    const low = p.toLowerCase();
    return !cov.some((c) => low === c || low.startsWith(c + '/') || c.startsWith(low + '/'));
  });
}
