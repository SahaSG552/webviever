/**
 * TriData — блоб готового треугольного меша узла importmesh (класс 10000).
 *
 * Формат восстановлен по эталону LTVDFG659.b3d (пробник tools/_probe.tridata.mjs,
 * 2026-11): все смещения проверены, контрольные точки — ниже.
 *
 *   u32  ver             — версия блоба: в эталоне 1, в корпусе встречаются
 *                          и другие (4, 22 — MEBCOM1222.b3d); раскладка после
 *                          ver не меняется (матрица/запись проверены)
 *   u32  len + UTF-16LE  — имя материала внутри меша («Серый»)
 *   16 × f64             — матрица 4×4 (в эталоне diag(0.001, −0.001, 1, 1);
 *                          смысл уточняется — при рендере не применяется)
 *   u32  nTri
 *   nTri × запись 112 байт:
 *     f32 × 9   — позиции 3 вершин (мм, СК узла)
 *     f32 × 12  — нормали: 3 вершинные (единичные — проверено 5/5) +
 *                 1 граничная (= нормализованный cross рёбер — проверено)
 *     f32 × 6   — UV (в эталоне нули)
 *     u32       — тег 0..7 (группа сглаживания/подмеша; на геометрию не влияет)
 */

/** Разобрать TriData в меш. Возвращает null при коротком/битом блобе.
 *  Смещение счётчика треугольников не фиксировано (после матрицы встречается
 *  1 байт пэддинга) — находится перебором по точному попаданию
 *  off + 4 + nTri·112 в длину блоба. */
export function parseTriData(blob) {
  if (!blob || blob.length < 155) return null;         // 4+4+…минимум: заголовок+счётчик
  const dv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  let off = 0;
  const ver = dv.getUint32(off, true); off += 4;
  if (ver === 0 || ver > 64) return null;              // sanity, не жёсткий гейт
  const nameLen = dv.getUint32(off, true); off += 4;
  if (nameLen > 256 || off + nameLen * 2 > blob.length) return null;
  let innerName = '';
  for (let i = 0; i < nameLen; i++) innerName += String.fromCharCode(dv.getUint16(off + i * 2, true));
  off += nameLen * 2;
  if (off + 128 + 4 > blob.length) return null;
  const matrix = new Float64Array(16);
  for (let i = 0; i < 16; i++) { matrix[i] = dv.getFloat64(off, true); off += 8; }
  // счётчик: точное попадание nTri·112 в остаток (пэддинг 0..16 байт)
  const L = blob.length;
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
  return { ver, innerName, matrix, nTri, tris, norms };
}

/**
 * Разобрать TriData, тело которого не парсится целиком (в корпусе встречаются
 * блобы ver=4/22 — MEBCOM1222.b3d, писались другой веткой сериализации: перед
 * секцией треугольников лежит непонятый блок). Хвост при этом — стандартные
 * записи 112 байт (подтверждено REA LibKernel3D.dll, SaveTriData 0x12aa930:
 * 21 f32 [9 позиций + 9 вершинных нормалей + 3 граничной] + 6 u32 + u32 флагов).
 * Ищем самую раннюю точную посадку [u32 nTri][nTri × 112] до конца блоба с
 * валидацией первой записи — отдаём частичный меш (partial: true).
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

/** Габарит меша (локальная СК узла) → { gmin, gsize } для boxFromG/выбора. */export function triExtent(tris) {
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
