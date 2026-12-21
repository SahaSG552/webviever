// src/b3d/b3d-worker.js — разбор .b3d вне главного потока.
//
// Зачем: реальные файлы Базиса — десятки мегабайт (MEBCOM1169 — 79 МБ,
// MEBKOMS1001 — 52 МБ). Разбор records+адаптер на главном потоке морозит
// интерфейс на десятки секунд. Воркер делает весь пайплайн и возвращает
// готовую модель вьюера (обычные объекты — клонируются structured clone).
//
// Протокол: {id, buf} → {id, ok, result?, error?}; буфер передаётся transfer'ом.

import { parseContainer, inflatePayloadInfo } from './container.js';
import { parseRecords } from './records.js';
import { toViewerModel } from './adapter.js';
import { modelFromTree, countersFromExtras } from './readb3d.js';
import { readHeaderArticle } from './header.js';
import { isNativeContainer, nativeToViewerModelAsync, verifyTailAsync } from './native-doc.js';
import { createUnknownLog } from './unknowns.js';

self.onmessage = async (ev) => {
  const { id, buf, opts } = ev.data || {};
  // Причина провала нативной ветки — чтобы при провале шаблонной в ошибке
  // были видны обе (иначе «не удалось прочитать .b3d» без причины).
  let nativeErr = null;
  try {
    // Журнал неизвестных сущностей — как в синхронном readB3d: без него у
    // файлов > 8 МБ журнал был пуст и диагностика врала.
    const ulog = createUnknownLog();
    const io = { ...(opts || {}), unknownLog: ulog };
    // Нативный BZ85 — та же приоритетная ветка, что в readB3d (§readb3d.js):
    // без неё крупные (>8 МБ) нативные файлы читались шаблонным пайплайном и
    // теряли importmesh/paramasm (мешы фурнитуры TriData).
    if (io.native !== false && isNativeContainer(buf)) {
      try {
        // Хвост — через WebCrypto (воркер умеет): JS-SHA-512 тормозила открытие
        // крупных файлов на десятки секунд. Инфлейт payload — нативный DS.
        const nat = await nativeToViewerModelAsync(buf, { ...io, deferTail: true });
        await verifyTailAsync(nat.tail);
        return void self.postMessage({ id, ok: true, result: { model: nat.model, stats: nat.model.stats, warnings: nat.warnings, unknown: ulog.summarize() } });
      } catch (e) {
        if (e && e.fatal) throw e;    // хвост не сошёлся — падать, а не искать другой формат
        nativeErr = e; /* не нативный — старый контейнер */
      }
    }
    const c = parseContainer(buf);
    const info = await inflatePayloadInfo(buf, c.payloadStart, c.payloadEnd);
    const payload = info.data;
    const tree = parseRecords(payload);
    const { root, extras } = toViewerModel(tree.roots, io);
    const model = modelFromTree(root, extras, readHeaderArticle(buf, c));
    const stats = countersFromExtras(extras);
    // файл может быть обрезан (поток без хвоста/обрыв записи) — честно предупреждаем
    if (tree.truncated) {
      stats.truncated = true;
      stats.warning = 'файл обрезан: прочитано ' + tree.count + ' записей';
    } else if (info.truncated) {
      stats.truncated = true;
      stats.warning = 'файл обрезан: распаковано ' + payload.length + ' байт';
    }
    self.postMessage({ id, ok: true, result: { model, stats, unknown: ulog.summarize() } });
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    const extra = nativeErr ? ` (нативный разбор: ${nativeErr && nativeErr.message ? nativeErr.message : nativeErr})` : '';
    self.postMessage({ id, ok: false, error: msg + extra });
  }
};
