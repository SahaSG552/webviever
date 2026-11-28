// src/b3d/unknowns.js — журнал неизвестных сущностей при открытии .b3d.
//
// ЗАЧЕМ. Ридер понимает не всё: коды классов вне CLASS_TYPES, корневые ветки
// вне NON_MODEL_ROOTS, нативные типы Obj вне {panel, fastener, block} и
// необычные поля def FurnList (DatumMode≠1, RotHole/RotEdge Index≠-1,
// ParamType) молча пропускаются или рисуются как generic «object». Журнал
// фиксирует такие места пофайлово — это вход для исследования и внедрения
// новых сущностей (правило: увидели в журнале → изучили → внедрили).
//
// Формат записи (summarize()): { kind, key, count, files, samples[] } —
// JSON-сериализуемый, компактный. Модуль — чистый ESM без node:-API.

/** Виды записей журнала. */
export const UNKNOWN_KINDS = {
  // запись объекта с кодом класса вне CLASS_TYPES (шаблонный путь)
  objType: 'код класса объекта вне CLASS_TYPES',
  // корневая ветка не из NON_MODEL_ROOTS (кроме ветки модели № 4)
  rootBranch: 'корневая ветка вне известного списка',
  // нативный Obj с Type вне {4002, 3001, 1005, 4001}
  nativeType: 'нативный Obj-тип без маппинга',
  // необычное поле def FurnList (значение не дефолтное)
  defField: 'необычное поле def FurnList',
  // у записи-объекта есть поля, которые ридер не интерпретирует (сводно)
  uninterp: 'поле записи без интерпретации',
};

/** Образцов на одну запись журнала держим немного — журнал не дамп. */
const MAX_SAMPLES = 5;

export function createUnknownLog() {
  const map = new Map(); // kind + '\u0000' + key → entry

  const add = (kind, key, ctx = {}) => {
    if (!key) key = '?';
    const id = kind + '\u0000' + key;
    let e = map.get(id);
    if (!e) {
      e = { kind, key, count: 0, files: new Map(), samples: [] };
      map.set(id, e);
    }
    e.count++;
    const f = ctx.file || '';
    if (f) e.files.set(f, (e.files.get(f) || 0) + 1);
    if (e.samples.length < MAX_SAMPLES) {
      const s = {};
      if (ctx.file) s.file = ctx.file;
      if (ctx.name !== undefined) s.name = ctx.name;
      if (ctx.parent !== undefined) s.parent = ctx.parent;
      if (ctx.value !== undefined) s.value = ctx.value;
      e.samples.push(s);
    }
  };

  /** Компактный вид: files Map → число файлов + имена (до 8). */
  const summarize = () => {
    const out = [];
    for (const e of map.values()) {
      const fileNames = [...e.files.keys()];
      out.push({
        kind: e.kind,
        key: e.key,
        count: e.count,
        fileCount: e.files.size || 1,
        ...(fileNames.length ? { files: fileNames.slice(0, 8) } : {}),
        samples: e.samples,
      });
    }
    out.sort((a, b) => (a.kind === b.kind ? b.count - a.count : a.kind < b.kind ? -1 : 1));
    return out;
  };

  return { add, summarize, get size() { return map.size; } };
}

/** Слить журнал-источник (summarize()) в журнал-приёмник (для сканера). */
export function mergeUnknownLog(target, entries, fileName) {
  for (const e of entries) {
    for (let i = 0; i < e.count; i++) {
      const s = e.samples && e.samples[i % Math.max(1, e.samples.length)];
      target.add(e.kind, e.key, {
        file: fileName,
        ...(s ? { name: s.name, parent: s.parent, value: s.value } : {}),
      });
    }
  }
  return target;
}

/** Человекочитаемая строка записи: «objType 7001 ×12 в 3 файлах». */
export function unknownLine(e) {
  const desc = UNKNOWN_KINDS[e.kind] || e.kind;
  return `${e.kind} [${e.key}] ×${e.count} в ${e.fileCount} файл(ах) — ${desc}`;
}
