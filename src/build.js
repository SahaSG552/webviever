// build.js — модель → three.js сцена
import * as THREE from 'three';
import { chainElems, chainArea, isCcw } from './contour.js';
import { sampleChain, sweep } from './b3d/sweep.js';
import { loadMaterialMap, resolveMaterial } from './mattex.js';
import { applyPreset } from './ops/render-presets.js';
import { textureUrlSoft } from './store/tex-cache.js';
import { MODE_STYLE } from './viewmodes.js';
import { preparePanelEdges } from './edge-view.js';
import { buildFurnitureMesh, buildFastenerFrame, buildHoleIssueOverlay, furnitureMeshForName, frameSelectionMaterial } from './furn/view.js';
import { markPrepassMesh } from './render-layers.js';
import { markFurnitureLinesChanged, markFurnitureLinesStateDirty } from './furn/line-batch.js';
import { markDraftLinesChanged, markDraftLinesStateDirty } from './draft-batch.js';

const matCache = new Map();
const texCache = new Map();
// Список ожидающих загрузку мешей/материалов живёт ВНЕ tex.userData:
// THREE.Texture.clone() копирует userData через JSON.parse(JSON.stringify()),
// а у Mesh есть toJSON() с сериализацией геометрии — одна такая копия на
// панель раздувала heap до гигабайт и задерживала загрузку на секунды.
const texWaiters = new WeakMap();
// Общие клоны текстуры (url + масштаб полотна + ориентация): на MEBCOM1169
// 1204 кромочные полосы и 240 панелей ссылались на 3 источника, но каждая
// получала свой Texture.clone() — 1444 отдельных загрузки/mipmap (десятки ГБ
// данных в GPU), из-за чего рендер вешал главный поток на generateMipmaps.
const texCloneCache = new Map();
const texMatCache = new Map();
const fallbackBodyMat = new THREE.MeshStandardMaterial({ color: 0xa0a6b0, roughness: 0.7 });
fallbackBodyMat.userData.shared = true;
const importMeshMat = new THREE.MeshStandardMaterial({ color: 0x9aa3b0, roughness: 0.6, metalness: 0.3 });
importMeshMat.userData.shared = true;
const importEdgeMat = new THREE.LineBasicMaterial({ color: 0x30343c });
importEdgeMat.userData.shared = true;
// HIGHLIGHT (базовый материал выделения) — в src/viewstate.js, реэкспорт ниже

function matFromColor(hexStr, def) {
  const key = hexStr || def;
  if (matCache.has(key)) return matCache.get(key);
  let color = new THREE.Color(def);
  const v = parseInt(hexStr, 16);
  if (Number.isFinite(v)) {
    // Delphi TColor: 0x00BBGGRR
    const r = (v & 255) / 255, g = ((v >> 8) & 255) / 255, b = ((v >> 16) & 255) / 255;
    if (r + g + b > 0.02) color = new THREE.Color(r, g, b);
  }
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0 });
  m.userData.shared = true;
  matCache.set(key, m);
  return m;
}

/**
 * Материал узла из ОБЩЕГО кэша (§render3d-plan R4: один MeshStandardMaterial
 * на цвет, а не клон на узел). Клон — только когда у узла свой цвет рёбер:
 * в «Каркасе» viewstate красит материал в edgeColor, и на общем материале
 * этот цвет протёк бы всем деталям того же цвета.
 */
function nodeMat(n, hexStr, def) {
  const m = matFromColor(hexStr, def);
  return (n && n.edgeColor) ? m.clone() : m;
}

// контур → THREE.Shape: цепочки как в BREP (max=outer, остальные=дырки),
// иначе three соединяет конец outer с началом дырки прямой через панель (артефакт 26.05)
export function shapeFromContour(c, Cls = THREE.Shape) {
  if (!c || !c.elems || !c.elems.length) return null;
  const direct = c.elems.filter(e => e.t !== 'list');
  const lists = c.elems.filter(e => e.t === 'list');
  const chains = chainElems(direct);
  if (!chains.length && !lists.length) return null;
  let outer = null, outerA = -1;
  for (const ch of chains) { const a = Math.abs(chainArea(ch.elems)); if (a > outerA) { outerA = a; outer = ch; } }
  const drawChain = (shape, chelems) => {
    let started = false;
    const seg = e => {
      if (e.t === 'circle') {
        if (!started) { shape.moveTo(e.c.x + e.r, e.c.y); started = true; }
        shape.absarc(e.c.x, e.c.y, e.r, 0, Math.PI * 2, false);
      } else if (e.t === 'line') {
        if (!started) { shape.moveTo(e.p1.x, e.p1.y); started = true; } else shape.lineTo(e.p1.x, e.p1.y);
        shape.lineTo(e.p2.x, e.p2.y);
      } else if (e.t === 'arc') {
        if (!started) { shape.moveTo(e.p1.x, e.p1.y); started = true; } else shape.lineTo(e.p1.x, e.p1.y);
        let r = Number.isFinite(e.r) && e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
        const a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
        const a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
        let start = a1, end = a2;
        if (isCcw(e) && end < start) end += Math.PI * 2;
        if (!isCcw(e) && end > start) end -= Math.PI * 2;
        shape.absarc(e.c.x, e.c.y, r, start, end, !isCcw(e));
      }
    };
    for (const e of chelems) seg(e);
    shape.closePath();
  };
  const shape = new Cls();
  if (outer) drawChain(shape, outer.elems);
  else if (Cls === THREE.Shape) return null;
  const holes = [];
  for (const ch of chains) {
    if (ch === outer) continue;
    const h = new THREE.Path();
    drawChain(h, ch.elems);
    holes.push(h);
  }
  for (const l of lists) {
    if (!l.contour) continue;
    const h = shapeFromContour(l.contour, THREE.Path);
    if (h) holes.push(h);
  }
  if (holes.length) {
    if (Cls === THREE.Shape) shape.holes.push(...holes);
    else return holes.length === 1 ? holes[0] : null;
  }
  return shape;
}

function extrudeMesh(contour, depth, material) {
  const shape = shapeFromContour(contour);
  if (!shape) return null;
  const d = Math.abs(depth) || 1;
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
  // тело идёт от z=0 до z=depth: при отрицательной длине — в −Z (536 из 988
  // экструзий корпуса имеют отрицательную длину, знак задаёт направление)
  if (depth < 0) geo.translate(0, 0, -d);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, material);
}

function boxFromG(n, material) {
  if (!n.gsize || !(n.gsize.x || n.gsize.y || n.gsize.z)) return null;
  const g = n.gmin ? n.gmin : { x: 0, y: 0, z: 0 };
  const geo = new THREE.BoxGeometry(n.gsize.x || 0.1, n.gsize.y || 0.1, n.gsize.z || 0.1);
  geo.translate(g.x + (n.gsize.x || 0) / 2, g.y + (n.gsize.y || 0) / 2, g.z + (n.gsize.z || 0) / 2);
  return new THREE.Mesh(geo, material);
}

// Тело фурнитуры НЕ рисуется: параметрические сверления в Базисе — не меши,
// а источники вычитаний в деталях (holes), и живут записями fast.drill в
// модели/дереве. В 3D сплошные цилиндры «фурнитуры» были посторонними
// нередактируемыми телами поверх отверстий — убраны (запись пользователя
// о дублирующих объектах сверлений).

// плоский путь traj (пласть, z=0) → CurvePath из прямых (дуги — хордами ≤2мм)
function flatPath(traj) {
  if (!traj || !traj.elems || !traj.elems.length) return null;
  const path = new THREE.CurvePath();
  const pt = (p, z) => new THREE.Vector3(p.x, p.y, z || 0);
  for (const e of traj.elems) {
    if (e.t === 'line') {
      path.add(new THREE.LineCurve3(pt(e.p1), pt(e.p2)));
    } else if (e.t === 'arc') {
      const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
      let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x), a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
      const ccw = e.dir === true || e.dir === '1' || e.dir === 1;
      if (ccw && a2 < a1) a2 += 2 * Math.PI;
      if (!ccw && a2 > a1) a2 -= 2 * Math.PI;
      const n = Math.max(2, Math.ceil(Math.abs(a2 - a1) * r / 2));
      let px = e.p1.x, py = e.p1.y;
      for (let i = 1; i <= n; i++) {
        const a = a1 + (a2 - a1) * i / n;
        const qx = e.c.x + r * Math.cos(a), qy = e.c.y + r * Math.sin(a);
        path.add(new THREE.LineCurve3(new THREE.Vector3(px, py, 0), new THREE.Vector3(qx, qy, 0)));
        px = qx; py = qy;
      }
    }
  }
  return path;
}

// честный черновой меш тела до BREP (без прозрачных боксов-артефактов)
function bodyMesh(b, body, material) {
  if (!b) return null;
  if (body === 'rotbody' && b.contour) {
    // тело вращения: профиль вокруг Y
    const pts = [];
    for (const e of b.contour.elems || []) {
      if (e.t === 'line') { pts.push(new THREE.Vector2(e.p1.x, e.p1.y)); pts.push(new THREE.Vector2(e.p2.x, e.p2.y)); }
      else if (e.t === 'arc' || e.t === 'circle') {
        const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
        const seq = e.t === 'circle' ? [[0, 6.2832]] : [[Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x), Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x)]];
        for (const [aa1, aa2] of seq) for (let i = 0; i <= 12; i++) {
          const a = aa1 + (aa2 - aa1) * i / 12;
          pts.push(new THREE.Vector2(e.c.x + r * Math.cos(a), e.c.y + r * Math.sin(a)));
        }
      }
    }
    if (pts.length < 2) return null;
    return new THREE.Mesh(new THREE.LatheGeometry(pts, 28), material);
  }
  if (body === 'trajbody' && b.prof && b.traj) {
    return trajMesh(b, material);
  }
  if (body === 'groove' && b.prof) {
    const shape = shapeFromContour(b.prof);
    const path = flatPath(b.traj);
    if (!shape || !path) return null;
    return new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { extrudePath: path, steps: 64, bevelEnabled: false }), material);
  }
  return null;
}

/** Ориентированный объём тела по треугольникам (знак = намотка). */
function signedVolume(pos, idx) {
  let v = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3;
    const b = idx[i + 1] * 3;
    const c = idx[i + 2] * 3;
    const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
    const bx = pos[b], by = pos[b + 1], bz = pos[b + 2];
    const cx = pos[c], cy = pos[c + 1], cz = pos[c + 2];
    v += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return v / 6;
}

// ТЕЛО ПО ТРАЕКТОРИИ (класс 2001): сечение (профиль) протянуто по траектории.
// Геометрия — в b3d/sweep.js (чистый слой, без three); здесь — сборка меша.
//
// В blob'е элементы профиля лежат НЕ по обходу (у MEBCOM1246: дуга «в сторону»
// от линии), поэтому перед выборкой берём цепочку (chainElems): иначе полигон
// сечения рвётся. Профиль — цепочка с наибольшей площадью (внешний контур),
// траектория — самая длинная.
function trajMesh(b, material) {
  const pickChain = (elems, byArea) => {
    const chains = chainElems(elems || []);
    if (!chains.length) return elems || [];
    let best = chains[0];
    for (const ch of chains) {
      const better = byArea
        ? Math.abs(chainArea(ch.elems)) > Math.abs(chainArea(best.elems))
        : ch.elems.length > best.elems.length;
      if (better) best = ch;
    }
    return best.elems;
  };
  const profPts = sampleChain(pickChain(b.prof.elems, true), { closed: true });
  const trajPts = sampleChain(pickChain(b.traj.elems, false), { closed: false });
  if (profPts.length < 3 || trajPts.length < 2) return null;
  const sw = sweep(profPts, trajPts);
  if (!sw) return null;
  const secs = sw.sections;
  const ring = profPts.length;           // сечение замкнуто (последняя точка = первая)
  const nSec = secs.length;
  const pos = [];
  const idx = [];
  const base = (s) => s * ring;
  for (let s = 0; s < nSec; s++) {
    const sec = secs[s];
    for (const p of sec) pos.push(p.x, p.y, p.z);
  }
  const last = sw.closedPath ? nSec : nSec - 1;
  for (let s = 0; s < last; s++) {
    const a = base(s);
    const b = base((s + 1) % nSec);
    for (let k = 0; k < ring - 1; k++) {
      idx.push(a + k, a + k + 1, b + k + 1);
      idx.push(a + k, b + k + 1, b + k);
    }
  }
  // торцы (открытая траектория): веер от центра сечения
  if (!sw.closedPath) {
    for (const s of [0, nSec - 1]) {
      const sec = secs[s];
      let cx = 0; let cy = 0; let cz = 0;
      for (const p of sec) { cx += p.x; cy += p.y; cz += p.z; }
      cx /= ring; cy /= ring; cz /= ring;
      const c = pos.length / 3;
      pos.push(cx, cy, cz);
      const o = base(s);
      for (let k = 0; k < ring - 1; k++) {
        if (s === 0) idx.push(c, o + k + 1, o + k);
        else idx.push(c, o + k, o + k + 1);
      }
    }
  }
  // ориентация: профиль может быть обойдён в любую сторону — по объёму тела
  // определяем «наружу» и при необходимости переворачиваем намотку.
  if (signedVolume(pos, idx) < 0) {
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, material);
}

const SKIP = new Set(['plane', 'obj3', 'obj3d']);

// ─────────────────────────── ЧЕРТЁЖНЫЕ СУЩНОСТИ ───────────────────────────
// Габаритные рамки, линии стыка, размеры, отрезки, контуры-тексты.
// В .b3d это узлы классов 1001 (limits), 9000 (size3d), 8001 (line3d),
// 8100 (contour3d), 6000 (auxline) — см. docs/agents/drawing-entities.md.
//
// ДВА СЛОЯ:
//   • БАЗОВЫЙ (limits — габаритная рамка, line3d — параллельная линия):
//     виден ПО УМОЛЧАНИЮ. Иначе импортированные «габаритная рамка» и
//     «параллельная линия» не отображаются вообще (жалоба пользователя).
//   • ДОПОЛНИТЕЛЬНЫЙ (size3d, contour3d, auxline): по переключателю «Чертёж».

const DRAFT_COLORS = {
  limits: 0x2fbf6f,     // габаритная рамка / линия стыка — зелёный
  size3d: 0x3aa0ff,     // размер — синий
  line3d: 0xff8a3d,     // отрезок — оранжевый
  contour3d: 0xffd23d,  // контур-текст — жёлтый
  auxline: 0x9aa3b0,    // параллельная линия — серый
  hole: 0x2fbf6f,       // отверстие-тело (3000) — зелёный каркас
  holedes: 0x9aa3b0,    // обозначение отверстия (8002) — серый маркер
};
/**
 * Базовый слой: виден всегда (габаритные рамки, отрезки, параллельные линии).
 *
 * Им именно эти три типа жаловался пользователь: «параллельная линия (они
 * есть в импорте Test) сейчас они импортируются, но не отображаются. То же
 * самое с габаритной рамкой». Причина: узлы `limits` в файле помечены
 * visible='0' (⇒ не строятся вовсе), а `auxline`/`line3d` попадали в
 * дополнительный слой, который по умолчанию выключен.
 */
export const DRAFT_BASE_TYPES = new Set(['limits', 'line3d', 'auxline', 'hole']);
/** Цвет выделения чертёжного узла (как у объёмных — SEL_EDGE_COLOR). */
export { DRAFT_SEL_COLOR, draftSelMaterial, selectionMaterial, HIGHLIGHT, resetSelectionMaterials, disposeSelCover } from './viewstate.js';
import {
  selectionMaterial as _selectionMaterial,
  draftSelMaterial as _draftSelMaterial,
  disposeSelCover as _disposeSelCover,
} from './viewstate.js';
const draftMats = new Map();
function draftMat(kind) {
  if (!draftMats.has(kind)) {
    const m = new THREE.LineBasicMaterial({
      color: DRAFT_COLORS[kind] || 0x9aa3b0, transparent: true, opacity: 0.9,
    });
    m.userData.shared = true;
    draftMats.set(kind, m);
  }
  return draftMats.get(kind);
}

/** Рёбра параллелепипеда 0..w × 0..h × 0..d; вырожденные рёбра отбрасываются. */
function boxEdgesGeometry(w, h, d) {
  const c = [];
  for (const x of [0, w]) for (const y of [0, h]) for (const z of [0, d]) c.push([x, y, z]);
  const ix = (i, j, k) => (i ? 4 : 0) + (j ? 2 : 0) + (k ? 1 : 0);
  const edges = [
    [ix(0, 0, 0), ix(1, 0, 0)], [ix(0, 1, 0), ix(1, 1, 0)],
    [ix(0, 0, 1), ix(1, 0, 1)], [ix(0, 1, 1), ix(1, 1, 1)],
    [ix(0, 0, 0), ix(0, 1, 0)], [ix(1, 0, 0), ix(1, 1, 0)],
    [ix(0, 0, 1), ix(0, 1, 1)], [ix(1, 0, 1), ix(1, 1, 1)],
    [ix(0, 0, 0), ix(0, 0, 1)], [ix(1, 0, 0), ix(1, 0, 1)],
    [ix(0, 1, 0), ix(0, 1, 1)], [ix(1, 1, 0), ix(1, 1, 1)],
  ];
  const pos = [];
  const seen = new Set();
  for (const [a, b] of edges) {
    const p = c[a], q = c[b];
    if (Math.abs(p[0] - q[0]) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6 && Math.abs(p[2] - q[2]) < 1e-6) continue;
    // при нулевых размерах рёбра совпадают — оставляем одно (иначе линия рисуется 4 раза)
    const key = p.join(',') + '|' + q.join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    pos.push(p[0], p[1], p[2], q[0], q[1], q[2]);
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return geo;
}

/** Контур model.xml → геометрия линий (плоскость XY). */
function contourLinesGeometry(contour) {
  const elems = (contour && contour.elems) || [];
  const pos = [];
  for (const e of elems) {
    if (e.t === 'line') {
      pos.push(e.p1.x, e.p1.y, 0, e.p2.x, e.p2.y, 0);
    } else if (e.t === 'arc') {
      const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
      const a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
      const a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
      const ccw = e.dir === true || e.dir === '1' || e.dir === 1;
      let end = a2;
      if (ccw && end < a1) end += Math.PI * 2;
      if (!ccw && end > a1) end -= Math.PI * 2;
      const n = Math.max(2, Math.ceil(Math.abs(end - a1) * r / 5));
      for (let i = 0; i < n; i++) {
        const t1 = a1 + (end - a1) * i / n, t2 = a1 + (end - a1) * (i + 1) / n;
        pos.push(e.c.x + r * Math.cos(t1), e.c.y + r * Math.sin(t1), 0,
          e.c.x + r * Math.cos(t2), e.c.y + r * Math.sin(t2), 0);
      }
    } else if (e.t === 'circle') {
      const n = 48;
      for (let i = 0; i < n; i++) {
        const t1 = (i / n) * Math.PI * 2, t2 = ((i + 1) / n) * Math.PI * 2;
        pos.push(e.c.x + e.r * Math.cos(t1), e.c.y + e.r * Math.sin(t1), 0,
          e.c.x + e.r * Math.cos(t2), e.c.y + e.r * Math.sin(t2), 0);
      }
    }
  }
  if (!pos.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return geo;
}

/**
 * Размерная линия 3D-размера (класс 9000).
 *
 * Геометрия по API `TSize3D` (bazis-api.d.ts:9697) и по замеру `.b3d`
 * (docs/agents/drawing-entities.md): объект лежит в плоскости XY ЛСК, ось X — вдоль длины
 * размера (`size`), ось Y — вдоль высоты размерной линии (`len`).
 * ЗНАК `len` задаёт сторону (195/195): len>0 ⇒ размерная линия выше базы,
 * len<0 ⇒ ниже.
 *
 * Рисуем как в БАЗИС: база (измеряемый отрезок) на Y=0 → выносные линии →
 * размерная линия на отводе Y=len с засечками. Текст подписи — отдельным
 * спрайтом над линией (см. sizeTextSprite).
 */
function sizeLineGeometry(size, len) {
  const L = size || 0;
  const h = len || 0;
  const tick = Math.min(12, Math.max(4, L * 0.01));
  const pos = [];
  const seg = (a, b) => pos.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  seg([0, 0, 0], [L, 0, 0]);                       // база (измеряемый отрезок)
  if (h) {
    seg([0, 0, 0], [0, h, 0]);                    // выносные линии
    seg([L, 0, 0], [L, h, 0]);
    seg([0, h, 0], [L, h, 0]);                    // размерная линия на отводе
    seg([0, h - tick, 0], [0, h + tick, 0]);      // засечки
    seg([L, h - tick, 0], [L, h + tick, 0]);
  } else {
    seg([0, -tick, 0], [0, tick, 0]);
    seg([L, -tick, 0], [L, tick, 0]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return geo;
}

/** Подпись размера: число (значение `val` = расстояние). Формат — как в Базисе: без хвостовых нулей. */
export function fmtDimValue(v) {
  if (v == null || !isFinite(v)) return '';
  const r = Math.round(v * 1000) / 1000;
  const s = String(r);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/**
 * Спрайт с текстом размера. Высота текста в мм — по габариту размера
 * (Базис хранит `TextSize` в объекте, в `.b3d` его нет ⇒ выбираем сами).
 */
export function sizeTextSprite(text, worldHeight, color) {
  if (!text) return null;
  const fontPx = 48;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = `600 ${fontPx}px "Segoe UI", Arial, sans-serif`;
  const w = Math.max(8, Math.ceil(ctx.measureText(text).width) + 10);
  const h = Math.ceil(fontPx * 1.35);
  canvas.width = w;
  canvas.height = h;
  const c2 = canvas.getContext('2d');
  c2.font = `600 ${fontPx}px "Segoe UI", Arial, sans-serif`;
  c2.textBaseline = 'middle';
  c2.fillStyle = color || '#1b6fd6';
  c2.fillText(text, 5, h / 2 + 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(worldHeight * (w / h), worldHeight, 1);
  sp.renderOrder = 999;
  return sp;
}

/** Высота подписи размера, мм (считается от длины размера). */
function dimTextHeight(size) {
  const L = Math.abs(size || 0);
  return Math.max(8, Math.min(40, L * 0.045));
}

// Длина «параллельной линии» для отрисовки. В .b3d/эталоне её нет: запись
// несёт только pos+quat, а gmin/gmax = 0. Линия в Базисе бесконечная, поэтому
// рисуем отрезок вдоль локальной оси Z с запасом по габариту модели.
let auxSpan = 2000;

/** Габарит модели → длина вспомогательной линии (конечная, но с запасом). */
function auxSpanOf(root) {
  const lo = root && root.gmin, hi = root && root.gmax;
  if (!lo || !hi) return 2000;
  const dx = Math.abs(Number(hi.x) - Number(lo.x)) || 0;
  const dy = Math.abs(Number(hi.y) - Number(lo.y)) || 0;
  const dz = Math.abs(Number(hi.z) - Number(lo.z)) || 0;
  const max = Math.max(dx, dy, dz);
  return max > 1 ? Math.max(1000, max * 0.75) : 2000;
}

/**
 * Параллельная линия: в файле нет ни длины, ни направления кроме quat.
 * Ось линии — локальная Z (проверено по quat в Test.b3d: Y90 даёт
 * горизонталь в плоскости XY, X-90 — вертикаль; ось X дала бы вынос из
 * плоскости). Центр — в pos, длина — auxSpan, чтобы линия перекрывала модель.
 */
function auxLineGeometry() {
  const L = auxSpan / 2;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -L, 0, 0, L], 3));
  return geo;
}

/** Геометрия чертёжного узла (по node.body); null — рисовать нечего. */
function draftGeometry(n) {
  // у параллельной линии геометрии в файле нет — строим её из pos+quat
  if (n.type === 'auxline') return auxLineGeometry();
  const b = n.body;
  if (!b) return null;
  if (n.type === 'limits') return boxEdgesGeometry(b.w || 0, b.h || 0, b.d || 0);
  if (n.type === 'size3d') return sizeLineGeometry(b.size, b.len);
  if (n.type === 'line3d') {
    if (!b.line) return null;
    const p = b.line.p1, q = b.line.p2;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([p.x, p.y, p.z, q.x, q.y, q.z], 3));
    return geo;
  }
  if (n.type === 'contour3d') return contourLinesGeometry(b.contour);
  if (n.type === 'hole') {
    // тело-отверстие (3000): два круга по оси — вход (z=0) и дно (z=depth);
    // ось отверстия — локальная Z записи (Dir учтён позой Trans в reader'е… в
    // файлах корпусе Dir совпадает с локальной Z; круги рисуем вдоль Z)
    const r = b.r || 0;
    if (r <= 0) return null;
    const d = b.depth || 0;
    const circle = (z) => {
      const n = 32, pos = [];
      for (let i = 0; i < n; i++) {
        const t1 = (i / n) * Math.PI * 2, t2 = ((i + 1) / n) * Math.PI * 2;
        pos.push(r * Math.cos(t1), r * Math.sin(t1), z, r * Math.cos(t2), r * Math.sin(t2), z);
      }
      return pos;
    };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([...circle(0), ...(d ? circle(d) : [])], 3));
    return geo;
  }
  if (n.type === 'holedes') {
    // обозначение отверстия (8002): окружность радиуса b.r в локальной XY
    if (!b.r || b.r <= 0) return null;
    return contourLinesGeometry({ elems: [{ t: 'circle', c: { x: 0, y: 0 }, r: b.r }] });
  }
  return null;
}

const DRAFT_TYPES = new Set(['limits', 'size3d', 'line3d', 'contour3d', 'auxline', 'hole', 'holedes']);


export function buildScene(model, scene) {
  auxSpan = auxSpanOf(model && model.root);
  const group = new THREE.Group();
  group.name = 'bazis-model';
  if (model.root) buildNode(model.root, group);
  scene.add(group);
  return group;
}

/**
 * Текстуры материалов: подменить заливку панелей на текстуру из БД материалов.
 *
 * Карта — public/materials-tex.json (инструмент tools/mat-tex.mjs): имя
 * материала → {tex, color}. Файлы текстур лежат на диске Базиса и раздаются
 * dev-сервером по /tex/<путь> (vite.config.js → texServer).
 * Если текстуры нет — остаётся цвет материала (фолбэк).
 *
 * @returns число панелей, которым назначена текстура
 */
export async function applyMaterialTextures(group, onLoad) {
  if (!group) return 0;
  let map = null;
  try { map = await loadMaterialMap(); } catch { return 0; }
  if (!map || !map.byName || !map.byName.size) return 0;
  const loader = new THREE.TextureLoader();
  // Сборка уникальных URL: один blob: URL на текстуру, материалы — после
  // загрузки байтов из локального кэша (src/store/tex-cache.js).
  const urls = new Map(); // url → gsize примера (для repeat)
  group.traverse((o) => {
    const node = o.userData && o.userData.node;
    // полосы кромок — свой слой со своим материалом, текстуру панели не носят
    if (!node || !node.panel || !node.panel.mat || !o.isMesh || o.userData.edge) return;
    const r = resolveMaterial(map, node.panel.mat);
    if (!r.url) return;
    if (!urls.has(r.url)) urls.set(r.url, node.gsize || { x: 1000, y: 1000 });
  });
  // miss → fetch → store; сети при повторе нет
  const blobUrl = new Map(); // url → blob: URL (фолбэк — сам url)
  await Promise.all([...urls.keys()].map(async (u) => blobUrl.set(u, await textureUrlSoft(u))));
  let n = 0;
  group.traverse((o) => {
    const node = o.userData && o.userData.node;
    if (!node || !node.panel || !node.panel.mat || !o.isMesh || o.userData.edge) return;
    const r = resolveMaterial(map, node.panel.mat);
    if (!r.url) return;
    let tex = texCache.get(r.url);
    if (tex && tex.userData && tex.userData.failed) return;   // файл текстуры недоступен — панель остаётся в базовом материале
    if (!tex) {
      tex = loader.load(blobUrl.get(r.url) || r.url, () => {
        // картинка пришла — только теперь вешаем текстуру на материалы
        for (const u of texWaiters.get(tex) || []) {
          if (u.material.map) u.material.map.needsUpdate = true;
          else { u.material.map = u.tex; u.material.needsUpdate = true; }
        }
        texWaiters.set(tex, []);
        if (onLoad) onLoad();
      }, undefined, () => {
        // Текстура не загрузилась: без карты панель чернела (белый color ×
        // пустая текстура). Возвращаем базовый материал.
        tex.userData.failed = true;
        for (const u of texWaiters.get(tex) || []) {
          if (u.mesh.userData.baseMat) {
            if (Array.isArray(u.mesh.material)) u.mesh.material[0] = u.mesh.userData.baseMat;
            else u.mesh.material = u.mesh.userData.baseMat;
          }
          u.mesh.userData.texMat = false;
          u.material.dispose();
        }
        texWaiters.set(tex, []);
      });
      texWaiters.set(tex, []);   // [{mesh, material, tex}] — ждут картинку
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      texCache.set(r.url, tex);
    }
    // М3: масштаб полотна — из БД (PARAM_12/13, умолчание 1000 мм).
    // UV геометрии панели — в МИЛЛИМЕТРАХ (ExtrudeGeometry и BREP-развёртка),
    // поэтому одно полотно на tileW×tileH мм: repeat = 1/tile. Раньше стояло
    // gs/tile (как для UV 0..1) — на панели 600 мм выходило 360 повторов.
    const tileW = r.texW || 1000, tileH = r.texH || 1000;
    // Ориентация (§front-tex): в Базисе вертикальная текстура = 2,
    // горизонтальная = 1; u текстуры идёт вдоль X панели ⇒ вертикальную
    // разворачиваем на 90° (в мм-UV масштаб от поворота не зависит).
    const rot = Number(node.panel.tex) === 2 ? Math.PI / 2 : 0;
    const cloneKey = r.url + '|' + tileW + '|' + tileH + '|' + rot;
    let tex2 = texCloneCache.get(cloneKey);
    if (!tex2) {
      tex2 = tex.clone();
      tex2.userData.shared = true;
      tex2.repeat.set(1 / tileW, 1 / tileH);
      if (rot) tex2.rotation = rot;
      tex2.needsUpdate = true;
      texCloneCache.set(cloneKey, tex2);
    }
    // Текстуру вешаем ТОЛЬКО когда картинка уже загружена: у TextureLoader
    // texture.image === null до события load, а WebGPU-рендер на таком image
    // падает (image.complete у null) — и падение внутри _renderScene оставляет
    // renderer._renderTarget на внутреннем framebuffer-таргете: канвас замирает
    // навсегда (куб видов при этом крутится). Клон делим источником с оригиналом,
    // поэтому image приходит и к нему.
    const matKey = cloneKey + '|' + String(node.panel.mat || '');
    let material = !node.edgeColor ? texMatCache.get(matKey) : null;
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color: 0xffffff });
      applyPreset(material, node.panel.mat);   // M4: стекло/зеркало/металл/дерево
      if (!node.edgeColor) {
        material.userData.shared = true;
        texMatCache.set(matKey, material);
      }
    }
    const curFace = Array.isArray(o.material) ? o.material[0] : o.material;
    if (!o.userData.texMat) o.userData.baseMat = curFace;   // базовый материал — для отката
    if (Array.isArray(o.material)) {
      const arr = o.material.slice();
      arr[0] = material;
      o.material = arr;
    } else {
      o.material = material;
    }
    o.userData.texMat = true;
    if (tex.image) {
      if (material.map !== tex2) { material.map = tex2; material.needsUpdate = true; }
    } else {
      let ws = texWaiters.get(tex);
      if (!ws) { ws = []; texWaiters.set(tex, ws); }
      ws.push({ mesh: o, material, tex: tex2 });
    }
    n++;
  });
  return n;
}

/**
 * Показать/скрыть чертёжные элементы.
 *
 * БАЗОВЫЙ слой (габаритные рамки `limits`, отрезки `line3d`) виден ВСЕГДА —
 * иначе импортированные «габаритная рамка» и «параллельная линия» не
 * отображаются (жалоба пользователя). Переключатель «Чертёж» управляет
 * ДОПОЛНИТЕЛЬНЫМ слоем (размеры, контуры-тексты, вспомогательные линии).
 *
 * Базовый слой можно скрыть отдельно — `setDraftBaseVisible`.
 *
 * @returns {number} число видимых чертёжных объектов
 */
export function setDraftVisible(group, on) {
  if (!group) return 0;
  let n = 0;
  group.traverse((o) => {
    if (!o.userData || !o.userData.draft) return;
    const base = o.userData.draftBase === true;
    o.visible = base ? (o.userData.draftBaseOn !== false) : !!on;
    if (o.visible) n++;
  });
  markDraftLinesStateDirty();
  return n;
}

/**
 * Показать/скрыть БАЗОВЫЙ слой чертёжных элементов (габаритные рамки,
 * параллельные линии). Возвращает число видимых объектов базового слоя.
 */
export function setDraftBaseVisible(group, on) {
  if (!group) return 0;
  let n = 0;
  group.traverse((o) => {
    if (!o.userData || !o.userData.draft || o.userData.draftBase !== true) return;
    o.userData.draftBaseOn = !!on;
    o.visible = !!on;
    if (o.visible) n++;
  });
  markDraftLinesStateDirty();
  return n;
}

/**
 * Объект узла в сцене (группа с мешами узла). Экспортируется, чтобы точечно
 * пересобрать один узел после правки (например, замена крепежа) — без
 * пересборки всей сцены.
 */
/**
 * Каркас фурнитуры — компактная сцена БЕЗ слияния геометрии объектов выбора.
 *
 * buildFastenerFrame (src/furn/view.js) вешает на КАЖДОЕ сверление группу-part
 * { невидимый меш тела (зона выбора) + LineSegments рёбер }; у крепежа без
 * сверлений — part { невидимая зона выбора + крестик-маркер }. На боевой модели
 * (MEBCOM1169: 2048 крепежей, 3450 сверлений) это ~5,5 тыс. лишних групп и
 * 7,1 тыс. мешей тел сверлений, которые НИЧЕГО не рисуют (holeBodyMaterial:
 * colorWrite:false, depthWrite:false, opacity:0), но каждый даёт draw call.
 *
 * Что делает здесь (геометрия объектов выбора НЕ трогается):
 *   • part-группы снимаются — их дети пере-вешаются прямо в каркас (трансформ
 *     part identity, локальные трансформы детей не меняются);
 *   • материалу тел сверлений ставится visible=false: в основном проходе меши
 *     вообще не попадают в список отрисовки (draw call исчезает — они и так
 *     не писали ни цвет, ни глубину), а в GPU-id проходе материал подменяется
 *     на id-материал узла, и тела по-прежнему пикятся (Raycaster не проверяет
 *     material.visible, isShown смотрит только visible самого объекта);
 *   • видимость part (fast.showHoles) переносится на сам меш/рёбра.
 *
 * Рёбра каркаса (LineSegments с userData.furnitureEdge) НЕ имеют userData.node:
 * они не выбираются, не подсвечиваются, не попадают в снапы и в ghost. У всех
 * рёбер ОДНОГО крепежа общий материал (edgeMat/issueEdgeMaterial вычисляется
 * один на каркас), поэтому они сливаются в ОДИН LineSegments — это не может
 * изменить выбор по объекту, зато минус ~(число сверлений − 1) линий и draw
 * call на каждый крепёж.
 */
// Прокси слияния тел/рёбер сверлений одинаковой конфигурации: ключ —
// геометрия+локальная матрица каждого drill (одинаковые сверления у разных
// крепежей дают один общий BufferGeometry вместо копии на крепёж).
const drillProxyCache = new Map();
const DRILL_PROXY_MAX = 512;
function drillObjKey(o) {
  o.updateMatrix();
  const e = o.matrix.elements;
  let s = o.geometry.uuid;
  for (let i = 0; i < 16; i++) s += ',' + Math.round(e[i] * 1000);
  return s;
}
function mergedPositionGeometry(objs) {
  const chunks = [];
  let total = 0;
  const v = new THREE.Vector3();
  for (const o of objs) {
    o.updateMatrix();
    const geo = o.geometry;
    const pos = geo.attributes.position;
    const idx = geo.index;
    const count = idx ? idx.count : pos.count;
    const out = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const vi = idx ? idx.getX(i) : i;
      v.fromBufferAttribute(pos, vi).applyMatrix4(o.matrix);
      out[i * 3] = v.x; out[i * 3 + 1] = v.y; out[i * 3 + 2] = v.z;
    }
    chunks.push(out);
    total += out.length;
  }
  const arr = new Float32Array(total);
  let off = 0;
  for (const c of chunks) { arr.set(c, off); off += c.length; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  return g;
}
function drillProxyPair(holeMeshes, edgeObjs) {
  const key = holeMeshes.map(drillObjKey).sort().join('|') + '#' + edgeObjs.map(drillObjKey).sort().join('|');
  let rec = drillProxyCache.get(key);
  if (rec) return rec;
  rec = {
    hitGeo: holeMeshes.length ? mergedPositionGeometry(holeMeshes) : null,
    edgeGeo: edgeObjs.length ? mergedPositionGeometry(edgeObjs) : null,
  };
  if (drillProxyCache.size >= DRILL_PROXY_MAX) drillProxyCache.delete(drillProxyCache.keys().next().value);
  drillProxyCache.set(key, rec);
  return rec;
}

function compactFastenerFrame(frame) {
  if (!frame) return frame;
  const edgeObjs = [];
  const holeMeshes = [];
  const passthrough = [];
  for (const part of [...frame.children]) {
    const isPart = part.isGroup && !part.isMesh && !part.isLine && !part.isSprite && !part.isPoints;
    const kids = isPart ? [...part.children] : [part];
    const partVisible = part.visible !== false;
    for (const c of kids) {
      const ud = c.userData || {};
      if (c.isMesh && ud.holeBody) {
        // Тело сверления/зона выбора: материал общий (holeBodyMaterial) —
        // visible=false idempotentен и снимает draw call во всём кадре.
        if (c.material && !Array.isArray(c.material)) c.material.visible = false;
        c.visible = partVisible && c.visible !== false;
        holeMeshes.push(c);
      } else if (c.isLine && ud.furnitureEdge) {
        c.visible = partVisible && c.visible !== false;
        edgeObjs.push(c);
      } else {
        passthrough.push(c);
      }
    }
    if (isPart) frame.remove(part);
  }
  for (const c of passthrough) frame.add(c);
  if (holeMeshes.length <= 1 && edgeObjs.length <= 1) {
    for (const c of holeMeshes) frame.add(c);
    for (const c of edgeObjs) frame.add(c);
    return frame;
  }
  // Несколько сверлений: один proxy-меш (выбор/raycast) + одни слитые рёбра
  // на крепёж; геометрии кэшируются по конфигурации сверлений.
  const rec = drillProxyPair(holeMeshes, edgeObjs);
  if (holeMeshes.length) {
    const proxy = new THREE.Mesh(rec.hitGeo, holeMeshes[0].material);
    proxy.userData.furnitureFrame = true;
    proxy.userData.holeBody = true;
    proxy.userData.node = frame.userData.node || holeMeshes[0].userData.node;
    proxy.visible = holeMeshes.every(o => o.visible !== false);
    proxy.matrixAutoUpdate = false;
    frame.add(proxy);
  }
  if (edgeObjs.length) {
    const lines = new THREE.LineSegments(rec.edgeGeo, edgeObjs[0].material);
    lines.userData.furnitureEdge = true;
    lines.visible = edgeObjs.every(o => o.visible);
    lines.matrixAutoUpdate = false;
    frame.add(lines);
  }
  return frame;
}

function markDepthMeshes(obj, node) {
  for (const c of obj.children || []) {
    const cn = c.userData && c.userData.node;
    if (cn && cn !== node) continue; // дочерний узел модели пометит свой buildNode
    const ud = c.userData || {};
    if (c.isMesh && !ud.holeBody && !ud.fastenerAnchor && !ud.op && !ud.issue) markPrepassMesh(c);
    if (c.children && c.children.length) markDepthMeshes(c, node);
  }
}

export function buildNode(n, parent) {
  // ВИДИМОСТЬ: скрытый элемент не строим. Значение может быть числом 0 (дерево
  // пишет n.visible = 0), строкой '0' (model.xml) или false — все три случаи
  // означают «скрыт». Раньше число 0 не ловилось ⇒ после пересборки сцены
  // скрытые элементы возвращались (жалоба пользователя).
  if (SKIP.has(n.type)) return;
  if (n.visible === '0' || n.visible === 0 || n.visible === false) {
    // ИСКЛЮЧЕНИЕ — чертёжные узлы БАЗОВОГО слоя (габаритная рамка, отрезок,
    // параллельная линия): строятся ВСЕГДА. Флаг visible='0' в файле для них
    // означает «не показывать сейчас», а базовый слой мы показываем по
    // умолчанию — иначе «габаритная рамка» из импорта не видна вообще (жалоба
    // пользователя). Флаг приводим к 1, чтобы дерево и сцена говорили одно и то же.
    if (!DRAFT_BASE_TYPES.has(n.type)) return;
    n.visible = 1;
  }
  const o = new THREE.Group();
  o.name = (n.artPos || '') + ' ' + (n.name || '');
  o.userData.node = n;
  if (n.pos) o.position.set(n.pos.x, n.pos.y, n.pos.z);
  if (n.quat) o.quaternion.set(n.quat.x, n.quat.y, n.quat.z, n.quat.w);
  parent.add(o);

  // чертёжный объект: рисуем ЛИНИЯМИ (габаритная рамка, размер, отрезок…)
  if (DRAFT_TYPES.has(n.type)) {
    const geo = draftGeometry(n);
    const isBase = DRAFT_BASE_TYPES.has(n.type);
    if (geo) {
      // СВОЙ материал на узел (не общий на тип): иначе стиль/подсветка одного
      // узла «протекает» на все узлы того же типа. Батч чертёжных линий
      // группирует клоны по draftBatchKey (см. src/draft-batch.js).
      const mat = draftMat(n.type).clone();
      mat.userData = { draftBatchKey: n.type };
      const line = new THREE.LineSegments(geo, mat);
      line.userData.node = n;
      line.userData.draft = true;
      line.userData.draftBase = isBase;
      line.userData.draftMat = mat;
      // БАЗОВЫЙ слой (габаритная рамка, параллельная линия) — виден сразу;
      // дополнительный (размеры, контуры) — по переключателю «Чертёж».
      line.visible = isBase;
      o.add(line);
      markDraftLinesChanged();
    }
    // 3D-размер: подпись значением расстояния (в .b3d текста нет — рисуем сами,
    // docs/agents/drawing-entities.md: текст = val = size)
    if (n.type === 'size3d' && n.body) {
      const b = n.body;
      const th = dimTextHeight(b.size);
      const sp = sizeTextSprite(fmtDimValue(b.val), th, '#3aa0ff');
      if (sp) {
        sp.userData.node = n;
        sp.userData.draft = true;
        sp.userData.draftBase = false;
        sp.userData.draftMat = sp.material;
        sp.visible = false;
        sp.position.set((b.size || 0) / 2, (b.len || 0) + th * 0.75, 0);
        o.add(sp);
      }
    }
  }

  if (n.type === 'panel' && n.panel) {
    const mesh = extrudeMesh(n.panel.contour, n.panel.thickness, nodeMat(n, n.panel.matColor, 0xb8a89a));
    if (mesh) {
      mesh.userData.node = n;
      o.add(mesh);
      // кромки — покрытие торцов самой геометрии панели (без отдельных мешей)
      try { preparePanelEdges(mesh, n); } catch (e) { /* кромки не должны ронять сборку */ }
    }
    // проблемные отверстия (валидация фурнитуры) — красный/янтарный контур
    for (const h of (n.panel.holes || [])) {
      const issue = buildHoleIssueOverlay(h, n.panel.thickness);
      if (issue) o.add(issue);
    }
  } else if (n.type === 'extrusion' && n.body) {
    const mesh = extrudeMesh(n.body.contour, n.body.thick, nodeMat(n, n.body.matColor, 0xb8a89a));
    if (mesh) { mesh.userData.node = n; o.add(mesh); }
  } else if (n.type === 'rotbody' || n.type === 'trajbody' || n.type === 'groove') {
    // честный черновик по профилю/пути (не прозрачный бокс); BREP для тел — следующим этапом
    const mesh = bodyMesh(n.body, n.type, nodeMat(n, n.body && n.body.matColor, 0xb8a89a));
    if (mesh) { mesh.userData.node = n; o.add(mesh); }
    else {
      const b = boxFromG(n, n.edgeColor ? fallbackBodyMat.clone() : fallbackBodyMat);
      if (b) { b.userData.node = n; o.add(b); }
    }
  } else if (n.type === 'fastener') {
    // F6: объёмный меш фурнитуры (если .f3d/.fr3d опубликован). Сверление
    // остаётся данными — дублирующих цилиндров здесь нет.
    const entry = furnitureMeshForName(n.name || (n.fast && n.fast.mat) || '');
    const fm = entry ? buildFurnitureMesh(entry, n) : null;
    if (fm) o.add(fm);
    else {
      // Меша нет (большинство позиций .b3d) — но фурнитура должна быть видна,
      // выделяема и двигаема: проволочный каркас по записям fast.drill.
      const frame = buildFastenerFrame(n);
      if (frame) { o.add(compactFastenerFrame(frame)); markFurnitureLinesChanged(); }
    }
  } else if (n.type === 'importmesh') {
    // importmesh нативного .b3d (класс 10000): настоящий треугольный меш
    // фурнитуры из TriData (§b3d/tridata.js). Без tris — бокс по габариту.
    const tris = n.body && n.body.tris;
    if (tris && tris.length >= 9) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(tris, 3));
      if (n.body.norms && n.body.norms.length === tris.length) {
        geo.setAttribute('normal', new THREE.BufferAttribute(n.body.norms, 3));
      } else geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, n.edgeColor ? importMeshMat.clone() : importMeshMat);
      mesh.userData.node = n;
      o.add(mesh);
      // чёткие рёбра из Edges (§b3d/tridata.js parseTriEdges) — поверх тесселляции
      if (n.body.edgesSeg) {
        const eg = new THREE.BufferGeometry();
        eg.setAttribute('position', new THREE.BufferAttribute(n.body.edgesSeg, 3));
        const lines = new THREE.LineSegments(eg, importEdgeMat);
        lines.userData.node = n;
        o.add(lines);
      }
    } else {
      // треугольников нет — аккуратный сплошной габарит вместо прозрачного артефакта
      const b = boxFromG(n, n.edgeColor ? importMeshMat.clone() : importMeshMat);
      if (b) { b.userData.node = n; o.add(b); }
    }
  } else if (n.type === 'pyramid' || n.type === 'sphere') {
    const s = n.gsize || { x: 10, y: 10, z: 10 };
    const g = n.gmin || { x: 0, y: 0, z: 0 };
    const geo = n.type === 'sphere'
      ? new THREE.SphereGeometry(0.5, 24, 16)
      : new THREE.ConeGeometry(0.5, 1, 4);
    geo.scale(s.x || 0.1, s.y || 0.1, s.z || 0.1);
    if (n.type === 'pyramid') geo.rotateY(Math.PI / 4);
    geo.translate(g.x + (s.x || 0) / 2, g.y + (s.y || 0) / 2, g.z + (s.z || 0) / 2);
    const mesh = new THREE.Mesh(geo, nodeMat(n, n.body && n.body.matColor, 0xa0a6b0));
    mesh.userData.node = n;
    o.add(mesh);
  }

  for (const c of n.children || []) buildNode(c, o);
  markDepthMeshes(o, n);
  // Статичные матрицы: не пересчитывать local matrix всех 6000+ объектов
  // на каждом кадре орбиты; syncNodeTransform/rebuild обновляют вручную.
  o.updateMatrix();
  o.matrixAutoUpdate = false;
  for (const ch of o.children) {
    if (!ch.userData || !ch.userData.node || ch.userData.node === n) {
      ch.updateMatrix();
      ch.matrixAutoUpdate = false;
    }
  }
  // CSG-булева операция (1004): дети-экструзии построены по частям (fallback);
  // если операндов ≥2 — реальная булева в BREP-воркере, части скрываются,
  // показывается результат. Сбой — молча остаёмся на частях (§L8 unknown-log).
  if (n.type === 'csg' && n.csgType !== undefined) fireCsgBrep(n, o);
  return o;   // объект узла нужен точечной пересборке (src/scene-sync.js)
}

/** СК CSG: реальные булевы fuse/cut над телами-операндами (1004).
 *  Операнды — дети-экструзии и вложенные CSG-дети (класс 1004 в 1004, §L13):
 *  сбор рекурсивный, вложенная булева — операнд {nested, matrix}.
 *  brep.js импортируется динамически: в node-тестах build.js собирается без
 *  воркера ('?worker' — только vite), булевы там не вызываются. */
function fireCsgBrep(n, o) {
  const ops = collectCsgOps(o, o);
  if (ops.length < 2) return;
  const matColor = (n.children.find(c => c.type === 'extrusion' && c.body) || {}).body?.matColor;
  import('./brep.js').then(({ buildCsgMesh, partGeometry }) => {
    return buildCsgMesh(n.csgType, ops).then(r => {
      if (!r || !r.tris || !r.tris.length || o.parent === null) return;
      // части-операнды больше не нужны — показываем результат булевой
      for (const g of o.children) {
        const c = g.userData.node;
        if (c && (c.type === 'extrusion' || (c.type === 'csg' && c.csgType !== undefined))) g.visible = false;
      }
      const mesh = new THREE.Mesh(partGeometry(r.verts, r.tris, 0.1), nodeMat(n, matColor, 0xb8a89a));
      markPrepassMesh(mesh);
      mesh.userData.node = n;
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      o.add(mesh);
    });
  }).catch(() => { /* fallback: рисуем по частям */ });
}

/** Операнды CSG из сцены: экструзии детей + рекурсивно вложенные CSG (§L13).
 *  matrix — локальная матрица узла в СК корневого CSG (корень = группа o).
 *  Экспортируется для node-тестов сборки операндов по корпусу. */
export function collectCsgOps(o, root) {
  const UNIT = new THREE.Vector3(1, 1, 1);
  const ops = [];
  const localMatrix = (g) => {
    // произведение compose от корня root вниз до g (g в поддереве root)
    const chain = [];
    for (let x = g; x && x !== root; x = x.parent) chain.unshift(x);
    const m = new THREE.Matrix4();
    for (const x of chain) m.multiply(new THREE.Matrix4().compose(x.position, x.quaternion, UNIT));
    return Array.from(m.elements);
  };
  for (const g of o.children) {
    const c = g.userData.node;
    if (!c || !c.body) continue;
    if (c.type === 'extrusion' && c.body.contour && c.body.contour.elems) {
      ops.push({ elems: c.body.contour.elems, thick: c.body.thick, matrix: localMatrix(g) });
    } else if (c.type === 'csg' && c.csgType !== undefined) {
      const nested = collectCsgOps(g, g);
      if (nested.length >= 2) ops.push({ nested: { csgType: c.csgType, ops: nested }, matrix: localMatrix(g) });
    }
  }
  return ops;
}

/**
 * Материалы ВЫДЕЛЕНИЯ — по одному на режим отображения.
 *
 * Раньше выделение было одним общим материалом, который перенастраивался при
 * смене режима, — из-за этого выделение «залипало» в стиле прошлого режима
 * (после рентгена оставалось полупрозрачным). Теперь у каждого режима свой
 * стиль выделения (src/viewmodes.js).
 */
/**
 * Материалы выделения — в src/viewstate.js (единый применятель, §render3d-plan R1);
 * здесь фасады: export ... from './viewstate.js' выше. applyModeProps остаётся
 * локальным — им восстанавливается стиль исходного материала при снятии выделения.
 */
export function applyModeProps(mat, mode, selected) {
  if (!mat) return;
  if (Array.isArray(mat)) {
    for (const m of mat) applyModeProps(m, mode, selected);
    return;
  }
  const st = (MODE_STYLE[mode] || MODE_STYLE.shade);
  const p = selected ? st.sel : st.mesh;
  mat.wireframe = !!p.wireframe;
  mat.transparent = !!p.transparent;
  mat.opacity = p.opacity === undefined ? 1 : p.opacity;
  mat.depthWrite = p.depthWrite === undefined ? true : !!p.depthWrite;
  mat.needsUpdate = true;
}

export function highlight(obj, mode) {
  // принимает меш или массив мешей; снятие — null/[]
  const arr = obj ? (Array.isArray(obj) ? obj : [obj]) : [];
  const modeName = mode || (window.__viewer && window.__viewer.viewMode) || 'shade';
  const sel = _selectionMaterial(modeName);
  // origMat «заморожен» в момент выделения — при снятии синхронизируем с
  // текущим режимом, иначе объект остаётся в старом режиме (рентген/каркас)
  if (window.__picked && window.__picked.length) {
    for (const p of window.__picked) {
      if (p.userData.op || p.userData.issue) continue; // overlay/ошибки не участвуют в подсветке
      if (p.userData.draft) {
        // ЧЕРТЁЖНЫЙ узел: возвращаем ЕГО собственный материал (у каждого узла
        // он свой) — общий материал на тип красил бы все узлы сразу.
        if (p.userData.draftMat) p.material = p.userData.draftMat;
        delete p.userData.origMat;
        continue;
      }
      const orig = p.userData.origMat;
      // Проверка — по ОБЪЕКТУ p, а не по материалу orig: у Material свой
      // userData={}, условие по нему всегда истинно, и applyModeProps
      // перекрашивал общий материал тел сверления в непрозрачный белый.
      if (orig) { p.material = orig; if (!p.userData.furnitureFrame) applyModeProps(orig, modeName, false); }
      // клон покрытия рентгена больше не нужен — освобождаем
      _disposeSelCover(p);
      delete p.userData.origMat;
    }
  }
  window.__picked = arr;
  markFurnitureLinesStateDirty();
  markDraftLinesStateDirty();
  for (const o of arr) {
    if (o.userData.op || o.userData.issue) continue; // оверлей операции/ошибки не подсвечиваем
    // Тело сверления (fast.drill) — только рёбра: меш остаётся прозрачным и в
    // выделении, иначе клик по крепежу превращал его в сплошные белые цилиндры.
    if (o.userData.holeBody) continue;
    if (o.userData.draft) {
      // свой материал выделения на каждый чертёжный узел
      if (!o.userData.origMat) o.userData.origMat = o.material;
      o.material = _draftSelMaterial(o);
      continue;
    }
    if (Array.isArray(o.material)) {
      // панель с кромками: материал — массив [лицо, ...грани кромок];
      // выделение меняет только лицо, кромки остаются видны
      if (o.material[0] !== sel) {
        if (!o.userData.origMat) o.userData.origMat = o.material;
        o.material = [sel, ...o.material.slice(1)];
      }
    } else if (o.material !== sel) {
      o.userData.origMat = o.material;
      // Каркас фурнитуры остаётся каркасом и в выделении (иначе клик по
      // проволочной фурнитуре превращал её в сплошной цилиндр поверх панели).
      o.material = o.userData.furnitureFrame ? frameSelectionMaterial() : sel;
    }
  }
}
