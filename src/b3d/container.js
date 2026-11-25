// src/b3d/container.js — контейнер BZ85 (файл .b3d/файл заказа Базиса).
// Разбор верхнего уровня: магия, таблица полей уровня файла, PNG-превью,
// границы zlib-payload и хвост 64 байта (SHA-512(тело ‖ salt8)).
//
// Формат (RE-NOTES §1 владельца формата, B3D2XML):
//   0x00 "BZ85" | 0x04 01 00 00 FF | 0x08 u16 BE число полей | нули до 0x11
//   0x11 таблица полей: [u32 LE len][ASCII] × N
//   далее (по замеру Test.b3d): PNG-превью 268..2991 (внутри — свой zlib IDAT),
//   затем header-запись 2991..3351, затем zlib-payload 3351.. и хвост 64 Б
//
// Модуль — чистый ESM без node:-API: работает и в браузере, и в node-тестах.

const MAGIC = [0x42, 0x5a, 0x38, 0x35];      // "BZ85"
const TAIL_LEN = 64;                          // хвост = SHA-512(тело ‖ salt8)
const TABLE_OFF = 0x11;                       // таблица полей уровня файла
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47];     // PNG
const IEND = [0x49, 0x45, 0x4e, 0x44];        // последний чанк PNG

/** Магия BZ85? */
export function isB3d(buf) {
  return buf.length >= 4 && MAGIC.every((b, i) => buf[i] === b);
}

/**
 * Разбор контейнера: границы payload, таблица полей уровня файла, превью, хвост.
 * `fileFields` — имена полей уровня ФАЙЛА (таблица контейнера);
 * словарь payload'а — отдельная вещь (задача 2, `parsePool(payload)`).
 *
 * ВАЖНО (замерено 25.10.2026 на «Медовая_Гостиная_Стеллаж_МДФ.b3d»): хвост
 * SHA-512 (64 Б) есть НЕ ВО ВСЕХ файлах. У части файлов zlib-пayload идёт
 * прямо до конца файла ⇒ безусловное отрезание последних 64 байт обрывало
 * поток («unexpected end of file») и ломало разбор последней записи.
 * Поэтому payloadEnd = конец файла, а «мусор» после потока (если хвост есть)
 * отбрасывает сам inflate (ошибка «Trailing junk» — уже обрабатывается).
 */
export function parseContainer(buf) {
  if (!isB3d(buf)) throw new Error('не BZ85');
  if (buf.length <= TAIL_LEN + 4) throw new Error('файл слишком короткий');
  const payloadEnd = buf.length;
  const table = readFieldTable(buf);
  const thumb = readThumb(buf, table.end);
  // payload идёт после превью; внутри PNG лежит свой zlib (IDAT) — его пропускаем.
  const from = Math.max(table.end, thumb ? thumb.end : 0);
  const payloadStart = findPayloadStart(buf, from, payloadEnd);
  if (payloadStart < 0) throw new Error('zlib-payload не найден');
  return {
    fileFields: table.names,
    // header-объект: между PNG-превью и zlib-payload; в нём параметры изделия
    headerStart: from,
    headerEnd: payloadStart,
    payloadStart,
    payloadEnd,
    tail: buf.subarray(buf.length - TAIL_LEN),   // информационно: хвост есть не во всех файлах
    thumb: thumb ? thumb.data : null,
    // границы превью в файле: чтобы «Сохранить» могло подменить картинку
    // (писать вместо PNG шаблона свой кадр сцены)
    thumbStart: thumb ? thumb.start : -1,
    thumbEnd: thumb ? thumb.end : -1,
  };
}

/**
 * Распаковать zlib-payload — диапазон [start, end) исходного файла.
 * DecompressionStream('deflate') — zlib-обёртка, как в самом .b3d.
 */
export async function inflatePayload(buf, start, end) {
  const r = await inflatePayloadInfo(buf, start, end);
  return r.data;
}

/** Порция входа, которую скармливаем DecompressionStream за раз. */
const INFLATE_STEP = 4096;

/**
 * Adler-32 (RFC 1950) — контрольная сумма zlib-потока: последние 4 байта
 * сжатого потока = контрольная сумма РАСПАКОВАННЫХ данных.
 * Нужна, чтобы отличить полный поток от обрезанного/потерянного.
 */
function adler32(bytes) {
  let a = 1, b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a += bytes[i];
    if (a >= 65521) a -= 65521;
    b += a;
    if (b >= 65521) b -= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/** Позиция 4-байтового окна (big-endian) со значением sum в [from, limit). */
function findSum(buf, from, limit, sum) {
  const b0 = (sum >>> 24) & 0xff, b1 = (sum >>> 16) & 0xff;
  const b2 = (sum >>> 8) & 0xff, b3 = sum & 0xff;
  for (let i = limit - 4; i >= from; i--) {
    if (buf[i] === b0 && buf[i + 1] === b1 && buf[i + 2] === b2 && buf[i + 3] === b3) return i;
  }
  return -1;
}

/**
 * Мягкая распаковка: вход скармливается порциями, вывод читается параллельно.
 *
 * ЗАЧЕМ: Chromium при «Junk found after end of compressed data» (мусор после
 * zlib-потока — например, 64-байтный хвост SHA-512) ОТБРАСЫВАЕТ уже
 * накопленный вывод: отдаёт только первый буфер (131 072 Б) вместо всех
 * 1 390 096 Б (замерено 25.10.2026 на АР263.b3d). Node при этом распаковывает
 * поток целиком — расхождение браузера и node.
 * Порция по 4096 Б + параллельное чтение ⇒ Chromium успевает отдать вывод
 * ДО ошибки, и результат совпадает с node.
 */
async function inflateSoft(buf, start, end) {
  const chunks = [];
  let out = 0;
  let error = null;
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  // читаем вывод параллельно с записью входа
  const pump = (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) { chunks.push(value); out += value.length; }
      }
    } catch (e) {
      if (!error) error = e;
    }
  })();
  try {
    for (let i = start; i < end; i += INFLATE_STEP) {
      await writer.write(buf.subarray(i, Math.min(i + INFLATE_STEP, end)));
    }
    await writer.close();
  } catch (e) {
    // «Junk found after end of compressed data» — мусор после потока, не обрыв
    if (!error) error = e;
  }
  await pump;
  return { chunks, out, error };
}

/**
 * То же + признак целостности потока: `complete` = поток дошёл до конца
 * (мусор после потока не считаем обрывом), `truncated` = вывод не сошёлся
 * по Adler-32 (поток оборван или потерян).
 * Нужен, чтобы предупредить пользователя об обрезанном файле, а не молча
 * показать половину модели.
 */
export async function inflatePayloadInfo(buf, start, end) {
  const { chunks, out, error } = await inflateSoft(buf, start, end);
  if (!out) {
    const m = error && error.message ? error.message : String(error ?? 'нет данных');
    throw new Error('payload не распаковывается: ' + m, { cause: error });
  }
  const res = new Uint8Array(out);
  let o = 0;
  for (const c of chunks) { res.set(c, o); o += c.length; }
  // целостность: Adler-32 распакованных данных = последние 4 байта потока
  const sum = adler32(res);
  const sumPos = findSum(buf, start, end, sum);
  const msg = error && error.message ? String(error.message) : '';
  const junk = /Trailing junk|Junk found|extra data|unused/i.test(msg);
  return {
    data: res,
    complete: sumPos >= 0,
    truncated: sumPos < 0,
    error: sumPos >= 0 ? msg : (msg || 'поток не сошёлся по Adler-32'),
    streamEnd: sumPos >= 0 ? sumPos + 4 : -1,
  };
}

/**
 * Таблица полей уровня файла: [u32 LE len][ASCII] × N с 0x11.
 * Счётчик в шапке (u16 BE по 0x08) — верхняя граница; на непечатном байте
 * таблица обрывается (так же, как в ридере Базиса).
 */
function readFieldTable(buf) {
  const count = (buf[0x08] << 8) | buf[0x09];
  const names = [];
  let o = TABLE_OFF;
  let end = TABLE_OFF;
  while (names.length < count && o + 4 <= buf.length) {
    const len = u32le(buf, o);
    if (len === 0 || len > 256 || o + 4 + len > buf.length) break;
    const bytes = buf.subarray(o + 4, o + 4 + len);
    if (!printable(bytes)) break;
    names.push(String.fromCharCode(...bytes));
    o += 4 + len;
    end = o;
  }
  return { names, end };
}

/** PNG-превью: от сигнатуры до конца чанка IEND (IEND + 4 байта CRC). */
function readThumb(buf, from) {
  const start = findSeq(buf, PNG_SIG, from);
  if (start < 0) return null;
  const iend = findSeq(buf, IEND, start);
  if (iend < 0) return null;
  const end = Math.min(iend + 8, buf.length);
  return { data: buf.subarray(start, end), start, end };
}

/** Начало zlib-payload: первый корректный zlib-заголовок после from (до limit). */
function findPayloadStart(buf, from, limit) {
  for (let i = from; i + 2 < limit; i++) {
    const cmf = buf[i];
    if ((cmf & 0x0f) !== 8) continue;                    // CM = 8 (deflate)
    if ((cmf >> 4) > 7) continue;                        // CINFO: окно ≤ 32 КБ
    if (((cmf << 8) | buf[i + 1]) % 31 !== 0) continue;   // FCHECK (RFC 1950)
    if ((buf[i + 2] & 0x06) === 0x06) continue;           // BTYPE = 3 зарезервирован
    return i;
  }
  return -1;
}

function printable(bytes) {
  for (const c of bytes) if (c < 0x20 || c > 0x7e) return false;
  return true;
}

function findSeq(buf, seq, from) {
  outer:
  for (let i = from; i + seq.length <= buf.length; i++) {
    for (let j = 0; j < seq.length; j++) if (buf[i + j] !== seq[j]) continue outer;
    return i;
  }
  return -1;
}

function u32le(buf, off) {
  return (buf[off] | (buf[off + 1] << 8) | (buf[off + 2] << 16) | (buf[off + 3] << 24)) >>> 0;
}
