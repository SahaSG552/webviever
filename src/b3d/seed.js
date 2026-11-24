// src/b3d/seed.js — ЭТАЛОННАЯ СХЕМА .b3d для сохранения модели БЕЗ шаблона.
//
// Базис связывает свойства по именам, а не по позициям: синтезировать имена
// полей (Name/Mat/Height/...) нельзя — файл откроется пустым или с ошибкой.
// Поэтому «с нуля» пишем поверх вычищенной схемы реального файла Базиса:
//   • каталог сверления — две generic-формы 3x1 и 35x13 (ключи как в Базис);
//   • ветка модели — одна панель 100×100 и один крепёж (шаблоны для клона);
//   • у панели-шаблона — контейнер операций с одним пазом: шаблон записи для
//     patchCuts при добавлении пазов (контейнер пазов — всегда ПОСЛЕДНИЙ
//     ребёнок панели, замер 588/588; структура полей — схема 2026);
//   • журнал операций пуст, материалы/шапка обезличены, превью 1×1;
//   • НИ геометрии, НИ имён заказчика: только структура формата.
//
// Файл-источник схемы — боевой .b3d Базис 2026.9.11; сборка/очистка —
// tools/b3d-seed-build.mjs (запускать только при смене версии формата).
// Модуль чистый ESM: браузер + node-тесты.

const SEED_B64 =
  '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' +
  'mn7mIwsXhY1FfeYWHvQ5rbWwmMBKwa40MDSd';

function decodeBase64(s) {
  if (typeof atob === 'function') {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  if (typeof Buffer !== 'undefined') return Uint8Array.from(Buffer.from(s, 'base64'));
  throw new Error('нет base64-декодера');
}

/** Свежая копия байтов эталонной схемы (её можно мутировать). */
export function seedB3dBytes() {
  return decodeBase64(SEED_B64);
}

export const SEED_B3D = seedB3dBytes();
