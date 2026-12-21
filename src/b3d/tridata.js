/**
 * TriData — блоб готового треугольного меша узла importmesh (класс 10000).
 *
 * Формат восстановлен по эталону LTVDFG659.b3d (пробник tools/_probe.tridata.mjs,
 * 2026-11) и подтверждён REA LibKernel3D.dll (обёртки 0x12A75B0/0x12A7770 —
 * «count + элементы», плоский элемент 0x12aa930/0x12aa140; MEBCOM1222.b3d —
 * контрольная посадка ровно до конца блоба при count=4/14/22, §L7 unknown-log):
 *
 *   u32  count           — ЧИСЛО СУБ-МЕШЕЙ (в эталоне 1; раньше считалось «ver» —
 *                          в корпусе встречаются 4, 14, 22)
 *   count × суб-меш:
 *     u32  nameLen + UTF-16LE — имя материала суб-меша («Серый», «Золото»)
 *     16 × f64           — матрица суб-меша (метаданные исходной сцены; в
 *                          корпусе identity ×3600 и diag(0.001, −0.001, 1, 1)
 *                          ×524 — НЕ применяется при рендере, §L12 unknown-log:
 *                          LEGRABOX L=500 → сырой габарит 498 мм, царга 177 мм
 *                          → 177.7; применение дало бы 0.5/0.18 мм)
 *     u8   bool          — флаг (в корпусе 0)
 *     u32  nTri
 *     nTri × запись 112 байт:
 *       f32 × 9   — позиции 3 вершин (мм, СК узла)
 *       f32 × 12  — нормали: 3 вершинные (единичные — проверено 5/5) +
 *                   1 граничная (= нормализованный cross рёбер — проверено)
 *       f32 × 6   — UV (в эталоне нули)
 *       u32       — тег 0..7 (группа сглаживания/подмеша; на геометрию не влияет)
 */

/** Разобрать TriData в меш. Возвращает null при коротком/битом блобе.
 *  Строгий разбор: count суб-мешей подряд, слияние в один меш; parts —
 *  суб-меши поимённо (имя = имя материала суб-меша: «Серый», «Золото»),
 *  для будущего раскрашивания по материалам (сейчас не используется).
 *  Если строгий разбор не сёлся (нестандартный пэддинг) — одиночный меш
 *  со сканом счётчика (старое поведение); последний рубеж — parseTriDataTail. */
export function parseTriData(blob) {
  if (!blob || blob.length < 155) return null;         // 4+4+…минимум: заголовок+счётчик
  const dv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const count = dv.getUint32(0, true);
  // sanity только на абсурд: в корпусе блобы до 157+ суб-мешей (MEBKOM1238 —
  // пакет «Сталь» ×157, §L16); от мусора защищает строгая посадка off === L
  if (count === 0 || count > 65535) return null;
  const strict = parseSubmeshes(dv, blob.length, count);
  if (strict) return strict;
  return parseSingleScan(dv, blob.length);
}

/** Строгий разбор count суб-мешей [nameLen][имя][матрица 128][u8][nTri][nTri·112]. */
function parseSubmeshes(dv, L, count) {
  let off = 4;
  let first = null;
  const parts = [];
  for (let i = 0; i < count; i++) {
    if (off + 4 > L) return null;
    const nameLen = dv.getUint32(off, true); off += 4;
    if (nameLen > 256 || off + nameLen * 2 + 128 + 5 > L) return null;
    let name = '';
    for (let k = 0; k < nameLen; k++) name += String.fromCharCode(dv.getUint16(off + k * 2, true));
    off += nameLen * 2;
    const matrix = new Float64Array(16);
    for (let k = 0; k < 16; k++) { matrix[k] = dv.getFloat64(off, true); off += 8; }
    off += 1;                                          // u8 bool
    const nTri = dv.getUint32(off, true); off += 4;
    // nTri = 0 допустим: пустой суб-меш «Noname» в конце пакета (фиксаторы
    // Quadro, §L16 — 12 блобов корпуса); строгость — в посадке off === L
    if (nTri > 2e6 || off + nTri * 112 > L) return null;
    parts.push({ name, matrix, nTri, off });
    off += nTri * 112;
    if (!first) first = { name, matrix };
  }
  if (off !== L) return null;                          // должно сесть ровно
  const nTri = parts.reduce((s, p) => s + p.nTri, 0);
  const tris = new Float32Array(nTri * 9);
  const norms = new Float32Array(nTri * 9);
  let w = 0;
  for (const p of parts) {
    for (let r = 0; r < p.nTri; r++) {
      const base = p.off + r * 112;
      for (let i = 0; i < 9; i++) tris[w * 9 + i] = dv.getFloat32(base + i * 4, true);
      for (let i = 0; i < 9; i++) norms[w * 9 + i] = dv.getFloat32(base + 36 + i * 4, true);
      w++;
    }
  }
  return { ver: count, innerName: first.name, matrix: first.matrix, nTri, tris, norms,
           parts: parts.map((p) => ({ name: p.name, matrix: p.matrix, nTri: p.nTri, off: p.off })) };
}

/** Одиночный суб-меш со сканом счётчика (пэддинг 0..16 байт) — старое поведение. */
function parseSingleScan(dv, L) {
  let off = 4;
  const nameLen = dv.getUint32(off, true); off += 4;
  if (nameLen > 256 || off + nameLen * 2 > L) return null;
  let innerName = '';
  for (let i = 0; i < nameLen; i++) innerName += String.fromCharCode(dv.getUint16(off + i * 2, true));
  off += nameLen * 2;
  if (off + 128 + 4 > L) return null;
  const matrix = new Float64Array(16);
  for (let i = 0; i < 16; i++) { matrix[i] = dv.getFloat64(off, true); off += 8; }
  let nTri = 0, nOff = -1;
  for (let cand = off; cand <= off + 16 && cand + 8 <= L; cand++) {
    const k = dv.getUint32(cand, true);
    if (k >= 1 && k <= 2e6 && cand + 4 + k * 112 === L) { nTri = k; nOff = cand; break; }
  }
  if (nOff < 0) return null;
  off = nOff + 4;
  const tris = new Float32Array(nTri * 9);
  const norms = new Float32Array(nTri * 9);            // вершинные (первые 3 тройки записи)
  const f32 = (o) => dv.getFloat32(o, true);
  for (let r = 0; r < nTri; r++) {
    const base = off + r * 112;
    for (let i = 0; i < 9; i++) tris[r * 9 + i] = f32(base + i * 4);
    for (let i = 0; i < 9; i++) norms[r * 9 + i] = f32(base + 36 + i * 4);
  }
  return { ver: 1, innerName, matrix, nTri, tris, norms };
}

/**
 * Edges — блоб чётких рёбер меша importmesh (класс 10000, свойство Edges
 * рядом с TriData). Формат подтверждён REA LibKernel3D.dll: читатель
 * FUN_012acd50 (плоский поток, 0x8234a0 read u32 / 0x823530 read point) —
 * сёлся ровно на конец блоба на всех 1683 блобах корпуса; 250 692/250 692
 * точек кривых внутри габарита меша (§L10 unknown-log):
 *
 *   u32  N                          — число краёв
 *   N × край:
 *     u32  type
 *     type 0/1/4: [u32 n][n × 24]   — ломаная; тип 1 = линия (используются
 *                                    первые 2 точки, хвост читателем
 *                                    Базиса отбрасывается)
 *     type 2/3:   [A: 3×f64][B: 3×f64][u32 n][n × 24]
 *                                   — кривая: опорная точка A (старт) +
 *                                   B (в корпусе (0,0,1) — направление) +
 *                                   n точек полилинии
 *   точка = 3 × f64 (мм, СК узла)
 *
 * Гейты (кontrol experiments на корпусе, 2026-12):
 *   • N ограничен не константой, а длиной блоба: каждая запись занимает ≥ 8
 *     байт (u32 type + u32 n), поэтому N ≤ (L−4)/8 — необходимое условие.
 *     Жёсткий cap N>100000 резал реальные блобы «Шкаф сушка» (N=113 266 /
 *     177 416 / 104 424): стандартный разбор таких блобов сёлится ровно до
 *     конца (все типы 1, n=2, все точки внутри габарита меша ±2 мм).
 *   • Края с числом точек < 2 (degenerate: одноточечные «ломаные» n=1) не
 *     эмитируются — сегментов они всё равно не дают (edgeSegments отбрасывает
 *     pts.length<2), а их «точки» в вариантных блобах не являются 3D-данными
 *     меша (см. ниже). Посадка off===L при этом остаётся строгой.
 *
 * Вариант t=0 (MEBCOM1005.b3d, DID1048-3.b3d, 2025): блобы [u32 N][N × 32 байт:
 * u32 0, u32 1, u32 1, f64 x, f64 y, f32 z] — стандартный разбор [type][n]
 * [point@+8] сёлится ровно, но даёт мусорные точки (денормалы ~1e-154), потому
 * что реальная точка начинается на +12 (лишние u32 перед ней). Все записи
 * вариантных блобов имеют n=1 — одноточечные (degenerate) края без сегментов;
 * x/y совпадают с углами габарита меша, z (f32) ≈ 0/мусор и не всегда лежит в
 * диапазоне z меша. Такие края обрабатываются явно: не эмитируются (см. выше).
 */
export function parseTriEdges(blob) {
  if (!blob || blob.length < 4) return null;
  const dv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const L = blob.length;
  const N = dv.getUint32(0, true);
  // N ≤ (L−4)/8: каждая запись занимает ≥ 8 байт (u32 type + u32 n).
  // Жёсткий cap резал реальные блобы с N>100000 (§док comment выше).
  if (N > (L - 4) / 8) return null;
  let off = 4;
  const edges = [];
  for (let i = 0; i < N; i++) {
    if (off + 4 > L) return null;
    const t = dv.getUint32(off, true); off += 4;
    if (t === 2 || t === 3) {
      if (off + 48 + 4 > L) return null;
      off += 48;                                    // A + B
      const n = dv.getUint32(off, true); off += 4;
      if (n > 2000 || off + n * 24 > L) return null;
      const pts = readPts(dv, off, n);
      if (pts.length >= 2) edges.push({ t, pts });  // degenerate n<2 — без сегментов
      off += n * 24;
    } else {
      if (off + 4 > L) return null;
      const n = dv.getUint32(off, true); off += 4;
      if (n > 100000 || off + n * 24 > L) return null;
      const pts = readPts(dv, off, n);
      if (pts.length >= 2) edges.push({ t, pts });  // degenerate n<2 — без сегментов
      off += n * 24;
    }
  }
  if (off !== L) return null;                       // должно сесть ровно
  return { edges };
}

/** Пары точек (LineSegments) из краёв: тип 1 — первые 2 точки, прочие — цепь. */
export function edgeSegments(edges) {
  if (!edges || !edges.length) return null;
  const out = [];
  for (const e of edges) {
    const pts = e.pts;
    if (!pts || pts.length < 2) continue;
    if (e.t === 1) {
      out.push(pts[0][0], pts[0][1], pts[0][2], pts[1][0], pts[1][1], pts[1][2]);
    } else {
      for (let i = 0; i + 1 < pts.length; i++) {
        out.push(pts[i][0], pts[i][1], pts[i][2], pts[i + 1][0], pts[i + 1][1], pts[i + 1][2]);
      }
    }
  }
  return out.length ? new Float32Array(out) : null;
}

function readPts(dv, off, n) {
  const pts = new Array(n);
  for (let p = 0; p < n; p++) {
    pts[p] = [dv.getFloat64(off + p * 24, true), dv.getFloat64(off + p * 24 + 8, true), dv.getFloat64(off + p * 24 + 16, true)];
  }
  return pts;
}

/**
 * Последний рубеж: TriData, тело которого не парсится строгим разбором
 * (parseSubmeshes) и сканом одиночного меша. Ищем самую раннюю точную посадку
 * [u32 nTri][nTri × 112] до конца блоба с валидацией первой записи —
 * отдаём частичный меш (partial: true). Записи 112 байт подтверждены REA
 * LibKernel3D.dll (SaveTriData 0x12aa930: 21 f32 [9 позиций + 9 вершинных
 * нормалей + 3 граничной] + 6 u32 + u32 флагов).
 */
export function parseTriDataTail(blob) {
  if (!blob || blob.length < 155) return null;
  const dv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const ver = dv.getUint32(0, true);
  const nameLen = dv.getUint32(4, true);
  if (nameLen > 256 || 8 + nameLen * 2 + 132 > blob.length) return null;
  let innerName = '';
  for (let i = 0; i < nameLen; i++) innerName += String.fromCharCode(dv.getUint16(8 + i * 2, true));
  let off = 8 + nameLen * 2;
  const matrix = new Float64Array(16);
  for (let i = 0; i < 16; i++) { matrix[i] = dv.getFloat64(off, true); off += 8; }
  const L = blob.length;
  const validAt = (nOff, k) => {
    const base = nOff + 4;
    for (let i = 0; i < 9; i++) { const v = dv.getFloat32(base + i * 4, true); if (!Number.isFinite(v) || Math.abs(v) > 1e5) return false; }
    for (let i = 0; i < 9; i++) { const v = dv.getFloat32(base + 36 + i * 4, true); if (!Number.isFinite(v) || Math.abs(v) > 1.001) return false; }
    return true;
  };
  for (let cand = off; cand + 4 + 112 <= L; cand++) {
    const k = dv.getUint32(cand, true);
    if (k < 1 || k > 2e6 || cand + 4 + k * 112 !== L) continue;
    if (!validAt(cand, k)) continue;
    const tris = new Float32Array(k * 9);
    const norms = new Float32Array(k * 9);
    for (let r = 0; r < k; r++) {
      const base = cand + 4 + r * 112;
      for (let i = 0; i < 9; i++) tris[r * 9 + i] = dv.getFloat32(base + i * 4, true);
      for (let i = 0; i < 9; i++) norms[r * 9 + i] = dv.getFloat32(base + 36 + i * 4, true);
    }
    return { ver, innerName, matrix, nTri: k, tris, norms, partial: true };
  }
  return null;
}

/**
 * Собрать плоский TriData (один суб-меш) из меш-супа — обратный к parseTriData.
 * Нужен узлам importmesh, созданным НЕ из файла Базиса (OBJ-импорт скриптов):
 * без blobRaw писатель native-doc писал пустой TriData, и узел терялся при
 * перечтении. Раскладка — §L4/L7 unknown-log: [u32 count=1][u32 nameLen]
 * [UTF-16LE имя][16×f64 identity][u8 0][u32 nTri][nTri × 112]:
 * 9 f32 позиций + 9 f32 вершинных нормалей + 3 f32 граничная
 * (нормализованный cross рёбер) + 6 u32 UV (нули) + u32 флаги (0).
 * @param {Float32Array} tris 9×nTri позиций
 * @param {Float32Array} [norms] вершинные нормали (нет — граничные)
 * @param {string} [matName] имя материала суб-меша (Mat узла при записи)
 * @returns {Uint8Array}
 */
export function encodeTriData(tris, norms, matName = '') {
  const nTri = Math.floor((tris ? tris.length : 0) / 9);
  const name = String(matName || '');
  const size = 4 + 4 + name.length * 2 + 128 + 1 + 4 + nTri * 112;
  const buf = new ArrayBuffer(size);
  const dv = new DataView(buf);
  let o = 0;
  const u32 = (v) => { dv.setUint32(o, v, true); o += 4; };
  const f32 = (v) => { dv.setFloat32(o, v, true); o += 4; };
  const f64 = (v) => { dv.setFloat64(o, v, true); o += 8; };
  u32(1);
  u32(name.length);
  for (let i = 0; i < name.length; i++) { dv.setUint16(o, name.charCodeAt(i), true); o += 2; }
  for (let i = 0; i < 16; i++) f64(i === 0 || i === 5 || i === 10 || i === 15 ? 1 : 0); // identity 4×4
  dv.setUint8(o, 0); o += 1;
  u32(nTri);
  const haveN = norms && norms.length >= nTri * 9;
  for (let t = 0; t < nTri; t++) {
    const b = t * 9;
    const p = [];
    for (let i = 0; i < 9; i++) { p.push(tris[b + i]); f32(tris[b + i]); }
    const ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2];
    const vx = p[6] - p[0], vy = p[7] - p[1], vz = p[8] - p[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const cl = Math.hypot(cx, cy, cz) || 1;
    for (let i = 0; i < 9; i++) f32(haveN ? norms[b + i] : [cx / cl, cy / cl, cz / cl][i % 3]);
    f32(cx / cl); f32(cy / cl); f32(cz / cl);
    for (let i = 0; i < 6; i++) u32(0);   // UV
    u32(0);                               // флаги
  }
  return new Uint8Array(buf);
}

/** Габарит меша (локальная СК узла) → { gmin, gsize } для boxFromG/выбора. */
export function triExtent(tris) {
  const bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < tris.length; i += 3) {
    for (let ax = 0; ax < 3; ax++) {
      const v = tris[i + ax];
      if (v < bb[ax]) bb[ax] = v;
      if (v > bb[3 + ax]) bb[3 + ax] = v;
    }
  }
  if (bb[0] === Infinity) return null;
  return {
    gmin: { x: bb[0], y: bb[1], z: bb[2] },
    gsize: { x: bb[3] - bb[0], y: bb[4] - bb[1], z: bb[5] - bb[2] },
  };
}
