// zip.js — сборка выгрузки скриптов в zip-архив (свой writer, без библиотек).
//
// Зачем свой writer: браузерный `CompressionStream` умеет только поток deflate, а
// zip — это контейнер с локальными заголовками, центральным каталогом и EOCD.
// Сто с лишним строк формата PKZIP 2.0 — меньше и надёжнее, чем зависимость.
//
// Формат: метод 8 (deflate) через `CompressionStream('deflate-raw')`; если потока
// нет (старый браузер) — метод 0 (store): архив остаётся корректным, просто
// без сжатия. Имена файлов помечаются флагом UTF-8 (бит 11), поэтому кириллица
// в названиях читается как есть.
//
// Проверка архива — в tools/scripts.fs.test.mjs: там его распаковывает
// `node:zlib` (сторонний распаковщик, а не наш же код).

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

/** CRC-32 (IEEE) — как требует формат zip. */
export function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function toBytes(data) {
  if (data == null) return new Uint8Array(0);
  if (data instanceof Uint8Array) return data;
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new TextEncoder().encode(String(data));
}

/** Дата/время в формате MS-DOS (то, что ждёт zip). */
function dosStamp(date) {
  const y = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((y - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/** deflate-raw через CompressionStream; null — если потока нет. */
async function deflateRaw(bytes) {
  if (typeof CompressionStream !== 'function') return null;
  let reader = null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    reader = cs.readable.getReader();
    // Читать надо ПАРАЛЛЕЛЬНО записи: в Chromium `writer.close()` ждёт, пока
    //transform допишет сжатые данные в очередь, а та очередь не разбирается
    // до `read()`. Если сначала закрыть запись, а потом читать, — deadlock.
    const chunks = [];
    let total = 0;
    const pump = (async () => {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        total += value.length;
      }
    })();
    await writer.write(bytes);
    await writer.close();
    await pump;
    const out = new Uint8Array(total);
    let p = 0;
    for (const c of chunks) { out.set(c, p); p += c.length; }
    return out;
  } catch (e) {
    if (reader) { try { await reader.cancel(); } catch (e2) { /* поток уже мёртв */ } }
    return null;   // без сжатия — архив всё равно корректен
  }
}

/**
 * Собрать zip-архив.
 * @param {Array<{name: string, bytes?: Uint8Array, data?: string|Uint8Array}>} entries
 * @param {{compress?: boolean, date?: Date}} [opts]
 * @returns {Promise<Uint8Array>}
 */
export async function writeZip(entries, opts = {}) {
  const stamp = dosStamp(opts.date || new Date());
  const parts = [];
  const central = [];
  let offset = 0;

  for (const e of entries || []) {
    const name = String(e.name || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!name) continue;
    const raw = toBytes(e.bytes != null ? e.bytes : e.data);
    const crc = crc32(raw);
    let method = 0;
    let payload = raw;
    if (opts.compress !== false) {
      const packed = await deflateRaw(raw);
      if (packed) { method = 8; payload = packed; }
    }
    const nameBytes = new TextEncoder().encode(name);
    const local = new Uint8Array(30 + nameBytes.length);
    const dv = new DataView(local.buffer);
    dv.setUint32(0, 0x04034b50, true);      // сигнатура локального заголовка
    dv.setUint16(4, 20, true);              // version needed
    dv.setUint16(6, 0x0800, true);          // флаги: имена в UTF-8
    dv.setUint16(8, method, true);
    dv.setUint16(10, stamp.time, true);
    dv.setUint16(12, stamp.date, true);
    dv.setUint32(14, crc, true);
    dv.setUint32(18, payload.length, true); // сжатый размер
    dv.setUint32(22, raw.length, true);     // исходный размер
    dv.setUint16(26, nameBytes.length, true);
    dv.setUint16(28, 0, true);              // extra
    local.set(nameBytes, 30);
    parts.push(local, payload);
    central.push({ nameBytes, method, crc, comp: payload.length, raw: raw.length, offset });
    offset += local.length + payload.length;
  }

  const cdParts = [];
  let cdSize = 0;
  for (const c of central) {
    const h = new Uint8Array(46 + c.nameBytes.length);
    const dv = new DataView(h.buffer);
    dv.setUint32(0, 0x02014b50, true);      // сигнатура записи каталога
    dv.setUint16(4, 20, true);              // version made by
    dv.setUint16(6, 20, true);              // version needed
    dv.setUint16(8, 0x0800, true);
    dv.setUint16(10, c.method, true);
    dv.setUint16(12, stamp.time, true);
    dv.setUint16(14, stamp.date, true);
    dv.setUint32(16, c.crc, true);
    dv.setUint32(20, c.comp, true);
    dv.setUint32(24, c.raw, true);
    dv.setUint16(28, c.nameBytes.length, true);
    dv.setUint16(30, 0, true);              // extra
    dv.setUint16(32, 0, true);              // comment
    dv.setUint16(34, 0, true);              // disk
    dv.setUint16(36, 0, true);              // internal attrs
    dv.setUint32(38, 0, true);              // external attrs
    dv.setUint32(42, c.offset, true);
    h.set(c.nameBytes, 46);
    cdParts.push(h);
    cdSize += h.length;
  }

  const eocd = new Uint8Array(22);
  const dv = new DataView(eocd.buffer);
  dv.setUint32(0, 0x06054b50, true);        // end of central directory
  dv.setUint16(4, 0, true);
  dv.setUint16(6, 0, true);
  dv.setUint16(8, central.length, true);
  dv.setUint16(10, central.length, true);
  dv.setUint32(12, cdSize, true);
  dv.setUint32(16, offset, true);
  dv.setUint16(20, 0, true);

  const total = offset + cdSize + eocd.length;
  const out = new Uint8Array(total);
  let p = 0;
  for (const part of parts) { out.set(part, p); p += part.length; }
  for (const part of cdParts) { out.set(part, p); p += part.length; }
  out.set(eocd, p);
  return out;
}
