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
import { readHeaderArticle } from './header.js';
import { isNativeContainer, nativeToViewerModel, nativeToViewerModelAsync, verifyTailAsync } from './native-doc.js';
import { createUnknownLog } from './unknowns.js';
import { MODEL_ROOT_INDEX } from './roles.js';

export { isB3d };

/**
 * Собрать модель вьюера + счётчики из корня дерева и extras адаптера.
 * Общий помощник для main-потока и воркера — иначе счётчики разъезжаются.
 */
export function modelFromTree(root, extras, article = null) {
  return {
    file: '',
    article,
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
 * Счётчики модели по её дереву (без разбора файла). Модель, изменённая
 * скриптом после загрузки, остаётся с парс-счётчиками из .b3d — «панелей 4,
 * крепежа 0», когда на сцене построенная модель. Пересчёт той же конвенцией,
 * что и в адаптере (§b3d adapter counters): узлы дерева, панели с отверстиями
 * (движок сверления кладёт их в panel.holes), пазы и торцы панелей.
 */
export function statsFromTree(root) {
  const s = { errors: [], panels: 0, cuts: 0, nodes: 0, fasteners: 0, holes: 0, butts: 0, bodies: 0 };
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.type === 'panel') {
      s.panels++;
      const p = n.panel || {};
      s.holes += (p.holes || []).length;
      s.cuts += (p.cuts || []).length;
      s.butts += (p.butts || []).length;
      if (p.body) s.bodies++;
    } else if (n.type === 'fastener') {
      s.fasteners++;
    }
    for (const c of n.children || []) { s.nodes++; walk(c); }
  };
  if (root) walk(root);
  return s;
}

/**
 * Прочитать .b3d: вернуть { model, stats } — модель в формате parse.js
 * (model.root + model.file/article/stats) и счётчики { records, panels, unknown }.
 * opts.classmap — per-file карта типов узлов (пробрасывается в toViewerModel, S1.8).
 * Любая ошибка чтения → Error('не удалось прочитать .b3d: …').
 */
export async function readB3d(buf, opts = {}) {
  const ulog = createUnknownLog();
  const io = { ...opts, unknownLog: ulog };
  // Нативный BZ85 (записан нативным writer'ом / Базисом нового контракта):
  // префикс магии общий со старым контейнером, поэтому сначала пробуем
  // нативный разбор, при неудаче — старый пайплайн ниже.
  // opts.native === false — форсировать старый (шаблонный) разбор, минуя
  // нативную ветку (нужно тестам writeTemplateB3d, патчащим записи payload)
  if (opts.native !== false && isNativeContainer(buf)) {
    try {
      // Хвост проверяем ОТЛОЖЕННО и через WebCrypto: JS-SHA-512 на файле в
      // 80 МБ считалась ~28 с (тормозила открытие крупных проектов).
      // Инфлейт payload — нативный DecompressionStream (§native-doc.js).
      const nat = await nativeToViewerModelAsync(buf, { ...io, deferTail: true });
      await verifyTailAsync(nat.tail);
      // контракт readB3d: { model, stats }; model.stats уже в форме вьюера
      return { model: nat.model, stats: nat.model.stats, warnings: nat.warnings, unknown: ulog.summarize() };
    } catch (e) {
      if (e && e.fatal) throw e;    // хвост не сошёлся — это не «файл не нативный»
      /* не нативный — старый контейнер */
    }
  }
  try {
    const c = parseContainer(buf);
    const info = await inflatePayloadInfo(buf, c.payloadStart, c.payloadEnd);
    const payload = info.data;
    // Оставляем ТОЛЬКО модельную ветку (ребёнок корня № 4): копии журнала —
    // это ~99 % записей файла (на MEBCOM1169 — 2 млн записей, ≈300 МБ объектов),
    // а нужны меньше десяти тысяч. Копии читаются, но объекты для них не
    // создаются (src/b3d/records.js → parseRecords(…, { keepRootChild })).
    const tree = parseRecords(payload, undefined, { keepRootChild: MODEL_ROOT_INDEX });
    const { root, extras } = toViewerModel(tree.roots, io);
    const model = modelFromTree(root, extras, readHeaderArticle(buf, c));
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
    return { model, stats, unknown: ulog.summarize() };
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
  const ulog = createUnknownLog();
  const io = { ...opts, unknownLog: ulog };
  if (opts.native !== false && isNativeContainer(buf)) {
    try {
      const nat = nativeToViewerModel(buf, io);
      // контракт readB3d: { model, stats }; model.stats уже в форме вьюера
      return { model: nat.model, stats: nat.model.stats, warnings: nat.warnings, unknown: ulog.summarize() };
    } catch (e) { /* не нативный — старый контейнер */ }
  }
  try {
    const c = parseContainer(buf);
    const info = inflateSync(buf, c.payloadStart, c.payloadEnd);
    const payload = info.data;
    const tree = parseRecords(payload, undefined, { keepRootChild: MODEL_ROOT_INDEX });
    const { root, extras } = toViewerModel(tree.roots, io);
    const model = modelFromTree(root, extras, readHeaderArticle(buf, c));
    const stats = countersFromExtras(extras);
    if (tree.truncated) {
      stats.truncated = true;
      stats.warning = 'файл обрезан: прочитано ' + tree.count + ' записей';
    } else if (info.truncated) {
      stats.truncated = true;
      stats.warning = 'файл обрезан: распаковано ' + payload.length + ' байт';
    }
    return { model, stats, unknown: ulog.summarize() };
  } catch (err) {
    throw new Error('не удалось прочитать .b3d: ' + (err && err.message ? err.message : err), { cause: err });
  }
}
