// tools/furn-lib.mjs — общий разбор бинарных контейнеров Базиса.
//
// Три формата, один каркас:
//   .b3d / .f3d / .fr3d — контейнер BZ85: магия "BZ85", затем тот же каркас,
//                        что у .config, но МАГИЯ 4 байта впереди;
//   .config           — тот же каркас БЕЗ магии (смещение 4 байта назад).
//
// Каркас (замер: Fasteners.config, MEBCOM-файлы):
//   0x00  u32  "BZ85"                     — магия (только для .b3d/.f3d/.fr3d)
//   0x04  u32  01 00 00 FF                — версия/флаги
//   0x08  u16BE число полей уровня файла
//   0x0A  u16BE 0
//   0x0C  5 нулевых байта
//   0x11  таблица полей файла: [u32LE len][ASCII] × N
//   далее — данные файла (для .config: поток записей XBS; для .b3d/.f3d:
//           PNG-превью, затем zlib-payload с потоком записей XBS).
//
// Поток записей XBS (совпадает с src/b3d/records.js):
//   запись := u32LE index, u32LE childCount, u8 type, payload(type)
//   типы: 0 null, 1 false, 2 true, 3 u8, 4 int32, 5 f64, 6 string(UTF-16LE),
//         7 blob, 8 null, 9 u64, 10 f64
//   index адресует СЛОВАРЬ ЗАПИСЕЙ, а не таблицу полей файла.
//
// Модуль ESM; использует только node:zlib (в tools/ это разрешено).

import zlib from 'node:zlib';

export const MAGIC = [0x42, 0x5a, 0x38, 0x35];   // "BZ85"
export const TAIL_LEN = 64;                       // хвост = SHA-512(тело ‖ salt8)

/** Поток байт: Buffer/Uint8Array → DataView. */
function viewOf(buf) {
  return new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
}

/** Есть ли магия BZ85 в начале? */
export function isBz85(buf) {
  return buf.length >= 4 && MAGIC.every((b, i) => buf[i] === b);
}

/**
 * Таблица полей уровня файла: [u32LE len][ASCII] × N.
 * Останавливается на первом не-имени (len = 0 / > 256 / непечатный байт).
 * Возвращает { names, end } — end = смещение за таблицей.
 */
export function parseFieldTable(buf, off) {
  const dv = viewOf(buf);
  const names = [];
  let o = off;
  while (o + 4 <= buf.length) {
    const len = dv.getUint32(o, true);
    if (len === 0 || len > 256 || o + 4 + len > buf.length) break;
    const bytes = buf.subarray(o + 4, o + 4 + len);
    let ok = true;
    for (const b of bytes) if (b < 0x20 || b > 0x7e) { ok = false; break; }
    if (!ok) break;
    names.push(Buffer.from(bytes).toString('latin1'));
    o += 4 + len;
  }
  return { names, end: o };
}

/**
 * Разбор шапки контейнера.
 * hasMagic = true  → таблица по 0x11 (файлы .b3d/.f3d/.fr3d)
 * hasMagic = false → таблица по 0x0D (файлы .config)
 */
export function parseHeader(buf, hasMagic) {
  const tableOff = hasMagic ? 0x11 : 0x0d;
  const countOff = hasMagic ? 0x08 : 0x04;
  const count = (buf[countOff] << 8) | buf[countOff + 1];
  const t = parseFieldTable(buf, tableOff);
  return { fileFields: t.names, fileFieldsEnd: t.end, declaredFieldCount: count, tableOff };
}

/**
 * Поток записей XBS из буфера, начиная со смещения start.
 * names — словарь имён (индекс записи адресует его).
 * Возвращает { roots, flat, end, count }.
 */
export function parseRecords(buf, start, names, end) {
  const dv = viewOf(buf);
  const dec = new TextDecoder('utf-16le');
  const limit = end ?? buf.length;
  let p = start;
  const roots = [];
  const flat = [];
  const stack = [];
  const TYPE_LEN = { 0: 0, 1: 0, 2: 0, 8: 0, 3: 1, 4: 4, 5: 8, 10: 8, 9: 8 };

  function readOne(parent, depth) {
    if (p + 9 > limit) return null;
    const at = p;
    const idx = dv.getUint32(p, true);
    const childCount = dv.getUint32(p + 4, true);
    const type = buf[p + 8];
    p += 9;
    let v = null, raw = null;
    switch (type) {
      case 3: if (p + 1 > limit) return null; v = buf[p]; p += 1; break;
      case 4: if (p + 4 > limit) return null; v = dv.getInt32(p, true); p += 4; break;
      case 5: case 10: if (p + 8 > limit) return null; v = dv.getFloat64(p, true); p += 8; break;
      case 9: if (p + 8 > limit) return null; v = dv.getBigUint64(p, true); p += 8; break;
      case 6: { if (p + 4 > limit) return null; const n = dv.getUint32(p, true); p += 4; if (p + 2 * n > limit) return null; raw = buf.subarray(p, p + 2 * n); p += 2 * n; v = dec.decode(raw); break; }
      case 7: { if (p + 4 > limit) return null; const n = dv.getUint32(p, true); p += 4; if (p + n > limit) return null; raw = buf.subarray(p, p + n); p += n; break; }
      default: break;
    }
    const rec = { at, idx, name: idx < names.length ? names[idx] : null, type, v, raw, kids: [] };
    flat.push({ rec, depth });
    if (parent) parent.kids.push(rec); else roots.push(rec);
    if (childCount > 0 && childCount < 1000000) stack.push({ node: rec, rem: childCount, depth });
    return rec;
  }

  readOne(null, 0);
  while (stack.length) {
    const top = stack[stack.length - 1];
    if (top.rem <= 0) { stack.pop(); continue; }
    top.rem--;
    if (!readOne(top.node, top.depth + 1)) break;
  }
  return { roots, flat, end: p, count: flat.length };
}

/**
 * Распаковать zlib-поток [start, end).
 * finishFlush = Z_SYNC_FLUSH — терпит и хвост мусора после конца потока,
 * и обрезанный поток (в файлах Базиса это обычное дело).
 */
export function inflateRange(buf, start, end) {
  return zlib.inflateSync(buf.subarray(start, end), { finishFlush: zlib.constants.Z_SYNC_FLUSH });
}

/**
 * Найти начало zlib-потока (deflate, RFC1950) в диапазоне [from, limit).
 * Проверка: заголовок RFC1950 И успешная распаковка, результат которой
 * похож на payload XBS (8 байт префикса + словарь имён).
 */
export function findZlib(buf, from, limit) {
  for (let i = from; i + 2 < limit; i++) {
    const cmf = buf[i];
    if ((cmf & 0x0f) !== 8) continue;
    if ((cmf >> 4) > 7) continue;
    if (((cmf << 8) | buf[i + 1]) % 31 !== 0) continue;
    if ((buf[i + 2] & 0x06) === 0x06) continue;
    const out = tryInflate(buf, i, limit);
    if (out && looksLikePayload(out)) return i;
  }
  return -1;
}

/** Распаковать с ограничением выхода (защита от мусора). */
function tryInflate(buf, start, end) {
  try {
    return zlib.inflateSync(buf.subarray(start, end), {
      finishFlush: zlib.constants.Z_SYNC_FLUSH,
      maxOutputLength: 64 * 1024 * 1024,
    });
  } catch { return null; }
}

/** Похоже ли содержимое на payload XBS: 8 байт префикса + словарь имён. */
export function looksLikePayload(out) {
  if (out.length < 16) return false;
  const dv = viewOf(out);
  let o = 8, n = 0;
  while (o + 4 <= out.length && n < 4) {
    const len = dv.getUint32(o, true);
    if (len === 0 || len > 0x400 || o + 4 + len > out.length) break;
    for (const b of out.subarray(o + 4, o + 4 + len)) if (b < 0x20 || b > 0x7e) return false;
    n++; o += 4 + len;
  }
  return n >= 3;
}

/** PNG-превью: сигнатура … IEND+CRC. */
export function findPng(buf, from) {
  const sig = [0x89, 0x50, 0x4e, 0x47];
  let s = -1;
  for (let i = from; i + 4 <= buf.length; i++) {
    if (buf[i] === sig[0] && buf[i + 1] === sig[1] && buf[i + 2] === sig[2] && buf[i + 3] === sig[3]) { s = i; break; }
  }
  if (s < 0) return null;
  const iend = buf.indexOf(Buffer.from('IEND'), s, 'latin1');
  if (iend < 0) return null;
  return { start: s, end: Math.min(iend + 8, buf.length) };
}

/**
 * Полный разбор контейнера .b3d/.f3d/.fr3d.
 * Возвращает { fileFields, thumb, payloadStart, payloadEnd, payload }.
 */
export function parseContainer(buf) {
  if (!isBz85(buf)) throw new Error('нет магии BZ85');
  const h = parseHeader(buf, true);
  const tail = buf.subarray(buf.length - TAIL_LEN);
  const limit = buf.length - TAIL_LEN;
  const png = findPng(buf, h.fileFieldsEnd);
  const from = Math.max(h.fileFieldsEnd, png ? png.end : 0);
  const payloadStart = findZlib(buf, from, limit);
  if (payloadStart < 0) throw new Error('zlib-payload не найден');
  return {
    fileFields: h.fileFields,
    fileFieldsEnd: h.fileFieldsEnd,
    declaredFieldCount: h.declaredFieldCount,
    thumb: png ? png : null,
    payloadStart,
    payloadEnd: limit,
    tail,
    payload: inflateRange(buf, payloadStart, limit),
  };
}

/**
 * Словарь имён внутри распакованного payload'а:
 * 8 байт префикса, затем [u32LE len][ASCII] × N.
 * Индекс записи адресует словарь СРЕЗАННЫЙ от маркера 'ID'
 * (в .b3d/.f3d это 8 служебных имён T,X,Y,Z,q,x,y,z — см. src/b3d/records.js).
 */
export function parsePayloadPool(payload) {
  const dv = viewOf(payload);
  const all = [];
  let o = 8;
  while (o + 4 <= payload.length) {
    const len = dv.getUint32(o, true);
    if (len === 0 || len > 0x400 || o + 4 + len > payload.length) break;
    const bytes = payload.subarray(o + 4, o + 4 + len);
    let ok = true;
    for (const b of bytes) if (b < 0x20 || b > 0x7e) { ok = false; break; }
    if (!ok) break;
    all.push(Buffer.from(bytes).toString('latin1'));
    o += 4 + len;
  }
  const first = all.indexOf('ID');
  return { all, names: all.slice(first < 0 ? 8 : first), end: o };
}

/** Человекочитаемое имя типа записи. */
export const TYPE_NAME = {
  0: 'null', 1: 'false', 2: 'true', 3: 'u8', 4: 'int32', 5: 'f64',
  6: 'string', 7: 'blob', 8: 'null', 9: 'u64', 10: 'f64',
};

/** Плоский обход дерева записей. */
export function walk(node, fn, depth = 0) {
  fn(node, depth);
  for (const k of node.kids) walk(k, fn, depth + 1);
}
