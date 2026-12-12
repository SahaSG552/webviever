// src/b3d/readb3d-async.js — клиент чтения .b3d с офлайн-разбором крупных файлов.
//
// Малые файлы (< LARGE_FILE_BYTES) читаем прямо в главном потоке — это быстрее
// (без передачи копии в воркер и обратно). Крупные — в воркере, чтобы не
// блокировать интерфейс.
//
// Модуль использует импорт Vite `?worker` ⇒ только для браузера; node-тесты
// используют src/b3d/readb3d.js напрямую.

import B3dWorker from './b3d-worker.js?worker';
import { readB3d } from './readb3d.js';

/** Порог, с которого файл читается в воркере (байт). */
export const LARGE_FILE_BYTES = 8 * 1024 * 1024;

let worker = null;
let seq = 0;
const pending = new Map();

function ensureWorker() {
  if (worker) return worker;
  worker = new B3dWorker();
  worker.onmessage = (ev) => {
    const { id, ok, result, error } = ev.data || {};
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    clearTimeout(p.timer);
    if (ok) p.resolve(result);
    else p.reject(new Error(error || 'worker error'));
  };
  worker.onerror = (e) => {
    killWorker('сбой воркера: ' + (e && e.message ? e.message : 'ошибка воркера'));
  };
  return worker;
}

/**
 * Убить воркер. Зависший разбор отменить нельзя, а следующее открытие файла
 * иначе вставало в очередь за ним навсегда. Все ожидающие вызовы получают
 * ошибку, следующий вызов создаст свежего воркера.
 */
function killWorker(reason) {
  const w = worker;
  worker = null;
  const err = new Error('чтение .b3d: ' + reason);
  pending.forEach((p) => { clearTimeout(p.timer); p.reject(err); });
  pending.clear();
  if (w) { try { w.terminate(); } catch (e) { /* уже мёртв */ } }
}

const CALL_TIMEOUT = 180000;   // 3 минуты — крупный файл + BREP может считаться долго

function callInWorker(buf, opts) {
  ensureWorker();
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => {
      killWorker('таймаут воркера');
    }, CALL_TIMEOUT);
    pending.set(id, { resolve, reject, timer });
    // копию отдаём воркеру transfer'ом — исходный буфер остаётся валидным
    const copy = buf.slice();
    worker.postMessage({ id, buf: copy, opts: opts || {} }, [copy.buffer]);
  });
}

/**
 * Прочитать .b3d — крупные файлы в воркере, мелкие на месте.
 * Возвращает { model, stats } как readB3d.
 */
export async function readB3dSmart(buf, opts = {}) {
  if (buf.byteLength <= LARGE_FILE_BYTES) return readB3d(buf, opts);
  try {
    return await callInWorker(buf, opts);
  } finally {
    // Освобождаем память парсера сразу после разбора крупного файла,
    // пока не открыт следующий.
    if (worker && pending.size === 0) {
      try { worker.terminate(); } catch (e) {}
      worker = null;
    }
  }
}
