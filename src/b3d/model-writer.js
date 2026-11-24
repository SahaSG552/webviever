// src/b3d/model-writer.js — модель вьюера → файл .b3d.
//
// Раскладка записей повторяет порядковые роли, которые читает roles.js:
//   панель   — код класса 4002, имя, артикул, uid, группа позиции (Rx,Ry,Rz +
//              кватернион), материал, толщина, front/tex, контур (blob),
//              контейнер операций (пазы), список кромок;
//   крепёж   — код класса 3001, имя, uid, позиция, хеш-ссылка на форму;
//   форма    — хеш, имя, группа Scale с деталями (позиция, флаги осей, радиус,
//              глубина, режим сверления) — каталог сверления в ветке корня;
//   корень   — ребёнок № 4 — ветка модели (инвариант контейнера XBS).
//
// При наличии шаблона незнакомые записи не теряются: чертёжные сущности
// (limits/size3d/auxline/…) и служебные ветки корня переносятся как есть;
// блоки с панелями не копируются — панели пишутся плоско, иначе были бы дубли.

import { encodeBlob, elemsToPrims, writeB3d } from './writer.js';
import { journalRecord } from './journal.js';
import { writeTemplateB3d } from './template-save.js';
import { SEED_B3D } from './seed.js';
import { parseContainer } from './container.js';
import { inflateSync } from './inflate.js';
import { parseRecords } from './records.js';
import { quatMul, quatRot, quatArr } from './xform.js';
import { classCodeOf } from './roles.js';

const PANEL_CLASS_CODE = 4002;
const FASTENER_CLASS_CODE = 3001;
const MODEL_ROOT_INDEX = 4;

function num(v, d = 0) { const n = Number(v); return Number.isFinite(n) ? n : d; }
function str(v) { return v === undefined || v === null ? '' : String(v); }

/** Группа позиции: 3 координаты + 4 компонента кватерниона (порядок стабилен). */
function posGroup(node, world) {
  const p = (world && world.pos) || node.pos || {};
  const q = (world && world.quat) || node.quat || {};
  return {
    name: 'Pos',
    type: 0,
    kids: [
      { name: 'Rx', type: 5, v: num(p.x) },
      { name: 'Ry', type: 5, v: num(p.y) },
      { name: 'Rz', type: 5, v: num(p.z) },
      { name: 'Qx', type: 5, v: num(q.x) },
      { name: 'Qy', type: 5, v: num(q.y) },
      { name: 'Qz', type: 5, v: num(q.z) },
      { name: 'Qw', type: 5, v: num(q.w, 1) },
    ],
  };
}

function thicknessOf(node) {
  const p = node.panel || {};
  if (typeof p.thickness === 'number' && Number.isFinite(p.thickness) && p.thickness > 0) return p.thickness;
  if (node.gsize && typeof node.gsize.z === 'number' && node.gsize.z > 0) return node.gsize.z;
  return 16;
}

/** Под-объект параметров паза: u8 ptype, строки, шесть float'ов, строка .frw. */
function paramsRecord(c) {
  /* Параметры лежат на самом пазе (так их отдаёт ридер, adapter.js → cut.*),
     вложенный `params` — если кто-то собрал паз вручную; он приоритетнее. */
  const p = Object.assign({
    ptype: c.ptype, pname: c.pname, psign: c.psign, signformula: c.signformula,
    d: c.d, w: c.w, off: c.off, off2: c.off2, ang: c.ang, r: c.r, frag: c.frag,
  }, c.params || {});
  const has = p.ptype !== undefined || p.pname || p.psign || p.signformula
    || p.d || p.w || p.off || p.off2 || p.ang || p.r || p.frag;
  if (!has) return null;
  return {
    name: 'Params',
    type: 0,
    kids: [
      { name: 'Type', type: 3, v: num(p.ptype) & 0xff },
      { name: 'Name', type: 6, v: str(p.pname) },
      { name: 'Sign', type: 6, v: str(p.psign) },
      { name: 'SignFormula', type: 6, v: str(p.signformula !== undefined ? p.signformula : p.psign) },
      { name: 'Depth', type: 5, v: num(p.d) },
      { name: 'Width', type: 5, v: num(p.w) },
      { name: 'Offset', type: 5, v: num(p.off) },
      { name: 'Offset2', type: 5, v: num(p.off2) },
      { name: 'Angle', type: 5, v: num(p.ang) },
      { name: 'Radius', type: 5, v: num(p.r) },
      ...(p.frag ? [{ name: 'Frag', type: 6, v: str(p.frag) }] : []),
    ],
  };
}

/** Операция паза: имя, знак, u8-тип, f64-толщина, bool-признак лицевой стороны. */
function cutRecord(c) {
  const kids = [];
  if (c.name) kids.push({ name: 'Name', type: 6, v: str(c.name) });
  if (c.sign) kids.push({ name: 'Color', type: 6, v: str(c.sign) });
  kids.push({ name: 'Type', type: 3, v: num(c.type) & 0xff });
  kids.push({ name: 'Thick', type: 5, v: num(c.thick) });
  kids.push({ name: 'Front', type: c.front ? 2 : 1 });
  const params = paramsRecord(c);
  if (params) kids.push(params);
  const prof = elemsToPrims((c.prof || {}).elems);
  if (prof.length) kids.push({ name: 'Prof', type: 7, raw: encodeBlob(prof) });
  const traj = elemsToPrims((c.traj || {}).elems);
  if (traj.length) kids.push({ name: 'Traj', type: 7, raw: encodeBlob(traj) });
  return { name: str(c.name) || 'Cut', type: 0, kids };
}

/** Кромка: две строки (марка\арт и знак) + числа [толщина][ширина][элемент][over][allow]. */
function buttRecord(b) {
  const mat = str(b.mat);
  const art = b.matArt ? str(b.matArt) : '';
  return {
    name: 'Butt',
    type: 0,
    kids: [
      { name: 'Material', type: 6, v: art ? `${mat}\r${art}` : mat },
      { name: 'Sign', type: 6, v: str(b.sign) },
      { name: 'Thick', type: 5, v: num(b.thick) },
      { name: 'Width', type: 5, v: num(b.width, -1) },
      { name: 'Elem', type: 4, v: num(b.elem) | 0 },
      { name: 'Over', type: 3, v: num(b.over) & 0xff },
      { name: 'Allow', type: 3, v: num(b.allow) & 0xff },
      { name: 'Clip', type: b.clip ? 2 : 1 },
      // E5: грань кромки. Без неё после save→load кромка выреза становится
      // кромкой наружного периметра (cutIndex=-1).
      { name: 'CutIndex', type: 4, v: num(b.cutIndex, -1) | 0 },
    ],
  };
}

/**
 * Панель в запись .b3d.
 * front/tex: поле отсутствует ⇒ default (2 / 0). Носитель front читается по
 * значениям {0,1}, tex — по {1,2}; tex=1 кодируется угловым маркером π/2
 * (docs/agents/front-tex.md), поэтому u8-носитель tex пишется только для 2.
 */
function panelRecord(node, uid, world) {
  const p = node.panel || {};
  const kids = [
    { name: 'Holes', type: 4, v: PANEL_CLASS_CODE },
    { name: 'Name', type: 6, v: str(node.name) },
  ];
  if (node.artPos !== undefined && node.artPos !== null && node.artPos !== '') {
    kids.push({ name: 'ArtPos', type: 6, v: str(node.artPos) });
  }
  kids.push({ name: 'Obj', type: 4, v: uid });
  kids.push(posGroup(node, world));
  /* Материал панели — полное имя «Имя\rАртикул», как у кромки (buttRecord):
     .b3d-ридер сам делит строку по первому \r (roles.edgeOf → matSplit,
     adapter.js → splitNameArt), поэтому артикул панели не должен теряться.
     `mat` без перевода строки ⇒ пишем только наименование. */
  const mat = str(p.mat);
  const art = str(p.matArt);
  kids.push({ name: 'Mat', type: 6, v: art && !/[\r\n]/.test(mat) ? `${mat}\r${art}` : mat });
  kids.push({ name: 'Height', type: 5, v: thicknessOf(node) });
  // ПОРЯДОК: tex — ДО front (в корпусе tex сериализуется раньше front, и
  // носители выбираются по позиции: front — самый поздний, tex — самый ранний).
  const tex = num(p.tex, 0);
  if (tex === 1) kids.push({ name: 'TexAngle', type: 5, v: Math.PI / 2 });
  else if (tex === 2) kids.push({ name: 'Tex', type: 3, v: 2 });
  const front = num(p.front, 2);
  if (front === 0 || front === 1) kids.push({ name: 'Front', type: 3, v: front });
  const prims = elemsToPrims((p.contour || {}).elems);
  if (prims.length) kids.push({ name: 'Contour', type: 7, raw: encodeBlob(prims) });
  const cuts = (p.cuts || []).map(cutRecord);
  if (cuts.length) kids.push({ name: 'Operations', type: 0, kids: cuts });
  const butts = (p.butts || []).map(buttRecord);
  if (butts.length) kids.push({ name: 'Butts', type: 0, kids: butts });
  return { name: str(node.name) || 'Panel', type: 0, kids };
}

/** Деталь формы сверления: позиция в СК крепежа, флаги осей, радиус, глубина, режим. */
function partRecord(d) {
  const axis = d.axis === undefined || d.axis === null ? -1 : num(d.axis);
  const sign = num(d.sign, 1) < 0 ? -1 : 1;
  const flags = [0, 0, 0];
  if (axis >= 0 && axis <= 2) flags[axis] = sign;
  return {
    name: 'Part',
    type: 0,
    kids: [
      { name: 'Rx', type: 5, v: num(d.x) },
      { name: 'Ry', type: 5, v: num(d.y) },
      { name: 'Rz', type: 5, v: num(d.z) },
      { name: 'Fx', type: 4, v: flags[0] },
      { name: 'Fy', type: 4, v: flags[1] },
      { name: 'Fz', type: 4, v: flags[2] },
      { name: 'R', type: 5, v: num(d.r) },
      { name: 'Depth', type: 5, v: num(d.depth) },
      { name: 'Mode', type: 3, v: num(d.mode) & 0xff },
    ],
  };
}

/** Хеш-ссылка на форму: большое число, уникальное внутри файла. */
function formHash(parts, salt) {
  let h = 0x811c9dc5 ^ salt;
  for (const d of parts) {
    for (const v of [d.x, d.y, d.z, d.r, d.depth, d.axis, d.sign, d.mode]) {
      h ^= Math.round(num(v) * 1000);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  h = h & 0x3fffffff;
  return h > 1000 ? h : h + 1000000000;
}

/** Запись формы каталога сверления: хеш, имя, группа Scale с деталями. */
function formRecord(name, hash, parts) {
  return {
    name: 'Form',
    type: 0,
    kids: [
      { name: 'Weight', type: 4, v: hash },
      { name: 'Name', type: 6, v: str(name) },
      { name: 'Scale', type: 0, kids: parts.map(partRecord) },
    ],
  };
}

/** Крепёж: код класса 3001, имя, uid, позиция, хеш-ссылка на форму. */
function fastenerRecord(node, uid, hash, world) {
  const kids = [
    { name: 'Holes', type: 4, v: FASTENER_CLASS_CODE },
    { name: 'Name', type: 6, v: str(node.name) },
  ];
  if (node.artPos !== undefined && node.artPos !== null && node.artPos !== '') {
    kids.push({ name: 'ArtPos', type: 6, v: str(node.artPos) });
  }
  kids.push({ name: 'Obj', type: 4, v: uid });
  kids.push(posGroup(node, world));
  if (hash) kids.push({ name: 'Weight', type: 4, v: hash });
  return { name: str(node.name) || 'Fastener', type: 0, kids };
}

/**
 * Детали формы крепежа в записи. В `.b3d` это `f.drill` (ось+знак), в
 * model.xml — `f.holes` (вектор направления dx/dy/dz), в модели, прочитанной
 * из .b3d, — снова `f.drill`, но с флагами осей (`flags: [Fx,Fy,Fz]`, как их
 * отдаёт каталог форм roles.js). Приводим к общему виду {x,y,z,r,depth,axis,sign,mode}.
 */
function drillDetails(node) {
  const f = (node && node.fast) || {};
  const list = Array.isArray(f.drill) ? f.drill : (Array.isArray(f.holes) ? f.holes : []);
  return list.map((d) => {
    if (d.axis !== undefined || d.sign !== undefined) return d;
    // каталог форм: флаги осей [X,Y,Z] — активна ровно одна
    if (Array.isArray(d.flags)) {
      const ax = d.flags.findIndex((v) => Math.abs(num(v)) > 0.5);
      if (ax >= 0) {
        return {
          x: num(d.x), y: num(d.y), z: num(d.z),
          r: num(d.r), depth: num(d.depth),
          axis: ax, sign: num(d.flags[ax]) < 0 ? -1 : 1,
          mode: num(d.mode),
        };
      }
    }
    const ax = Math.abs(d.dx) >= Math.abs(d.dy) && Math.abs(d.dx) >= Math.abs(d.dz) ? 0
      : Math.abs(d.dy) >= Math.abs(d.dz) ? 1 : 2;
    const sign = (ax === 0 ? d.dx : ax === 1 ? d.dy : d.dz) < 0 ? -1 : 1;
    return {
      x: num(d.x), y: num(d.y), z: num(d.z),
      r: num(d.r, num(d.d) / 2), depth: num(d.depth),
      axis: ax, sign, mode: num(d.mode),
    };
  });
}

/**
 * МИРОВЫЕ трансформы узлов дерева — как их считает adapter.js при чтении.
 *
 * В дереве вьюера панели и крепёжи лежат внутри блоков (мебельных узлов) с
 * собственными поворотами, а .b3d пишет плоско: ветка модели ⇒ панели/крепёж
 * напрямую. Значит в файл надо писать МИРОВЫЕ координаты, иначе крепёж
 * «уезжает» из своей панели и сверление не попадает в контур.
 *
 * Формулы — ровно те, что в adapter.js (build):
 *   q = quatMul(parentQ, quat(node));
 *   p = quatRot(parentQ, pos(node)) + parentP;
 * Старт — единичный трансформ (дети ветки модели в adapter считаются от него).
 */
function worldTransforms(root) {
  const map = new Map();
  const walk = (node, parentQ, parentP) => {
    if (!node || typeof node !== 'object') return;
    const q = quatMul(parentQ, quatArr(node.quat));
    const lp = node.pos || {};
    const p = quatRot(parentQ, [num(lp.x), num(lp.y), num(lp.z)]).map((v, i) => v + parentP[i]);
    map.set(node, {
      pos: { x: p[0], y: p[1], z: p[2] },
      quat: { x: q[0], y: q[1], z: q[2], w: q[3] },
    });
    for (const c of node.children || []) walk(c, q, p);
  };
  for (const c of (root && root.children) || []) walk(c, [0, 0, 0, 1], [0, 0, 0]);
  return map;
}

/** Все панели и крепёжи дерева (DFS, в порядке дерева). */
export function collectObjects(root) {
  const panels = [];
  const fasteners = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.panel && node.panel.contour) panels.push(node);
    else if (node.type === 'fastener' || (node.fast && node.fast.drill)) fasteners.push(node);
    for (const c of node.children || []) walk(c);
  };
  walk(root);
  return { panels, fasteners };
}

/**
 * Модель → дерево записей XBS.
 * @param {object} model {root, file, article}
 * @returns {{roots: Array, panelCount: number, fastenerCount: number, forms: number}}
 */
/**
 * Ветка Front из исходного .b3d. В ней лежит журнал операций
 * (`CuttingInfo`), который БаЗИС показывает в истории. Сохраняем его и
 * дописываем записи текущей сессии — по структуре, снятой с боевых файлов:
 *   Rw (u8), Prop (bool), name, Radius (пользователь), Axis (автор),
 *   F2649732 (u64), для отмены — Owner (u8).
 */
function templateFront(template) {
  if (!template || !template.length) return null;
  try {
    const c = parseContainer(template);
    const payload = inflateSync(template, c.payloadStart, c.payloadEnd).data;
    const root = parseRecords(payload).roots[0];
    return (root && root.kids || []).find(k => k.name === 'Front') || null;
  } catch (e) {
    return null;
  }
}

/**
 * Незнакомые записи исходного .b3d, которые writer не синтезирует:
 *   model — габаритные рамки, вспомогательные линии, профили/тела и т.п.;
 *   root  — служебные ветки корня (кроме Version/Materials/Header/Model,
 *           Front и DrillMode — последние две обновляются отдельно).
 * Без этого правка одной панели теряла чертёжные сущности и тела.
 */
/** Есть ли в поддереве панель/крепёж (тогда блок нельзя копировать целиком). */
function hasModelObject(rec) {
  const stack = [rec];
  while (stack.length) {
    const r = stack.pop();
    if (!r) continue;
    const cc = classCodeOf(r);
    if (cc === PANEL_CLASS_CODE || cc === FASTENER_CLASS_CODE) return true;
    for (const k of r.kids || []) stack.push(k);
  }
  return false;
}

function templateExtras(template) {
  const out = { modelOrder: [], root: [] };
  if (!template || !template.length) return out;
  try {
    const c = parseContainer(template);
    const payload = inflateSync(template, c.payloadStart, c.payloadEnd).data;
    const root = parseRecords(payload).roots[0];
    if (!root || !root.kids) return out;
    const branch = root.kids[MODEL_ROOT_INDEX];
    for (const rec of (branch && branch.kids) || []) {
      const cc = classCodeOf(rec);
      if (cc === PANEL_CLASS_CODE) out.modelOrder.push({ kind: 'panel' });
      else if (cc === FASTENER_CLASS_CODE) out.modelOrder.push({ kind: 'fastener' });
      else if (!hasModelObject(rec)) out.modelOrder.push({ kind: 'extra', rec });
      // Блок с панелями не копируем: writer всё равно пишет панели плоско,
      // иначе после сохранения получились бы дубли (блок + новая панель).
    }
    for (let i = MODEL_ROOT_INDEX + 1; i < root.kids.length; i++) {
      const rec = root.kids[i];
      if (rec && (rec.name === 'Front' || rec.name === 'DrillMode')) continue;
      out.root.push(rec);
    }
  } catch (e) { /* повреждённый шаблон — пишем без extras */ }
  return out;
}

/** Собрать ветку модели в порядке шаблона: панели/крепёж — новые, прочее — как было. */
function mergeModelKids(order, panelRecs, fastenerRecs) {
  const out = [];
  let pi = 0, fi = 0;
  for (const item of order || []) {
    if (item.kind === 'panel') {
      if (pi < panelRecs.length) out.push(panelRecs[pi++]);
    } else if (item.kind === 'fastener') {
      if (fi < fastenerRecs.length) out.push(fastenerRecs[fi++]);
    } else {
      out.push(item.rec);
    }
  }
  while (pi < panelRecs.length) out.push(panelRecs[pi++]);
  while (fi < fastenerRecs.length) out.push(fastenerRecs[fi++]);
  return out;
}

export { journalRecord };

/** Добавить/обновить Front/CuttingInfo, не меняя индекс ветки модели. */
function appendHistoryJournal(kids, opts) {
  const entries = Array.isArray(opts.journal) ? opts.journal : [];
  const front = templateFront(opts.template);
  if (!front && !entries.length) return;
  const target = front || { name: 'Front', type: 0, kids: [] };
  let ci = target.kids.find(k => k.name === 'CuttingInfo');
  if (!ci) {
    ci = { name: 'CuttingInfo', type: 0, kids: [] };
    target.kids.push(ci);
  }
  if (entries.length) ci.kids = (ci.kids || []).concat(entries.map(journalRecord));
  kids.push(target);
}

export function modelToRecords(model, opts = {}) {
  const root = (model && model.root) || null;
  const { panels, fasteners } = collectObjects(root);
  const world = worldTransforms(root);
  let uid = 1000;
  const nextUid = (node) => {
    const v = Number(node && node.uid);
    if (Number.isFinite(v) && v > 0) return Math.trunc(v);
    uid += 1;
    return uid;
  };

  const panelRecs = [];
  const fastenerRecs = [];
  const forms = [];
  const formHashes = new Map();
  for (const node of panels) panelRecs.push(panelRecord(node, nextUid(node), world.get(node)));
  for (const node of fasteners) {
    const parts = drillDetails(node).filter((d) => num(d.r) > 0 && Math.abs(num(d.depth)) > 0);
    let hash = 0;
    if (parts.length) {
      const key = parts.map((d) => [d.x, d.y, d.z, d.r, d.depth, d.axis, d.sign, d.mode].map((v) => num(v)).join(',')).join(';');
      hash = formHashes.get(key);
      if (!hash) {
        hash = formHash(parts, forms.length + 1);
        formHashes.set(key, hash);
        forms.push(formRecord(node.name || 'Form', hash, parts));
      }
    }
    fastenerRecs.push(fastenerRecord(node, nextUid(node), hash, world.get(node)));
  }
  // Незнакомые записи шаблона: сохраняем как есть, а не теряем при правке.
  const extras = templateExtras(opts.template);
  const modelKids = mergeModelKids(extras.modelOrder, panelRecs, fastenerRecs);

  const branch = { name: 'Model', type: 0, kids: modelKids };
  const article = (model && model.article) || {};
  const header = {
    name: 'Header',
    type: 0,
    kids: [
      { name: 'Name', type: 6, v: str((opts.header && opts.header.name) || article.name || model.name || 'Model') },
      { name: 'Desig', type: 6, v: str(article.code || article.desig || '') },
    ],
  };
  const kids = [
    { name: 'Version', type: 3, v: 0 },
    { name: 'Version', type: 3, v: 0 },
    { name: 'Materials', type: 0, kids: [] },
    header,
    branch,
  ];
  if (forms.length) kids.push({ name: 'DrillMode', type: 0, kids: forms });
  kids.push(...extras.root);
  appendHistoryJournal(kids, opts);
  while (kids.length <= MODEL_ROOT_INDEX) kids.push({ name: 'Fill', type: 3, v: 0 });

  return { roots: [{ name: 'Model', type: 0, kids }], panelCount: panels.length, fastenerCount: fasteners.length, forms: forms.length };
}

/**
 * Модель → байты файла .b3d.
 * @param {object} model модель вьюера {root, file, article}
 * @param {object} [opts] {template} — исходный файл, чью шапку сохраняем
 * @returns {{bytes: Uint8Array, panelCount: number, fastenerCount: number, forms: number}}
 */
/** Есть ли в модели пазы/кромки — данные, которых нет в эталонной схеме. */
function hasRichGeometry(root) {
  let found = false;
  const walk = (n) => {
    if (found || !n) return;
    if (n.type === 'panel') {
      const p = n.panel || {};
      if ((p.cuts && p.cuts.length) || (p.butts && p.butts.length)) { found = true; return; }
    }
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return found;
}

/**
 * Модель → байты файла .b3d.
 *
 * БЕЗ шаблона пишем поверх эталонной схемы (seed.js): синтезировать имена
 * полей нельзя — Базис связывает их по именам. Схема даёт валидную шапку и
 * контейнер, а панели/крепёж клонируются из неё и патчатся.
 * Пазы/кромки в схеме не представлены; для них сохраняется прежний
 * синтетический путь (данные важнее — такой файл откроет наш вьювер).
 *
 * @param {object} model модель вьюера {root, file, article}
 * @param {object} [opts] {template, header, journal}
 * @returns {{bytes: Uint8Array, panelCount: number, fastenerCount: number, forms: number, legacy?: boolean}}
 */
export function writeModelB3d(model, opts = {}) {
  const seed = !opts.template;
  // Журнал в эталонной схеме писать некуда (нет ветки Front/CuttingInfo),
  // а открываемость файла важнее истории: для seed журнал просто не пишем.
  if (seed && hasRichGeometry(model.root)) {
    const legacy = modelToRecords(model, opts);
    const bytes = writeB3d({ roots: legacy.roots, header: opts.header || {} });
    return {
      bytes,
      panelCount: legacy.panelCount,
      fastenerCount: legacy.fastenerCount,
      forms: legacy.forms,
      legacy: true,
    };
  }
  const template = opts.template || SEED_B3D;
  const headerName = (opts.header && opts.header.name) || opts.headerName
    || (model && model.article && model.article.name)
    || (seed ? 'Модель' : null);
  const res = writeTemplateB3d(model, template, {
    journal: seed ? null : (opts.journal || null),
    headerName,
    seedSchema: seed,
  });
  return {
    bytes: res.bytes,
    panelCount: res.panelCount,
    fastenerCount: res.fastenerCount,
    forms: res.formsAdded || 0,
  };
}
