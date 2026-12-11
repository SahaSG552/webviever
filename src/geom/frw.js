// src/geom/frw.js — парсер бинарного контура Базиса `.frw` (`Contour.Load`).
//
// Формат восстановлен по корпусу скриптов (`Скрипты/Двери купе/*.frw`,
// `ОБУЧЕНИЕ/Двери купе`, `Фрагменты`, `Номера на деталях` — 60+ файлов):
// тело файла от некоторого смещения (246 или 508) до EOF — подряд идут
// записи элементов контура; порядок записей и направление концов в файле
// ПРОИЗВОЛЬНЫ (как в blob'ах .b3d, см. `primsClosedLoop` в src/b3d/geom.js),
// поэтому элементы после разбора собираются в цепочку `chainElems`.
//
// Заголовок: [u8 11]["*BAZIS*FRW*"], дальше служебные блоки (словарь полей,
// строка «Фрагмент редактора Базис» в cp1251, габариты f64, индекс элементов
// `[u16 115][u32 count]…` у «больших» файлов) — для чтения контура не нужны:
// записи ищутся сканированием с проверкой, что они тайлятся ровно до EOF.
//
// Запись элемента (все числа LE):
//   линия (type=1, 57 Б): [u8 1][u8 0][u32 56][u32 канвас][u16 0][f64 -1]
//                         [u32 0][u8 флаг][4×f64: x1,y1,x2,y2]
//   дуга  (type=3, 74 Б): [u8 3][u8 0][u32 80][u32 канвас][u16 0][f64 -1]
//                         [u32 0][u8 флаг][u8 dir][6×f64: x1,y1,x2,y2,cx,cy]
//   круг  (type=2, 45 Б): [u8 2][u8 0][u32 48][u32 канвас][f64 -1]
//                         [5×u8 0][3×f64: cx,cy,r]
// Байт-флаг после f64 −1: 1 во всех файлах «Двери купе» (кроме «Профиль С»,
// где 0) — смысл не выяснен, парсер его не валидирует.
// `dir` дуги: 1 = против часовой (как dir-байт в blob'е src/b3d/geom.js);
// проверено на корпусе: |p1−c| = |p2−c| (r) и dir=1 ⇔ ccw-развёртка < 180°.
// Поле u32-«len» (56/80/48) — размер объекта класса в памяти, не длина
// записи; длины записей фиксированы типом (57/74/45).
//
// Неизвестный вариант: `Тумба/Фреза1.frw|Фреза2.frw` — та же сигнатура, но
// записи в другом layout'е (не расшифрованы, см. research/frw-format.md);
// парсер честно возвращает null.
//
// Модуль — чистый ESM без node:-API: работает в браузере и в node-тестах.

import { chainElems, contourArea } from './contour.js';

const SIG = '*BAZIS*FRW*';

/** Длина записи по типу элемента. */
const REC_SIZE = { 1: 57, 2: 45, 3: 74 };

/** Запись элемента по смещению o или null (o не начало записи). */
function readRecord(dv, b, o) {
  if (o + 45 > b.length) return null;
  const t = b[o];
  const size = REC_SIZE[t];
  if (!size || b[o + 1] !== 0 || o + size > b.length) return null;
  const len = dv.getUint32(o + 2, true);
  const f64s = (at, n) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const v = dv.getFloat64(at + i * 8, true);
      if (!Number.isFinite(v)) return null;
      out.push(v);
    }
    return out;
  };
  if (t === 1) {                                    // линия
    if (len !== 56 || dv.getFloat64(o + 12, true) !== -1) return null;
    const v = f64s(o + 25, 4);
    return v && { size, elem: { t: 'line', p1: { x: v[0], y: v[1] }, p2: { x: v[2], y: v[3] } } };
  }
  if (t === 3) {                                    // дуга: p1, p2, центр
    if (len !== 80 || dv.getFloat64(o + 12, true) !== -1) return null;
    const v = f64s(o + 26, 6);
    if (!v) return null;
    const e = { t: 'arc', p1: { x: v[0], y: v[1] }, p2: { x: v[2], y: v[3] }, c: { x: v[4], y: v[5] }, dir: b[o + 25] !== 0 };
    e.r = Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
    return { size, elem: e };
  }
  // t === 2 — окружность
  if (len !== 48 || dv.getFloat64(o + 8, true) !== -1) return null;
  const v = f64s(o + 21, 3);
  return v && { size, elem: { t: 'circle', c: { x: v[0], y: v[1] }, r: v[2] } };
}

/**
 * `.frw` → `{ ccw, elems }` (формат контура модели) или null, если сигнатура
 * не та / тело не тайлится записями до EOF / вариант формата незнакомый.
 * Элементы упорядочены в цепочку (`chainElems` разворачивает как надо).
 */
export function parseFrw(bytes) {
  if (!bytes || bytes.length < 12 + 45) return null;
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b[0] !== SIG.length) return null;
  for (let i = 0; i < SIG.length; i++) if (b[1 + i] !== SIG.charCodeAt(i)) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let start = 12; start + 45 <= b.length; start++) {
    if (!REC_SIZE[b[start]]) continue;
    const elems = [];
    let p = start, ok = true;
    while (p < b.length) {
      const rec = readRecord(dv, b, p);
      if (!rec) { ok = false; break; }
      elems.push(rec.elem);
      p += rec.size;
    }
    if (!ok || !elems.length) continue;
    const ordered = [];
    for (const ch of chainElems(elems)) ordered.push(...ch.elems);
    return { ccw: contourArea(ordered) >= 0, elems: ordered };
  }
  return null;
}
