// src/b3d/b3d-worker.js — разбор .b3d вне главного потока.
//
// Зачем: реальные файлы Базиса — десятки мегабайт (MEBCOM1169 — 79 МБ,
// MEBKOMS1001 — 52 МБ). Разбор records+адаптер на главном потоке морозит
// интерфейс на десятки секунд. Воркер делает весь пайплайн и возвращает
// готовую модель вьюера (обычные объекты — клонируются structured clone).
//
// Протокол: {id, buf} → {id, ok, result?, error?}; буфер передаётся transfer'ом.

import { parseContainer, inflatePayload } from './container.js';
import { parseRecords } from './records.js';
import { toViewerModel } from './adapter.js';
import { modelFromTree, countersFromExtras } from './readb3d.js';
import { readHeaderArticle } from './header.js';

self.onmessage = async (ev) => {
  const { id, buf, opts } = ev.data || {};
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    const tree = parseRecords(payload);
    const { root, extras } = toViewerModel(tree.roots, opts || {});
    const model = modelFromTree(root, extras, readHeaderArticle(buf, c));
    const stats = countersFromExtras(extras);
    // файл может быть обрезан (поток без хвоста/обрыв записи) — честно предупреждаем
    if (tree.truncated) {
      stats.truncated = true;
      stats.warning = 'файл обрезан: прочитано ' + tree.count + ' записей';
    }
    self.postMessage({ id, ok: true, result: { model, stats } });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err && err.message ? err.message : String(err) });
  }
};
