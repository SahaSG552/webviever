// src/b3d/native-doc.js — НАТИВНЫЙ документ Базиса (диалект BZ85).
//
// Зачем: прежний путь сохранения (патч payload шаблона) терял в Базисе пазы,
// сверления и габариты фурнитуры. Контракт нативного документа восстановлен по
// дизассемблированному writer.py проекта InsightBazis (их .b3d Базис читает
// без потерь) и ПОДТВЕРЖДЁН живым Базисом 2026.9.11 на diag-native1.b3d:
// панель + кромка + паз Type0 + карман Type2 + присадка с габаритами.
//
// Контейнер: MAGIC b'BZ85\x01\x00\x00\xff\x00', header-поток БЕЗ сжатия,
// BODY_MARKER b'\x01\x00\x00\xff\x01', zlib(document), хвост —
// sha512(всё_до_хвоста ‖ 8dba5708cc5e4dfe). PNG-превью нет — Базис принимает.
//
// Поток: словарь ключей (sorted({'', *keys}), ASCII) + узлы:
//   U32(keyIdx|0xFFFFFFFF) U32(len(children)) u8(tag) body …children
//   tag: 0=группа, 3=u8(bool), 4=u32, 5=f64, 6=u32(code units)+UTF-16LE,
//        7=u32(len)+blob, 8=пустая строка.
//
// Структура документа:
//   Document{VersionMajor=25, VersionMinor=17, Estimate=blob, FurnList=[def…],
//            Model=[limits, *блоки], ModelParams=[Name]}
//   Header{Version=17, Article{Name, ID=0, Params, LDistance*=0, Furniture=0,
//          FileType=1, ExtraInfo, RotationList}}
//   панель Obj/4002: Type, Name, ArtPos, Des, ID, Trans, Params, Mat, Thick,
//                    FrontFace, Contour, Butts, Cuts
//   кромка Butt: Mat, Thick, Width, Elem, Sign, Overhung, Allowance, Clip
//   паз Cut: Name, Sign, Type, Elem=-1, Thickness, Contour, Trajectory,
//            Front (пустой узел, тег 1=front/2=back — как у Базиса),
//            Transform=IDENTITY (нет traj/prof → blob U32(0), как у
//            InsightBazis; нет ОБОИХ — паз не пишется, честный warning)
//   присадка Obj/3001: Name=имя крепежа, ID, FastID, SalonType=0, Trans
//            (СК блока), Params — в Objs блока рядом с панелями
//   def FurnList: group('F{fastid}', Name, FastID, DatumMode=1, ParamOffset=0,
//          MinX..MaxZ (габарит тела — у нас bbox отверстий),
//          Holes, RotHoleIndex=-1, RotEdgeIndex=-1)
//   hole: number X,Y,Z (вход), DirX..DirZ (норм.), Radius, Depth, DrillMode
//         (1 сквозное / 2 глухое). Координаты — в СК datum Присадки, т.е.
//         ЛОКАЛЬНЫЕ относительно её Trans (снято с базисовских файлов:
  //         99,7% holes |xyz|<300; мир отверстия = Trans ⊕ hole).
//
// Читатель (readNativeB3d) возвращает модель вьюера: открытие нативного файла
// во вьювере + сверка round-trip. Модуль чистый ESM: браузер + node-тесты.

import { ByteWriter, deflateSync, sha512, sha512Async, encodeBlob, elemsToPrims } from './writer.js';
import { decodeBlob } from './geom.js';
import { contourCcw } from '../geom/contour.js';
import { inflateSync, adler32 } from './inflate.js';
import { quatMul, quatRot, quatArr } from './xform.js';
import { drillHoles } from './adapter.js';
import { collectViewerMeta, applyMetaEntries } from './viewer-meta.js';
import { parseTriData, parseTriDataTail, triExtent, parseTriEdges, edgeSegments, encodeTriData } from './tridata.js';

export const NATIVE_MAGIC = [0x42, 0x5a, 0x38, 0x35, 0x01, 0x00, 0x00, 0xff, 0x00];
const BODY_MARKER = [0x01, 0x00, 0x00, 0xff, 0x01];
/** Похожи ли байты на нативный BZ85-контейнер (без таблицы полей и PNG).
 *  Префикс общий со старым BZ85 (полей < 256 ⇒ байт 8 = 0x00), поэтому
 *  вызывать только с последующим fallback на старый разбор. */
export function isNativeContainer(bytes) {
  if (!bytes || bytes.length < NATIVE_MAGIC.length) return false;
  for (let ix = 0; ix < NATIVE_MAGIC.length; ix++) {
    if (bytes[ix] !== NATIVE_MAGIC[ix]) return false;
  }
  return true;
}

const SALT85 = [0x8d, 0xba, 0x57, 0x08, 0xcc, 0x5e, 0x4d, 0xfe];

const TAG_GROUP = 0, TAG_BOOL = 3, TAG_INT = 4, TAG_NUM = 5, TAG_STR = 6, TAG_BLOB = 7;
const U32_MAX = 4294967295;
// 16×f64 — единичная матрица (как struct.pack('<16d', …) в эталоне)
const IDENTITY = (() => {
  const b = new Uint8Array(128);
  const dv = new DataView(b.buffer);
  for (let k = 0; k < 16; k++) dv.setFloat64(k * 8, k % 5 === 0 ? 1 : 0, true);
  return b;
})();
const EMPTY_BLOB = new Uint8Array([0, 0, 0, 0]);   // U32(0) — «элементов нет»

function num(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

// ---------------------------------------------------------------- узлы ----

const g = (key, ...kids) => ({ key, tag: TAG_GROUP, v: null, kids });
const s = (key, v) => ({ key, tag: TAG_STR, v: v === undefined || v === null ? '' : String(v), kids: [] });
const i = (key, v) => ({ key, tag: TAG_INT, v: Math.trunc(num(v)) >>> 0, kids: [] });
const n5 = (key, v) => ({ key, tag: TAG_NUM, v: num(v), kids: [] });
const b3 = (key, v) => ({ key, tag: TAG_BOOL, v: v ? 1 : 0, kids: [] });
const b7 = (key, v) => ({ key, tag: TAG_BLOB, v: v || EMPTY_BLOB, kids: [] });
/** Пустой узел, тег которого несёт значение (как Front у Cut в Базисе: 1=front, 2=back). */
const eTag = (key, tag) => ({ key, tag, v: null, kids: [] });

function* walkNode(nd) {
  yield nd;
  for (const c of nd.kids || []) yield* walkNode(c);
}

/** Поток BZ85: словарь + узлы. keys=null → словарь из всех ключей корня. */
export function encodeStream(root, keys = null) {
  if (!keys) {
    const set = new Set(['']);
    for (const nd of walkNode(root)) if (nd.key) set.add(nd.key);
    keys = [...set].sort();
  }
  const idx = new Map(keys.map((k, ix) => [k, ix]));
  const out = new ByteWriter(1024);
  out.u32(keys.length);
  for (const k of keys) {
    const ab = new Uint8Array(k.length);
    for (let ci = 0; ci < k.length; ci++) ab[ci] = k.charCodeAt(ci) & 0x7f;
    out.u32(ab.length).bytes(ab);
  }
  const enc = (nd) => {
    out.u32(nd.key == null ? U32_MAX : idx.get(nd.key));
    out.u32((nd.kids || []).length);
    out.u8(nd.tag);
    if (nd.tag === TAG_BOOL) out.u8(nd.v);
    else if (nd.tag === TAG_INT) out.u32(nd.v);
    else if (nd.tag === TAG_NUM) out.f64(nd.v);
    else if (nd.tag === TAG_STR) {
      const t = String(nd.v);
      out.u32(t.length);
      out._grow(t.length * 2);
      for (let ci = 0; ci < t.length; ci++) {
        const c = t.charCodeAt(ci);
        out.buf[out.len++] = c & 0xff;
        out.buf[out.len++] = (c >>> 8) & 0xff;
      }
    } else if (nd.tag === TAG_BLOB) {
      out.u32(nd.v.length).bytes(nd.v);
    }
    for (const c of nd.kids || []) enc(c);
  };
  enc(root);
  return out.done();
}

// --------------------------------------------------- рамки/мир ----

function q4(quat) { return quatArr(quat || { x: 0, y: 0, z: 0, w: 1 }); }
/** Компонента точки по индексу 0/1/2 (pos бывает и объект {x,y,z}, и массив). */
function P(p, ix) { return Array.isArray(p) ? p[ix] : p[['x', 'y', 'z'][ix]]; }
function invQ(q) { return [-q[0], -q[1], -q[2], q[3]]; }
const IDENTITY_POSE = { pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 } };

/** Точку/вектор из мира в систему узла с мировой рамкой world. */
function worldToLocal(world, px, py, pz, dx, dy, dz) {
  const inv = invQ(q4(world.quat));
  const rel = quatRot(inv, [px - world.pos.x, py - world.pos.y, pz - world.pos.z]);
  const rd = dx === undefined ? null : quatRot(inv, [dx, dy, dz]);
  return { p: rel, d: rd };
}

/** Составная рамка: world ∘ parent⁻¹ — локальная рамка узла относительно parent. */
function poseIn(parentWorld, world) {
  const inv = invQ(q4(parentWorld.quat));
  const p = quatRot(inv, [world.pos.x - parentWorld.pos.x, world.pos.y - parentWorld.pos.y, world.pos.z - parentWorld.pos.z]);
  const q = quatMul(inv, q4(world.quat));
  return { pos: { x: p[0], y: p[1], z: p[2] }, quat: { x: q[0], y: q[1], z: q[2], w: q[3] } };
}

/** Цвет объекта по умолчанию в Базисе (0x1FFFFFFF) — как в выгрузке Базиса. */
const DEFAULT_COLOR = 536870911;

const isBlockType = (t) => t === 'block' || t === 'asm' || t === 'asmkit';

/**
 * Видимость объекта — поле `Vis` записи (в Базисе 1 — виден, 0 — скрыт;
 * у деталей фурнитуры внутри «Присадки» оно 0 ⇒ выгрузка пишет visible=«0»).
 * Поля нет ⇒ видим.
 */
const visOf = (obj) => {
  const v = kidv(obj, 'Vis');
  if (v === undefined) return 1;          // поля нет ⇒ объект виден
  return num(v) ? 1 : 0;                 // поле есть (null/false) ⇒ объект СКРЫТ
};

/** Типы узлов, у которых в Базисе есть «салонный тип» (salonType). */
const SALON_TYPES = new Set(['block', 'asm', 'asmkit', 'fastener']);
const isPanelNode = (n) => n.type === 'panel' && n.panel && n.panel.contour;
const isFastNode = (n) => n.type === 'fastener' || (n.fast && n.fast.drill);

// --------------------------------------------------- сборка документа ----

const MAT_FULL = (m, art) => (art ? `${m}\r${art}` : (m || ''));

function transNode(pose) {
  return g('Trans',
    n5('X', pose.pos.x), n5('Y', pose.pos.y), n5('Z', pose.pos.z),
    n5('Rx', pose.quat.x), n5('Ry', pose.quat.y), n5('Rz', pose.quat.z), n5('Rw', pose.quat.w));
}

function propsNode(props, notes = '') {
  const vars = Object.entries(props || {}).map(([k, v]) => {
    const val = (v && typeof v === 'object') ? JSON.stringify(v) : v;
    return g('Var', s('Name', k), s('Value', val));
  });
  return g('Params', g('User', ...vars), s('ObjectNotes', notes));
}

/** Габарит контура (элементы вьюера) — { x0, y0, x1, y1 } | null. */
export function elemExtent(contour) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, any = false;
  for (const e of (contour && contour.elems) || []) {
    const pts = [];
    if (e.t === 'line') pts.push(e.p1, e.p2);
    else if (e.t === 'arc') pts.push(e.p1, e.p2);
    else if (e.t === 'circle') pts.push({ x: e.c.x - e.r, y: e.c.y - e.r }, { x: e.c.x + e.r, y: e.c.y + e.r });
    else continue;
    for (const p of pts) {
      any = true;
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
    }
  }
  return any ? { x0, y0, x1, y1 } : null;
}

/**
 * Сборка нативного документа из модели вьюера.
 * @returns {{ header: object, document: object, warnings: string[] }}
 */
export function buildNativeDocument(model, opts = {}) {
  const warnings = [];
  const art = model && model.article;
  const artName = typeof art === 'string' ? art : (art && art.name);
  // Наименование изделия: приоритет — параметры модели (article.name);
  // имя файла — фолбэк, но БЕЗ расширения (иначе в наименование попадало
  // «model.b3d», жалоба пользователя).
  const baseName = String(opts.name || '').replace(/\.b3d$/i, '');
  const name = artName || baseName || 'Модель';
  let nextid = 2;                       // ID=1 у габаритной рамки
  const idByNode = new Map();           // node → ID Obj (мета вьюера пишется по НОВЫМ ID: writer перенумеровывает)
  const allocId = (nd) => { const id = nextid++; if (nd) idByNode.set(nd, id); return id; };
  const definitions = [];               // FurnList

  // --- проход 1: мировые рамки и группировка ---
  const worlds = new Map();             // узел → world
  walkWorld(model && model.root, (node, world) => worlds.set(node, world));
  // parent-ссылки (только локально, на копии ссылок — узел не мутируем:
  // parent нужен хост-поиску, храним в отдельной Map)
  const parents = new Map();
  const setP = (node) => { for (const c of node.children || []) { parents.set(c, node); setP(c); } };
  if (model && model.root) setP(model.root);
  const hostBlockOf = (node) => {
    let p = parents.get(node) || null;
    while (p) { if (isBlockType(p.type)) return p; p = parents.get(p) || null; }
    return null;
  };

  const panels = [];
  const fasteners = [];
  const dropped = new Map();            // тип узла → счётчик (не представленные нативом)
  walkWorld(model && model.root, (node, world) => {
    if (isPanelNode(node)) panels.push({ node, world });
    else if (isFastNode(node)) fasteners.push({ node, world });
    else if (node !== (model && model.root) && node.type !== 'block' && node.type !== 'root' && node.type !== 'limits'
      && node.type !== 'asm' && node.type !== 'asmkit'
      && node.type !== 'extrusion' && node.type !== 'trajbody' && node.type !== 'groove' && node.type !== 'importmesh' && node.type !== 'paramasm'
      && node.type !== 'csg' && node.type !== 'layer' && node.type !== 'rotbody'
      && node.type !== 'size3d' && node.type !== 'line3d' && node.type !== 'contour3d'
      && node.type !== 'auxline' && node.type !== 'hole' && node.type !== 'holedes') {
      dropped.set(node.type, (dropped.get(node.type) || 0) + 1);
    }
  });
  for (const [t, n] of dropped) {
    warnings.push(`узлы типа «${t}» (${n} шт.) нативным .b3d не записываются — в Базисе их не будет`);
  }

  // --- отверстия присадки = ФОРМА СВЕРЛЕНИЯ крепежа (fast.drill) ---
  // Присадка в Базисе хранит сверления самого крепежа (ось/радиус/глубина
  // каждой детали формы); отверстия панелей — производные. Источник —
  // fast.drill (точка детали в СК крепежа, ось+знак), а не panel.holes.
  const uidToFast = new Map();          // uid → узел крепежа
  for (const f of fasteners) if (f.node.uid !== undefined) uidToFast.set(f.node.uid, f.node);
  // uid → [{ p_w, d_w, h }] — отверстия в МИРЕ
  const holesByUid = new Map();
  for (const f of fasteners) {
    const drill = (f.node.fast && f.node.fast.drill) || [];
    if (!drill.length || f.node.uid === undefined) continue;
    const q = q4(f.world.quat);
    const arr = [];
    for (const d of drill) {
      const axis = Math.round(num(d.axis, -1));
      const dir = [0, 0, 0];
      if (axis >= 0 && axis < 3) dir[axis] = num(d.sign, 1) < 0 ? -1 : 1;
      arr.push({
        p: quatRot(q, [num(d.x), num(d.y), num(d.z)]).map((v, ix) => v + [f.world.pos.x, f.world.pos.y, f.world.pos.z][ix]),
        d: quatRot(q, dir),
        h: { r: num(d.r), depth: num(d.depth), mode: num(d.mode) === 1 ? 1 : 2 },
      });
    }
    holesByUid.set(f.node.uid, arr);
  }
  // Отверстия панелей БЕЗ владельца в нативном контракте некуда положить:
  // каждая присадка = крепёж. Честное предупреждение.
  let orphans = 0;
  for (const pn of panels) {
    for (const h of (pn.node.panel.holes) || []) {
      if (h.fast === undefined || !uidToFast.has(h.fast)) orphans++;
    }
  }
  if (orphans) warnings.push(`отверстий без крепежа-владельца: ${orphans} — в нативный .b3d не записаны`);

  // --- def FurnList: bbox + Holes в СК datum Присадки (контракт Базиса:
  // отверстия ЛОКАЛЬНЫЕ относительно Trans присадки — подтверждено разбором
  // базисовских файлов: 99,7% holes |xyz|<300; Min/Max = габарит тела) ---
  const defFor = (fname, fastid, holes, fastWorld, node) => {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    const conv = holes.map((hole) => {
      const loc = fastWorld ? worldToLocal(fastWorld, hole.p[0], hole.p[1], hole.p[2], hole.d[0], hole.d[1], hole.d[2]) : { p: hole.p, d: hole.d };
      const r = num(hole.h.r);
      const depth = num(hole.h.depth);
      const end = loc.p.map((v, ix) => v + loc.d[ix] * depth);
      for (const pt of [loc.p, end]) {
        for (let ix = 0; ix < 3; ix++) {
          for (const sgn of [-1, 1]) {
            const e = pt[ix] + sgn * r * Math.sqrt(Math.max(0, 1 - loc.d[ix] * loc.d[ix]));
            lo[ix] = Math.min(lo[ix], e);
            hi[ix] = Math.max(hi[ix], e);
          }
        }
      }
      return { p: loc.p, d: loc.d, h: hole.h };
    });
    // Min/Max — ГАБАРИТ ТЕЛА ФОРМЫ, а не bbox отверстий (контракт Базиса:
    // выгрузка пишет gmin/gmax тела формы, напр. «0;-4;-4»..«50;4;4»).
    // Исходный габарит живёт в node.fast.box / node.fastBox (читается с def
    // при открытии .b3d, §0672cff) — пишем его как есть. bbox по отверстиям
    // — только фолбэк для скриптового крепежа без паспорта формы; без
    // отверстий и без габарита — нули (фурнитура без формы в Базисе нулевая).
    const box = node && ((node.fast && node.fast.box) || node.fastBox);
    let mn = lo, mx = hi;
    if (box && box.min && box.max) {
      mn = [num(box.min.x), num(box.min.y), num(box.min.z)];
      mx = [num(box.max.x), num(box.max.y), num(box.max.z)];
    } else if (!conv.length) { mn = [0, 0, 0]; mx = [0, 0, 0]; }
    // DatumMode формы — из справочника (1/2/3, у петель 2); по умолчанию 1.
    const datumMode = node && node.fastDatum !== undefined ? num(node.fastDatum, 1) : 1;
    return g('F' + fastid,
      s('Name', fname),
      i('FastID', fastid),
      i('DatumMode', datumMode),
      n5('ParamOffset', 0),
      n5('MinX', mn[0]), n5('MinY', mn[1]), n5('MinZ', mn[2]),
      n5('MaxX', mx[0]), n5('MaxY', mx[1]), n5('MaxZ', mx[2]),
      g('Holes', ...conv.map((hole) => g('Hole',
        n5('X', hole.p[0]), n5('Y', hole.p[1]), n5('Z', hole.p[2]),
        n5('DirX', hole.d[0]), n5('DirY', hole.d[1]), n5('DirZ', hole.d[2]),
        n5('Radius', num(hole.h.r)),
        n5('Depth', num(hole.h.depth)),
        i('DrillMode', num(hole.h.mode) === 1 ? 1 : 2)))),
      i('RotHoleIndex', U32_MAX),
      i('RotEdgeIndex', U32_MAX));
  };

  /** Кромка. */
  const buttNode = (bt) => g('Butt',
    s('Mat', MAT_FULL(bt.mat, bt.matArt)),
    n5('Thick', num(bt.thick)),
    n5('Width', bt.width === undefined || bt.width === null ? -1 : num(bt.width)),
    i('Elem', num(bt.elem)),
    s('Sign', bt.sign || bt.mat || ''),
    n5('Overhung', num(bt.over)),
    n5('Allowance', num(bt.allow)),
    b3('Clip', bt.clip === undefined || bt.clip === null ? true : !!bt.clip),
    i('CutIndex', num(bt.cutIndex, -1)));

  /** Паз: blobs как прочитаны (prof → Contour, traj → Trajectory). */
  const cutNode = (c, pname) => {
    const prof = (c.prof && c.prof.elems && c.prof.elems.length) ? contourBlobOf(c.prof) : null;
    const traj = (c.traj && c.traj.elems && c.traj.elems.length) ? contourBlobOf(c.traj) : null;
    if (!prof && !traj) {
      warnings.push(`паз «${c.name || '?'}» панели «${pname}» без геометрии (prof/traj) — не записан`);
      return null;
    }
    return g('Cut',
      s('Name', c.name || ''),
      s('Sign', c.sign || c.name || ''),
      i('Type', num(c.type)),
      i('Elem', U32_MAX),
      n5('Thickness', num(c.thick)),
      b7('Contour', prof),
      b7('Trajectory', traj),
      eTag('Front', num(c.front) ? 2 : 1),    // Базис: Front — пустой узел, тег 1|2 (связан со стороной)
      b7('Transform', new Uint8Array(IDENTITY)));
  };

  /** BazisFlags — битовая маска флагов использования (estimate/cutting/cnc/
   *  docs, см. buildObj). Пишем ТОЛЬКО когда поле прочитано из исходной
   *  записи (node.bazisFlags !== undefined), иначе round-trip теряет флаги
   *  (fastener=2, extrusion/trajbody=30, panel=4/6, блок=1/64/96/…).
   *  Позиция в записи — сразу после ID (замер всего корпуса: у всех типов
   *  Obj поле стоит между ID и Trans/Params). */
  const bazisFlagsField = (node) => (node.bazisFlags !== undefined ? [i('BazisFlags', node.bazisFlags)] : []);

  /** Панель. */
  const panelNode = (node, world, hostWorld) => {
    const p = node.panel;
    const cuts = [];
    for (const c of p.cuts || []) {
      const cn = cutNode(c, node.name || '');
      if (cn) cuts.push(cn);
    }
    const pose = poseIn(hostWorld, world);
    // TexDir — ориентация текстуры, домен TFurnTextureOrientation
    // (RTTI LibKernel3D 0x1766baa: ftoNone=0/ftoHorizontal=1/ftoVertical=2/
    // ftoCustom=3 — те же значения, что panel.tex). Поле стоит после Thick
    // перед FrontFace (кластер 0x1773bb4). Базис пишет его только для
    // ненулевой ориентации (эталон document.bin без TexDir) — None опускаем.
    const texDir = Math.trunc(num(p.tex, 0));
    return g('Obj',
      i('Type', 4002),
      s('Name', node.name || ''),
      s('ArtPos', node.artPos !== undefined && node.artPos !== null ? String(node.artPos) : ''),
      s('Des', node.desig || ''),
      i('ID', allocId(node)),
      ...bazisFlagsField(node),
      transNode(pose),
      propsNode({}),
      s('Mat', MAT_FULL(p.mat, p.matArt)),
      // MtWidth — ширина материала панели (рулонные материалы). Базис пишет
      // поле только когда ширина задана (между Mat и Thick); без него
      // round-trip терял бы MtWidth эталонных файлов (NOR518 uid 15049).
      ...(p.matWidth !== undefined && num(p.matWidth) !== 0 ? [n5('MtWidth', num(p.matWidth))] : []),
      n5('Thick', num(p.thickness, 16)),
      ...(texDir >= 1 && texDir <= 3 ? [i('TexDir', texDir)] : []),
      i('FrontFace', num(p.front)),
      b7('Contour', contourBlobOf(p.contour)),
      g('Butts', ...(p.butts || []).map(buttNode)),
      g('Cuts', ...cuts));
  };

  /** Габаритная рамка (Obj/1001): явные Width/Height/Depth + Trans
   *  (замер по корпусу: Trans есть у ВСЕХ нативных рамок, в т.ч. нулевых
   *  по глубине внутри блоков «открывание»). Габариты — из body, фолбэк gsize. */
  const limitsObj = (node, world, hostWorld) => {
    const body = node.body || {};
    const gs = node.gsize || {};
    const w = num(body.w, num(gs.x, 0));
    const h = num(body.h, num(gs.y, 0));
    const d = num(body.d, num(gs.z, 0));
    const pose = poseIn(hostWorld, world);
    return g('Obj',
      i('Type', 1001),
      s('Name', node.name || 'Габаритная рамка'),
      i('ID', allocId(node)),
      i('Color', num(node.color, DEFAULT_COLOR)),
      ...bazisFlagsField(node),
      g('Params'),
      transNode(pose),
      n5('Width', w), n5('Height', h), n5('Depth', d),
      n5('GridSize', 0),
      n5('LDistance', 200));
  };

  /** Профиль (Obj/2004): сечение Contour + длина протяжки Thickness
   *  (порядок полей — по замеру эталона LERCOM1059). */
  /** Профиль (Obj/2004) и «Гнутая» (Obj/999 — тот же TExtrusionBody, но
   *  порядок полей Mat/Thickness/Contour/ClipPlanes/MatThick, эталон
   *  MEBCOM1222): сечение Contour + длина протяжки Thickness. */
  const extrusionObj = (node, world, hostWorld) => {
    const b = node.body || {};
    const pose = poseIn(hostWorld, world);
    const old999 = node.typeCode === 999;
    const kids = [
      i('Type', old999 ? 999 : 2004),
      s('Name', node.name || ''),
      // ArtPos/Des/Color — только если были в записи (ридер buildObj),
      // чтобы round-trip не добавлял пустых полей.
      ...(node.artPos !== undefined && node.artPos !== null ? [s('ArtPos', String(node.artPos))] : []),
      ...(node.desig ? [s('Des', node.desig)] : []),
      i('ID', allocId(node)),
      ...bazisFlagsField(node),
      transNode(pose),
      g('Params'),
      ...(node.color !== undefined ? [i('Color', num(node.color))] : []),
      s('Mat', MAT_FULL(b.mat, b.matArt)),
      // MtWidth — ширина материала профиля (читается в buildObj →
      // body.matWidth). Пишем только если задана, в порядке полей эталона
      // MEBCOM1217: Mat, MtWidth, Thickness, Contour.
      ...(b.matWidth !== undefined ? [n5('MtWidth', num(b.matWidth))] : []),
      n5('Thickness', num(b.thick, 16)),
      b7('Contour', contourBlobOf(b.contour)),
    ];
    if (old999) {
      if (b.clipPlanes) kids.push(g('ClipPlanes'));
      if (b.matThick !== undefined) kids.push(n5('MatThick', num(b.matThick)));
    }
    return g('Obj', ...kids);
  };

  /** Тело по траектории (Obj/2001) и паз по траектории (Obj/4006 «паз_двп»,
   *  Contour/Trajectory внутри под-объекта GrooveParams, эталон CHH980-1). */
  const trajbodyObj = (node, world, hostWorld) => {
    const b = node.body || {};
    const pose = poseIn(hostWorld, world);
    const prof = contourBlobOf(b.prof);
    const traj = contourBlobOf(b.traj);
    // MtWidth — ширина материала (читается в buildObj → body.matWidth).
    // Пишем только при наличии, чтобы round-trip не добавлял пустых полей.
    const mtWidthField = b.matWidth !== undefined ? [n5('MtWidth', num(b.matWidth))] : [];
    if (node.typeCode === 4006 || node.type === 'groove') {
      const gp = b.groove && typeof b.groove === 'object' ? b.groove : null;
      const gpKids = [];
      if (gp) {
        if (gp.gname !== undefined) gpKids.push(s('GrooveName', gp.gname || ''));
        if (gp.gsign !== undefined) gpKids.push(s('GrooveSign', gp.gsign || ''));
      }
      gpKids.push(b7('Contour', prof), b7('Trajectory', traj));
      return g('Obj',
        i('Type', 4006),
        s('Name', node.name || ''),
        i('ID', allocId(node)),
        i('BazisFlags', node.bazisFlags !== undefined ? node.bazisFlags : 30),
        transNode(pose),
        g('Params'),
        s('Mat', MAT_FULL(b.mat, b.matArt)),
        ...mtWidthField,
        g('GrooveParams', ...gpKids));
    }
    return g('Obj',
      i('Type', 2001),
      s('Name', node.name || ''),
      ...(node.artPos !== undefined && node.artPos !== null ? [s('ArtPos', String(node.artPos))] : []),
      ...(node.desig ? [s('Des', node.desig)] : []),
      i('ID', allocId(node)),
      i('BazisFlags', node.bazisFlags !== undefined ? node.bazisFlags : 0),
      transNode(pose),
      g('Params'),
      ...(node.color !== undefined ? [i('Color', num(node.color))] : []),
      s('Mat', MAT_FULL(b.mat, b.matArt)),
      ...mtWidthField,
      b7('Trajectory', traj),
      b7('Contour', prof));
  };

  /** importmesh (Obj/10000): TriData и Edges пишутся СЫРЫМИ блобами
   *  (байт-в-байт, §b3d/tridata.js) — парсинг только для рендера, запись без потерь.
   *  Узел без blobRaw (OBJ-импорт скриптов) — TriData собирается из tris/norms
   *  энкодером, иначе при перечтении узел терялся (10000-unparsed). */
  const importmeshObj = (node, world, hostWorld) => {
    const b = node.body || {};
    const pose = poseIn(hostWorld, world);
    const triBlob = b.blobRaw || (b.tris && b.tris.length ? encodeTriData(b.tris, b.norms, b.mat || '') : undefined);
    return g('Obj',
      i('Type', 10000),
      s('Name', node.name || ''),
      i('ID', allocId(node)),
      ...bazisFlagsField(node),
      transNode(pose),
      g('Params'),
      s('Mat', MAT_FULL(b.mat, b.matArt)),
      b7('TriData', triBlob),
      ...(b.edgesRaw ? [b7('Edges', b.edgesRaw)] : []));
  };

  /** Параметрическая сборка (Obj/10001): контейнер importmesh-деталей.
   *  Anim (ось движения TIP-ON и т.п.) — проносится сырым поддеревом. */
  const paramasmObj = (node, world, hostWorld) => {
    const objs = [];
    for (const c of node.children || []) {
      const cw = worlds.get(c) || IDENTITY_POSE;
      if (c.type === 'importmesh') objs.push(importmeshObj(c, cw, world));
      else if (isBlockType(c.type)) objs.push(buildBlock(c, cw, world));
      else if (isFastNode(c)) objs.push(holderNode(c, cw, world));
    }
    const pose = poseIn(hostWorld, world);
    const kids = [
      i('Type', 10001),
      s('Name', node.name || ''),
      i('ID', allocId(node)),
      ...bazisFlagsField(node),
      transNode(pose),
      g('Params'),
    ];
    if (node.animRaw) kids.push(node.animRaw);
    kids.push(g('Objs', ...objs));
    return g('Obj', ...kids);
  };

  /** Чертёжные тела с явными полями (замер корпуса report5):
   *  9000 размер — Size/Length/Value/TextOffset/SignOffset;
   *  8001 отрезок — Pos1/Pos2 (под-объекты x/y/z);
   *  8100 контур — blob Contour; 6000 параллельная линия — без геометрии;
   *  3000 отверстие-тело — X/Y/Z/Dir/Radius/Depth; 8002 обозначение — Radius. */
  const draftObj = (node, world, hostWorld) => {
    const b = node.body || {};
    const pose = poseIn(hostWorld, world);
    const code = node.type === 'size3d' ? 9000 : node.type === 'line3d' ? 8001
      : node.type === 'contour3d' ? 8100 : node.type === 'auxline' ? 6000
      : node.type === 'hole' ? 3000 : 8002;
    const kids = [i('Type', code)];
    if (node.type !== 'hole') kids.push(i('Color', num(node.color, DEFAULT_COLOR)));
    kids.push(s('Name', node.name || ''), i('ID', allocId(node)));
    kids.push(...bazisFlagsField(node));
    if (node.type === 'hole') kids.push(i('Color', num(node.color, DEFAULT_COLOR)));
    kids.push(transNode(pose), g('Params'));
    if (node.type === 'size3d') {
      kids.push(
        n5('Size', num(b.size)),
        n5('Length', num(b.len)),
        n5('Value', num(b.val, num(b.size))),
      );
      if (b.textOffset !== undefined) kids.push(n5('TextOffset', num(b.textOffset)));
      if (b.signOffset !== undefined) kids.push(n5('SignOffset', num(b.signOffset)));
    } else if (node.type === 'line3d') {
      const pt = (key, p) => g(key, n5('x', num(p && p.x)), n5('y', num(p && p.y)), n5('z', num(p && p.z)));
      kids.push(pt('Pos1', b.line && b.line.p1), pt('Pos2', b.line && b.line.p2));
    } else if (node.type === 'contour3d') {
      kids.push(b7('Contour', contourBlobOf(b.contour)));
    } else if (node.type === 'hole') {
      const dir = Array.isArray(b.dir) ? b.dir : [0, 0, 1];
      kids.push(
        s('Mat', b.mat || 'Noname'),
        n5('X', num(b.x)), n5('Y', num(b.y)), n5('Z', num(b.z)),
        n5('DirX', num(dir[0])), n5('DirY', num(dir[1])), n5('DirZ', num(dir[2])),
        n5('Radius', num(b.r)),
        n5('Depth', num(b.depth)),
      );
    } else if (node.type === 'holedes') {
      kids.push(n5('Radius', num(b.r)));
    }
    return g('Obj', ...kids);
  };

  /** Тело вращения (Obj/2002 «Вращение»): профиль Contour вокруг оси
   *  (MtWidth — толщина материала). Рендер — bodyMesh('rotbody'). */
  const rotbodyObj = (node, world, hostWorld) => {
    const b = node.body || {};
    const pose = poseIn(hostWorld, world);
    return g('Obj',
      i('Type', 2002),
      s('Name', node.name || ''),
      i('ID', allocId(node)),
      ...bazisFlagsField(node),
      transNode(pose),
      g('Params'),
      s('Mat', MAT_FULL(b.mat, b.matArt)),
      n5('MtWidth', num(b.mtWidth, 1)),
      b7('Contour', contourBlobOf(b.contour)));
  };

  /** CSG-булева операция (Obj/1004): CSGType — только при объединении (1);
   *  вычитание пишется без CSGType (по эталону). Params — вербатим. */
  const csgObj = (node, world, hostWorld) => {
    const objs = [];
    for (const c of node.children || []) {
      const cw = worlds.get(c) || IDENTITY_POSE;
      if (c.type === 'importmesh') objs.push(importmeshObj(c, cw, world));
      else if (c.type === 'paramasm') objs.push(paramasmObj(c, cw, world));
      else if (c.type === 'csg') objs.push(csgObj(c, cw, world));
      else if (isBlockType(c.type)) objs.push(buildBlock(c, cw, world));
      else if (isFastNode(c)) objs.push(holderNode(c, cw, world));
      else if (c.type === 'limits') objs.push(limitsObj(c, cw, world));
      else if (c.type === 'extrusion') objs.push(extrusionObj(c, cw, world));
      else if (c.type === 'trajbody' || c.type === 'groove') objs.push(trajbodyObj(c, cw, world));
    }
    const pose = poseIn(hostWorld, world);
    const kids = [
      i('Type', 1004),
      s('Name', node.name || ''),
      i('ID', allocId(node)),
      ...bazisFlagsField(node),
      transNode(pose),
      node.paramsRaw || g('Params'),
    ];
    if (node.csgType) kids.push(b3('CSGType', true));
    kids.push(g('Objs', ...objs));
    return g('Obj', ...kids);
  };

  /** Присадка (Obj/3001) + def в FurnList. Возвращает Obj-узел. */
  const holderNode = (node, world, hostWorld) => {
    const fname = node.name || 'крепёж';
    // СК блока Присадки: fastid и ID — ОДНО значение nextid (как в эталоне)
    const fastid = 1000000 + nextid;
    const oid = nextid;
    nextid += 1;
    idByNode.set(node, oid);
    const holes = (node.uid !== undefined && holesByUid.get(node.uid)) || [];
    if (node.uid !== undefined && !holes.length) {
      warnings.push(`крепёж «${fname}» без отверстий на панелях — записан без сверлений`);
    }
    definitions.push(defFor(fname, fastid, holes, world, node));
    const pose = poseIn(hostWorld, world);
    return g('Obj',
      i('Type', 3001),
      s('Name', fname),
      i('ID', oid),
      ...bazisFlagsField(node),
      i('FastID', fastid),
      i('SalonType', 0),
      transNode(pose),
      propsNode({}));
  };

  /** Крепёж-потомок панели: в нативе держатель — сосед панели в Objs
   *  (замер: 3927/MEBCOM1227 — Obj/3001 рядом с Obj/4002), сам Obj/4002
   *  детей не несёт. Выносим на уровень окружающего контейнера. */
  const fastKidsOf = (panel) => (panel.children || []).filter((c) => isFastNode(c) && !isBlockType(c.type));

  /** Блок: Objs = панели + Присадки + вложенные блоки (в порядке дерева).
   *  ID блок получает ПОСЛЕ построения детей (панель раньше блока). */
  const buildBlock = (node, world, hostWorld) => {
    const objs = [];
    for (const c of node.children || []) {
      const cw = worlds.get(c) || IDENTITY_POSE;
      if (isPanelNode(c)) {
        objs.push(panelNode(c, cw, world));
        for (const fk of fastKidsOf(c)) objs.push(holderNode(fk, worlds.get(fk) || IDENTITY_POSE, world));
      }
      else if (isBlockType(c.type)) objs.push(buildBlock(c, cw, world));
      else if (c.type === 'paramasm') objs.push(paramasmObj(c, cw, world));
      else if (c.type === 'csg') objs.push(csgObj(c, cw, world));
      else if (c.type === 'layer') objs.push(buildBlock(c, cw, world));
      else if (isFastNode(c)) objs.push(holderNode(c, cw, world));
      else if (c.type === 'limits') objs.push(limitsObj(c, cw, world));
      else if (c.type === 'extrusion') objs.push(extrusionObj(c, cw, world));
      else if (c.type === 'trajbody' || c.type === 'groove') objs.push(trajbodyObj(c, cw, world));
      else if (c.type === 'importmesh') objs.push(importmeshObj(c, cw, world));
      else if (c.type === 'rotbody') objs.push(rotbodyObj(c, cw, world));
      else if (c.type === 'size3d' || c.type === 'line3d' || c.type === 'contour3d'
        || c.type === 'auxline' || c.type === 'hole' || c.type === 'holedes') objs.push(draftObj(c, cw, world));
    }
    const oid = nextid++;
    idByNode.set(node, oid);
    // тип контейнера переживает round-trip: блок/сборка/комплект/слой
    const typeCode = node.type === 'asm' ? 4001 : node.type === 'asmkit' ? 4004 : node.type === 'layer' ? 1002 : 1005;
    const kids = [
      i('Type', typeCode),
      s('Name', node.name || ''),
      s('Des', node.name || ''),
      i('ID', oid),
      ...bazisFlagsField(node),
      propsNode({}),
    ];
    // Anim (анимация дверей) — сырым поддеревом, как в исходной записи
    // (позиция в Obj: после Params, перед JointLength/Objs).
    if (node.animRaw) kids.push(node.animRaw);
    kids.push(n5('JointLength', 0));
    const pose = poseIn(hostWorld, world);
    const q = pose.quat;
    const moved = Math.abs(q.x) + Math.abs(q.y) + Math.abs(q.z) > 1e-9
      || Math.abs(pose.pos.x) + Math.abs(pose.pos.y) + Math.abs(pose.pos.z) > 1e-9;
    if (moved) kids.push(transNode(pose));    // блок с Trans не подтверждён Базисом — пишем только когда нужно
    kids.push(g('Objs', ...objs));
    return g('Obj', ...kids);
  };

  // --- верхний уровень: блоки; бесхозные панели/крепёж — НАПРЯМУЮ под Model ---
  // (замер по корпусу: MEBCOM1227 — 12 панелей + 50 крепежей без блока;
  // синтетический блок «Корпус» появлялся в дереве Базиса, хотя его не было
  // в исходной модели)
  const rootWorld = worlds.get(model && model.root) || IDENTITY_POSE;
  const modelKids = [];
  let explicitLimits = false;           // явная рамка из открытого файла — синтетическую не дублируем
  for (const c of (model && model.root && model.root.children) || []) {
    const cw = worlds.get(c) || IDENTITY_POSE;
    if (isBlockType(c.type)) modelKids.push(buildBlock(c, cw, rootWorld));
    else if (c.type === 'paramasm') modelKids.push(paramasmObj(c, cw, rootWorld));
    else if (c.type === 'csg') modelKids.push(csgObj(c, cw, rootWorld));
    else if (isPanelNode(c)) {
      modelKids.push(panelNode(c, cw, rootWorld));
      for (const fk of fastKidsOf(c)) modelKids.push(holderNode(fk, worlds.get(fk) || IDENTITY_POSE, rootWorld));
    }
    else if (isFastNode(c)) modelKids.push(holderNode(c, cw, rootWorld));
    else if (c.type === 'limits') { modelKids.push(limitsObj(c, cw, rootWorld)); explicitLimits = true; }
    else if (c.type === 'extrusion') modelKids.push(extrusionObj(c, cw, rootWorld));
    else if (c.type === 'trajbody' || c.type === 'groove') modelKids.push(trajbodyObj(c, cw, rootWorld));
    else if (c.type === 'importmesh') modelKids.push(importmeshObj(c, cw, rootWorld));
    else if (c.type === 'rotbody') modelKids.push(rotbodyObj(c, cw, rootWorld));
    else if (c.type === 'layer') modelKids.push(buildBlock(c, cw, rootWorld));
    else if (c.type === 'size3d' || c.type === 'line3d' || c.type === 'contour3d'
      || c.type === 'auxline' || c.type === 'hole' || c.type === 'holedes') modelKids.push(draftObj(c, cw, rootWorld));
  }

  // --- габаритная рамка: мир-габарит панелей (контур ± толщина) ---
  const bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const pn of panels) {
    const ext = elemExtent(pn.node.panel.contour);
    if (!ext) continue;
    const t = num(pn.node.panel.thickness, 16);
    const q = q4(pn.world.quat);
    for (const cx of [ext.x0, ext.x1]) for (const cy of [ext.y0, ext.y1]) for (const cz of [0, t]) {
      const pw = quatRot(q, [cx, cy, cz]).map((v, ix) => v + [pn.world.pos.x, pn.world.pos.y, pn.world.pos.z][ix]);
      for (let ix = 0; ix < 3; ix++) {
        bb[ix] = Math.min(bb[ix], pw[ix]);
        bb[3 + ix] = Math.max(bb[3 + ix], pw[ix]);
      }
    }
  }
  if (bb[0] === Infinity) bb.fill(0);
  // Синтетическая рамка по габариту панелей — ТОЛЬКО когда в модели нет
  // явной (пришедшей из открытого файла): иначе в Базисе их две.
  const synthLimits = explicitLimits ? null : g('Obj',
    i('Type', 1001),
    s('Name', 'Габаритная рамка'),
    i('ID', 1),
    i('Color', 65280),
    g('Params'),
    n5('Width', bb[3] - bb[0]), n5('Height', bb[4] - bb[1]), n5('Depth', bb[5] - bb[2]),
    n5('GridSize', 0),
    n5('LDistance', 200));

  // Параметры изделия (§b3d-native-research: класс TFurnArticleB в DLL несёт
  // FCode/FShortSign/FOrderName/FOrderCode/FAuthor/…): Name — наименование,
  // Code — артикул, ShortSign — префикс обозначения, OrderName — заказ.
  // Заказ ПИШЕМ всегда, когда он задан (в т.ч. равный имени: Фасады_мастер
  // ставит Заказ = Наименование осознанно, а отсутствующее поле Базис
  // показывает пустым — жалоба пользователя на «не сохраняется Заказ»).
  // Скрипты задают заказ разными именами (OrderName/OrderNumber/Order —
  // Фасады_мастер пишет все три) — разрешаем алиасы в канонический order.
  const orderVal = art && typeof art === 'object' && !art._orderSynthetic
    ? [art.order, art.orderName, art.OrderName, art.orderNumber, art.OrderNumber, art.Order]
      .find((v) => typeof v === 'string' && v !== '') : null;
  const article = g('Article',
    s('Name', name),
    ...(art && art.code ? [s('Code', String(art.code))] : []),
    ...(art && art.shortSign ? [s('ShortSign', String(art.shortSign))] : []),
    ...(orderVal ? [s('OrderName', orderVal)] : []),
    i('ID', 0),
    g('Params'),
    n5('LDistance', 0),
    n5('LDistance.Min', 0),
    n5('LDistance.Max', 0),
    b3('Furniture', false),
    i('FileType', num(art && art.fileType, 1)),
    // «Тип изделия» (ExtraInfo заголовка) — в Базисе он общий для модели, и
    // выгрузка пишет его КАЖДОМУ узлу (furnType=«Корпус верхний»).
    ...(art && art.furnType ? [s('ExtraInfo', String(art.furnType))] : [g('ExtraInfo')]),
    g('RotationList'));

  // Мета вьюера (suppressed/эскизы/эластичность/схемы/видимость/matColor) —
  // у нативного формата своих слотов нет; пишем группой ViewerMeta последним
  // ребёнком Document. Ключ в словаре только при наличии меты (файлы без
  // нашей надстройки байт-в-байт совпадают с эталоном). Ключи — НОВЫЕ ID
  // writer'а (перенумерация), reader восстановит по тем же ID.
  const meta = collectViewerMeta(model, (n) => idByNode.get(n));
  const metaGroup = meta.length ? [g('ViewerMeta',
    ...meta.map((e) => g('E',
      i('Uid', num(e.uid)),
      ...(e.suppressed ? [s('Suppressed', e.suppressed)] : []),
      ...(e.sketch ? [s('Sketch', e.sketch)] : []),
      ...(e.elastic ? [s('Elastic', e.elastic)] : []),
      ...(e.scheme ? [s('Scheme', e.scheme)] : []),
      ...(e.visible === 0 ? [i('Visible', 0)] : []),
      ...(e.matColor ? [s('MatColor', e.matColor)] : []))))] : [];

  const document = g('Document',
    i('VersionMajor', 25),
    i('VersionMinor', 17),
    b7('Estimate', new TextEncoder().encode(
      '<Estimate><Order><OrderName/><CreatorName/><OrderCount>1</OrderCount></Order><Materials></Materials></Estimate>')),
    g('FurnList', ...definitions),
    g('Model', ...(synthLimits ? [synthLimits] : []), ...modelKids),
    g('ModelParams', s('Name', name)),
    ...metaGroup);

  // Thumbnail — как у реальных BZ85-файлов Базиса (LERCOM1059: blob 31204b
  // между Version и Article); без него Базис показывает пустое превью.
  const thumbKids = (opts.thumb && opts.thumb.length) ? [b7('Thumbnail', opts.thumb)] : [];
  const header = g('Header', i('Version', 17), ...thumbKids, article);
  return { header, document, warnings };
}

/** Элементы контура вьюера → блоб геометрии b3d (0x10/0x12/0x11). */
export function contourBlobOf(elems) {
  return encodeBlob(elemsToPrims((elems && elems.elems) || []));
}

/**
 * Обход дерева модели с мировыми рамками.
 * cb(node, world) — world = { pos:{x,y,z}, quat:{x,y,z,w} }.
 */
export function walkWorld(root, cb) {
  const rec = (node, pq, pp) => {
    if (!node || typeof node !== 'object') return;
    const q = quatMul(pq, q4(node.quat));
    const lp = node.pos || {};
    const p = quatRot(pq, [num(lp.x), num(lp.y), num(lp.z)]).map((v, ix) => v + pp[ix]);
    cb(node, { pos: { x: p[0], y: p[1], z: p[2] }, quat: { x: q[0], y: q[1], z: q[2], w: q[3] } });
    for (const c of node.children || []) rec(c, q, p);
  };
  rec(root, [0, 0, 0, 1], [0, 0, 0]);
}

// --------------------------------------------------- контейнер ----

/**
 * Байты нативного .b3d (BZ85, без PNG) из модели вьюера.
 * @returns {{ bytes: Uint8Array, warnings: string[] }}
 */
export function writeNativeB3d(model, opts = {}) {
  const { header, document, warnings } = buildNativeDocument(model, opts);
  const h = encodeStream(header);
  const d = encodeStream(document);
  const z = deflateSync(d);
  const out = new ByteWriter(NATIVE_MAGIC.length + h.length + BODY_MARKER.length + z.length + 64);
  out.bytes(new Uint8Array(NATIVE_MAGIC)).bytes(h).bytes(new Uint8Array(BODY_MARKER)).bytes(z);
  const prefix = out.done();
  const withSalt = new Uint8Array(prefix.length + SALT85.length);
  withSalt.set(prefix, 0);
  withSalt.set(new Uint8Array(SALT85), prefix.length);
  const tail = sha512(withSalt);
  const bytes = new Uint8Array(prefix.length + tail.length);
  bytes.set(prefix, 0);
  bytes.set(tail, prefix.length);
  return { bytes, warnings };
}

// --------------------------------------------------- читатель ----

class BzReader {
  constructor(data) { this.d = data; this.dv = new DataView(data.buffer, data.byteOffset, data.byteLength); this.p = 0; }
  take(n) { const b = this.d.subarray(this.p, this.p + n); this.p += n; return b; }
  u32() { const v = this.dv.getUint32(this.p, true); this.p += 4; return v; }
  dictionary() {
    const count = this.u32();
    const keys = [];
    for (let ix = 0; ix < count; ix++) {
      const ln = this.u32();
      let k = '';
      const b = this.take(ln);
      for (let j = 0; j < b.length; j++) k += String.fromCharCode(b[j]);
      keys.push(k);
    }
    return keys;
  }
  /**
   * node(keys, skipKeys) — разбор узла.
   *
   * skipKeys — множество ИМЕН веток, которые читать не надо: байты читаются
   * (поток надо пройти), но ОБЪЕКТЫ для них не создаются. В нативном файле
   * ветка Undo — это ~1.3 млн узлов из 2 млн (замер 20.12, MEBCOM1169): без
   * пропуска разбор держал ~940 МБ кучи и вкладка падала.
   */
  node(keys, skipKeys) {
    const ki = this.u32();
    const nchild = this.u32();
    const tag = this.d[this.p++];
    const key = ki === U32_MAX ? null : keys[ki];
    let v = null;
    if (tag === TAG_GROUP || tag === 1 || tag === 2) v = null;   // группа/пустые контейнеры — только дети
    else if (tag === TAG_BOOL) v = this.take(1)[0];
    else if (tag === TAG_INT) v = this.u32();
    else if (tag === TAG_NUM || tag === 9) { v = this.dv.getFloat64(this.p, true); this.p += 8; }
    else if (tag === TAG_STR) {
      const ln = this.u32();
      let t = '';
      const raw = this.take(ln * 2);
      for (let ix = 0; ix < ln; ix++) t += String.fromCharCode(raw[ix * 2] | (raw[ix * 2 + 1] << 8));
      v = t;
    } else if (tag === TAG_BLOB) {
      const ln = this.u32();
      // Без копии: take() — это view в поток. Копия каждого блоба удваивала
      // память (только контуры панелей — ~400 МБ на MEBCOM1169).
      v = this.take(ln);
    } else if (tag === 8) v = '';
    else throw new Error('native: неизвестный тег ' + tag);
    const kids = [];
    if (skipKeys && skipKeys.has(key)) {
      // сухая ветка: дети читаются (поток идёт), но объекты не создаются
      for (let ix = 0; ix < nchild; ix++) this.node(keys, skipKeys);
      return { key, tag, v: null, kids: [] };
    }
    for (let ix = 0; ix < nchild; ix++) kids.push(this.node(keys, skipKeys));
    return { key, tag, v, kids };
  }
}

/** Ветки нативного документа, которые не нужны модели (Undo — журнал отмен). */
const SKIP_BRANCHES = new Set(['Undo']);

const kid = (nd, key) => (nd.kids || []).find((k) => k.key === key) || null;
const kidv = (nd, key, d = undefined) => {
  const k = kid(nd, key);
  return k ? k.v : d;
};

/** Группа Anim (анимация дверей TIP-ON и т.п.) узла Obj: поля по именам.
 *  Наличие Limit/Shift важно — с него складываются умолчания API Базиса
 *  (door=75, shift=18; dur=1 поля в файле нет). Замер корпуса (tmp/anim-*):
 *  689 групп, носители Obj 1005/4001/10001; AnimType опционален (89 групп
 *  без него — в выгрузке Базиса у таких узлов атрибута anim нет). */
function parseAnimGroup(ag) {
  if (!ag) return null;
  const vec = (key) => {
    const grp = kid(ag, key);
    if (!grp) return null;
    return { x: num(kidv(grp, 'x')), y: num(kidv(grp, 'y')), z: num(kidv(grp, 'z')) };
  };
  const at = kid(ag, 'AnimType');
  const limit = kid(ag, 'Limit');
  const shift = kid(ag, 'Shift');
  return {
    type: at ? num(at.v) : undefined,
    axisStart: vec('AxisStart'),
    axisEnd: vec('AxisEnd'),
    limit: limit ? num(limit.v) : undefined,
    shift: shift ? num(shift.v) : undefined,
  };
}

/** Blob → элементы контура вьюера {ccw, elems} (пустой блоб → null). */
function primsToContour(blobBytes) {
  if (!blobBytes || blobBytes.length < 5) return null;
  const prims = decodeBlob(blobBytes);
  if (!prims || !prims.length) return null;
  const elems = prims.map((p) => {
    if (p.t === 'line') return { t: 'line', p1: { x: p.x1, y: p.y1 }, p2: { x: p.x2, y: p.y2 } };
    if (p.t === 'arc') return { t: 'arc', c: { x: p.cx, y: p.cy }, p1: { x: p.x1, y: p.y1 }, p2: { x: p.x2, y: p.y2 }, dir: !!p.dir, r: p.r };
    return { t: 'circle', c: { x: p.cx, y: p.cy }, r: p.r, tag: p.tag };
  });
  // ccw — универсальное правило contourCcw (src/geom/contour.js, то же, что
  // API IsCounterClockWise): окружности — по тегам блоба (REA 21.12:
  // MEBCOM1169 202/202, LERCOM1059 6/6, MEBCOM1222 10/10 без противоречий:
  // 0x14 → ccw=1, 0x11 → ccw=0; теги в контуре одинаковые, 0x13 не бывает),
  // иначе знак площади
  // ИСТИННОЙ замкнутой цепи со ВСЕМИ сегментами, включая микросегменты <0.25 мм
  // (REA NOR518: chainElems больше не отбрасывает их, стыковка концов — по
  // CHAIN_JOIN_TOL); внешний контур — цепь с максимумом |площади|. Элементы в
  // blob'е могут лежать не по обходу — цепь собирается по концам с разворотом.
  return { ccw: contourCcw(elems), elems };
}

/** Прочитать нативный .b3d (BZ85) → модель вьюера + warnings. */
/**
 * Область хвоста: соль+данные для проверки и сами 64 байта хвоста.
 * null — хвоста нет (3 файла корпуса: LCHKH1077, LRAYF924, MEBCOM1035Б2).
 */
function tailRegion(buf, streamEnd) {
  const tailLen = buf.length - streamEnd;
  if (tailLen < 64) return null;
  const hashAt = tailLen >= 128 ? streamEnd + 64 : streamEnd;
  const withSalt = new Uint8Array(hashAt + SALT85.length);
  withSalt.set(buf.subarray(0, hashAt), 0);
  withSalt.set(new Uint8Array(SALT85), hashAt);
  return { withSalt, tail: buf.subarray(hashAt, hashAt + 64) };
}

export function readNativeB3d(buf, opts = {}) {
  buf = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  for (let ix = 0; ix < NATIVE_MAGIC.length; ix++) {
    if (buf[ix] !== NATIVE_MAGIC[ix]) throw new Error('native: это не BZ85-файл');
  }
  // BODY_MARKER ищем после MAGIC (header-поток не сжат)
  let mark = -1;
  outer: for (let ix = NATIVE_MAGIC.length; ix <= buf.length - BODY_MARKER.length; ix++) {
    for (let j = 0; j < BODY_MARKER.length; j++) {
      if (buf[ix + j] !== BODY_MARKER[j]) continue outer;
    }
    mark = ix;
    break;
  }
  if (mark < 0) throw new Error('native: нет маркера тела');
  // Граница payload — конец zlib-потока, а НЕ buf.length-64: хвост у Базиса
  // бывает 64 байта, 128 байт (с мета-секцией) или отсутствует вовсе (3 файла
  // корпуса: LCHKH1077, LRAYF924, MEBCOM1035Б2 — поток идёт до EOF).
  // Раньше хвост считался обязательным ⇒ эти файлы падали с «хвост SHA-512 не
  // сошёлся», хотя payload цел и читается.
  const info = inflateSync(buf, mark + BODY_MARKER.length, buf.length);
  const streamEnd = info.streamEnd >= 0 ? info.streamEnd : buf.length;
  if (streamEnd < mark) throw new Error('native: файл обрезан');
  // Хвост: 64 байта = sha512(всё_до_хвоста ‖ SALT85); 128 байт = мета-секция
  // (64 байта) + sha512(всё_до_хвоста ‖ SALT85). Хвоста может не быть вовсе.
  const region = tailRegion(buf, streamEnd);
  if (region && !opts.deferTail) {
    const expect = sha512(region.withSalt);
    let ok = true;
    for (let ix = 0; ix < 64; ix++) {
      if (region.tail[ix] !== expect[ix]) { ok = false; break; }
    }
    if (!ok) throw new Error('native: хвост SHA-512 не сошёлся');
  }
  const hr = new BzReader(buf.subarray(NATIVE_MAGIC.length, mark));
  const hk = hr.dictionary();
  const header = hr.node(hk);
  const dr = new BzReader(info.data);
  const dk = dr.dictionary();
  // Ветка Undo (журнал отмен) — ~1.3 млн узлов из 2 млн: читаем байты, но
  // объекты не создаём (память: было ~940 МБ кучи ⇒ вкладка падала).
  const document = dr.node(dk, SKIP_BRANCHES);
  return { header, document, tail: region };
}

// ------------------------------------------- асинхронный инфлейт (DS) ----
// Асинхронный путь чтения (readB3d / b3d-worker) раньше шёл через readNativeB3d
// ⇒ JS-инфлейт inflateSync: на MEBCOM1169 (463 МиБ payload) ~2,8 с из ~2,9 с
// всего открытия. Здесь тот же разбор, но распаковка — нативный
// DecompressionStream('deflate') (~1,2 с в Node, в браузере ещё быстрее).
// Синхронный путь (readB3dSync, движок скриптов) остаётся на inflateSync.
//
// Конечная точка zlib-потока (streamEnd) нужна для tailRegion (хвост SHA-512).
// DecompressionStream её не отдаёт, поэтому:
//   tier 1 — кормим поток ровно до кандидата на конец (len-64 / len-128) одним
//            куском: мусора нет ⇒ Chromium не теряет вывод; чистое закрытие +
//            совпадение SHA-512 хвоста ⇒ streamEnd найден И хвост проверен;
//   tier 2 — полный диапазон порциями по 4096 Б (как container.js inflateSoft:
//            Chromium при мусоре после потока иначе теряет накопленный вывод),
//            конец потока — по Adler-32 распакованных данных (backward-поиск);
//   при обрыве/потерях вывода (Adler не найден) — возврат к inflateSync:
//   байт-в-байт как в readNativeB3d.

/** Порция входа DecompressionStream (как container.js INFLATE_STEP). */
const DS_INFLATE_STEP = 4096;

/**
 * Распаковать [start, end) через DecompressionStream.
 * @param {number} step порция подачи входа; 0 — одним куском (только когда
 *   мусора после потока быть не должно).
 * @returns {Promise<{data: Uint8Array|null, writeErr: any, readErr: any}>}
 *   data=null — вывода нет. Ошибки «мусор после потока» не бросаем: вывод,
 *   успевший отдаться, сохраняется (Node отдаёт поток целиком, Chromium —
 *   при порционной подаче, §workers.md).
 */
async function dsInflateRange(buf, start, end, step) {
  const chunks = [];
  let out = 0, readErr = null, writeErr = null;
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();
  const pump = (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) { chunks.push(value); out += value.length; }
      }
    } catch (e) { readErr = e; }
  })();
  try {
    if (step > 0) {
      for (let i = start; i < end; i += step) await writer.write(buf.subarray(i, Math.min(i + step, end)));
    } else {
      await writer.write(buf.subarray(start, end));
    }
    await writer.close();
  } catch (e) { writeErr = e; }
  await pump;
  if (!out) return { data: null, writeErr, readErr };
  const data = new Uint8Array(out);
  let o = 0;
  for (const c of chunks) { data.set(c, o); o += c.length; }
  return { data, writeErr, readErr };
}

/** Позиция 4-байтового окна (big-endian) со значением sum, ищем с конца. */
function findSumBack(buf, from, limit, sum) {
  const b0 = (sum >>> 24) & 0xff, b1 = (sum >>> 16) & 0xff;
  const b2 = (sum >>> 8) & 0xff, b3 = sum & 0xff;
  for (let i = limit - 4; i >= from; i--) {
    if (buf[i] === b0 && buf[i + 1] === b1 && buf[i + 2] === b2 && buf[i + 3] === b3) return i;
  }
  return -1;
}

/**
 * Tier 1: кормим поток ровно [start, len-feedTailLen) одним куском.
 * Успех (чистое закрытие БЕЗ ошибок + SHA-512 хвоста сошёлся) означает:
 * поток кончился ровно в end, вывод полный, хвост проверен ⇒ region с
 * checked=true (verifyTailAsync пропустит повторную проверку).
 * Хвост всегда в конце файла: hashAt = len-64 — для 64-Б хвоста это
 * streamEnd, для 128-Б (мета-секция + SHA-512) это streamEnd+64; регион
 * tailRegion даёт одинаковый в обоих случаях.
 * @returns {Promise<{data?, region?, junk?}>} junk=true — в поданном куске
 *   оказался мусор после потока (возможно хвост 128 Б ⇒ пробуем len-128).
 */
async function tryTailCandidate(buf, start, feedTailLen) {
  const end = buf.length - feedTailLen;
  if (end <= start + 2) return {};
  const r = await dsInflateRange(buf, start, end, 0);
  if (!r.data || r.writeErr || r.readErr) return { junk: true };
  const hashAt = buf.length - 64;
  const withSalt = new Uint8Array(hashAt + SALT85.length);
  withSalt.set(buf.subarray(0, hashAt), 0);
  withSalt.set(new Uint8Array(SALT85), hashAt);
  const expect = await sha512Async(withSalt);
  const tail = buf.subarray(hashAt, hashAt + 64);
  let ok = tail.length === 64;
  for (let ix = 0; ok && ix < 64; ix++) if (tail[ix] !== expect[ix]) ok = false;
  if (!ok) return {};   // обрыв потока / нет хвоста / хвост повреждён ⇒ tier 2
  const region = { withSalt, tail };
  // checked — служебный флаг для verifyTailAsync; non-enumerable, чтобы форма
  // возврата читателя совпадала с синхронным readNativeB3d.
  Object.defineProperty(region, 'checked', { value: true, enumerable: false });
  return { data: r.data, region };
}

/**
 * Tier 2: полный диапазон порциями + Adler-32 распакованных данных.
 * Adler-32 = последние 4 байта zlib-потока ⇒ backward-поиск даёт streamEnd.
 * Не найден (обрыв, потерян вывод Chromium) ⇒ inflateSync: байт-в-байт
 * поведение readNativeB3d, в том числе частичные данные обрезанных файлов.
 * Замечание: поиск с конца может промахнуться (~10^-8 на файл), если мусор
 * после потока содержит те же 4 байта Adler — тогда хвост не сошётся и файл
 * упадёт с «хвост SHA-512 не сошёлся» вместо разбора; на боевом корпусе
 * не встречалось.
 */
async function inflateNativeFull(buf, start) {
  const r = await dsInflateRange(buf, start, buf.length, DS_INFLATE_STEP);
  if (r.data) {
    const pos = findSumBack(buf, start, buf.length, adler32(r.data));
    if (pos >= 0) return { data: r.data, streamEnd: pos + 4 };
  }
  const info = inflateSync(buf, start, buf.length);
  return { data: info.data, streamEnd: info.streamEnd };
}

/** Собрать { header, document, tail } из уже распакованных data/region. */
function assembleNative(buf, mark, data, region, opts) {
  if (region && !region.checked && !opts.deferTail) {
    const expect = sha512(region.withSalt);
    let ok = true;
    for (let ix = 0; ix < 64; ix++) {
      if (region.tail[ix] !== expect[ix]) { ok = false; break; }
    }
    if (!ok) throw new Error('native: хвост SHA-512 не сошёлся');
  }
  const hr = new BzReader(buf.subarray(NATIVE_MAGIC.length, mark));
  const header = hr.node(hr.dictionary());
  const dr = new BzReader(data);
  // Ветка Undo — читаем байты, но объекты не создаём (как в readNativeB3d).
  const document = dr.node(dr.dictionary(), SKIP_BRANCHES);
  return { header, document, tail: region };
}

/**
 * Асинхронный вариант readNativeB3d: инфлейт payload через
 * DecompressionStream вместо JS-инфлейта. Контракт тот же
 * ({ header, document, tail }); без DecompressionStream — fallback на
 * синхронный readNativeB3d (inflateSync).
 */
export async function readNativeB3dAsync(buf, opts = {}) {
  buf = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  for (let ix = 0; ix < NATIVE_MAGIC.length; ix++) {
    if (buf[ix] !== NATIVE_MAGIC[ix]) throw new Error('native: это не BZ85-файл');
  }
  let mark = -1;
  outer: for (let ix = NATIVE_MAGIC.length; ix <= buf.length - BODY_MARKER.length; ix++) {
    for (let j = 0; j < BODY_MARKER.length; j++) {
      if (buf[ix + j] !== BODY_MARKER[j]) continue outer;
    }
    mark = ix;
    break;
  }
  if (mark < 0) throw new Error('native: нет маркера тела');
  if (typeof DecompressionStream !== 'function') return readNativeB3d(buf, opts);
  const start = mark + BODY_MARKER.length;
  // Tier 1: хвост 64 Б ( бо́льшая часть корпуса ), затем 128 Б после мусорной
  // ошибки подачи до len-64 (мета-секция попадает в кусок ⇒ «junk»).
  const t1 = await tryTailCandidate(buf, start, 64);
  if (t1.region) return assembleNative(buf, mark, t1.data, t1.region, opts);
  if (t1.junk) {
    const t1b = await tryTailCandidate(buf, start, 128);
    if (t1b.region) return assembleNative(buf, mark, t1b.data, t1b.region, opts);
  }
  // Tier 2: общий путь — Adler-32 по выходу DS.
  const info = await inflateNativeFull(buf, start);
  const streamEnd = info.streamEnd >= 0 ? info.streamEnd : buf.length;
  if (streamEnd < mark) throw new Error('native: файл обрезан');
  return assembleNative(buf, mark, info.data, tailRegion(buf, streamEnd), opts);
}

/** Мета вьюера из документа нативного потока — записи в форме scanViewerMeta. */
function nativeMetaEntries(document) {
  const mg = kid(document, 'ViewerMeta');
  const out = [];
  for (const e of (mg && mg.kids) || []) {
    if (e.tag !== TAG_GROUP) continue;
    const entry = {};
    const u = kidv(e, 'Uid');
    if (u === undefined || u === null || !Number.isFinite(Number(u))) continue;
    entry.uid = Number(u);
    const sup = kidv(e, 'Suppressed');
    if (sup) entry.suppressed = String(sup);
    const sk = kidv(e, 'Sketch');
    if (sk) entry.sketch = String(sk);
    const el = kidv(e, 'Elastic');
    if (el) entry.elastic = String(el);
    const sc = kidv(e, 'Scheme');
    if (sc) entry.scheme = String(sc);
    const vis = kidv(e, 'Visible');
    if (Number(vis) === 0) entry.visible = 0;
    const mc = kidv(e, 'MatColor');
    if (mc) entry.matColor = String(mc);
    out.push(entry);
  }
  return out;
}

/** Прочитать нативный .b3d → модель вьюера { model } (для открытия во вьювере). */
/**
 * Проверить хвост нативного .b3d через WebCrypto (нативно).
 *
 * JS-реализация SHA-512 на BigInt считала хвост файла в 80 МБ около 28 секунд;
 * WebCrypto — доли секунды. Синхронный путь (readB3dSync) остаётся на JS.
 */
export async function verifyTailAsync(region) {
  if (!region) return true;
  if (region.checked) return true;   // хвост уже проверен при поиске streamEnd (§tryTailCandidate)
  const expect = await sha512Async(region.withSalt);
  for (let ix = 0; ix < 64; ix++) {
    if (region.tail[ix] !== expect[ix]) {
      const e = new Error('native: хвост SHA-512 не сошёлся');
      e.fatal = true;                 // это НЕ «файл не нативный» — падать надо сразу
      throw e;
    }
  }
  return true;
}

export function nativeToViewerModel(buf, opts = {}) {
  const { header, document, tail } = readNativeB3d(buf, opts);
  return nativeModelFromParts(header, document, tail, opts);
}

/** Асинхронный вариант nativeToViewerModel (§readNativeB3dAsync, инфлейт DS). */
export async function nativeToViewerModelAsync(buf, opts = {}) {
  const { header, document, tail } = await readNativeB3dAsync(buf, opts);
  return nativeModelFromParts(header, document, tail, opts);
}

function nativeModelFromParts(header, document, tail, opts) {
  const warnings = [];
  const ulog = opts.unknownLog || null;      // журнал неизвестных сущностей
  const fileName = opts.fileName || '';
  // имя изделия из Article.Name (или ModelParams)
  const article = kid(header, 'Article');
  const name = (article && kidv(article, 'Name')) || kidv(kid(document, 'ModelParams'), 'Name') || '';

  // FurnList: FastID → def (отверстия в рамке блока Присадки)
  const defsByFast = new Map();
  const furn = kid(document, 'FurnList');
  if (furn) for (const def of furn.kids) defsByFast.set(kidv(def, 'FastID'), def);

  const modelNode = kid(document, 'Model');
  if (!modelNode) throw new Error('native: в документе нет Model');
  const root = { type: 'root', name, pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [], visible: 1 };
  const stats = { panels: 0, cuts: 0, nodes: 0, fasteners: 0, holes: 0, butts: 0, bodies: 0, errors: [] };

  // Присадки собираем в два прохода: сперва узлы, потом отверстия (нужны
  // мировые рамки панелей для перевода в СК панели).
  const holders = [];   // { node(viewer), blockWorld }

  const quatOfTrans = (tr) => {
    if (!tr) return { x: 0, y: 0, z: 0, w: 1 };
    return { x: num(kidv(tr, 'Rx')), y: num(kidv(tr, 'Ry')), z: num(kidv(tr, 'Rz')), w: num(kidv(tr, 'Rw'), 1) };
  };
  const posOfTrans = (tr) => {
    if (!tr) return { x: 0, y: 0, z: 0 };
    return { x: num(kidv(tr, 'X')), y: num(kidv(tr, 'Y')), z: num(kidv(tr, 'Z')) };
  };

  const buildPanel = (obj, blockWorld) => {
    const node = {
      type: 'panel',
      name: kidv(obj, 'Name') || '',
      artPos: kidv(obj, 'ArtPos'),
      // uid в нативе = ID Obj (нумерация writer'а); старые uid не выживают —
      // это свойство нативного контракта
      uid: num(kidv(obj, 'ID')),
      desig: kidv(obj, 'Des') || undefined,
      pos: posOfTrans(kid(obj, 'Trans')),
      quat: quatOfTrans(kid(obj, 'Trans')),
      // цвет объекта — поле Color записи (в Базисе дефолт 0x1FFFFFFF)
      color: num(kidv(obj, 'Color'), DEFAULT_COLOR),
      // «тип изделия» объекта (FurnType) — в Базисе он СВОЙ у каждого объекта
      ...(kidv(obj, 'FurnType') ? { furnType: String(kidv(obj, 'FurnType')) } : {}),
      gsize: { x: 0, y: 0, z: num(kidv(obj, 'Thick'), 16) },
      visible: visOf(obj),
      panel: {
        thickness: num(kidv(obj, 'Thick'), 16),
        // MtWidth — ширина материала (рулонные материалы, «Коврик
        // противоскользящий 480*1»): поле стоит между Mat и Thick, Базис
        // пишет его только когда материал имеет ширину (эталон NOR518
        // uid 15049: MtWidth=480, Thick=1; листовые панели поля не имеют).
        ...(kid(obj, 'MtWidth') ? { matWidth: num(kidv(obj, 'MtWidth')) } : {}),
        mat: (kidv(obj, 'Mat') || '').split('\r')[0] || undefined,
        matArt: (kidv(obj, 'Mat') || '').split('\r')[1] || undefined,
        // FrontFace в Базисе: 0 — HighZ, 1 — LowZ, 2 — «не назначено».
        // Поля нет ⇒ 2 (выгрузка Базиса пишет front=«2»).
        front: num(kidv(obj, 'FrontFace'), 2),
        // TexDir (0 none/1 horiz/2 vert/3 custom, домен fto*); Базис не пишет
        // поле при None — отсутствие читаем как 0 (рендер без поворота, как
        // и tex=1: u вдоль X панели).
        tex: (() => {
          const td = kid(obj, 'TexDir') ? Math.trunc(num(kidv(obj, 'TexDir'), 0)) : 0;
          return td >= 0 && td <= 3 ? td : 0;
        })(),
        contour: primsToContour(kidv(obj, 'Contour')) || { ccw: true, elems: [] },
        cuts: [],
        butts: [],
        holes: [],
      },
      children: [],
    };
    const cont = kid(obj, 'Contour');
    if (cont) {
      const prims = decodeBlob(cont.v);
      if (prims) {
        const ext = elemExtent(node.panel.contour);
        if (ext) {
          node.gsize.x = Math.round((ext.x1 - ext.x0) * 1000) / 1000;
          node.gsize.y = Math.round((ext.y1 - ext.y0) * 1000) / 1000;
        }
      }
    }
    const butts = kid(obj, 'Butts');
    if (butts) {
      for (const bt of butts.kids) {
        const rawMat = kidv(bt, 'Mat') || '';
        const cut = rawMat.search(/[\r\n]/);
        node.panel.butts.push({
          mat: cut < 0 ? rawMat : rawMat.substring(0, cut),
          matArt: cut < 0 ? undefined : rawMat.substring(cut + 1),
          sign: kidv(bt, 'Sign') || '',
          thick: num(kidv(bt, 'Thick')),
          width: num(kidv(bt, 'Width'), -1),
          elem: num(kidv(bt, 'Elem')),
          over: num(kidv(bt, 'Overhung')),
          allow: num(kidv(bt, 'Allowance')),
          clip: !!num(kidv(bt, 'Clip')),
          cutIndex: num(kidv(bt, 'CutIndex'), -1),
        });
        stats.butts++;
      }
    }
    const cuts = kid(obj, 'Cuts');
    if (cuts) {
      for (const cn of cuts.kids) {
        const prof = primsToContour(kidv(cn, 'Contour'));
        const traj = primsToContour(kidv(cn, 'Trajectory'));
        let w = 0, d = 0;
        if (prof) {
          const ext = elemExtent(prof);
          if (ext) { w = ext.x1 - ext.x0; d = ext.y1 - ext.y0; }
        }
        // Thickness > 0 (карман Type2) — это глубина: она и есть d, а не
        // вертикальный габарит профиля (у круга D20 он тоже 20)
        const thickN = num(kidv(cn, 'Thickness'));
        if (thickN > 0) d = thickN;
        node.panel.cuts.push({
          name: kidv(cn, 'Name') || '',
          sign: kidv(cn, 'Sign') || '',
          w: Math.round(w * 1000) / 1000,
          d: Math.round(d * 1000) / 1000,
          type: String(num(kidv(cn, 'Type'))),
          thick: num(kidv(cn, 'Thickness')),
          // Front в нативе — пустой узел с тегом-значением: 1 = front(0), 2 = back(1);
          // старый bool (тег 3) — прежние наши записи
          front: (kid(cn, 'Front') || {}).tag === 2 ? 1 : num(kidv(cn, 'Front')) ? 1 : 0,
          traj: traj || null,
          prof: prof || null,
        });
        stats.cuts++;
      }
    }
    stats.panels++;
    return node;
  };

  const buildHolder = (obj, blockWorld) => {
    const def = defsByFast.get(kidv(obj, 'FastID'));
    // журнал: поля def FurnList вне известных перечислений (§unknown-log L6/L18:
    // RTTI LibKernel3D — TFastenerDatumMode 0..7 fdm*, TParamFastType 0..14 pft*;
    // на корпусе 664 файлов на чтение отверстий не влияют)
    if (ulog && def) {
      const dm = num(kidv(def, 'DatumMode'), 1);
      if (dm < 0 || dm > 7) ulog.add('defField', 'DatumMode=' + dm, { file: fileName, name: kidv(obj, 'Name') || '', parent: 'FurnList' });
      const ptv = kidv(def, 'ParamType');
      const pt = num(ptv);
      if (ptv !== undefined && ptv !== null && !(pt >= 0 && pt <= 14)) {
        ulog.add('defField', 'ParamType=' + JSON.stringify(ptv), { file: fileName, name: kidv(obj, 'Name') || '', parent: 'FurnList' });
      }
    }
    const rawName = kidv(obj, 'Name') || '';
    const m = /^Присадка \[(.*)\]$/.exec(rawName);
    const fname = (m && m[1]) || rawName;
    const node = {
      type: 'fastener',
      name: fname,
      pos: posOfTrans(kid(obj, 'Trans')),
      quat: quatOfTrans(kid(obj, 'Trans')),
      uid: num(kidv(obj, 'ID')),
      color: num(kidv(obj, 'Color'), DEFAULT_COLOR),
      ...(kidv(obj, 'FurnType') ? { furnType: String(kidv(obj, 'FurnType')) } : {}),
      salonType: num(kidv(obj, 'SalonType'), 0),
      visible: visOf(obj),
      children: [],
    };
    // DatumMode крепежа — из справочника формы (FurnList): 1/2/3 (Базис).
    if (def) node.fastDatum = num(kidv(def, 'DatumMode'), 1);
    // Габарит ТЕЛА ФОРМЫ (Min/Max справочника) — в СК крепежа: это и есть
    // локальный габарит крепежа (выгрузка Базиса: gmin=«0;-4;-4» gmax=«50;4;4»).
    if (def) {
      const mn = { x: num(kidv(def, 'MinX')), y: num(kidv(def, 'MinY')), z: num(kidv(def, 'MinZ')) };
      const mx = { x: num(kidv(def, 'MaxX')), y: num(kidv(def, 'MaxY')), z: num(kidv(def, 'MaxZ')) };
      node.fastBox = { min: mn, max: mx };
    }
    const holes = [];
    if (def) {
      const hg = kid(def, 'Holes');
      for (const h of (hg && hg.kids) || []) {
        holes.push({
          x: num(kidv(h, 'X')), y: num(kidv(h, 'Y')), z: num(kidv(h, 'Z')),
          dx: num(kidv(h, 'DirX')), dy: num(kidv(h, 'DirY')), dz: num(kidv(h, 'DirZ')),
          r: num(kidv(h, 'Radius')),
          depth: num(kidv(h, 'Depth')),
          mode: num(kidv(h, 'DrillMode')) === 1 ? 1 : 2,
        });
        stats.holes++;
      }
    }
    node._defHoles = holes;       // в СК datum присадки (контракт Базиса)
    holders.push(node);
    stats.fasteners++;
    return node;
  };

  const buildObjImpl = (obj, blockWorld) => {
    const t = num(kidv(obj, 'Type'));
    if (t === 4002) return buildPanel(obj, blockWorld);
    if (t === 3001) return buildHolder(obj, blockWorld);
    // параметрическая сборка фурнитуры (10001): контейнер с Objs из
    // importmesh-деталей (10000) — направляющие, силовые механизмы, замки.
    // Anim (ось движения, редко) — проносим сырым поддеревом для round-trip.
    if (t === 10001) {
      const tr = kid(obj, 'Trans');
      const animGroup = kid(obj, 'Anim');
      const node = {
        type: 'paramasm',
        uid: num(kidv(obj, 'ID')),
        name: kidv(obj, 'Name') || '',
        pos: posOfTrans(tr),
        quat: quatOfTrans(tr),
        animRaw: animGroup || null,
        anim: parseAnimGroup(animGroup),
        visible: visOf(obj),
        children: [],
      };
      const world = { pos: node.pos, quat: node.quat };
      const objs = kid(obj, 'Objs');
      if (objs) {
        for (const c of objs.kids) {
          const child = buildObj(c, composeWorld(blockWorld, world));
          if (child) node.children.push(child);
        }
      }
      stats.nodes++;
      return node;
    }
    // importmesh (10000): готовый треугольный меш детали фурнитуры (TriData).
    // Геометрия парсится для рендера, сырой блоб хранится для записи
    // байт-в-байт (§b3d/tridata.js — формат по эталону LTVDFG659).
    if (t === 10000) {
      const tr = kid(obj, 'Trans');
      const matRaw = String(kidv(obj, 'Mat') || '');
      const mParts = matRaw.split('\r');
      const blob = kidv(obj, 'TriData');
      let mesh = blob && blob.length > 155 ? parseTriData(blob) : null;
      if ((!mesh || !mesh.nTri) && blob && blob.length > 155) {
        // тело не парсится (чужая ветка сериализации, напр. ver=4/22) — берём
        // хвостовую секцию записей 112 байт: узел остаётся в модели с частичным
        // мешем, сырой блоб всё равно пишется байт-в-байт
        mesh = parseTriDataTail(blob);
        if (mesh && mesh.nTri) {
          if (ulog) ulog.add('nativeType', '10000-unparsed', { file: fileName, name: kidv(obj, 'Name') || '', ver: mesh.ver, nTri: mesh.nTri, parent: blockWorld && blockWorld.blockName ? blockWorld.blockName : 'Model' });
        }
      }
      if (!mesh || !mesh.nTri) {
        if (ulog) ulog.add('nativeType', blob ? '10000-unparsed' : '10000-empty', { file: fileName, name: kidv(obj, 'Name') || '', parent: blockWorld && blockWorld.blockName ? blockWorld.blockName : 'Model' });
        return null;
      }
      const body = { tris: mesh.tris, norms: mesh.norms, blobRaw: blob, nTri: mesh.nTri, ...(mesh.partial ? { partial: true } : {}) };
      // Edges — чёткие рёбра меша (§b3d/tridata.js parseTriEdges): сырой блоб
      // обязателен для записи байт-в-байт, пары точек — для рендера
      const eblob = kidv(obj, 'Edges');
      if (eblob) {
        body.edgesRaw = eblob;
        const eparse = parseTriEdges(eblob);
        const segs = eparse ? edgeSegments(eparse.edges) : null;
        if (segs) body.edgesSeg = segs;
      }
      if (mParts[0]) body.mat = mParts[0];
      if (mParts[1]) body.matArt = mParts[1];
      const ext = triExtent(mesh.tris);
      // Габарит узла = bbox вершин TriData в ЛСК узла: нативная запись Obj/10000
      // полей Min/Max не несёт (проверено uid 62266 MEBCOM1169: только Type/ID/
      // Trans/Params/Mat/TriData/Edges), и bbox вершин совпадает с эталонными
      // gmin/gmax Базиса на всех 84 importmesh MEBCOM1169. gmin/gmax обязаны
      // быть ПАРОЙ: localBox в src/scripts/api/model.js использует их только
      // при `node.gmin && node.gmax`, иначе откат к «0;0;0..0;0;16».
      const node = {
        type: 'importmesh',
        name: kidv(obj, 'Name') || '',
        uid: num(kidv(obj, 'ID')),
        pos: posOfTrans(tr),
        quat: quatOfTrans(tr),
        body,
        gmin: ext ? ext.gmin : undefined,
        gmax: ext ? { x: ext.gmin.x + ext.gsize.x, y: ext.gmin.y + ext.gsize.y, z: ext.gmin.z + ext.gsize.z } : undefined,
        gsize: ext ? ext.gsize : undefined,
        visible: visOf(obj),
        children: [],
      };
      stats.nodes++;
      stats.bodies++;
      return node;
    }
    // контейнеры: блок (1005), сборка (4001), КОМПЛЕКТ фурнитуры (4004) —
    // asmkit несёт Objs из крепежей (3001) с собственными FastID; без ветки
    // комплекты направляющих пропадали целиком (×692 по корпусу)
    if (t === 1005 || t === 4001 || t === 4004 || t === 1002) {
      // Anim (анимация дверей) — прямая группа узла Obj; сырое поддерево
      // проносим для round-trip (animRaw), поля — для script API
      // (HasAnimation/Animation, src/scripts/api/model.js).
      const animGroup = kid(obj, 'Anim');
      const node = {
        // 1002 «слой» (CLASS_TYPES шаблонного пути): контейнер верхнего
        // уровня с блоками 1005 и размерами 9000 внутри («Низ левый», …)
        type: t === 1005 ? 'block' : t === 4001 ? 'asm' : t === 4004 ? 'asmkit' : 'layer',
        // uid обязателен: без него выделение из дерева не находит объект
        // (objByUid), а поиск предков (findParent/snapTargetsFor) зацикливается
        // на 'undefined' — нативные блоки без uid подвешивали перенос фурнитуры
        uid: num(kidv(obj, 'ID')),
        name: kidv(obj, 'Name') || '',
        ...(kidv(obj, 'ArtPos') !== undefined ? { artPos: kidv(obj, 'ArtPos') } : {}),
        ...(kidv(obj, 'Des') ? { desig: kidv(obj, 'Des') } : {}),
        pos: posOfTrans(kid(obj, 'Trans')),
        quat: quatOfTrans(kid(obj, 'Trans')),
        color: num(kidv(obj, 'Color'), DEFAULT_COLOR),
        ...(kidv(obj, 'FurnType') ? { furnType: String(kidv(obj, 'FurnType')) } : {}),
        // salonType — только у структурных и фурнитурных узлов (в Базисе у
        // слоёв и рамок такого признака нет, и выгрузка его не пишет).
        // Тип берём из кода записи: `node` тут ещё в литерале (TDZ).
        salonType: SALON_TYPES.has(t === 1005 ? 'block' : t === 4001 ? 'asm' : t === 4004 ? 'asmkit' : 'layer')
          ? num(kidv(obj, 'SalonType'), 0) : '',
        animRaw: animGroup || null,
        anim: parseAnimGroup(animGroup),
        visible: visOf(obj),
        children: [],
      };
      const world = {
        pos: node.pos,
        quat: node.quat,
      };
      const objs = kid(obj, 'Objs');
      if (objs) {
        for (const c of objs.kids) {
          const child = buildObj(c, composeWorld(blockWorld, world));
          if (child) node.children.push(child);
        }
      }
      stats.nodes++;
      return node;
    }
    // профили (2004, extrusion) и тела по траектории (2001, trajbody):
    // Contour — сечение (blob 0x10/0x11/0x12), для 2001 ещё Trajectory;
    // Thickness у 2004 — длина протяжки; Mat — «имя\rартикул»
    if (t === 2004 || t === 2001) {
      const tr = kid(obj, 'Trans');
      const matRaw = kidv(obj, 'Mat') || '';
      const mParts = matRaw.split('\r');
      const body = {};
      // Ширина материала (MtWidth → body.matWidth; выгрузка matWidth идёт
      // через API MaterialWidth → src/scripts/api/model.js). Поле есть у
      // профилей 2004 (409 из 1226 узлов) и у тел по траектории 2001
      // (LMRF191D1: 10/10 узлов, MtWidth=10000 совпадает с эталоном).
      // Без поля свойство не задаём — API отдаёт undefined, выгрузка не
      // пишет matWidth (не выдумываем отсутствующие значения).
      const mtWidth = kidv(obj, 'MtWidth');
      if (mtWidth !== undefined) body.matWidth = num(mtWidth);
      if (t === 2004) {
        const contour = primsToContour(kidv(obj, 'Contour'));
        if (!contour || !contour.elems.length) {
          if (ulog) ulog.add('nativeType', '2004-empty', { file: fileName, name: kidv(obj, 'Name') || '', parent: blockWorld && blockWorld.blockName ? blockWorld.blockName : 'Model' });
          return null;
        }
        body.contour = contour;
        body.thick = num(kidv(obj, 'Thickness'), 16);
      } else {
        const prof = primsToContour(kidv(obj, 'Contour'));
        const traj = primsToContour(kidv(obj, 'Trajectory'));
        if (!prof || !prof.elems.length || !traj || !traj.elems.length) {
          if (ulog) ulog.add('nativeType', '2001-empty', { file: fileName, name: kidv(obj, 'Name') || '', parent: blockWorld && blockWorld.blockName ? blockWorld.blockName : 'Model' });
          return null;
        }
        body.prof = prof;
        body.traj = traj;
      }
      if (mParts[0]) body.mat = mParts[0];
      if (mParts[1]) body.matArt = mParts[1];
      // ArtPos/Des/Color — поля записи тела (эталон MEBCOM1217: у extrusion
      // artPos/desig есть, color бывает 0 — «Демпфер», «Штанга»). Читаем только
      // при наличии, чтобы round-trip не добавлял пустых полей.
      const artPos = kidv(obj, 'ArtPos');
      const desig = kidv(obj, 'Des');
      const color = kidv(obj, 'Color');
      // ccw line-профилей extrusion (REA 21.12, поле исправлено): инверсия
      // детерминирована полем ArtPos, НЕ «Scheme» — «Scheme» в первом отчёте
      // REA — артефакт сдвига имён +10 при разборе BZ85-потока через
      // parseRecords (records.js), где ArtPos (словарь idx 74) читается как
      // «Scheme» (idx 84). Правило по 12 эталонным файлам: ArtPos="3"/"4"
      // И контур line-only (все элементы — линии) → ccw = ИНВЕРСИЯ знака
      // площади (TP=12/12 на LPPF012OBR, FP=0). Line+arc записи с ArtPos 3/4
      // инверсию НЕ делают (LMRF191D1 16 + NOR475 4 — 20/20 совпадают без
      // инверсии). Контуры-окружности решены тегами блоба — условие line-only
      // их исключает. Инверсия применяется к ИСТИННОМУ знаку — body.contour.ccw
      // только что посчитан contourCcw по true chain (со всеми микросегментами).
      // Флаг ccwInverted нужен API IsCounterClockWise
      // (src/scripts/api/contour.js): тот считает ориентацию заново тем же
      // contourCcw и XOR-ит флаг с ИСТИННЫМ знаком, а не с наивным — поэтому
      // ридер и API дают одинаковый ответ и на микроконтурах (NOR518).
      if (t === 2004 && body.contour && (String(artPos) === '3' || String(artPos) === '4')
        && body.contour.elems.every((e) => e.t === 'line')) {
        body.contour.ccw = !body.contour.ccw;
        body.contour.ccwInverted = true;
      }
      const node = {
        type: t === 2004 ? 'extrusion' : 'trajbody',
        name: kidv(obj, 'Name') || '',
        ...(artPos !== undefined && artPos !== null ? { artPos } : {}),
        ...(desig ? { desig } : {}),
        uid: num(kidv(obj, 'ID')),
        pos: posOfTrans(tr),
        quat: quatOfTrans(tr),
        ...(color !== undefined ? { color: num(color) } : {}),
        body,
        visible: visOf(obj),
        children: [],
      };
      stats.nodes++;
      stats.bodies++;
      return node;
    }
    // CSG-булева операция (1004): «Объединение тел» (CSGType=1) / «Вычитание
    // тел» (нет CSGType). Операнды — дети Objs (профили 2004, вложенные 1004).
    // Булевы вычисления — этап BREP; пока дети строятся по отдельности,
    // тип операции и Params (User/Var) переживают round-trip.
    if (t === 1004) {
      const tr = kid(obj, 'Trans');
      const node = {
        type: 'csg',
        uid: num(kidv(obj, 'ID')),
        name: kidv(obj, 'Name') || '',
        pos: posOfTrans(tr),
        quat: quatOfTrans(tr),
        csgType: kidv(obj, 'CSGType') ? 1 : 0,
        paramsRaw: kid(obj, 'Params') || null,
        visible: visOf(obj),
        children: [],
      };
      const world = { pos: node.pos, quat: node.quat };
      const objs = kid(obj, 'Objs');
      if (objs) {
        for (const c of objs.kids) {
          const child = buildObj(c, composeWorld(blockWorld, world));
          if (child) node.children.push(child);
        }
      }
      stats.nodes++;
      stats.bodies++;
      return node;
    }
    // limits (1001): габаритная рамка — чертёжное тело с явными габаритами
    // Width/Height/Depth и позой Trans (тот же узел, что даёт шаблонный
    // путь через limitsDims; рисует build.js → draftGeometry, базовый слой)
    if (t === 1001) {
      const tr = kid(obj, 'Trans');
      const node = {
        type: 'limits',
        name: kidv(obj, 'Name') || '',
        uid: num(kidv(obj, 'ID')),
        pos: posOfTrans(tr),
        quat: quatOfTrans(tr),
        gsize: {
          x: num(kidv(obj, 'Width')),
          y: num(kidv(obj, 'Height')),
          z: num(kidv(obj, 'Depth')),
        },
        body: {
          w: num(kidv(obj, 'Width')),
          h: num(kidv(obj, 'Height')),
          d: num(kidv(obj, 'Depth')),
        },
        draft: 'limits',
        // цвет рамки (косметика) — переживает round-trip
        color: num(kidv(obj, 'Color'), DEFAULT_COLOR),
        visible: visOf(obj),
        children: [],
      };
      stats.nodes++;
      return node;
    }
    // --- чертёжные и служебные тела (замер корпуса report5, §drawing-entities;
    // в нативных записях поля ЯВНЫЕ — по имени, не по позиции) ---
    // 9000 «Размер»: Size/Length/Value (+TextOffset/SignOffset — сырьём в body
    // для записи), тот же узел, что даёт шаблонный sizeDims
    if (t === 9000) {
      const node = {
        type: 'size3d',
        name: kidv(obj, 'Name') || '',
        uid: num(kidv(obj, 'ID')),
        pos: posOfTrans(kid(obj, 'Trans')),
        quat: quatOfTrans(kid(obj, 'Trans')),
        color: num(kidv(obj, 'Color'), 16711680),
        body: {
          size: num(kidv(obj, 'Size')),
          len: num(kidv(obj, 'Length')),
          val: num(kidv(obj, 'Value'), num(kidv(obj, 'Size'))),
        },
        draft: 'size3d',
        visible: visOf(obj),
        children: [],
      };
      if (kid(obj, 'TextOffset')) node.body.textOffset = num(kidv(obj, 'TextOffset'));
      if (kid(obj, 'SignOffset')) node.body.signOffset = num(kidv(obj, 'SignOffset'));
      stats.nodes++;
      return node;
    }
    // 8001 «Отрезок»: две точки Pos1/Pos2 (под-объекты x/y/z)
    if (t === 8001) {
      const pt = (key) => {
        const p = kid(obj, key);
        return { x: num(kidv(p, 'x')), y: num(kidv(p, 'y')), z: num(kidv(p, 'z')) };
      };
      const node = {
        type: 'line3d',
        name: kidv(obj, 'Name') || '',
        uid: num(kidv(obj, 'ID')),
        pos: posOfTrans(kid(obj, 'Trans')),
        quat: quatOfTrans(kid(obj, 'Trans')),
        color: num(kidv(obj, 'Color'), 48751),
        body: { line: { p1: pt('Pos1'), p2: pt('Pos2') } },
        draft: 'line3d',
        visible: visOf(obj),
        children: [],
      };
      stats.nodes++;
      return node;
    }
    // 8100 «Текст»/контуры (в корпусе и «Петли»): единственный blob Contour
    if (t === 8100) {
      const contour = primsToContour(kidv(obj, 'Contour'));
      if (!contour || !contour.elems.length) {
        if (ulog) ulog.add('nativeType', '8100-empty', { file: fileName, name: kidv(obj, 'Name') || '', parent: blockWorld && blockWorld.blockName ? blockWorld.blockName : 'Model' });
        return null;
      }
      const node = {
        type: 'contour3d',
        name: kidv(obj, 'Name') || '',
        uid: num(kidv(obj, 'ID')),
        pos: posOfTrans(kid(obj, 'Trans')),
        quat: quatOfTrans(kid(obj, 'Trans')),
        color: num(kidv(obj, 'Color'), DEFAULT_COLOR),
        body: { contour },
        draft: 'contour3d',
        visible: visOf(obj),
        children: [],
      };
      stats.nodes++;
      return node;
    }
    // 6000 «Параллельная линия»: геометрии в файле нет (pos+quat) —
    // build.js рисует линию вдоль локальной Z по габариту модели
    if (t === 6000) {
      const node = {
        type: 'auxline',
        name: kidv(obj, 'Name') || '',
        uid: num(kidv(obj, 'ID')),
        pos: posOfTrans(kid(obj, 'Trans')),
        quat: quatOfTrans(kid(obj, 'Trans')),
        color: num(kidv(obj, 'Color'), DEFAULT_COLOR),
        visible: visOf(obj),
        children: [],
      };
      stats.nodes++;
      return node;
    }
    // 2002 «Вращение»: тело вращения — профиль Contour вокруг оси
    // (Mat/MtWidth); рендер — build.js → bodyMesh('rotbody') LatheGeometry
    if (t === 2002) {
      const contour = primsToContour(kidv(obj, 'Contour'));
      if (!contour || !contour.elems.length) {
        if (ulog) ulog.add('nativeType', '2002-empty', { file: fileName, name: kidv(obj, 'Name') || '', parent: blockWorld && blockWorld.blockName ? blockWorld.blockName : 'Model' });
        return null;
      }
      const matRaw = kidv(obj, 'Mat') || '';
      const body = { contour, mtWidth: num(kidv(obj, 'MtWidth'), 1) };
      if (matRaw.split('\r')[0]) body.mat = matRaw.split('\r')[0];
      if (matRaw.split('\r')[1]) body.matArt = matRaw.split('\r')[1];
      const node = {
        type: 'rotbody',
        name: kidv(obj, 'Name') || '',
        uid: num(kidv(obj, 'ID')),
        pos: posOfTrans(kid(obj, 'Trans')),
        quat: quatOfTrans(kid(obj, 'Trans')),
        body,
        typeCode: 2002,
        visible: visOf(obj),
        children: [],
      };
      stats.nodes++;
      stats.bodies++;
      return node;
    }
    // 3000 «Отверстие»: тело-отверстие X/Y/Z + DirX..Z + Radius/Depth + Mat;
    // рисуем каркас (два круга по оси) — draftGeometry('hole')
    if (t === 3000) {
      const node = {
        type: 'hole',
        name: kidv(obj, 'Name') || '',
        uid: num(kidv(obj, 'ID')),
        pos: posOfTrans(kid(obj, 'Trans')),
        quat: quatOfTrans(kid(obj, 'Trans')),
        color: num(kidv(obj, 'Color'), 65280),
        body: {
          x: num(kidv(obj, 'X')), y: num(kidv(obj, 'Y')), z: num(kidv(obj, 'Z')),
          dir: [num(kidv(obj, 'DirX')), num(kidv(obj, 'DirY')), num(kidv(obj, 'DirZ'))],
          r: num(kidv(obj, 'Radius')),
          depth: num(kidv(obj, 'Depth')),
          mat: kidv(obj, 'Mat') || '',
        },
        draft: 'hole',
        visible: visOf(obj),
        children: [],
      };
      stats.nodes++;
      return node;
    }
    // 8002 «Обозначение отверстия»: маркер-окружность радиуса Radius
    if (t === 8002) {
      const node = {
        type: 'holedes',
        name: kidv(obj, 'Name') || '',
        uid: num(kidv(obj, 'ID')),
        pos: posOfTrans(kid(obj, 'Trans')),
        quat: quatOfTrans(kid(obj, 'Trans')),
        color: num(kidv(obj, 'Color'), 8388608),
        body: { r: num(kidv(obj, 'Radius')) },
        draft: 'holedes',
        visible: visOf(obj),
        children: [],
      };
      stats.nodes++;
      return node;
    }
    // 999 «Гнутая» (TExtrusionBody, старый код экструзии): как 2004, но
    // порядок полей иной (Mat/Thickness/Contour/ClipPlanes/MatThick) —
    // typeCode несёт исходный код класса для writer'а
    if (t === 999) {
      const contour = primsToContour(kidv(obj, 'Contour'));
      if (!contour || !contour.elems.length) {
        if (ulog) ulog.add('nativeType', '999-empty', { file: fileName, name: kidv(obj, 'Name') || '', parent: blockWorld && blockWorld.blockName ? blockWorld.blockName : 'Model' });
        return null;
      }
      const matRaw = kidv(obj, 'Mat') || '';
      const body = { contour, thick: num(kidv(obj, 'Thickness'), 16) };
      if (matRaw.split('\r')[0]) body.mat = matRaw.split('\r')[0];
      if (matRaw.split('\r')[1]) body.matArt = matRaw.split('\r')[1];
      if (kid(obj, 'MatThick')) body.matThick = num(kidv(obj, 'MatThick'));
      if (kid(obj, 'ClipPlanes')) body.clipPlanes = true;
      const node = {
        type: 'extrusion',
        name: kidv(obj, 'Name') || '',
        uid: num(kidv(obj, 'ID')),
        pos: posOfTrans(kid(obj, 'Trans')),
        quat: quatOfTrans(kid(obj, 'Trans')),
        body,
        typeCode: 999,
        visible: visOf(obj),
        children: [],
      };
      stats.nodes++;
      stats.bodies++;
      return node;
    }
    // 4006 «паз_двп» (паз по траектории): Contour+Trajectory внутри
    // под-объекта GrooveParams; тот же узел bodyMesh('groove'/'trajbody'),
    // что и у 2001 — typeCode несёт код класса
    if (t === 4006) {
      const gp = kid(obj, 'GrooveParams');
      const prof = primsToContour(kidv(gp, 'Contour'));
      const traj = primsToContour(kidv(gp, 'Trajectory'));
      if (!prof || !prof.elems.length || !traj || !traj.elems.length) {
        if (ulog) ulog.add('nativeType', '4006-empty', { file: fileName, name: kidv(obj, 'Name') || '', parent: blockWorld && blockWorld.blockName ? blockWorld.blockName : 'Model' });
        return null;
      }
      const matRaw = kidv(obj, 'Mat') || '';
      const body = { prof, traj };
      if (matRaw.split('\r')[0]) body.mat = matRaw.split('\r')[0];
      if (matRaw.split('\r')[1]) body.matArt = matRaw.split('\r')[1];
      // MtWidth — ширина материала (аналогично 2001/2004).
      const mtWidth = kidv(obj, 'MtWidth');
      if (mtWidth !== undefined) body.matWidth = num(mtWidth);
      const gname = kidv(gp, 'GrooveName');
      const gsign = kidv(gp, 'GrooveSign');
      if (gname !== undefined || gsign !== undefined) {
        body.groove = { gname: gname || '', gsign: gsign || '' };
      }
      const node = {
        type: 'groove',
        name: kidv(obj, 'Name') || '',
        uid: num(kidv(obj, 'ID')),
        pos: posOfTrans(kid(obj, 'Trans')),
        quat: quatOfTrans(kid(obj, 'Trans')),
        body,
        typeCode: 4006,
        visible: visOf(obj),
        children: [],
      };
      stats.nodes++;
      stats.bodies++;
      return node;
    }
    // limits и прочее — не несём в дерево вьюера;
    // в журнал — тип и имя, чтобы такие сущности попадали в исследование
    if (ulog) {
      ulog.add('nativeType', String(t), {
        file: fileName,
        name: kidv(obj, 'Name') || '',
        parent: blockWorld && blockWorld.blockName ? blockWorld.blockName : 'Model',
      });
    }
    return null;
  };

  // Флаги Базиса — поле BazisFlags записи Obj (битовая маска). Замер корпуса
  // (все .b3d со stage model.xml, нативный ридер, REA): бит 1 (значение 2)
  // ⇔ estimate=0, бит 2 (4) ⇔ cutting=0, бит 3 (8) ⇔ cnc=0, бит 4 (16) ⇔
  // docs=0 — 488 узлов TP / 0 FP / 0 FN (fastener=2 ×277, extrusion/trajbody=30
  // ×208, panel=4/6, блок=1/64/96/97/98/108/110/…; у est=1 узлов бит 1 не стоит никогда). Геттеры UseIn* в src/scripts/api/model.js читают те же биты
  // (прокси «потомок CSG» удалён: он давал 0 там, где в эталоне флаги 1 —
  // LERCOM1059, операнды CSG без поля BazisFlags). Узел БЕЗ поля BazisFlags
  // ⇒ флаги true (дефолт Базиса). Сырое значение храним в node.bazisFlags —
  // нативный writer пишет его обратно (см. bazisFlagsField), патч-путь
  // сохранения держит verbatim.
  const buildObj = (obj, blockWorld) => {
    const node = buildObjImpl(obj, blockWorld);
    if (node) {
      const bf = kid(obj, 'BazisFlags');
      if (bf) {
        node.bazisFlags = num(bf.v, 0);
        if (node.bazisFlags & 2) node.useInEstimate = false;
        if (node.bazisFlags & 4) node.useInCutting = false;
        if (node.bazisFlags & 8) node.useInCnc = false;
        if (node.bazisFlags & 16) node.useInDocs = false;
      }
    }
    return node;
  };

  for (const c of modelNode.kids) {
    const child = buildObj(c, IDENTITY_POSE);
    if (child) root.children.push(child);
  }

  // --- мировые рамки дерева (root = ноль документа) ---
  const setP2 = (node, parent) => { node._parent = parent; for (const c of node.children || []) setP2(c, node); };
  setP2(root, null);
  const worldByNode = new Map();
  const walkW = (node, pw) => {
    const w = composeWorld(pw, { pos: node.pos, quat: node.quat });
    worldByNode.set(node, w);
    for (const c of node.children || []) walkW(c, w);
  };
  walkW(root, IDENTITY_POSE);

  // --- отверстия Присадок: ДВИЖОК СВЕРЛЕНИЯ (тот же, что в шаблонном пути —
  // adapter.js drillHoles, сверен с model.xml на корпусе 100 %). def Holes =
  // форма сверления {x,y,z,Dir,Radius,Depth,DrillMode} — те же поля, что у
  // детали формы из каталога; fast.drill — как есть (СК крепежа = datum).
  // Прежняя эвристика «первая панель блока Присадки» с break теряла 2/3
  // отверстий и не знала грань входа/зеркальные пары (LERCOM1059: 42 панели
  // с отверстиями из 144 у движка).
  const panelList = [];
  const fastParts = [];
  const walkP = (node) => {
    const w = worldByNode.get(node);
    if (node.type === 'panel' && node.panel && w) {
      panelList.push({ node, q: q4(w.quat), p: [P(w.pos, 0), P(w.pos, 1), P(w.pos, 2)] });
    }
    for (const c of node.children || []) walkP(c);
  };
  walkP(root);
  for (const holder of holders) {
    const hw = worldByNode.get(holder);
    const drill = [];
    (holder._defHoles || []).forEach((h, partIndex) => {
      let axis = -1, sign = 1;
      for (let ix = 0; ix < 3; ix++) {
        if (Math.abs([h.dx, h.dy, h.dz][ix]) > 0.5) { axis = ix; sign = [h.dx, h.dy, h.dz][ix] > 0 ? 1 : -1; break; }
      }
      drill.push({ x: h.x, y: h.y, z: h.z, r: h.r, depth: h.depth, axis, sign, mode: h.mode });
      // деталь формы для движка: позиция в мире присадки + флаги направления
      if (hw && holder.uid !== undefined) {
        fastParts.push({
          uid: holder.uid,
          name: holder.name,
          partIndex,
          part: { x: h.x, y: h.y, z: h.z, flags: [h.dx, h.dy, h.dz], r: h.r, depth: h.depth, mode: h.mode },
          p: quatRot(q4(hw.quat), [h.x, h.y, h.z]).map((v, ix) => v + P(hw.pos, ix)),
          q: q4(hw.quat),
          p0: [P(hw.pos, 0), P(hw.pos, 1), P(hw.pos, 2)],
        });
      }
    });
    holder.fast = { mat: holder.name, art: '', drill };
    if (holder.fastBox) holder.fast.box = holder.fastBox;
    delete holder._defHoles;
  }
  if (fastParts.length && panelList.length) {
    drillHoles(panelList, fastParts, opts.drillRules);
    stats.holes = panelList.reduce((s, pl) => s + ((pl.node.panel.holes || []).length), 0);
  }
  // служебные ссылки не сериализуем
  const strip = (node) => { delete node._parent; for (const c of node.children || []) strip(c); };
  strip(root);

  // мета вьюера: suppressed/эскизы/эластичность/схемы/видимость/matColor
  applyMetaEntries(nativeMetaEntries(document), root);

  // article — та же форма, что у шаблонного readHeaderArticle: {name, order,
  // fileType} + code/shortSign (поля TFurnArticleB нативного Article)
  const order = (article && kidv(article, 'OrderName')) || name;
  const ftype = (article && kidv(article, 'FileType'));
  const artCode = (article && kidv(article, 'Code')) || '';
  const artSign = (article && kidv(article, 'ShortSign')) || '';
  // Корневая модель — сборочная единица (asmUnit=1 в выгрузке Базиса) только
  // у файлов-проектов: в header'е у них есть Article → ExtraInfo → Drawings
  // (проверено 12/12 по корпусу эталонов; у файлов-изделий Drawings нет).
  const artExtra = article && kid(article, 'ExtraInfo');
  const rootAsmUnit = !!(artExtra && kid(artExtra, 'Drawings'));
  const model = {
    file: opts.file || '',
    rootAsmUnit,
    article: {
      name,
      order,
      // тип изделия — из ExtraInfo заголовка (в Базисе общий для модели)
      ...(article && kidv(article, 'ExtraInfo') ? { furnType: String(kidv(article, 'ExtraInfo')) } : {}),
      // поля OrderName в файле не было — order синтезирован из имени
      ...(!(article && kidv(article, 'OrderName')) ? { _orderSynthetic: true } : {}),
      fileType: ftype === undefined || ftype === null ? '1' : String(ftype),
      ...(artCode ? { code: String(artCode) } : {}),
      ...(artSign ? { shortSign: String(artSign) } : {}),
    },
    stats: { errors: [], panels: stats.panels, cuts: stats.cuts, nodes: stats.nodes, fasteners: stats.fasteners, holes: stats.holes, butts: stats.butts, bodies: stats.bodies },
    root,
  };
  return { model, warnings, tail };
}

/** composeWorld(a, b) = a ∘ b (сначала b, потом a). */
function composeWorld(a, b) {
  const q = quatMul(q4(a.quat), q4(b.quat));
  const p = quatRot(q4(a.quat), [b.pos.x, b.pos.y, b.pos.z]).map((v, ix) => v + P(a.pos, ix));
  return { pos: { x: p[0], y: p[1], z: p[2] }, quat: { x: q[0], y: q[1], z: q[2], w: q[3] } };
}
