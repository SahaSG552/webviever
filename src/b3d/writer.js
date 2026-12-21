// src/b3d/writer.js — запись .b3d: дерево записей XBS → payload → zlib → контейнер BZ85.
//
// Обратная сторона src/b3d/records.js + src/b3d/container.js:
//
//   payload = [u32 LE число имён][u32 LE 0][таблица имён][записи DFS]
//   запись  = [u32 LE индекс имени][u32 LE число детей][u8 тип][тело типа][дети…]
//
// Типы записи (обратно records.js → readOne):
//   0/8 — пусто, 1 — false, 2 — true, 3 — u8, 4 — i32, 5/10 — f64,
//   6 — строка (u32 символов + UTF-16LE), 7 — блоб (u32 байт + байты),
//   9 — u64 (BigInt).
//
// Модуль чистый ESM без node:-API (работает и в браузере, и в node-тестах).
// Сжатие — СВОЙ sync-deflate (fixed Huffman): движок скриптов СИНХРОННЫЙ,
// CompressionStream там недоступен.

import { parseContainer } from './container.js';

/* ---------------- байты ---------------- */

/** Растущий буфер записи (little-endian). */
export class ByteWriter {
  constructor(cap = 1024) { this.buf = new Uint8Array(cap); this.len = 0; }

  _grow(k) {
    if (this.len + k <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.len + k) cap *= 2;
    const nb = new Uint8Array(cap);
    nb.set(this.buf.subarray(0, this.len));
    this.buf = nb;
  }

  u8(v) { this._grow(1); this.buf[this.len++] = v & 0xff; return this; }

  u16be(v) {
    this._grow(2);
    this.buf[this.len++] = (v >>> 8) & 0xff;
    this.buf[this.len++] = v & 0xff;
    return this;
  }

  u32(v) {
    this._grow(4);
    let x = v >>> 0;
    this.buf[this.len++] = x & 0xff; x >>>= 8;
    this.buf[this.len++] = x & 0xff; x >>>= 8;
    this.buf[this.len++] = x & 0xff; x >>>= 8;
    this.buf[this.len++] = x & 0xff;
    return this;
  }

  i32(v) { return this.u32(v >>> 0); }

  f64(v) {
    this._grow(8);
    new DataView(this.buf.buffer).setFloat64(this.len, v, true);
    this.len += 8;
    return this;
  }

  u64(v) {
    this._grow(8);
    new DataView(this.buf.buffer).setBigUint64(this.len, BigInt(v), true);
    this.len += 8;
    return this;
  }

  /** Строка XBS: u32 символов + UTF-16LE. */
  utf16(s) {
    const t = s === undefined || s === null ? '' : String(s);
    this.u32(t.length);
    this._grow(t.length * 2);
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      this.buf[this.len++] = c & 0xff;
      this.buf[this.len++] = (c >>> 8) & 0xff;
    }
    return this;
  }

  bytes(b) {
    this._grow(b.length);
    this.buf.set(b, this.len);
    this.len += b.length;
    return this;
  }

  done() { return this.buf.subarray(0, this.len); }
}

/** ASCII-байты имени (имена в файле — ASCII, как в пуле записей). */
export function asciiBytes(s) {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

/** Имя в пуле — только печатный ASCII (иначе ридер останавливает словарь). */
export function safeName(s) {
  const t = String(s === undefined || s === null ? '' : s).replace(/[^\x20-\x7e]/g, '_');
  return t.slice(0, 0x400) || 'Item';
}

/* ---------------- таблица имён ---------------- */

// Служебные имена пула — как в боевых файлах: T X Y Z q x y z (8 штук).
// Девятое имя в пуле — 'ID'; индексируемое пространство записей начинается с него.
const SERVICE_NAMES = ['T', 'X', 'Y', 'Z', 'q', 'x', 'y', 'z'];
const ID_NAME = 'ID';

/**
 * Таблица имён записи: физическая (служебные + 'ID' + использованные) и
 * индексная — индексы записи считаются ОТ 'ID' (как в ридере).
 */
export function buildNameTable(roots) {
  const used = [];
  const seen = new Set();
  const at = new Map();
  const walk = (rec) => {
    const n = rec && rec.name;
    if (typeof n === 'string' && n) {
      const safe = safeName(n);
      if (!seen.has(safe)) {
        seen.add(safe);
        at.set(n, used.length + 1);          // 'ID' занимает индекс 0
        used.push(safe);
      } else if (!at.has(n)) {
        at.set(n, used.indexOf(safe) + 1);
      }
    }
    for (const k of (rec && rec.kids) || []) walk(k);
  };
  for (const r of roots || []) walk(r);
  const phys = [...SERVICE_NAMES, ID_NAME, ...used];
  return {
    phys,
    /** индекс имени в ИНДЕКСНОМ пространстве (0 = 'ID') */
    idx(name) {
      if (typeof name !== 'string' || !name) return 0;
      const i = at.get(name);
      return i === undefined ? 0 : i;
    },
  };
}

/* ---------------- записи ---------------- */

const utf16dec = new TextDecoder('utf-16le');

/** Сырые байты строки, если они всё ещё соответствуют значению v. */
function stringRaw(rec) {
  if (!rec.raw || rec.raw.byteLength % 2) return null;
  try {
    return utf16dec.decode(rec.raw) === (rec.v === undefined || rec.v === null ? '' : String(rec.v))
      ? rec.raw : null;
  } catch (e) { return null; }
}

/** Запись в файл: { name, type, v?, raw?, kids? } (см. шапку модуля). */
export function encodeRecord(rec, table, out, keepIdx = false) {
  // Журнал Базиса использует анонимные записи (0xFFFFFFFF); пустое имя в
  // остальных ветках по-прежнему означает 'ID' (индекс 0). keepIdx — только
  // для сериализации поверх исходного пула; в новой таблице старый индекс
  // указывал бы на другое имя.
  const nameIdx = Number.isFinite(rec.nameIndex)
    ? (rec.nameIndex >>> 0)
    : (keepIdx && Number.isFinite(rec.idx) && rec.idx >= 0
      ? (rec.idx >>> 0)
      : table.idx(rec.name));
  out.u32(nameIdx);
  out.u32((rec.kids || []).length);
  out.u8(rec.type);
  switch (rec.type) {
    case 0: case 8: break;                       // пусто
    case 1: case 2: break;                       // bool — значение закодировано типом
    case 3: out.u8(rec.v | 0); break;
    case 4: out.i32(rec.v | 0); break;
    case 5: case 10: out.f64(rec.v === undefined || rec.v === null ? 0 : Number(rec.v)); break;
    case 6: {
      const raw = stringRaw(rec);
      if (raw) { out.u32(raw.length / 2); out.bytes(raw); }
      else out.utf16(rec.v === undefined || rec.v === null ? '' : rec.v);
      break;
    }
    case 7: {
      const raw = rec.raw || new Uint8Array(0);
      out.u32(raw.length);
      out.bytes(raw);
      break;
    }
    case 9: out.u64(rec.v === undefined || rec.v === null ? 0 : rec.v); break;
    default: break;
  }
  for (const k of rec.kids || []) encodeRecord(k, table, out, keepIdx);
}

/**
 * Payload с СОХРАНЕНИЕМ исходного пула имён: существующие записи пишутся со
 * своими прежними индексами, новые имена дописываются в конец пула. Нужен для
 * сохранения .b3d поверх шаблона: Базис не должен видеть переиндексированный
 * пул (в боевых файлах есть «анонимные» индексы за границей пула).
 */
export function serializeRecordsWithPool(roots, poolBytes, poolNames) {
  const original = Array.isArray(poolNames) ? poolNames.slice() : [];
  const names = original.slice();
  const all = [];
  const stack0 = [...(roots || [])];
  while (stack0.length) {
    const rec = stack0.pop();
    if (!rec) continue;
    all.push(rec);
    for (const k of rec.kids || []) stack0.push(k);
  }
  // Новые имена дописываем в конец пула. Пустых имён-заглушек быть не должно:
  // они превращали бы «анонимные» индексы (null-записи за границей пула) в
  // именованные. Такие записи явно помечаем 0xFFFFFFFF — для ридера это null.
  const needed = [...new Set(all.filter((r) => typeof r.name === 'string' && r.name)
    .map((r) => r.name).filter((n) => !original.includes(n)))];
  const ensure = (name) => {
    let i = names.indexOf(name);
    if (i < 0) { i = names.length; names.push(name); }
    return i;
  };
  for (const n of needed) ensure(n);
  for (const rec of all) {
    if (typeof rec.name === 'string' && rec.name) {
      const idx = Number(rec.idx);
      if (!(idx >= 0 && idx < names.length && names[idx] === rec.name)) rec.idx = ensure(rec.name);
    } else if (needed.length) {
      // Появились новые имена: анонимный индекс, попавший в их диапазон,
      // стал бы чужим именем. Оставляем только ссылки внутри исходного пула.
      // Без новых имён индексы не трогаем — иначе ломается байт-в-байт no-op.
      const idx = Number(rec.idx);
      if (!(idx >= 0 && idx < original.length)) rec.idx = 0xffffffff;
    }
  }

  const added = names.slice(original.length);
  let extra = 0;
  for (const n of added) extra += 4 + n.length;
  const pool = new Uint8Array(poolBytes.length + extra);
  pool.set(poolBytes, 0);
  // В первой u32 payload'а лежит счётчик пула. Число служебных имён до 'ID'
  // разное в разных файлах (обычно 8, но LERKOM1066 — 9), поэтому берём
  // счётчик ИСХОДНОГО пула и добавляем только новые имена.
  const origCount = new DataView(poolBytes.buffer, poolBytes.byteOffset, 4).getUint32(0, true);
  new DataView(pool.buffer).setUint32(0, origCount + added.length, true);
  let at = poolBytes.length;
  for (const n of added) {
    const b = asciiBytes(n);
    new DataView(pool.buffer).setUint32(at, b.length, true); at += 4;
    pool.set(b, at); at += b.length;
  }

  const out = new ByteWriter(pool.length + 4096);
  out.bytes(pool);
  const table = { idx: () => 0 };
  for (const r of roots || []) encodeRecord(r, table, out, true);
  return out.done();
}

/** Payload записи дерева: пул имён + записи в DFS-порядке. */
export function serializeRecords(roots) {
  const table = buildNameTable(roots);
  const out = new ByteWriter(4096);
  out.u32(table.phys.length);
  out.u32(0);
  for (const n of table.phys) {
    const b = asciiBytes(n);
    out.u32(b.length);
    out.bytes(b);
  }
  for (const r of roots || []) encodeRecord(r, table, out);
  return out.done();
}

/* ---------------- геометрия (blob) ---------------- */

/**
 * Blob-геометрия .b3d (обратно geom.js → decodeBlob):
 *   [u32 число примитивов] далее по одному:
 *   0x10 line   — 4×f64 x1,y1,x2,y2
 *   0x12 arc    — 6×f64 cx,cy,x1,y1,x2,y2 + байт направления
 *   0x11 circle — 3×f64 cx,cy,r
 */
export function encodeBlob(prims) {
  const list = prims || [];
  const out = new ByteWriter(64 + list.length * 40);
  out.u32(list.length);
  for (const p of list) {
    if (p.t === 'line') {
      out.u8(0x10);
      out.f64(p.x1); out.f64(p.y1); out.f64(p.x2); out.f64(p.y2);
    } else if (p.t === 'arc') {
      out.u8(0x12);
      out.f64(p.cx); out.f64(p.cy); out.f64(p.x1); out.f64(p.y1); out.f64(p.x2); out.f64(p.y2);
      out.u8(p.dir ? 1 : 0);
    } else if (p.t === 'circle') {
      out.u8(p.tag === 0x13 || p.tag === 0x14 ? p.tag : 0x11);   // тег направления сохраняем, дефолт 0x11
      out.f64(p.cx); out.f64(p.cy); out.f64(p.r);
    }
  }
  return out.done();
}

/**
 * Элементы контура модели ({t:'line'|'arc'|'circle'|'list'}) → примитивы blob'а.
 * Вложенные контуры ('list') в .b3d не выражаются (blob — плоский список
 * примитивов), поэтому они ПРОПУСКАЮТСЯ: остаётся внешний контур.
 */
export function elemsToPrims(elems) {
  const out = [];
  for (const e of elems || []) {
    if (!e || e.t === 'list') continue;
    if (e.t === 'line' && e.p1 && e.p2) {
      out.push({ t: 'line', x1: e.p1.x, y1: e.p1.y, x2: e.p2.x, y2: e.p2.y });
    } else if (e.t === 'arc' && e.c && e.p1 && e.p2) {
      out.push({ t: 'arc', cx: e.c.x, cy: e.c.y, x1: e.p1.x, y1: e.p1.y, x2: e.p2.x, y2: e.p2.y, dir: !!e.dir });
    } else if (e.t === 'circle' && e.c) {
      out.push({ t: 'circle', cx: e.c.x, cy: e.c.y, r: e.r, tag: e.tag });
    }
  }
  return out;
}

/* ---------------- deflate (sync, fixed Huffman) ---------------- */

class BitWriter {
  constructor(cap = 1024) { this.buf = new Uint8Array(cap); this.len = 0; this.acc = 0; this.bits = 0; }

  _grow(k) {
    if (this.len + k <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.len + k) cap *= 2;
    const nb = new Uint8Array(cap);
    nb.set(this.buf.subarray(0, this.len));
    this.buf = nb;
  }

  /** n бит LSB-first (extra-bits). */
  put(value, n) {
    if (!n) return this;
    this._grow(4);
    this.acc |= (value & ((1 << n) - 1)) << this.bits;
    this.bits += n;
    while (this.bits >= 8) {
      this.buf[this.len++] = this.acc & 0xff;
      this.acc >>>= 8;
      this.bits -= 8;
    }
    return this;
  }

  /** Huffman-код — MSB-first (как требует RFC 1951). */
  code(value, n) {
    for (let i = n - 1; i >= 0; i--) this.put((value >>> i) & 1, 1);
    return this;
  }

  bytes() {
    if (this.bits) { this.buf[this.len++] = this.acc & 0xff; this.acc = 0; this.bits = 0; }
    return this.buf.subarray(0, this.len);
  }
}

const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];

/** Код литерала/длины в фиксированном дереве Хаффмана: [код, биты]. */
function fixedLit(sym) {
  if (sym < 144) return [0x30 + sym, 8];
  if (sym < 256) return [0x190 + sym - 144, 9];
  if (sym < 280) return [sym - 256, 7];
  return [0xc0 + sym - 280, 8];
}

/** Adler-32 (RFC 1950) — хвост zlib-потока. */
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

const MIN_MATCH = 3;
const MAX_MATCH = 258;
const WINDOW = 32768;
const MAX_CHAIN = 128;

/**
 * zlib-поток (deflate, fixed Huffman) — СИНХРОННЫЙ.
 * @param {Uint8Array} data
 * @returns {Uint8Array} zlib-обёртка (CMF/FLG + deflate + Adler-32)
 */
export function deflateSync(data) {
  const n = data.length;
  const bw = new BitWriter(Math.max(64, n >> 1));
  bw.put(1, 1);                 // BFINAL
  bw.put(1, 2);                 // BTYPE = 01 (fixed Huffman)
  const head = new Int32Array(1 << 16).fill(-1);
  const prev = new Int32Array(n).fill(-1);
  const hash = (i) => ((data[i] << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & 0xffff;

  let i = 0;
  while (i < n) {
    let bestLen = 0;
    let bestDist = 0;
    if (i + MIN_MATCH <= n) {
      const h = hash(i);
      let cand = head[h];
      let chain = MAX_CHAIN;
      const limit = i - WINDOW;
      const maxLen = Math.min(MAX_MATCH, n - i);
      while (cand >= 0 && cand > limit && chain-- > 0) {
        if (data[cand + bestLen] === data[i + bestLen]) {
          let l = 0;
          while (l < maxLen && data[cand + l] === data[i + l]) l++;
          if (l > bestLen) {
            bestLen = l;
            bestDist = i - cand;
            if (l >= maxLen) break;
          }
        }
        cand = prev[cand];
      }
      prev[i] = head[h];
      head[h] = i;
    }
    if (bestLen >= MIN_MATCH) {
      let li = LEN_BASE.length - 1;
      while (li > 0 && LEN_BASE[li] > bestLen) li--;
      const [lc, ln] = fixedLit(257 + li);
      bw.code(lc, ln);
      bw.put(bestLen - LEN_BASE[li], LEN_EXTRA[li]);
      let di = DIST_BASE.length - 1;
      while (di > 0 && DIST_BASE[di] > bestDist) di--;
      bw.code(di, 5);
      bw.put(bestDist - DIST_BASE[di], DIST_EXTRA[di]);
      for (let k = 1; k < bestLen; k++) {
        const p = i + k;
        if (p + MIN_MATCH <= n) {
          const h2 = hash(p);
          prev[p] = head[h2];
          head[h2] = p;
        }
      }
      i += bestLen;
    } else {
      const [lc, ln] = fixedLit(data[i]);
      bw.code(lc, ln);
      i++;
    }
  }
  const [ec, en] = fixedLit(256);
  bw.code(ec, en);
  const body = bw.bytes();

  const out = new Uint8Array(2 + body.length + 4);
  out[0] = 0x78;
  out[1] = 0x9c;
  out.set(body, 2);
  const sum = adler32(data);
  out[out.length - 4] = (sum >>> 24) & 0xff;
  out[out.length - 3] = (sum >>> 16) & 0xff;
  out[out.length - 2] = (sum >>> 8) & 0xff;
  out[out.length - 1] = sum & 0xff;
  return out;
}

/* ---------------- SHA-512 (хвост файла) ---------------- */

const MASK64 = (1n << 64n) - 1n;
const K512 = [
  0x428a2f98d728ae22n, 0x7137449123ef65cdn, 0xb5c0fbcfec4d3b2fn, 0xe9b5dba58189dbbcn,
  0x3956c25bf348b538n, 0x59f111f1b605d019n, 0x923f82a4af194f9bn, 0xab1c5ed5da6d8118n,
  0xd807aa98a3030242n, 0x12835b0145706fben, 0x243185be4ee4b28cn, 0x550c7dc3d5ffb4e2n,
  0x72be5d74f27b896fn, 0x80deb1fe3b1696b1n, 0x9bdc06a725c71235n, 0xc19bf174cf692694n,
  0xe49b69c19ef14ad2n, 0xefbe4786384f25e3n, 0x0fc19dc68b8cd5b5n, 0x240ca1cc77ac9c65n,
  0x2de92c6f592b0275n, 0x4a7484aa6ea6e483n, 0x5cb0a9dcbd41fbd4n, 0x76f988da831153b5n,
  0x983e5152ee66dfabn, 0xa831c66d2db43210n, 0xb00327c898fb213fn, 0xbf597fc7beef0ee4n,
  0xc6e00bf33da88fc2n, 0xd5a79147930aa725n, 0x06ca6351e003826fn, 0x142929670a0e6e70n,
  0x27b70a8546d22ffcn, 0x2e1b21385c26c926n, 0x4d2c6dfc5ac42aedn, 0x53380d139d95b3dfn,
  0x650a73548baf63den, 0x766a0abb3c77b2a8n, 0x81c2c92e47edaee6n, 0x92722c851482353bn,
  0xa2bfe8a14cf10364n, 0xa81a664bbc423001n, 0xc24b8b70d0f89791n, 0xc76c51a30654be30n,
  0xd192e819d6ef5218n, 0xd69906245565a910n, 0xf40e35855771202an, 0x106aa07032bbd1b8n,
  0x19a4c116b8d2d0c8n, 0x1e376c085141ab53n, 0x2748774cdf8eeb99n, 0x34b0bcb5e19b48a8n,
  0x391c0cb3c5c95a63n, 0x4ed8aa4ae3418acbn, 0x5b9cca4f7763e373n, 0x682e6ff3d6b2b8a3n,
  0x748f82ee5defb2fcn, 0x78a5636f43172f60n, 0x84c87814a1f0ab72n, 0x8cc702081a6439ecn,
  0x90befffa23631e28n, 0xa4506cebde82bde9n, 0xbef9a3f7b2c67915n, 0xc67178f2e372532bn,
  0xca273eceea26619cn, 0xd186b8c721c0c207n, 0xeada7dd6cde0eb1en, 0xf57d4f7fee6ed178n,
  0x06f067aa72176fban, 0x0a637dc5a2c898a6n, 0x113f9804bef90daen, 0x1b710b35131c471bn,
  0x28db77f523047d84n, 0x32caab7b40c72493n, 0x3c9ebe0a15c9bebcn, 0x431d67c49c100d4cn,
  0x4cc5d4becb3e42b6n, 0x597f299cfc657e2an, 0x5fcb6fab3ad6faecn, 0x6c44198c4a475817n,
];

const rotr = (x, n) => ((x >> n) | (x << (64n - n))) & MASK64;

/** SHA-512 через WebCrypto — в 50–100 раз быстрее JS-реализации на BigInt.
 *  Используется в асинхронном пути чтения .b3d: проверка хвоста файла в 80 МБ
 *  на JS-BigInt занимала ~28 с, через WebCrypto — доли секунды. */
export async function sha512Async(data) {
  const sub = (globalThis.crypto && globalThis.crypto.subtle) || null;
  if (!sub) return sha512(data);            // без WebCrypto — JS-реализация
  const digest = await sub.digest('SHA-512', data);
  return new Uint8Array(digest);
}

/** SHA-512 (FIPS 180-4) — хвост файла .b3d. Блок 128 байт, длина 128 бит. */
export function sha512(data) {
  const H = [
    0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
    0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n,
  ];
  const len = data.length;
  const total = Math.ceil((len + 1 + 16) / 128) * 128;
  const msg = new Uint8Array(total);
  msg.set(data);
  msg[len] = 0x80;
  const dv = new DataView(msg.buffer);
  const bits = BigInt(len) * 8n;
  dv.setBigUint64(total - 16, bits >> 64n);
  dv.setBigUint64(total - 8, bits & MASK64);

  const w = new Array(80);
  for (let b = 0; b < total; b += 128) {
    for (let i = 0; i < 16; i++) w[i] = dv.getBigUint64(b + i * 8);
    for (let i = 16; i < 80; i++) {
      const x = w[i - 15];
      const y = w[i - 2];
      const s0 = rotr(x, 1n) ^ rotr(x, 8n) ^ (x >> 7n);
      const s1 = rotr(y, 19n) ^ rotr(y, 61n) ^ (y >> 6n);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & MASK64;
    }
    let [a, bb, c, d, e, f, g, h] = H;
    for (let i = 0; i < 80; i++) {
      const S1 = rotr(e, 14n) ^ rotr(e, 18n) ^ rotr(e, 41n);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K512[i] + w[i]) & MASK64;
      const S0 = rotr(a, 28n) ^ rotr(a, 34n) ^ rotr(a, 39n);
      const maj = (a & bb) ^ (a & c) ^ (bb & c);
      const t2 = (S0 + maj) & MASK64;
      h = g; g = f; f = e;
      e = (d + t1) & MASK64;
      d = c; c = bb; bb = a;
      a = (t1 + t2) & MASK64;
    }
    H[0] = (H[0] + a) & MASK64; H[1] = (H[1] + bb) & MASK64;
    H[2] = (H[2] + c) & MASK64; H[3] = (H[3] + d) & MASK64;
    H[4] = (H[4] + e) & MASK64; H[5] = (H[5] + f) & MASK64;
    H[6] = (H[6] + g) & MASK64; H[7] = (H[7] + h) & MASK64;
  }
  const out = new Uint8Array(64);
  const odv = new DataView(out.buffer);
  H.forEach((v, i) => odv.setBigUint64(i * 8, v));
  return out;
}

/* ---------------- контейнер BZ85 ---------------- */

// Поля уровня ФАЙЛА (таблица контейнера) — как в боевых файлах.
const FILE_FIELDS = [
  'ID', 'Code', 'Name', 'Header', 'Params', 'Article', 'Drawing', 'Version',
  'Drawings', 'FileType', 'ExtraInfo', 'Furniture', 'LDistance', 'Materials',
  'OrderName', 'ShortSign', 'Thumbnail', 'RotationList', 'LDistance.Max',
  'LDistance.Min',
];

const FIELD_IDX = new Map(FILE_FIELDS.map((n, i) => [n, i]));

// 20 байт перед превью + u32-длина превью (замерено по боевым файлам).
const PRE_PNG = [0x00, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x03, 0x11, 0x11, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x07];
const TRAILER = [0x01, 0x00, 0x00, 0xff, 0x01];

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(out, type, data) {
  out.u32(data.length);
  const t = asciiBytes(type);
  out.bytes(t);
  out.bytes(data);
  const crc = new Uint8Array(t.length + data.length);
  crc.set(t, 0);
  crc.set(data, t.length);
  out.u32(crc32(crc));
}

/**
 * Превью 1×1 RGB (как в боевых файлах). Оно нужно, чтобы поиск zlib-payload'а
 * (container.js → findPayloadStart) начинался ПОСЛЕ превью: иначе в таблице
 * имён может встретиться пара байт, похожая на zlib-заголовок.
 */
export function makePreviewPng() {
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, 1);
  dv.setUint32(4, 1);
  ihdr[8] = 8;        // бит на пиксель
  ihdr[9] = 2;        // RGB
  // IDAT: zlib(stored) от строки 00 00 00 00 (фильтр + пиксель)
  const idat = new Uint8Array([0x78, 0x01, 0x01, 0x04, 0x00, 0xfb, 0xff, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01]);
  const out = new ByteWriter(128);
  out.bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  pngChunk(out, 'IHDR', ihdr);
  pngChunk(out, 'IDAT', idat);
  pngChunk(out, 'IEND', new Uint8Array(0));
  return out.done();
}

/**
 * Запись уровня ФАЙЛА (между превью и payload): дерево XBS, имена полей —
 * индексы таблицы полей файла. Структура снята с боевого файла
 * (LERCOM1053): 13 детей корня «Drawing».
 */
function buildFileHeader(name) {
  const F = (n) => FIELD_IDX.get(n);
  const g = (field, kids) => ({ idx: field === null ? 0xffffffff : F(field), type: 0, kids: kids || [] });
  const s = (field, v) => ({ idx: F(field), type: 6, v });
  const u8 = (field, v) => ({ idx: F(field), type: 3, v });
  const f64 = (field, v) => ({ idx: F(field), type: 5, v });
  const b = (field, v) => ({ idx: F(field), type: v ? 2 : 1 });
  const nm = String(name || '');
  return g('Drawing', [
    s('Header', nm),
    u8('Code', 5),
    g('Article'),
    s('Name', nm),
    s('Thumbnail', nm),
    s('ShortSign', nm),
    f64('Materials', 0),
    { idx: 0xffffffff, type: 5, v: 0 },
    f64('LDistance.Min', 0),
    b('LDistance', false),
    u8('ExtraInfo', 1),
    g('Furniture', [
      g('FileType', [
        g('OrderName', [
          g(null, [s('Header', ''), b('Version', false)]),
        ]),
      ]),
    ]),
    g('LDistance.Max'),
  ]);
}

/** Запись уровня файла — те же грамматические правила, что у записей payload'а. */
function encodeFileRecord(rec, out) {
  out.u32(rec.idx);
  out.u32((rec.kids || []).length);
  out.u8(rec.type);
  if (rec.type === 3) out.u8(rec.v | 0);
  else if (rec.type === 4) out.i32(rec.v | 0);
  else if (rec.type === 5 || rec.type === 10) out.f64(Number(rec.v) || 0);
  else if (rec.type === 6) out.utf16(rec.v === undefined || rec.v === null ? '' : rec.v);
  for (const k of rec.kids || []) encodeFileRecord(k, out);
}

/**
 * Префикс контейнера [0..upto) с ПОДМЕНЁННЫМ превью: перед PNG лежит его
 * u32-длина (LE), поэтому меняем и её. Прочие байты (таблица полей,
 * header-объект) остаются как в исходном файле.
 */
export function prefixWithThumb(buf, c, thumb, upto = c.payloadStart) {
  if (!thumb || !thumb.length || !(c.thumbStart >= 4) || c.thumbEnd <= c.thumbStart) {
    return buf.subarray(0, upto);
  }
  const lenAt = c.thumbStart - 4;
  const head = buf.subarray(0, lenAt);
  const rest = buf.subarray(c.thumbEnd, upto);
  const out = new Uint8Array(head.length + 4 + thumb.length + rest.length);
  out.set(head, 0);
  new DataView(out.buffer, out.byteOffset + head.length, 4).setUint32(0, thumb.length, true);
  out.set(thumb, head.length + 4);
  out.set(rest, head.length + 4 + thumb.length);
  return out;
}

/** Шапка+таблица+превью+запись файла синтезированного контейнера (без payload). */
export function synthPrefix(header = {}, thumb = null) {
  const out = new ByteWriter(1024);
  out.bytes([0x42, 0x5a, 0x38, 0x35]);     // "BZ85"
  out.bytes([0x01, 0x00, 0x00, 0xff]);
  out.u16be(FILE_FIELDS.length + 1);
  for (let i = 0; i < 7; i++) out.u8(0);   // нули до 0x11
  for (const n of FILE_FIELDS) {
    const b = asciiBytes(n);
    out.u32(b.length);
    out.bytes(b);
  }
  out.u32(0);                               // 21-й слот таблицы — пустой
  out.bytes(PRE_PNG);
  const png = thumb && thumb.length ? thumb : makePreviewPng();
  out.u32(png.length);
  out.bytes(png);
  encodeFileRecord(buildFileHeader(header.name || ''), out);
  out.bytes(TRAILER);
  return out.done();
}

/**
 * Собрать файл .b3d.
 * @param {object} o
 * @param {Array} o.roots   дерево записей XBS (см. serializeRecords)
 * @param {Uint8Array} [o.template] исходный файл — его префикс сохраняется
 * @param {Uint8Array} [o.salt] 8 байт соли ⇒ в конец пишется хвост SHA-512
 * @param {object} [o.header] {name} — имя файла для записи уровня ФАЙЛА
 * @param {Uint8Array} [o.thumb] PNG-превью изделия: подменяет картинку шаблона
 * @returns {Uint8Array} байты файла
 */
export function writeB3d({ roots, template = null, salt = null, header = {}, thumb = null }) {
  const payload = serializeRecords(roots);
  const z = deflateSync(payload);
  let prefix;
  if (template) {
    const c = parseContainer(template);
    prefix = thumb ? prefixWithThumb(template, c, thumb) : template.subarray(0, c.payloadStart);
  } else {
    prefix = synthPrefix(header, thumb);
  }
  const body = new Uint8Array(prefix.length + z.length);
  body.set(prefix, 0);
  body.set(z, prefix.length);
  if (!salt || salt.length !== 8) return body;
  const withSalt = new Uint8Array(body.length + 8);
  withSalt.set(body, 0);
  withSalt.set(salt, body.length);
  const tail = sha512(withSalt);
  const out = new Uint8Array(body.length + tail.length);
  out.set(body, 0);
  out.set(tail, body.length);
  return out;
}
