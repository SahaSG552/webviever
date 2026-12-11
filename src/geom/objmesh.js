// src/geom/objmesh.js — минимальный парсер/писатель Wavefront OBJ для
// `modelIOOperations.ImportModelMeshFormat` / `ExportModelMeshFormat`.
//
// Замер по боевым скриптам: «Сторонние форматы.js» (пример БазисЦентра) —
// экспорт панели в `Экспорт.obj` и обратный импорт его же; больше вызовов
// в корпусе нет. Поэтому контракт — круг «наш Export → наш Import» плюс
// обычные внешние OBJ (v/vn/f, полигоны веером, отрицательные индексы).
//
// Нормали: из `vn`, если заданы у вершин грани; иначе — нормаль грани
// cross(p2−p1, p3−p1) (та же конвенция, что у граничной нормали TriData).
// Направление треугольников не разворачиваем: OBJ пишет обход против
// часовой с лица, three.js FrontSide и TriData это ожидают.
//
// Модуль — чистый ESM без node:-API: работает в браузере и в node-тестах.

function num(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }

/** Токен грани `v/vt/vn` → {v, n} (индексы 0-based или null при битом). */
function faceToken(tok, nVerts, nNorms) {
  const parts = String(tok).split('/');
  const idx = (s, count) => {
    const i = parseInt(s, 10);
    if (!Number.isFinite(i) || i === 0) return -1;
    const z = i > 0 ? i - 1 : count + i;
    return z >= 0 && z < count ? z : -1;
  };
  const v = idx(parts[0], nVerts);
  if (v < 0) return null;
  const n = parts.length > 2 && parts[2] !== '' ? idx(parts[2], nNorms) : -1;
  return { v, n };
}

/**
 * Текст OBJ → меш-суп { tris, norms, nTri, name } (Float32Array, как TriData)
 * или null, если граней нет. `scale` множит позиции (параметр импорта Базиса).
 */
export function parseObj(text, scale = 1) {
  const verts = [], normsIn = [];
  const tris = [], norms = [];
  let name = '';
  const sc = Number.isFinite(Number(scale)) && Number(scale) !== 0 ? Number(scale) : 1;
  const faceNormal = (a, b, c) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    return [nx / l, ny / l, nz / l];
  };
  for (const rawLine of String(text || '').split(/\r\n|\n|\r/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const sp = line.search(/\s/);
    const kw = sp < 0 ? line : line.slice(0, sp);
    const rest = sp < 0 ? '' : line.slice(sp + 1).trim();
    if (kw === 'v') {
      const p = rest.split(/\s+/).map(num);
      if (p.length >= 3) verts.push([p[0] * sc, p[1] * sc, p[2] * sc]);
    } else if (kw === 'vn') {
      const p = rest.split(/\s+/).map(num);
      if (p.length >= 3) {
        const l = Math.hypot(p[0], p[1], p[2]);
        normsIn.push(l > 1e-12 ? [p[0] / l, p[1] / l, p[2] / l] : [0, 0, 0]);
      }
    } else if (kw === 'f') {
      const toks = rest.split(/\s+/).filter(Boolean).map((t) => faceToken(t, verts.length, normsIn.length));
      if (toks.length < 3 || toks.some((t) => !t)) continue;
      for (let k = 1; k + 1 < toks.length; k++) {          // веер по полигону
        const tri = [toks[0], toks[k], toks[k + 1]];
        const pts = tri.map((t) => verts[t.v]);
        const fn = faceNormal(pts[0], pts[1], pts[2]);
        tri.forEach((t, i) => {
          tris.push(pts[i][0], pts[i][1], pts[i][2]);
          const nn = t.n >= 0 ? normsIn[t.n] : fn;
          norms.push(nn[0], nn[1], nn[2]);
        });
      }
    } else if ((kw === 'o' || kw === 'g') && !name) {
      name = rest.split(/\s+/)[0] || '';
    }
  }
  if (!tris.length) return null;
  return {
    tris: new Float32Array(tris),
    norms: new Float32Array(norms),
    nTri: tris.length / 9,
    name,
  };
}

/** Меш-суп {tris, norms} → текст OBJ (вершина+нормаль на угол, без индексации). */
export function objFromMesh(tris, norms) {
  const lines = ['# exported by WebViewer (script engine ExportModelMeshFormat)'];
  const n = Math.floor((tris ? tris.length : 0) / 9);
  for (let i = 0; i < n * 3; i++) {
    lines.push(`v ${tris[i * 3]} ${tris[i * 3 + 1]} ${tris[i * 3 + 2]}`);
  }
  if (norms && norms.length >= n * 9) {
    for (let i = 0; i < n * 3; i++) {
      lines.push(`vn ${norms[i * 3]} ${norms[i * 3 + 1]} ${norms[i * 3 + 2]}`);
    }
    for (let t = 0; t < n; t++) {
      const a = t * 3 + 1;
      lines.push(`f ${a}//${a} ${a + 1}//${a + 1} ${a + 2}//${a + 2}`);
    }
  } else {
    for (let t = 0; t < n; t++) {
      const a = t * 3 + 1;
      lines.push(`f ${a} ${a + 1} ${a + 2}`);
    }
  }
  return lines.join('\n') + '\n';
}
