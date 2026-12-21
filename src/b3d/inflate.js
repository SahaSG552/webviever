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
//
// Устройство горячего цикла (perf, замер 21.12.2026 на MEBCOM1169, выход
// 463 МБ): всё состояние битового буфера (`pos/val/cnt`) и выходного буфера
// (`out/len`) — ЛОКАЛЬНЫЕ переменные этой функции, без замыканий. Прежняя
// версия держала их в замыканиях `fill/consume/readBits/decodeSym`, и каждый
// символ декодировался через цепочку вызовов (~62 % самобытного времени
// CPU-профиля). Теперь декодирование символа инлайнится в цикл блока, а
// «медленный путь» посимвольного канонического декодирования удалён как
// мёртвый код: он достижим только когда `fill` не смог набрать maxLen бит,
// а это и есть конец потока — там он сразу бросал «неожиданный конец
// потока», что и делает инлайн-ветка `if (cnt < maxLen) → error`.
// Adler-32 считается чанками по 65536 байт с одним `%` на чанк (было два
// сравнения на каждый байт — 24 % профиля).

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
 *
 * Чанками по NMAX байт с одним `%` на чанк вместо двух сравнений на байт.
 * NMAX ограничен сверху, чтобы a и b оставались SMI (≤ 2^30): при NMAX = 2500
 * b < 2500·65520 + 255·2500²/2 ≈ 9.6·10^8. Чанки больше (5552, 65536) уводят
 * b в double-арифметику — замедляются в 2–3 раза (замер 21.12.2026).
 */
export function adler32(bytes) {
  let a = 1, b = 0;
  const len = bytes.length;
  const NMAX = 2500;
  let i = 0;
  while (i < len) {
    const end = i + NMAX < len ? i + NMAX : len;
    for (; i + 8 <= end; i += 8) {
      a += bytes[i];     b += a;
      a += bytes[i + 1]; b += a;
      a += bytes[i + 2]; b += a;
      a += bytes[i + 3]; b += a;
      a += bytes[i + 4]; b += a;
      a += bytes[i + 5]; b += a;
      a += bytes[i + 6]; b += a;
      a += bytes[i + 7]; b += a;
    }
    for (; i < end; i++) {
      a += bytes[i];
      b += a;
    }
    a %= 65521;
    b %= 65521;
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

  /* ── битовый буфер: биты идут с младшего; состояние — локальные ── */
  let pos = s + 2;      // следующий непрочитанный байт
  let val = 0;          // накопленные биты
  let cnt = 0;          // их количество

  /* ── выход: растущий буфер (×2), с предохранителем от decompression bombs ── */
  // Cap: выход не может быть разумно больше входа ×80 и тем более 4 ГБ —
  // боевые .b3d распаковываются с коэффициентом ~2–10; всё, что сильнее
  // (malformed-файл / бомба), режется до OOM.
  const INFLATE_MAX_OUT = Math.min(4 * 1024 * 1024 * 1024, Math.max(64 << 20, (e - s) * 80));
  let out = new Uint8Array(1 << 16);
  let len = 0;

  let error = null;     // строка ошибки; null — поток декодирован целиком
  let streamEnd = -1;

  // Все ошибки декодирования (как было в try/catch) — запись в `error` +
  // выход из `done`. Частичные данные возвращаются с truncated=true.
  done: {
    for (;;) {          // блоки
      // last(1 бит) + type(2 бита)
      if (cnt < 3) {
        while (cnt < 3 && pos < e) { val |= buf[pos++] << cnt; cnt += 8; }
        if (cnt < 3) { error = 'неожиданный конец потока'; break done; }
      }
      const last = val & 1;
      const type = (val >>> 1) & 3;
      val >>>= 3; cnt -= 3;

      if (type === 0) {
        // stored: выровнять до байта, LEN/NLEN, данные
        const align = cnt & 7;
        val >>>= align; cnt -= align;
        let hdr = 0;
        for (let k = 0; k < 4; k++) {
          let byte;
          if (cnt >= 8) { byte = val & 0xff; val >>>= 8; cnt -= 8; }
          else if (pos < e) { byte = buf[pos++]; }
          else { error = 'неожиданный конец потока'; break done; }
          hdr |= byte << (k * 8);
        }
        const blen = hdr & 0xffff;
        const bnl = (hdr >>> 16) & 0xffff;
        if ((blen ^ 0xffff) !== bnl) { error = 'stored-блок: неверная длина'; break done; }
        if (len + blen > out.length) {
          let cap = out.length;
          while (cap < len + blen) cap *= 2;
          if (cap > INFLATE_MAX_OUT) { error = 'inflate: подозрительно большой выход — распаковка прервана'; break done; }
          const next = new Uint8Array(cap);
          next.set(out.subarray(0, len));
          out = next;
        }
        if (cnt === 0 && pos + blen <= e) {
          out.set(buf.subarray(pos, pos + blen), len);
          pos += blen;
          len += blen;
        } else {
          // ВАЖНО (совместимость с прежней версией): в `out[len++] = readByte()`
          // постинкремент len выполняется ДО вызова readByte, поэтому при
          // «неожиданный конец потока» len уже на 1 больше, а последний байт
          // остаётся нулём. Сохраняем это поведение байт-в-байт.
          for (let i = 0; i < blen; i++) {
            const slot = len++;
            let byte;
            if (cnt >= 8) { byte = val & 0xff; val >>>= 8; cnt -= 8; }
            else if (pos < e) { byte = buf[pos++]; }
            else { error = 'неожиданный конец потока'; break done; }
            out[slot] = byte;
          }
        }
      } else if (type === 1 || type === 2) {
        let litTbl, distTbl;
        if (type === 1) {
          litTbl = FIXED_LIT;
          distTbl = FIXED_DIST;
        } else {
          // динамический блок: два дерева Хаффмана по длинам из потока
          if (cnt < 5) {
            while (cnt < 5 && pos < e) { val |= buf[pos++] << cnt; cnt += 8; }
            if (cnt < 5) { error = 'неожиданный конец потока'; break done; }
          }
          const hlit = (val & 31) + 257; val >>>= 5; cnt -= 5;
          if (cnt < 5) {
            while (cnt < 5 && pos < e) { val |= buf[pos++] << cnt; cnt += 8; }
            if (cnt < 5) { error = 'неожиданный конец потока'; break done; }
          }
          const hdist = (val & 31) + 1; val >>>= 5; cnt -= 5;
          if (cnt < 4) {
            while (cnt < 4 && pos < e) { val |= buf[pos++] << cnt; cnt += 8; }
            if (cnt < 4) { error = 'неожиданный конец потока'; break done; }
          }
          const hclen = (val & 15) + 4; val >>>= 4; cnt -= 4;
          const clens = new Uint8Array(19);
          for (let i = 0; i < hclen; i++) {
            if (cnt < 3) {
              while (cnt < 3 && pos < e) { val |= buf[pos++] << cnt; cnt += 8; }
              if (cnt < 3) { error = 'неожиданный конец потока'; break done; }
            }
            clens[CLEN_ORDER[i]] = val & 7; val >>>= 3; cnt -= 3;
          }
          const clTbl = buildTable(clens, 19);
          const total = hlit + hdist;
          const lengths = new Uint8Array(total);
          const cmax = clTbl.maxLen;
          const cmask = (1 << cmax) - 1;
          const csym = clTbl.sym;
          const clen = clTbl.lenOf;
          let i = 0;
          while (i < total) {
            if (cnt < cmax) {
              while (cnt < cmax && pos < e) { val |= buf[pos++] << cnt; cnt += 8; }
              if (cnt < cmax) { error = 'неожиданный конец потока'; break done; }
            }
            const idx = val & cmask;
            const cs = csym[idx];
            if (cs < 0) { error = 'некорректный код Хаффмана'; break done; }
            const csl = clen[idx];
            val >>>= csl; cnt -= csl;
            if (cs < 16) { lengths[i++] = cs; continue; }
            let rep = 0, repval = 0, nbits = 0;
            if (cs === 16) {
              if (i === 0) { error = 'код повтора без предыдущей длины'; break done; }
              repval = lengths[i - 1];
              nbits = 2;
            } else if (cs === 17) {
              nbits = 3;
            } else {
              nbits = 7;
            }
            if (nbits === 7) rep = 11; else rep = 3;
            if (cnt < nbits) {
              while (cnt < nbits && pos < e) { val |= buf[pos++] << cnt; cnt += 8; }
              if (cnt < nbits) { error = 'неожиданный конец потока'; break done; }
            }
            rep += val & ((1 << nbits) - 1);
            val >>>= nbits; cnt -= nbits;
            if (i + rep > total) { error = 'повтор выходит за алфавит'; break done; }
            for (let k = 0; k < rep; k++) lengths[i++] = repval;
          }
          litTbl = buildTable(lengths.subarray(0, hlit), hlit);
          distTbl = buildTable(lengths.subarray(hlit), hdist);
        }

        // основной цикл блока: литералы, длины/расстояния (горячий путь)
        const lmax = litTbl.maxLen;
        const lmask = (1 << lmax) - 1;
        const lsym = litTbl.sym;
        const llen = litTbl.lenOf;
        const dmax = distTbl.maxLen;
        const dmask = (1 << dmax) - 1;
        const dsymTab = distTbl.sym;
        const dlenTab = distTbl.lenOf;
        for (;;) {
          if (cnt < lmax) {
            while (cnt < lmax && pos < e) { val |= buf[pos++] << cnt; cnt += 8; }
            if (cnt < lmax) { error = 'неожиданный конец потока'; break done; }
          }
          const idx = val & lmask;
          const sym = lsym[idx];
          if (sym < 0) { error = 'некорректный код Хаффмана'; break done; }
          const slim = llen[idx];
          val >>>= slim; cnt -= slim;
          if (sym < 256) {
            if (len === out.length) {
              const cap = out.length * 2;
              if (cap > INFLATE_MAX_OUT) { error = 'inflate: подозрительно большой выход — распаковка прервана'; break done; }
              const next = new Uint8Array(cap);
              next.set(out.subarray(0, len));
              out = next;
            }
            out[len++] = sym;
            continue;
          }
          if (sym === 256) break;                      // конец блока
          const li = sym - 257;
          if (li >= LENGTH_BASE.length) { error = 'некорректный код длины'; break done; }
          const lextra = LENGTH_EXTRA[li];
          if (cnt < lextra) {
            while (cnt < lextra && pos < e) { val |= buf[pos++] << cnt; cnt += 8; }
            if (cnt < lextra) { error = 'неожиданный конец потока'; break done; }
          }
          const matchLen = LENGTH_BASE[li] + (lextra ? val & ((1 << lextra) - 1) : 0);
          if (lextra) { val >>>= lextra; cnt -= lextra; }
          if (cnt < dmax) {
            while (cnt < dmax && pos < e) { val |= buf[pos++] << cnt; cnt += 8; }
            if (cnt < dmax) { error = 'неожиданный конец потока'; break done; }
          }
          const didx = val & dmask;
          const ds = dsymTab[didx];
          if (ds < 0) { error = 'некорректный код Хаффмана'; break done; }
          const dsl = dlenTab[didx];
          val >>>= dsl; cnt -= dsl;
          if (ds >= DIST_BASE.length) { error = 'некорректный код расстояния'; break done; }
          const dextra = DIST_EXTRA[ds];
          if (cnt < dextra) {
            while (cnt < dextra && pos < e) { val |= buf[pos++] << cnt; cnt += 8; }
            if (cnt < dextra) { error = 'неожиданный конец потока'; break done; }
          }
          const dist = DIST_BASE[ds] + (dextra ? val & ((1 << dextra) - 1) : 0);
          if (dextra) { val >>>= dextra; cnt -= dextra; }
          if (dist > len) { error = 'расстояние больше распакованных данных'; break done; }
          if (len + matchLen > out.length) {
            let cap = out.length;
            while (cap < len + matchLen) cap *= 2;
            if (cap > INFLATE_MAX_OUT) { error = 'inflate: подозрительно большой выход — распаковка прервана'; break done; }
            const next = new Uint8Array(cap);
            next.set(out.subarray(0, len));
            out = next;
          }
          const src = len - dist;
          if (dist >= matchLen) {
            out.copyWithin(len, src, src + matchLen);   // области не пересекаются, без view-аллокации
            len += matchLen;
          } else {
            // перекрытие (повторяющийся узор) — копия по байту
            for (let k = 0; k < matchLen; k++) out[len++] = out[src + k];
          }
        }
      } else {
        error = 'зарезервированный тип блока';
        break done;
      }
      if (last) break;
    }

    // Adler-32 (4 байта BE) — сразу за потоком
    {
      const align = cnt & 7;
      val >>>= align; cnt -= align;
      let want = 0;
      for (let k = 0; k < 4; k++) {
        let byte;
        if (cnt >= 8) { byte = val & 0xff; val >>>= 8; cnt -= 8; }
        else if (pos < e) { byte = buf[pos++]; }
        else { error = 'неожиданный конец потока'; break done; }
        want = (want << 8) | byte;
      }
      streamEnd = pos - (cnt >> 3);
      want >>>= 0;
      const got = adler32(out.subarray(0, len));
      if (want !== got) error = 'не сошёлся Adler-32 (поток повреждён)';
    }
  }

  const data = out.subarray(0, len);
  if (error && len === 0) {
    throw new Error('payload не распаковывается: ' + error);
  }
  return {
    data,
    complete: !error,
    truncated: !!error,
    streamEnd,
    error: error || '',
  };
}
