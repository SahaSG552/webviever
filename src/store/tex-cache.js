// src/store/tex-cache.js — текстуры материалов в локальном кэше.
//
// Боль: текстуры раздаются dev-сервером по /tex/<путь> с Cache-Control:
// no-cache (vite.config.js → texServer) — повторная загрузка модели
// перекачивает те же картинки с диска заново. Теперь байты текстуры
// переживают перезагрузку страницы: miss → fetch → store (OPFS);
// повтор — read из store без сети.
//
// Слой тот же, что у снапшота папки и «Недавних» (src/store/opfs.js):
// OPFS → IndexedDB → mem; единый LRU-лимит. Возврат — blob: URL
// (TextureLoader понимает его как обычный URL), ревоков нет: URL живут
// до перезагрузки страницы, а байты — в store.

import { getSharedStore } from './opfs.js';
import { fnv1a } from './hash.js';

const keyOf = (url) => `tex-${fnv1a(String(url))}`;

const MIME = {
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};
const mimeOf = (url) => {
  const m = /\.(png|webp|jpe?g)(?:$|[?#])/i.exec(String(url));
  return MIME[`.${(m ? m[1] : '').toLowerCase()}`] || 'image/octet-stream';
};

// сессийный кэш blob: URL — не создаём дубль на каждую панель
const blobUrls = new Map(); // url → Promise<blobUrl>

/** blob: URL текстуры: из store, miss — fetch(url) и запись. Падение fetch
 *  (сеть/текстуры) отдаёт ошибку — вызывающий вернётся к прямому URL. */
export async function textureUrl(url) {
  if (!url) throw new Error('нет url');
  const inFlight = blobUrls.get(url);
  if (inFlight) return inFlight;
  const p = (async () => {
    const store = await getSharedStore();
    let bytes = await store.read(keyOf(url));
    if (!bytes) {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`tex: HTTP ${r.status}`);
      bytes = new Uint8Array(await r.arrayBuffer());
      await store.write(keyOf(url), bytes);
    }
    return URL.createObjectURL(new Blob([bytes], { type: mimeOf(url) }));
  })();
  blobUrls.set(url, p);
  return p;
}

/** Систематический вызов (панели в группах): тот же URL — тот же blob:. */
export async function textureUrlSoft(url) {
  try { return await textureUrl(url); } catch { return url; }
}
