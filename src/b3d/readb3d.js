// src/b3d/readb3d.js — слой 6: файл .b3d → модель вьюера одной функцией readB3d.
// Пайплайн: контейнер BZ85 (parseContainer) → zlib-payload (inflatePayload) →
// дерево записей (parseRecords) → панели (toViewerModel) → модель формата parse.js.
// isB3d реэкспортируется отсюда для main.js (проверка до чтения).
//
// model.file/article/stats отсутствуют в b3d (метаданные проекта — только в XML),
// заполняем пустыми значениями — loadModel вьюера их читает и переживает пустышки.
//
// Модуль — чистый ESM без node:-API: работает в браузере и в node-тестах.

import { isB3d, parseContainer, inflatePayloadInfo } from './container.js';
import { inflateSync } from './inflate.js';
import { parseRecords } from './records.js';
import { toViewerModel } from './adapter.js';

export { isB3d };

/**
 * Собрать модель вьюера + счётчики из корня дерева и extras адаптера.
 * Общий помощник для main-потока и воркера — иначе счётчики разъезжаются.
 */
export function modelFromTree(root, extras) {
  return {
    file: '',
    article: null,
    // счётчики — как у XML-пути (stats в model.stats), чтобы плашка вьюера
    // показывала реальные числа, а не нули
    stats: {
      errors: [],
      panels: extras.panels,
      cuts: extras.cuts,
      nodes: extras.nodes,
      fasteners: extras.fasteners,
      holes: extras.holes,
      butts: extras.butts,
    },
    root,
  };
}

/** Счётчики для ответа вызывающему (records/unknown + то, что показывает вьювер). */
export function countersFromExtras(extras) {
  return {
    records: extras.records,
    panels: extras.panels,
    unknown: extras.unknown,
    cuts: extras.cuts,
    fasteners: extras.fasteners,
    holes: extras.holes,
    butts: extras.butts,
  };
}

/**
 * Прочитать .b3d: вернуть { model, stats } — модель в формате parse.js
 * (model.root + model.file/article/stats) и счётчики { records, panels, unknown }.
 * opts.classmap — per-file карта типов узлов (пробрасывается в toViewerModel, S1.8).
 * Любая ошибка чтения → Error('не удалось прочитать .b3d: …').
 */
export async function readB3d(buf, opts = {}) {
  try {
    const c = parseContainer(buf);
    const info = await inflatePayloadInfo(buf, c.payloadStart, c.payloadEnd);
    const payload = info.data;
    const tree = parseRecords(payload);
    const { root, extras } = toViewerModel(tree.roots, opts);
    const model = modelFromTree(root, extras);
    const stats = countersFromExtras(extras);
    // файл может быть обрезан (zlib-поток без хвоста/обрыв записи) — читаем
    // что успели, но честно предупреждаем (не молча показываем половину)
    if (tree.truncated) {
      stats.truncated = true;
      stats.warning = 'файл обрезан: прочитано ' + tree.count + ' записей';
    } else if (info.truncated) {
      // поток не сошёлся по Adler-32 — данные потеряны при распаковке
      stats.truncated = true;
      stats.warning = 'файл обрезан: распаковано ' + payload.length + ' байт';
    }
    return { model, stats };
  } catch (err) {
    throw new Error('не удалось прочитать .b3d: ' + (err && err.message ? err.message : err), { cause: err });
  }
}

/**
 * Прочитать .b3d СИНХРОННО — фаза Ф7.
 *
 * Зачем: движок скриптов **синхронен** (контракт docs/agents/script-engine.md),
 * а браузерный `DecompressionStream` — асинхронный. `modelIOOperations.
 * LoadModelFromFile` обязан вернуть модель СЕЙЧАС, как в Базисе ⇒ payload
 * разжимается своим распаковщиком (`src/b3d/inflate.js`), который даёт те же
 * байты, что `DecompressionStream` (сверка — tools/b3d.inflate.test.mjs).
 *
 * Модель и счётчики — те же, что у асинхронного `readB3d`.
 */
export function readB3dSync(buf, opts = {}) {
  try {
    const c = parseContainer(buf);
    const info = inflateSync(buf, c.payloadStart, c.payloadEnd);
    const payload = info.data;
    const tree = parseRecords(payload);
    const { root, extras } = toViewerModel(tree.roots, opts);
    const model = modelFromTree(root, extras);
    const stats = countersFromExtras(extras);
    if (tree.truncated) {
      stats.truncated = true;
      stats.warning = 'файл обрезан: прочитано ' + tree.count + ' записей';
    } else if (info.truncated) {
      stats.truncated = true;
      stats.warning = 'файл обрезан: распаковано ' + payload.length + ' байт';
    }
    return { model, stats };
  } catch (err) {
    throw new Error('не удалось прочитать .b3d: ' + (err && err.message ? err.message : err), { cause: err });
  }
}
