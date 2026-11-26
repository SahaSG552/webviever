// src/b3d/inflate.js — СИНХРОННАЯ распаковка zlib/deflate (RFC 1950/1951).
//
// ЗАЧЕМ свой распаковщик: движок скриптов **синхронен** (контракт в
// docs/agents/script-engine.md), а браузерный `DecompressionStream` —
// асинхронный. `modelIOOperations.LoadModelFromFile` обязан вернуть модель
// СЕЙЧАС, как в Базисе, ⇒ payload .b3d надо разжать синхронно.
//
// Эталон — `node:zlib`: tools/b3d.inflate.test.mjs сверяет байт в байт на
// синтетике и на настоящих .b3d.
//
// Модуль — чистый ESM без node:-API: работает и в браузере, и в node-тестах.

const MAX_BITS = 15;

// длины/расстояния (RFC 1951, §3.2.5): код 257+ ⇒ длина, код 0+ ⇒ расстояние
const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
  35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258,
];
const LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
  3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
  257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
  7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
];
// порядок кодов длин в динамическом блоке (RFC 1951, §3.2.7)
const CLEN_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** Развернуть `len` бит числа (канонический код → индекс битов потока). */
function reverseBits(code, len) {
  let r = 0;
  for (let i = 0; i < len; i++) { r = (r << 1) | (code & 1); code >>>= 1; }
  return r;
}

/**
 * Таблица декодирования Хаффмана.
 *
 * Коды в потоке идут **старшим битом первым**, а биты в байте — с младшего,
 * поэтому канонический код разворачивается: индекс таблицы = биты потока
 * «как есть» (LSB-first). В таблице храним и символ, и его длину — длину
 * надо отдать потоку, иначе следующий код начнётся не с той биты.
 *
 * @param {Uint8Array} lengths длины кодов (0 = код не используется)
 * @param {number} n размер алфавита
 */
function buildTable(lengths, n) {
  const counts = new Int32Array(16);
  for (let i = 0; i < n; i++) counts[lengths[i]]++;
  counts[0] = 0;

  // канонические коды: по возрастанию длины, внутри длины — по номеру символа
  const codes = new Int32Array(n);
  let code = 0;
  let maxLen = 0;
  for (let len = 1; len <= MAX_BITS; len++) {
    for (let i = 0; i < n; i++) if (lengths[i] === len) codes[i] = code++;
    if (counts[len]) maxLen = len;
    code <<= 1;
  }

  // символы в каноническом порядке — для медленного пути (конец потока)
  const offs = new Int32Array(16);
  for (let len = 1; len < MAX_BITS; len++) offs[len + 1] = offs[len] + counts[len];
  const symbols = new Int32Array(n);
  for (let i = 0; i < n; i++) if (lengths[i]) symbols[offs[lengths[i]]++] = i;

  const size = 1 << maxLen;
  const sym = new Int32Array(size).fill(-1);
  const lenOf = new Uint8Array(size);
  for (let i = 0; i < n; i++) {
    const L = lengths[i];
    if (!L) continue;
    const rev = reverseBits(codes[i], L);
    for (let j = rev; j < size; j += (1 << L)) { sym[j] = i; lenOf[j] = L; }
  }
  return { sym, lenOf, counts, symbols, maxLen };
}

/** Фиксированное дерево литералов/длин (RFC 1951, §3.2.6). */
function fixedLitLengths() {
  const l = new Uint8Array(288);
  for (let i = 0; i < 144; i++) l[i] = 8;
  for (let i = 144; i < 256; i++) l[i] = 9;
  for (let i = 256; i < 280; i++) l[i] = 7;
  for (let i = 280; i < 288; i++) l[i] = 8;
  return l;
}

const FIXED_LIT = buildTable(fixedLitLengths(), 288);
const FIXED_DIST = buildTable(new Uint8Array(32).fill(5), 32);

/**
 * Adler-32 (RFC 1950) — контрольная сумма zlib-потока.
 * (В container.js есть такая же — здесь своя копия: модуль не должен тянуть
 * зависимость от контейнера, а правки отточенного container.js не нужны.)
 */
export function adler32(bytes) {
  let a = 1, b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a += bytes[i];
    if (a >= 65521) a -= 65521;
    b += a;
    if (b >= 65521) b -= 65521;
  }
  return ((b << 16) | a) >>> 0;
}

/**
 * Синхронно распаковать zlib-поток из диапазона [start, end) буфера.
 *
 * @param {Uint8Array} buf исходный буфер
 * @param {number} [start=0] начало потока
 * @param {number} [end=buf.length] конец потока (мусор после потока допустим)
 * @returns {{data: Uint8Array, complete: boolean, truncated: boolean, streamEnd: number}}
 *   `complete` — поток дочитан и Adler-32 сошёлся; `truncated` — обратное;
 *   `streamEnd` — смещение сразу за zlib-потоком (за Adler-32), −1 если неизвестно.
 */
export function inflateSync(buf, start = 0, end = buf.length) {
  const s = start | 0;
  const e = end | 0;
  if (s < 0 || e > buf.length || e < s) throw new Error('диапазон распаковки неверен');
  if (e - s < 2) throw new Error('zlib-поток слишком короткий');

  const cmf = buf[s];
  const flg = buf[s + 1];
  if ((cmf & 0x0f) !== 8) throw new Error('не zlib: метод сжатия ' + (cmf & 0x0f));
  if ((cmf >> 4) > 7) throw new Error('не zlib: окно больше 32 КБ');
  if (((cmf << 8) | flg) % 31 !== 0) throw new Error('не zlib: неверная контрольная сумма заголовка');
  if (flg & 0x20) throw new Error('zlib: preset-словарь не поддерживается');

  /* ── битовый буфер: биты идут с младшего ── */
  let pos = s + 2;      // следующий непрочитанный байт
  let val = 0;          // накопленные биты
  let cnt = 0;          // их количество
  let dry = false;      // вход исчерпан

  function fill(n) {
    while (cnt < n && pos < e) {
      val |= buf[pos++] << cnt;
      cnt += 8;
    }
    if (cnt < n) dry = true;
  }
  function peek(n) {
    if (cnt < n) fill(n);
    return n ? val & ((1 << n) - 1) : 0;
  }
  function consume(n) { cnt -= n; val >>>= n; }
  function readBits(n) {
    if (cnt < n) fill(n);
    if (cnt < n) throw new Error('неожиданный конец потока');
    const v = n ? val & ((1 << n) - 1) : 0;
    consume(n);
    return v;
  }
  function readByte() {
    if (cnt >= 8) { const v = val & 0xff; consume(8); return v; }
    if (pos < e) return buf[pos++];
    throw new Error('неожиданный конец потока');
  }
  /** Смещение в буфере первого непрочитанного байта (биты в буфере не учитываем). */
  function bytePos() { return pos - (cnt >> 3); }

  /* ── выход: растущий буфер (×2), с предохранителем от decompression bombs ── */
  // Cap: выход не может быть разумно больше входа ×80 и тем более 4 ГБ —
  // боевые .b3d распаковываются с коэффициентом ~2–10; всё, что сильнее
  // (malformed-файл / бомба), режется до OOM.
  const INFLATE_MAX_OUT = Math.min(4 * 1024 * 1024 * 1024, Math.max(64 << 20, (e - s) * 80));
  let out = new Uint8Array(1 << 16);
  let len = 0;
  function grow(extra) {
    let cap = out.length;
    while (cap < len + extra) cap *= 2;
    if (cap > INFLATE_MAX_OUT) throw new Error('inflate: подозрительно большой выход — распаковка прервана');
    const next = new Uint8Array(cap);
    next.set(out.subarray(0, len));
    out = next;
  }

  /** Декодировать символ по таблице Хаффмана. */
  function decodeSym(tbl) {
    if (cnt < tbl.maxLen) fill(tbl.maxLen);
    if (cnt >= tbl.maxLen) {
      const idx = val & ((1 << tbl.maxLen) - 1);
      const s2 = tbl.sym[idx];
      if (s2 >= 0) { consume(tbl.lenOf[idx]); return s2; }
      throw new Error('некорректный код Хаффмана');
    }
    // битов не хватило (конец потока) — decoding по одному биту
    let code = 0, first = 0, index = 0;
    for (let len = 1; len <= MAX_BITS; len++) {
      if (dry) throw new Error('неожиданный конец потока');
      code |= readBits(1);
      const count = tbl.counts[len];
      if (code - first < count) return tbl.symbols[index + (code - first)];
      index += count;
      first += count;
      first <<= 1;
      code <<= 1;
    }
    throw new Error('некорректный код Хаффмана');
  }

  /** Основной цикл блока: литералы, длины/расстояния. */
  function decodeBlock(litTbl, distTbl) {
    for (;;) {
      const sym = decodeSym(litTbl);
      if (sym < 256) {
        if (len === out.length) grow(1);
        out[len++] = sym;
        continue;
      }
      if (sym === 256) return;                      // конец блока
      const li = sym - 257;
      if (li >= LENGTH_BASE.length) throw new Error('некорректный код длины');
      const matchLen = LENGTH_BASE[li] + readBits(LENGTH_EXTRA[li]);
      const dsym = decodeSym(distTbl);
      if (dsym >= DIST_BASE.length) throw new Error('некорректный код расстояния');
      const dist = DIST_BASE[dsym] + readBits(DIST_EXTRA[dsym]);
      if (dist > len) throw new Error('расстояние больше распакованных данных');
      if (len + matchLen > out.length) grow(matchLen);
      let src = len - dist;
      if (dist >= matchLen) {
        out.set(out.subarray(src, src + matchLen), len);   // области не пересекаются
        len += matchLen;
      } else {
        // перекрытие (повторяющийся узор) — копия по байту
        for (let i = 0; i < matchLen; i++) out[len++] = out[src++];
      }
    }
  }

  /** Динамический блок: два дерева Хаффмана по длинам из потока. */
  function readDynamicTables() {
    const hlit = readBits(5) + 257;
    const hdist = readBits(5) + 1;
    const hclen = readBits(4) + 4;
    const clens = new Uint8Array(19);
    for (let i = 0; i < hclen; i++) clens[CLEN_ORDER[i]] = readBits(3);
    const clTbl = buildTable(clens, 19);

    const lengths = new Uint8Array(hlit + hdist);
    let i = 0;
    while (i < hlit + hdist) {
      const sym = decodeSym(clTbl);
      if (sym < 16) { lengths[i++] = sym; continue; }
      let rep = 0, val16 = 0;
      if (sym === 16) {
        if (i === 0) throw new Error('код повтора без предыдущей длины');
        val16 = lengths[i - 1];
        rep = 3 + readBits(2);
      } else if (sym === 17) {
        rep = 3 + readBits(3);
      } else {
        rep = 11 + readBits(7);
      }
      if (i + rep > hlit + hdist) throw new Error('повтор выходит за алфавит');
      for (let k = 0; k < rep; k++) lengths[i++] = val16;
    }
    return {
      lit: buildTable(lengths.subarray(0, hlit), hlit),
      dist: buildTable(lengths.subarray(hlit), hdist),
    };
  }

  /* ── разбор блоков ── */
  let error = null;
  let streamEnd = -1;
  try {
    for (;;) {
      const last = readBits(1);
      const type = readBits(2);
      if (type === 0) {
        // stored: выровнять до байта, LEN/NLEN, данные
        consume(cnt & 7);
        const lo = readByte(), hi = readByte();
        const nlo = readByte(), nhi = readByte();
        const blen = lo | (hi << 8);
        const bnl = nlo | (nhi << 8);
        if ((blen ^ 0xffff) !== bnl) throw new Error('stored-блок: неверная длина');
        if (len + blen > out.length) grow(blen);
        if (cnt === 0 && pos + blen <= e) {
          out.set(buf.subarray(pos, pos + blen), len);
          pos += blen;
          len += blen;
        } else {
          for (let i = 0; i < blen; i++) out[len++] = readByte();
        }
      } else if (type === 1) {
        decodeBlock(FIXED_LIT, FIXED_DIST);
      } else if (type === 2) {
        const t = readDynamicTables();
        decodeBlock(t.lit, t.dist);
      } else {
        throw new Error('зарезервированный тип блока');
      }
      if (last) break;
    }
    // Adler-32 (4 байта BE) — сразу за потоком
    consume(cnt & 7);
    const a0 = readByte(), a1 = readByte(), a2 = readByte(), a3 = readByte();
    streamEnd = bytePos();
    const want = ((a0 << 24) | (a1 << 16) | (a2 << 8) | a3) >>> 0;
    const got = adler32(out.subarray(0, len));
    if (want !== got) throw new Error('не сошёлся Adler-32 (поток повреждён)');
  } catch (err) {
    error = err;
  }

  const data = out.subarray(0, len);
  if (error && len === 0) {
    throw new Error('payload не распаковывается: ' + (error && error.message ? error.message : error), { cause: error });
  }
  return {
    data,
    complete: !error,
    truncated: !!error,
    streamEnd,
    error: error ? (error.message || String(error)) : '',
  };
}
