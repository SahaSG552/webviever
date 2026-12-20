// src/b3d/records.js — слой 2: распакованный payload → дерево записей XBS.
// Грамматика (LibKernel3D.dll, FUN_00812060; проверена на 1,9 млн записей):
//   запись := u32 nameIndex, u32 childCount, u8 type, payload(type), childCount × запись
// Словарь payload'а: с 8-го байта — [u32 len][ASCII] × N; первые 8 имён — служебные
// (T,X,Y,Z,q,x,y,z), индексное пространство начинается с имени 'ID'.
// Лимит длины имени — 0x400 (FUN_00813590 «identifier length too long»), не 64.
//
// Обход итеративный (стек) — глубина дерева бывает 14+; u64 (тип 9) — только BigInt.
// Модуль — чистый ESM без node:-API: работает в браузере и в node-тестах.

const NAME_MAX = 0x400;          // лимит длины имени из кода Базиса
const COUNT_MAX = 1000000;       // счётчик потомков больше — данные разъехались
const LIMIT_DEF = 4000000;       // предел записей по умолчанию

/** Размер payload'а типа (после 9-байтного заголовка записи). */
function payloadLen(type) {
  switch (type) {
    case 0: case 1: case 2: case 8: return 0;              // null/false/true — без тела
    case 3: return 1;                                       // u8
    case 4: return 4;                                       // int32
    case 5: case 10: return 8;                              // f64
    case 9: return 8;                                       // u64 → BigInt
    case 6: case 7: return -1;                              // строка/блоб — u32-префикс
    default: return 0;                                      // неизвестный — как в walk5
  }
}

/**
 * Словарь payload'а: [u32 LE len][ASCII] с 8-го байта.
 * Останавливается на первом не-имени (len = 0 / > 0x400 / непечатный байт / не влезает).
 * Служебные 8 имён отбрасываются: names начинаются с 'ID'.
 * Возвращает { names, end } — end = смещение после словаря = начало потока записей.
 */
export function parsePool(payload) {
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const all = [];
  let o = 8;
  while (o + 4 <= payload.length) {
    const len = view.getUint32(o, true);
    const bytes = payload.subarray(o + 4, o + 4 + len);
    if (len === 0 || len > NAME_MAX || o + 4 + len > payload.length) break;
    let ok = true;
    for (const b of bytes) if (b < 0x20 || b > 0x7e) { ok = false; break; }
    if (!ok) break;
    all.push(String.fromCharCode(...bytes));
    o += 4 + len;
  }
  const first = all.indexOf('ID');
  return {
    names: all.slice(first < 0 ? 8 : first),
    end: o,
  };
}

/**
 * Поток записей → дерево. Итеративно (стек DFS), рекурсии нет.
 * limit — предел записей (по умолчанию 4 000 000); при остановке
 * unparsedTail = непрочитанный остаток байт.
 * Типы: 1|2 → boolean; 3 → u8; 4 → int32; 5|10 → f64; 6 → string (UTF-16LE);
 * 7 → блоб (raw); 9 → BigInt; 0|8 → null.
 */
export function parseRecords(payload, limit = LIMIT_DEF, opts = {}) {
  // opts.keepRootChild — индекс ребёнка КОРНЯ, чью ветку нужно оставить
  // (модельная ветка). Остальные ветки (копии журнала) читаются, но объекты
  // для них НЕ создаются: на MEBCOM1169 это ~2 млн объектов записей (≈300 МБ),
  // из которых нужны меньше десяти тысяч (замер 20.12).
  const keepRootChild = opts.keepRootChild;
  const pool = parsePool(payload);
  const names = pool.names;
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const decoder = new TextDecoder('utf-16le');
  const roots = [];
  let p = pool.end;
  let count = 0;
  let maxDepth = 0;
  let stopped = false;

  /** Одна запись с позиции p; возвращает узел или null (стоп). */
  function readOne(parent, depth, dry) {
    if (p + 9 > payload.length) return null;
    const at = p;
    const idx = view.getUint32(p, true);            // прямой индекс в словарь payload'а
    const childCount = view.getUint32(p + 4, true);
    const type = payload[p + 8];
    p += 9;
    let v = null, raw = null;
    // ГРАНИЦЫ: файл может быть обрезан (zlib-поток без хвоста, обрыв записи) —
    // тогда тело записи выходит за payload. Раньше это давало исключение
    // DataView («Offset is outside the bounds») и весь файл не открывался;
    // теперь — аккуратная остановка (часть модели читается, файл помечается
    // обрезанным через stats).
    switch (type) {
      case 0: case 8: break;                                          // null
      case 1: v = false; break;
      case 2: v = true; break;
      case 3: if (p + 1 > payload.length) return null; v = payload[p]; p += 1; break;
      case 4: if (p + 4 > payload.length) return null; v = view.getInt32(p, true); p += 4; break;
      case 5: case 10: if (p + 8 > payload.length) return null; v = view.getFloat64(p, true); p += 8; break;
      case 9: if (p + 8 > payload.length) return null; v = view.getBigUint64(p, true); p += 8; break; // младшие биты не терять
      case 6: {                                                       // строка: u32 длина в символах
        if (p + 4 > payload.length) return null;
        const n = view.getUint32(p, true); p += 4;
        const avail = Math.max(0, Math.min(n, (payload.length - p) >> 1));
        raw = payload.subarray(p, p + 2 * avail); p += 2 * avail;
        v = decoder.decode(raw);
        break;
      }
      case 7: {                                                       // блоб: u32 длина в байтах
        if (p + 4 > payload.length) return null;
        const n = view.getUint32(p, true); p += 4;
        const avail = Math.max(0, Math.min(n, payload.length - p));
        raw = payload.subarray(p, p + avail); p += avail;
        break;
      }
      default: break;                                                 // неизвестный тип — без тела (как в walk5)
    }
    count++;
    if (count > limit || childCount > COUNT_MAX) return null;
    // Ветка, которую не оставляем: объект не создаём — детей считаем, байты
    // читаем, но в дерево они не попадают (память под модель).
    if (dry) {
      const stub = { at, idx, name: idx < names.length ? names[idx] : null, type, v, raw: raw || null, kids: [], dry: true };
      if (parent) parent.kids.push(stub); else roots.push(stub);
      if (childCount > 0) stack.push({ node: stub, remaining: childCount, depth: depth + 1, dry: true });
      return stub;
    }
    const rec = {
      at, idx,
      name: idx < names.length ? names[idx] : null,
      type, v, raw: raw || null, kids: [],
    };
    if (parent) parent.kids.push(rec); else roots.push(rec);
    if (depth > maxDepth) maxDepth = depth;
    if (childCount > 0) stack.push({ node: rec, remaining: childCount, depth: depth + 1 });
    return rec;
  }

  const stack = [];
  readOne(null, 0);
  let rootChildIndex = -1;
  while (stack.length && !stopped) {
    const top = stack[stack.length - 1];
    if (top.remaining <= 0) { stack.pop(); continue; }
    top.remaining--;
    // Ребёнок КОРНЯ: индекс считаем — по нему решаем, какую ветку оставить.
    let dry = false;
    if (keepRootChild !== undefined && top.node === roots[0]) {
      rootChildIndex++;
      dry = rootChildIndex !== keepRootChild;
    }
    if (!readOne(top.node, top.depth, dry || top.dry)) stopped = true;
  }

  return { roots, count, maxDepth, unparsedTail: payload.length - p, truncated: stopped };
}
