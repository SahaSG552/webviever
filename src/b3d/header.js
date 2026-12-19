// src/b3d/header.js — header-объект контейнера BZ85.
//
// Между PNG-превью и zlib-payload лежит дерево записей ТОГО ЖЕ формата, что и
// payload, но с именами полей уровня файла (`parseContainer.fileFields`):
// Header, Name, Code, ShortSign, OrderName, ExtraInfo, ….
// Именно здесь лежат параметры изделия, которых нет в payload:
//   Header    → имя изделия (в XML <article name>)
//   Name      → обозначение/артикул, если строковое (в XML <article code>)
//   ShortSign → префикс обозначения
//   OrderName → заказ, если строковый; иначе заказ = Header
//   ExtraInfo → fileType (в образцах 1)
//
// Модуль чистый ESM: читается и в браузере, и в node-тестах.

import { parseRecords } from './records.js';
import { encodeRecord, ByteWriter } from './writer.js';

/** Собрать дерево header'а: synthetic payload = 8 нулей + таблица имён + записи. */
export function parseHeader(buf, c) {
  if (!buf || !c || !Array.isArray(c.fileFields) || !c.fileFields.length) return { roots: [], tail: new Uint8Array(0) };
  const start = Number.isInteger(c.headerStart) ? c.headerStart : -1;
  const end = Number.isInteger(c.headerEnd) ? c.headerEnd : -1;
  if (start < 0 || end <= start || end > buf.length) return { roots: [], tail: new Uint8Array(0) };
  let tableLen = 0;
  for (const n of c.fileFields) tableLen += 4 + n.length;
  const syn = new Uint8Array(8 + tableLen + (end - start));
  const dv = new DataView(syn.buffer);
  let o = 8;
  for (const n of c.fileFields) {
    dv.setUint32(o, n.length, true);
    for (let i = 0; i < n.length; i++) syn[o + 4 + i] = n.charCodeAt(i) & 0xff;
    o += 4 + n.length;
  }
  syn.set(buf.subarray(start, end), o);
  try {
    const r = parseRecords(syn);
    return { roots: r.roots, tail: syn.subarray(syn.length - r.unparsedTail) };
  } catch (e) {
    return { roots: [], tail: new Uint8Array(0) };
  }
}

/** Только дерево header'а (совместимость). */
export function headerRoots(buf, c) {
  return parseHeader(buf, c).roots;
}

/** Прямые строковые/числовые поля header-объекта (вложенный Furniture не берём). */
export function headerFields(roots) {
  const out = {};
  const root = roots && roots[0];
  if (!root) return out;
  for (const k of root.kids || []) {
    if (!k || !k.name) continue;
    if (k.type === 6 || k.type === 3 || k.type === 4) out[k.name] = k.v;
  }
  return out;
}

/**
 * Параметры изделия из header'а. Возвращает null, если в header'е нет ни
 * имени, ни обозначения (тогда вызывающий подставит имя файла).
 */
export function articleFromHeader(roots) {
  const f = headerFields(roots);
  const str = (v) => (typeof v === 'string' ? v : '');
  const name = str(f.Header) || str(f.Name) || str(f.Thumbnail);
  const code = str(f.Name) || str(f.Code);
  const shortSign = str(f.ShortSign);
  if (!name && !code && !shortSign) return null;
  const a = {};
  if (name) a.name = name;
  if (code) a.code = code;
  if (shortSign) a.shortSign = shortSign;
  a.order = str(f.OrderName) || name;
  // заказа-поля в файле не было — order синтезирован из имени (writer'ы
  // такое обратно не пишут: иначе dirty-сохранение без правок не байт-в-байт)
  if (!str(f.OrderName) && name) a._orderSynthetic = true;
  if (f.ExtraInfo !== undefined && f.ExtraInfo !== null) a.fileType = String(f.ExtraInfo);
  return a;
}

/** Прочитать параметры изделия прямо из контейнера (пустой объект — если нет). */
export function readHeaderArticle(buf, c) {
  return articleFromHeader(headerRoots(buf, c)) || {};
}

/** Поля header'а, которые соответствуют параметрам изделия. */
const ARTICLE_FIELDS = new Set(['Header', 'Name', 'ShortSign', 'OrderName']);

/**
 * Записать параметры изделия в header-объект. Меняем существующие СТРОКОВЫЕ
 * поля (имя/код/префикс — новых не добавляем: их слотов может не быть в
 * таблице имён контейнера). Заказ — исключение: в боевых файлах поля
 * OrderName часто НЕТ (или оно f64=0), а имя уже в таблице (`orderNameIdx`
 * из `container.fileFields`) ⇒ настоящий заказ (≠ имени) дописываем/конвертируем
 * в строку, иначе он теряется при сохранении .b3d. Возвращает true, если
 * дерево изменилось.
 */
export function patchHeaderArticle(roots, article, orderNameIdx = -1) {
  const a = article || {};
  const root = roots && roots[0];
  if (!root) return false;
  const vals = {
    Header: a.name,
    Name: a.code,
    ShortSign: a.shortSign,
    // заказ: канонический order + алиасы скриптов (OrderName/OrderNumber/Order)
    OrderName: [a.order, a.orderName, a.OrderName, a.orderNumber, a.OrderNumber, a.Order]
      .find((v) => typeof v === 'string' && v !== ''),
  };
  let changed = false;
  let orderKid = null;
  for (const k of root.kids || []) {
    if (!k || !ARTICLE_FIELDS.has(k.name)) continue;
    if (k.name === 'OrderName') orderKid = k;
    if (k.type !== 6) continue;
    const v = vals[k.name];
    if (typeof v !== 'string') continue;
    if (k.v === v) continue;
    k.v = v;
    k.raw = null;          // stringRaw не должен вернуть старые байты
    changed = true;
  }
  // Заказ задан (в т.ч. равный наименованию — Фасады_мастер ставит Заказ =
  // Наименование, а отсутствующее поле Базис показывает пустым): конвертируем
  // существующее нестроковое поле или добавляем новое (индекс — из таблицы).
  const order = vals.OrderName;
  const realOrder = typeof order === 'string' && order !== '' && !a._orderSynthetic;
  if (realOrder && orderKid && orderKid.type !== 6) {
    orderKid.type = 6;
    orderKid.v = order;
    orderKid.raw = null;
    changed = true;
  } else if (realOrder && !orderKid && Number.isInteger(orderNameIdx) && orderNameIdx >= 0) {
    const kids = root.kids || (root.kids = []);
    const at = kids.findIndex((k) => k && k.name === 'Thumbnail');
    const rec = { name: 'OrderName', nameIndex: orderNameIdx, type: 6, v: order };
    if (at >= 0) kids.splice(at + 1, 0, rec); else kids.push(rec);
    changed = true;
  }
  return changed;
}

/** Сериализовать header-дерево обратно в байты (без таблицы имён). */
export function serializeHeader(roots, tail = null) {
  const out = new ByteWriter(4096);
  const table = { idx: () => 0 };
  for (const r of roots || []) encodeRecord(r, table, out, true);
  if (tail && tail.length) out.bytes(tail);
  return out.done();
}
