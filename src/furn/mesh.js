// src/furn/mesh.js — объёмная геометрия фурнитуры из .f3d/.fr3d.
//
// Файл — контейнер BZ85 (как .b3d). Геометрия лежит в блобе ExtraInfo
// внутри ветки Furniture:
//   u32 groups
//   × groups: u32 nameLen, name UTF-16LE, 128 Б (матрица/габарит),
//             u8 marker, u32 triCount,
//             triCount × 28 float32
//   28 float = 3 вершины × xyz + 3 нормали × xyz + 10 служебных.
//
// Группы с именами «Вырез»/«Отверстие» — элементы отверстий. Их НЕ рисуем:
// сверление показывается данными (panel.holes), а не дублирующими мешами.

import { parseContainer, inflatePayloadInfo, isB3d } from '../b3d/container.js';
import { parseRecords } from '../b3d/records.js';

const FLOATS_PER_TRI = 28;
const HEADER_BYTES = 128;

function decodeUtf16(raw, off, chars) {
  let s = '';
  for (let i = 0; i < chars; i++) {
    const at = off + i * 2;
    if (at + 2 > raw.length) break;
    s += String.fromCharCode(raw[at] | (raw[at + 1] << 8));
  }
  return s.replace(/\u0000+$/g, '');
}

/** Имя группы — это форма отверстия (не объёмная фурнитура)? */
export function isCutoutGroup(name) {
  return /вырез|отверст|hole|drill|паз/i.test(String(name || ''));
}

/** Один блоб ExtraInfo → группы треугольников. */
export function parseMeshBlob(raw) {
  if (!raw || raw.length < 16) return [];
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const countGroups = dv.getUint32(0, true);
  if (!(countGroups > 0 && countGroups < 10000)) return [];
  let off = 4;
  const groups = [];
  for (let g = 0; g < countGroups; g++) {
    if (off + 8 > raw.length) break;
    const nameLen = dv.getUint32(off, true); off += 4;
    if (!(nameLen > 0 && nameLen < 500 && off + nameLen * 2 <= raw.length)) break;
    const name = decodeUtf16(raw, off, nameLen); off += nameLen * 2;
    if (off + HEADER_BYTES + 5 > raw.length) break;
    off += HEADER_BYTES;
    off += 1;                                   // marker
    const triCount = dv.getUint32(off, true); off += 4;
    if (!(triCount >= 0 && off + triCount * FLOATS_PER_TRI * 4 <= raw.length)) break;
    const positions = new Float32Array(triCount * 9);
    const normals = new Float32Array(triCount * 9);
    for (let t = 0; t < triCount; t++) {
      const base = off + t * FLOATS_PER_TRI * 4;
      for (let i = 0; i < 9; i++) positions[t * 9 + i] = dv.getFloat32(base + i * 4, true);
      for (let i = 0; i < 9; i++) normals[t * 9 + i] = dv.getFloat32(base + (9 + i) * 4, true);
    }
    off += triCount * FLOATS_PER_TRI * 4;
    groups.push({ name, triangles: triCount, positions, normals, cutout: isCutoutGroup(name) });
  }
  return groups;
}

/** Найти первый ExtraInfo с геометрией в дереве файла. */
function meshBlobs(roots) {
  const out = [];
  const walk = (n) => {
    if (n.type === 7 && n.raw && (n.name === 'ExtraInfo' || n.name === 'Scale')) out.push(n);
    for (const k of n.kids || []) walk(k);
  };
  for (const r of roots || []) walk(r);
  return out;
}

/** Разобрать .f3d/.fr3d → {groups, triangles, cutoutGroups}. */
export async function parseFurnitureMesh(buf) {
  if (!isB3d(buf)) return null;
  const c = parseContainer(buf);
  const info = await inflatePayloadInfo(buf, c.payloadStart, c.payloadEnd);
  const { roots } = parseRecords(info.data);
  for (const b of meshBlobs(roots)) {
    const groups = parseMeshBlob(b.raw);
    if (!groups.length) continue;
    const draw = groups.filter(g => !g.cutout && g.triangles > 0);
    if (!draw.length) continue;
    return {
      groups: draw,
      cutoutGroups: groups.filter(g => g.cutout),
      triangles: draw.reduce((s, g) => s + g.triangles, 0),
    };
  }
  return null;
}
