// src/store/source-cache.js — «Недавние»: байты загруженных пользователем
// файлов (.b3d / .model.xml) хранятся в том же локальном кэше, что и снапшот
// папки (src/store/opfs.js: OPFS → IDB → mem).
//
// Боль: перечитывание файла из списка «Недавние» (Файл → Недавние) невозможно —
// у страницы нет файла на диске, был alert «открой его снова». Теперь при
// открытии файла байты оседают в кэше, и переоткрытие берёт их откуда-то,
// а alert остаётся только для вытесненных/несуществующих записей.
//
// Вытеснение: единая LRU-политика store (maxBytes, evict) — файлы моделей
// соседствую с контейнерами папок скриптов; при переполнении самые старые
// уходят первыми (записи «Недавних» при этом живут — откроется alert, как
// раньше).

import { getSharedStore } from './opfs.js';
import { fnv1a } from './hash.js';

const keyOf = (name) => `src-${fnv1a(String(name).toLowerCase())}`;

let shared = null;
async function store() {
  if (!shared) shared = await getSharedStore();
  return shared;
}

/** Сохранить байты файла по имени (родному пути на диске); ошибка не роняет
 *  открытие — кэш нематериальный для работы вьювера. */
export async function cacheSource(name, bytes) {
  if (!name || !bytes) return false;
  try { await (await store()).write(keyOf(name), bytes); return true; }
  catch { return false; }
}

/** Байты загруженного файла из кэша; miss/ошибка = null. */
export async function loadSource(name) {
  if (!name) return null;
  try { return await (await store()).read(keyOf(name)); }
  catch { return null; }
}

/** Убрать байты файла из кэша (запись «Недавних» удаляется пользователем). */
export async function dropSource(name) {
  try { await (await store()).remove(keyOf(name)); } catch { /* нет записи */ }
  return true;
}
