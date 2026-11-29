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
 */
export function parseTriEdges(blob) {
  if (!blob || blob.length < 4) return null;
  const dv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const N = dv.getUint32(0, true);
  if (N > 100000) return null;
  const L = blob.length;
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
      edges.push({ t, pts: readPts(dv, off, n) });
      off += n * 24;
    } else {
      if (off + 4 > L) return null;
      const n = dv.getUint32(off, true); off += 4;
      if (n > 100000 || off + n * 24 > L) return null;
      edges.push({ t, pts: readPts(dv, off, n) });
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
