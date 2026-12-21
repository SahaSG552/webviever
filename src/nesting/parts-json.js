// parts-json.js — детали collectDrawing -> JSON входа раскроя/CAM (фаза N0 плана
// docs/agents/nesting-cam-plan.md). Без UI и без солвера: только контракт.
//
// Геометрия отдаётся ДВУМЯ представлениями над одним контуром панели:
//   contour.elems — примитивы как в модели (line/arc/circle), сдвинуты к (0,0);
//   contours[0].outer/holes — те же примитивы, расплющенные в полилинии
//   [[x,y],...] — форма Part у солверов wm-nesting и wm-cam
//   (POST /api/nesting/solve в wm-cam принимает ровно её).
// Дуги здесь не теряются: elems дают CAM-стороне восстановить G2/G3; плоский
// outer нужен только коллизии солверов (sparrow дырки всё равно игнорирует).
//
// Kerf геометрию НЕ раздувает: компенсация пропила (outer +kerf/2) — дело
// солвера (geometry.apply_kerf в wm-nesting); здесь kerf едет параметром.

import { panelSize } from '../draw/collect.js';
import { blankDims } from '../draw/spec.js';
import { holeSide } from '../ops/side.js';

const r3 = (v) => Math.round((Number(v) || 0) * 1000) / 1000;
const pt = (p, dx, dy) => ({ x: r3(p.x - dx), y: r3(p.y - dy) });

// Домен Базиса: tex 0 — по умолчанию, 1 — горизонтально, 2 — вертикально,
// 3 — произвольное (AGENTS.md §«Ориентация текстуры», spec.js TEX_LABEL).
export const GRAIN_OF_TEX = { 0: 'default', 1: 'horizontal', 2: 'vertical', 3: 'arbitrary' };

// Зерно разрешает только повороты 0/180: поворот на 90° разворачивает
// текстуру поперёк листа. Произвольное направление = свободный поворот (-1,
// непрерывный у sparrow, сетка 15° у остальных); без зерна — шаг 90°.
export function rotationAllowOfTex(tex) {
  const t = Number(tex) || 0;
  if (t === 1 || t === 2) return 180;
  if (t === 3) return -1;
  return 90;
}

// Дуга -> точки от p1 до p2 включительно. dir!==false — против часовой.
function arcPoints(c, p1, p2, rIn, dir) {
  const r = Number(rIn) > 0 ? Number(rIn) : Math.hypot(p1.x - c.x, p1.y - c.y);
  if (!(r > 0)) return [[p1.x, p1.y], [p2.x, p2.y]];
  const a1 = Math.atan2(p1.y - c.y, p1.x - c.x);
  const a2 = Math.atan2(p2.y - c.y, p2.x - c.x);
  let sweep = dir === false ? a1 - a2 : a2 - a1;
  while (sweep <= 0) sweep += Math.PI * 2;
  if (dir === false) sweep = -sweep;
  // хордовый допуск 0.1 мм (как flatten в wm-nesting, distance=0.1)
  const step = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - 0.1 / r)));
  const n = Math.max(2, Math.ceil(Math.abs(sweep) / (step || Math.PI / 8)));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = a1 + sweep * (i / n);
    out.push([r3(c.x + r * Math.cos(a)), r3(c.y + r * Math.sin(a))]);
  }
  return out;
}

// Контур -> плоская полилиния outer без замыкающей дублирующей точки.
// 'list' (вложенные контуры 2D-редактора) пропускаем — как dxf.js.
export function flattenElems(elems) {
  const pts = [];
  const push = (p) => {
    const last = pts[pts.length - 1];
    if (!last || Math.abs(last[0] - p[0]) > 1e-9 || Math.abs(last[1] - p[1]) > 1e-9) pts.push(p);
  };
  for (const e of elems || []) {
    if (!e) continue;
    if (e.t === 'line' && e.p1 && e.p2) { push([e.p1.x, e.p1.y]); push([e.p2.x, e.p2.y]); }
    else if (e.t === 'arc' && e.c && e.p1 && e.p2) for (const p of arcPoints(e.c, e.p1, e.p2, e.r, e.dir)) push(p);
    else if (e.t === 'circle' && e.c) {
      const r = Number(e.r) || 0;
      const n = Math.max(8, Math.ceil((2 * Math.PI * r) / 10));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        push([e.c.x + r * Math.cos(a), e.c.y + r * Math.sin(a)]);
      }
    }
  }
  if (pts.length > 1) {
    const f = pts[0], l = pts[pts.length - 1];
    if (Math.abs(f[0] - l[0]) < 1e-9 && Math.abs(f[1] - l[1]) < 1e-9) pts.pop();
  }
  return pts.map(([x, y]) => [r3(x), r3(y)]);
}

function polygonArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

function holeToJson(h, thk, dx, dy) {
  const len = Math.hypot(h.dx || 0, h.dy || 0, h.dz || 0);
  const r = Number(h.r) > 0 ? Number(h.r) : (Number(h.d) > 0 ? Number(h.d) / 2 : 0);
  const depth = Math.abs(Number(h.depth) || 0);
  const t = Math.abs(Number(thk) || 0);
  return {
    x: r3((Number(h.x) || 0) - dx),
    y: r3((Number(h.y) || 0) - dy),
    r: r3(r),
    d: r3(r * 2),
    depth: r3(depth),
    axis: len > 0 && Math.abs(h.dz || 0) / len > 0.9 ? 'face' : 'end',
    side: holeSide(h, t),
    through: String(h.mode) === '1' || (t > 0 && depth >= t - 0.5),
    fast: h.fast ?? null,
  };
}

/**
 * Одна позиция collectDrawing -> деталь входа раскроя.
 * @param {object} part позиция из collectDrawing ({panel, size, qty, ...})
 * @param {object} [opts] {kerf} — ширина пропила, мм (параметр, не геометрия)
 */
export function nestingPart(part, opts = {}) {
  const panel = part.panel || {};
  const size = part.size && part.size.w > 0 ? part.size : panelSize(panel);
  const box = size.box || null;
  // Выходной size/blank — ГЕОМЕТРИЧЕСКИЕ (w = X контура): part.size из
  // collectDrawing показной (tex=2: w вдоль Y), геометрию восстанавливаем из box.
  const geo = box
    ? { w: Math.round((box.x1 - box.x0) * 10) / 10, h: Math.round((box.y1 - box.y0) * 10) / 10 }
    : size;
  // Нормализация солверов: bbox min в (0,0) (normalize_part в wm-nesting).
  const dx = box ? box.x0 : 0;
  const dy = box ? box.y0 : 0;
  const thk = Math.abs(Number(part.thickness ?? panel.thickness) || 16);
  const outerRaw = flattenElems(panel.contour && panel.contour.elems);
  const outer = outerRaw.map(([x, y]) => [r3(x - dx), r3(y - dy)]);
  const elems = ((panel.contour && panel.contour.elems) || []).filter(Boolean).map((e) => {
    if (e.t === 'arc') return { t: 'arc', c: pt(e.c, dx, dy), p1: pt(e.p1, dx, dy), p2: pt(e.p2, dx, dy), r: r3(e.r), dir: e.dir !== false };
    if (e.t === 'circle') return { t: 'circle', c: pt(e.c, dx, dy), r: r3(e.r) };
    if (e.t === 'line') return { t: 'line', p1: pt(e.p1, dx, dy), p2: pt(e.p2, dx, dy) };
    return { t: e.t };
  });
  const tex = Number(panel.tex) || 0;
  return {
    part_id: String(part.pos ?? part.desig ?? part.name ?? ''),
    pos: part.pos ?? null,
    desig: part.desig || part.artPos || '',
    name: part.name || '',
    uids: (part.uids || []).map(String),
    qty: Math.max(1, Number(part.qty) || 1),
    thickness: thk,
    material: part.material || panel.mat || '',
    matArt: part.matArt || panel.matArt || '',
    tex,
    grain: GRAIN_OF_TEX[tex] || 'default',
    rotation_allow: rotationAllowOfTex(tex),
    size: { w: geo.w, h: geo.h },
    blank: blankDims(panel, geo),
    origin: { x: r3(dx), y: r3(dy) },
    contours: [{ outer, holes: [] }],
    contour: { ccw: panel.contour?.ccw ?? null, elems },
    area: Math.round(polygonArea(outer) * 100) / 100,
    holes: (panel.holes || []).filter(Boolean).map((h) => holeToJson(h, thk, dx, dy)),
    edges: (panel.butts || []).filter(Boolean).map((b) => ({
      elem: b.elem, cutIndex: b.cutIndex ?? -1, mat: b.mat || '',
      thick: Math.abs(Number(b.thick) || 0), width: b.width ?? null,
      clip: b.clip === true || b.clip === 1 || b.clip === '1' || b.clip === 'true',
      allow: b.allow ?? null,
    })),
  };
}

// Узел исключён из РАСКРОЯ (cutting=0 в эталоне Базиса): флаг независим от
// visible (limits с visible=0 имеют cutting=1 — видимость ≠ производство).
// Носители: бит 2 (значение 4) маски BazisFlags нативной записи Obj
// (src/b3d/native-doc.js → node.bazisFlags; замер корпуса — cutting=0 ⇔ бит),
// поле useInCutting (script API UseInCutting, src/scripts/api/model.js),
// атрибут cutting у узлов model.xml.
function cuttingExcludedNode(n) {
  if (!n) return false;
  if (n.useInCutting === false) return true;
  if (typeof n.bazisFlags === 'number' && (n.bazisFlags & 4)) return true;
  const c = n.cutting;
  return c === 0 || c === '0' || c === false;
}

/**
 * Документ collectDrawing -> JSON входа раскроя (форма wm-cam /api/nesting/solve
 * плюс поля WV). Профили и фурнитура в раскрой листа не идут — только счётчик.
 * Панели с cutting=0 (BazisFlags бит 2 / useInCutting=false) в раскрой НЕ идут:
 * они исключены из резки в самом Базисе; попавшие в группу собираемой позиции
 * instances снимаются с qty. Счётчик excluded — в skipped.cutting (только при
 * ненулевом, чтобы форма skipped оставалась {profiles, hardware} при отсутствии
 * исключений).
 * @param {object} doc результат collectDrawing
 * @param {object} [opts] {kerf, spacing, sheet_margin, materials}
 *   materials — готовые параметры групп материала (server.js materialsFromGroups);
 *   переданы массивом -> поле `materials` в документе (серверный контурный
 *   солвер группирует по ним), не переданы -> поля нет (обратная совместимость).
 */
export function nestingDocument(doc, opts = {}) {
  const parts = [];
  let cutting = 0;
  for (const p of doc?.parts || []) {
    const nodes = p && Array.isArray(p.nodes) && p.nodes.length
      ? p.nodes
      : (p && p.node ? [p.node] : []);
    // Синтетическая позиция без узлов (тесты) — как было, без гейта.
    if (!nodes.length) { parts.push(nestingPart(p, opts)); continue; }
    const usable = nodes.filter((n) => !cuttingExcludedNode(n));
    cutting += nodes.length - usable.length;
    if (!usable.length) continue;                    // вся позиция cutting=0 — в skipped
    if (usable.length !== nodes.length) {            // частично: qty и uids по оставшимся
      const usableUids = new Set(usable.map((n) => n.uid));
      parts.push(nestingPart({
        ...p,
        qty: usable.length,
        nodes: usable,
        node: usable[0],
        uids: (p.uids || []).filter((u) => usableUids.has(u)),
      }, opts));
    } else {
      parts.push(nestingPart(p, opts));
    }
  }
  const out = {
    version: 1,
    units: 'mm',
    article: doc?.article || {},
    params: {
      kerf: Number(opts.kerf) || 0,
      spacing: Number(opts.spacing) || 0,
      sheet_margin: Number(opts.sheet_margin) || 0,
    },
    parts,
    skipped: {
      profiles: (doc?.profiles || []).length,
      hardware: (doc?.hardware || []).length,
      ...(cutting > 0 ? { cutting } : {}),
    },
  };
  if (Array.isArray(opts.materials)) out.materials = opts.materials;
  return out;
}
