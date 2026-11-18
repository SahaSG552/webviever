// src/store/lru.js — политика вытеснения кэша: минимальный чистый модуль.
//
// Записи — { name, size, at, protected? }. Вытесняем самые старые (по at),
// пока не освободим targetBytes байт. protected записи (те, что сейчас
// нужны — например, снапшот подключённой папки) не трогаются никогда.

/**
 * @param {Array<{name: string, size: number, at: number, protected?: boolean}>} records
 * @param {number} targetBytes сколько байт нужно освободить
 * @returns {string[]} имена к удалению (в порядке вытеснения)
 */
export function pickEvictions(records, targetBytes) {
  if (!records || !records.length || !(targetBytes > 0)) return [];
  const candidates = records
    .filter((r) => r && !r.protected && r.size >= 0)
    .sort((a, b) => a.at - b.at);
  const out = [];
  let freed = 0;
  for (const r of candidates) {
    if (freed >= targetBytes) break;
    out.push(r.name);
    freed += r.size || 0;
  }
  return out;
}

/** Суммарный размер записей. @param {Array<{size: number}>} records */
export function totalBytes(records) {
  return (records || []).reduce((s, r) => s + (r.size || 0), 0);
}
