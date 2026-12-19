// template-save.js — сохранение .b3d ПОВЕРХ исходного контейнера.
//
// Правило совместимости: НЕ пересобирать файл с нуля. Оригинальный payload
// (все ветки корня: DrillMode, Front, Model, служебные поля) остаётся на своих
// местах; меняются только листья записей, соответствующих объектам модели.
// Имена полей тоже оригинальные: Базис связывает свойства по именам, а не по
// порядку, поэтому синтезировать 'Name'/'Mat'/'Height' нельзя.
//
// Хвост файла — SHA-512(тело ‖ salt8), salt из LibKernel3D.dll. Без него
// Базис считает файл повреждённым (проверено на боевых .b3d).

import { parseContainer } from './container.js';
import { inflateSync } from './inflate.js';
import { parseRecords, parsePool } from './records.js';
import { serializeRecordsWithPool, deflateSync, sha512, prefixWithThumb } from './writer.js';
import {
  objectType, childListKid, nameKid, posKid, materialKid, uidOf,
  frontTexCarriers, frontTexOf, edgeListKid, contourBlob, opsKid, edgeOf,
  fastenerCatalog, formPartsOf,
} from './roles.js';
import { journalRecord } from './journal.js';
import { patchViewerMeta } from './viewer-meta.js';
import { SEED_B3D } from './seed.js';
import { findFormCatalog, applyFastenerForm } from './forms.js';
import { contourFromPrims } from './adapter.js';
import { decodeBlob } from './geom.js';
import { patchElasticPlanes } from './elastic.js';
import { quatMul, quatRot, quatArr } from './xform.js';
import { parseHeader, patchHeaderArticle, serializeHeader } from './header.js';

const B3D_SALT = Uint8Array.from([0x8d, 0xba, 0x57, 0x08, 0xcc, 0x5e, 0x4d, 0xfe]);
const MODEL_ROOT_INDEX = 4;

const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const str = (v) => (v === undefined || v === null ? '' : String(v));

function sameBytes(a, b) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function samePrims(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x.t !== y.t) return false;
    for (const k of ['x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r']) {
      if (Math.abs(num(x[k]) - num(y[k])) > 1e-7) return false;
    }
    if (!!x.dir !== !!y.dir) return false;
  }
  return true;
}

/** Строки записи после имени (для artPos/desig — та же роль, что в buildPanel). */
function stringsAfterName(rec) {
  const nk = nameKid(rec);
  const kids = rec.kids || [];
  const from = nk ? kids.indexOf(nk) + 1 : 0;
  return kids.slice(from).filter((k) => k.type === 6);
}

function numericLeafs(rec) {
  return (rec.kids || []).filter((k) => (k.type === 3 || k.type === 4 || k.type === 5 || k.type === 10)
    && typeof k.v === 'number');
}

/** Лист UID (первое числовое поле после имени, исключая позицию). */
function uidKid(rec) {
  const kids = rec.kids || [];
  const nk = nameKid(rec);
  const pk = posKid(rec);
  const start = nk ? kids.indexOf(nk) + 1 : 0;
  for (let i = start; i < kids.length; i++) {
    const k = kids[i];
    if (k === pk || k === nk) continue;
    if (k.type === 4 && typeof k.v === 'number') return k;
  }
  return null;
}

function patchPos(rec, node, world) {
  const pk = posKid(rec);
  if (!pk || !node.pos) return;
  // Ридер берёт позу из первых 3 чисел группы, кват — из последних 4
  // (roles.js → posComponents/quatOf). Патчим так же: всего до 7 полей.
  const src = (world && world.pos) || node.pos;
  const q = (world && world.quat) || node.quat || { x: 0, y: 0, z: 0, w: 1 };
  const fields = (pk.kids || []).filter((k) => (k.type === 5 || k.type === 10) && typeof k.v === 'number');
  const vals = [num(src.x), num(src.y), num(src.z), num(q.x), num(q.y), num(q.z), num(q.w, 1)];
  for (let i = 0; i < Math.min(7, fields.length); i++) {
    // Адаптер округляет ПОЗИЦИЮ до 3 знаков — расхождение в пределах 0.001
    // у первых трёх полей это округление, исходное НЕ перезаписываем.
    // Кватернион ридер не округляет: любое расхождение — реальная поза
    // (бывают компоненты ~0.00015 у поворотов из Базиса), пропуск давать
    // нельзя — verifyB3dRoundTrip сверяет кват с допуском 1e-6 (MEBCOM1221,
    // «Крышечка…» uid 824: 0.0001 → 0).
    const eps = i < 3 ? 0.001 : 1e-9;
    if (Math.abs(num(fields[i].v) - vals[i]) > eps) fields[i].v = vals[i];
  }
}

function patchName(rec, node) {
  const nk = nameKid(rec);
  if (!nk) return;
  const old = str(nk.v);
  const base = old.split('\r')[0];
  const wanted = str(node.name);
  if (node.type === 'fastener') {
    if (wanted === base) return;
    const art = node.artPos != null && node.artPos !== '' ? str(node.artPos) : (old.includes('\r') ? old.split('\r')[1] : '');
    nk.v = art ? `${wanted}\r${art}` : wanted;
  } else if (wanted !== old) {
    nk.v = wanted;
  }
}


function patchPanel(rec, node, roots, carriers, seedSchema = false, world) {
  const p = node.panel || {};
  patchName(rec, node);
  patchPos(rec, node, world);

  // artPos / desig — строки после имени; меняем только существующие листья.
  const strings = stringsAfterName(rec);
  const mk = materialKid(rec);
  const numeric = strings.filter((s) => /^-?\d+(\.\d+)?$/.test(String(s.v)) && s !== mk);
  const words = strings.filter((s) => !/^-?\d+(\.\d+)?$/.test(String(s.v)) && s !== mk);
  if (node.artPos != null && node.artPos !== '' && numeric[0]) numeric[0].v = str(node.artPos);
  if (node.desig != null && node.desig !== '') {
    if (numeric[1] && numeric[1] !== mk) numeric[1].v = str(node.desig);
    else if (words[0] && words[0] !== mk) words[0].v = str(node.desig);
  }

  if (mk && p.mat !== undefined) {
    const mat = str(p.mat);
    const art = str(p.matArt);
    const full = art && !/[\r\n]/.test(mat) ? `${mat}\r${art}` : mat;
    if (full !== String(mk.v || '')) mk.v = full;
  }
  // толщина — первое число 1..200 после материала
  if (mk && p.thickness !== undefined) {
    const kids = rec.kids || [];
    const mi = kids.indexOf(mk);
    for (let i = mi + 1; i < kids.length; i++) {
      const k = kids[i];
      if ((k.type === 5 || k.type === 10) && typeof k.v === 'number' && k.v > 0 && k.v <= 200) {
        if (Math.abs(k.v - num(p.thickness, k.v)) > 1e-6) k.v = num(p.thickness, k.v);
        break;
      }
    }
  }

  patchFrontTex(rec, node, carriers, seedSchema);
  patchContour(rec, node);
  patchCuts(rec, node, roots);
  patchButts(rec, node, roots);
}

function findTexAngle(rec) {
  const mk = materialKid(rec);
  const kids = rec.kids || [];
  const from = mk ? kids.indexOf(mk) + 1 : 0;
  for (let i = from; i < kids.length; i++) {
    const k = kids[i];
    if ((k.type === 5 || k.type === 10) && typeof k.v === 'number'
      && Math.abs(Math.abs(k.v) - Math.PI / 2) < 1e-4) return k;
  }
  return null;
}

function patchFrontTex(rec, node, carriers, seedSchema = false) {
  const p = node.panel || {};
  const cur = frontTexOf(rec, carriers);
  const wantFront = p.front === undefined || p.front === null ? 2 : num(p.front, 2);
  const wantTex = p.tex === undefined || p.tex === null ? 0 : num(p.tex, 0);
  const kids = rec.kids || [];
  const mk = materialKid(rec);
  const insertAt = mk ? kids.indexOf(mk) + 1 : kids.length;
  const byName = (name) => (name ? kids.find((k) => k.name === name && k.type === 3) : null);

  // Носителя front в файле может не быть (default 2) — seed-схема, например.
  // При ненулевом front вставляем u8-носитель после строки материала: Базис
  // читает его ПОЗИЦИОННО (§front-tex), имя — из статистики или 'Front'.
  if (wantFront !== cur.front) {
    const nm = carriers.front || 'Front';
    let leaf = byName(nm);
    if (wantFront === 0 || wantFront === 1) {
      if (leaf) leaf.v = wantFront;
      else kids.splice(insertAt, 0, { name: nm, type: 3, v: wantFront, kids: [] });
    } else if (leaf) {
      kids.splice(kids.indexOf(leaf), 1);
    }
  }
  // Эталонная схема несёт и строковый TexDir, и u8-носитель (DatumMode):
  // пишем в оба, чтобы ориентацию прочитал и Базис, и наш ридер.
  // TexDir в эталонной схеме — артикул-позиция панели (строка-число), а НЕ
  // ориентация: значение принадлежит модели (node.artPos) и писателем не
  // подменяется. Ориентацию несёт u8-носитель / угловой маркер.
  if (wantTex !== cur.tex) {
    // u8-носитель берём, только если статистика файла признала его носителем
    // ОРИЕНТАЦИИ; у эталона поле постоянно (одно значение на все панели) —
    // тогда ориентацию несёт угловой маркер TexAngle ≈ π/2 (его же читает
    // frontTexOf), иначе tex=1 терялся при сохранении модели с нуля.
    const leaf = byName(carriers.tex);
    const angle = findTexAngle(rec);
    // Вырожденный носитель (одно значение на весь файл) не отличит поворот 1
    // от default 0 — дублируем ориентацию угловым маркером.
    const degenerate = !leaf || (carriers.texVals || []).length <= 1;
    const writeAngle = () => {
      if (angle) angle.v = Math.PI / 2;
      else kids.splice(insertAt, 0, { name: 'TexAngle', type: 5, v: Math.PI / 2, kids: [] });
    };
    if (wantTex === 1) {
      if (leaf) leaf.v = 1;
      if (degenerate) writeAngle();
    } else if (wantTex === 2) {
      if (leaf) leaf.v = 2;
      else kids.splice(insertAt, 0, { name: carriers.tex || 'Tex', type: 3, v: 2, kids: [] });
      if (angle) kids.splice(kids.indexOf(angle), 1);
    } else {
      if (leaf) kids.splice(kids.indexOf(leaf), 1);
      if (angle) kids.splice(kids.indexOf(angle), 1);
    }
  }
}

function patchContour(rec, node) {
  const p = node.panel || {};
  const cb = contourBlob(rec);
  if (!cb || !cb.field) return;
  const elems = (p.contour && p.contour.elems) || [];
  if (elems.some((e) => e && e.t === 'list')) return;   // вложенные контуры не выражаются blob'ом
  const prims = elems.length ? elemsToPrimsLocal(elems) : [];
  if (!prims.length) return;
  if (samePrims(cb.prims, prims)) return;
  const fieldRec = (rec.kids || []).find((k) => k.type === 7 && k.name === cb.field);
  if (!fieldRec) return;
  fieldRec.raw = encodeBlobLocal(prims);
}

// encodeBlob/elemsToPrims из writer.js импортируются ниже — локальные ссылки,
// чтобы не дублировать логику (объявлены через function hoisting).
import { encodeBlob, elemsToPrims as elemsToPrimsLocal } from './writer.js';
const encodeBlobLocal = encodeBlob;

/** Под-объект параметров паза — та же структурная эвристика, что cutParams(). */
function paramsRecOf(op) {
  const cands = ((op && op.kids) || []).filter((k) => k.type === 0
    && (k.kids || []).some((x) => x.type === 3 && typeof x.v === 'number'));
  if (!cands.length) return null;
  return cands.find((k) => (k.kids || [])[0] && (k.kids || [])[0].type === 3) || cands[0];
}

function setByNameOrIndex(kids, name, type, value, index) {
  let k = kids.find((x) => x.name === name && (type === undefined || x.type === type));
  if (!k && index !== undefined) {
    const same = kids.filter((x) => type === undefined || x.type === type || (type === 5 && x.type === 10));
    k = same[index];
  }
  if (!k) return;
  if (typeof value === 'number') {
    if (Math.abs(num(k.v) - value) > 1e-9) k.v = value;
  } else if (String(k.v == null ? '' : k.v) !== value) {
    k.v = value;
  }
}

function patchCutParams(op, cut) {
  let pr = paramsRecOf(op);
  const hasNums = ['d', 'w', 'off', 'off2', 'ang', 'r'].some((k) => cut[k] !== undefined && Number(cut[k]));
  const hasStrs = ['pname', 'psign', 'signformula', 'frag'].some((k) => cut[k]);
  if (!pr && (hasNums || hasStrs || cut.ptype)) {
    // Под-объекта параметров нет — синтезируем по схеме §cuts: u8 ptype,
    // строки, затем float-поля (d/w/off/off2/ang/r). Базис читает по
    // позициям/типам (имена per-file), проверено открытием в Базисе.
    pr = {
      name: 'Params', type: 0, kids: [
        { name: 'Type', type: 3, v: num(cut.ptype) & 0xff },
        { name: 'Name', type: 6, v: str(cut.pname) },
        { name: 'Sign', type: 6, v: str(cut.psign) },
        { name: 'SignFormula', type: 6, v: str(cut.signformula !== undefined ? cut.signformula : cut.psign) },
        { name: 'Depth', type: 5, v: num(cut.d) },
        { name: 'Width', type: 5, v: num(cut.w) },
        { name: 'Offset', type: 5, v: num(cut.off) },
        { name: 'Offset2', type: 5, v: num(cut.off2) },
        { name: 'Angle', type: 5, v: num(cut.ang) },
        { name: 'Radius', type: 5, v: num(cut.r) },
      ],
    };
    // В реальных операциях под-объект параметров стоит ПЕРЕД служебным
    // 128-байтовым blob-матрицей (замер корпуса: …,1,0,7(128)); туда и вставляем.
    const okids = op.kids || [];
    const mtx = okids.map((k, i) => (k.type === 7 && k.raw && k.raw.length === 128 ? i : -1))
      .filter((i) => i >= 0).pop();
    if (mtx >= 0) okids.splice(mtx, 0, pr);
    else okids.push(pr);
  }
  if (!pr) return;
  const kids = pr.kids || [];
  // Позиционная схема — ЗЕРКАЛО reader'а (roles.js cutParams): u8-ptype —
  // первый t3; строки ДО первого float — [pname, psign, signformula], строки
  // ПОСЛЕ последнего float — [frag]; float'ы по порядку [d, w, off, off2,
  // ang, r]. Имена полей пофайловые, поиск по имени бьёт мимо (Index — путь
  // фрагмента перезаписывался pname'ом).
  const isF = (k) => (k.type === 5 || k.type === 10) && typeof k.v === 'number';
  const flt = kids.filter(isF);
  const firstF = flt.length ? kids.indexOf(flt[0]) : Infinity;
  const lastF = flt.length ? kids.indexOf(flt[flt.length - 1]) : -Infinity;
  const pre = kids.map((k, i) => ({ k, i })).filter((x) => x.k.type === 6 && x.i < firstF).map((x) => x.k);
  const post = kids.map((k, i) => ({ k, i })).filter((x) => x.k.type === 6 && x.i > lastF).map((x) => x.k);
  const u8k = kids.find((k) => k.type === 3 && typeof k.v === 'number');
  if (cut.ptype !== undefined && u8k && u8k.v !== (num(cut.ptype) & 0xff)) u8k.v = num(cut.ptype) & 0xff;
  const setStrKid = (k, value) => { if (k && String(k.v == null ? '' : k.v) !== value) { k.v = value; k.raw = null; } };
  if (cut.pname !== undefined) setStrKid(pre[0], str(cut.pname));
  if (cut.psign !== undefined) setStrKid(pre[1], str(cut.psign));
  // signformula пишется только когда в файле под него есть третья строка:
  // иначе ридер сам подставляет psign (pre.length > 2 ? pre[2] : psign).
  if (cut.signformula !== undefined && pre.length > 2) setStrKid(pre[2], str(cut.signformula));
  if (cut.frag !== undefined) setStrKid(post[0], str(cut.frag));
  const setNumKid = (k, value) => { if (k && Number.isFinite(value) && Math.abs(num(k.v) - value) > 1e-9) k.v = value; };
  // d/w — только для параметрических типов (3/10): у 1/2 габарит живёт в
  // профиле (reader: cutDims) и по замеру корпуса совпадает с params — запись
  // round3-значений меняла бы файл без правок (float-хвосты 15.999…972).
  const dimsFromProfile = String(cut.ptype) === '1' || String(cut.ptype) === '2';
  if (!dimsFromProfile) {
    setNumKid(flt[0], num(cut.d));
    setNumKid(flt[1], num(cut.w));
  }
  setNumKid(flt[2], num(cut.off));
  setNumKid(flt[3], num(cut.off2));
  setNumKid(flt[4], num(cut.ang));
  setNumKid(flt[5], num(cut.r));
}

function patchCut(op, cut) {
  const kids = op.kids || [];
  const nameField = nameKid(op);
  if (nameField && cut.name !== undefined && String(nameField.v) !== str(cut.name)) nameField.v = str(cut.name);
  const strings = kids.filter((k) => k.type === 6 && k !== nameField);
  if (strings[0] && cut.sign !== undefined && String(strings[0].v) !== str(cut.sign)) strings[0].v = str(cut.sign);
  const u8 = kids.find((k) => k.type === 3 && typeof k.v === 'number');
  if (u8 && cut.type !== undefined && u8.v !== (num(cut.type) & 0xff)) u8.v = num(cut.type) & 0xff;
  const flt = kids.find((k) => (k.type === 5 || k.type === 10) && typeof k.v === 'number');
  if (flt && cut.thick !== undefined && Math.abs(flt.v - num(cut.thick)) > 1e-9) flt.v = num(cut.thick);
  const bool = kids.find((k) => k.type === 1 || k.type === 2);
  if (bool && cut.front !== undefined) {
    const want = !!num(cut.front);
    if ((bool.type === 2) !== want) bool.type = want ? 2 : 1;
  }
  patchCutGeometry(op, cut);
  patchCutParams(op, cut);
}

/** Перекодировать prof/traj паза только если геометрия реально изменилась.
 *  Обе стороны приводятся к одной форме (blob → contour → prims), иначе
 *  нетронутый паз перекодировался бы из-за округлений адаптера. */
function patchCutGeometry(op, cut) {
  // Геометрические blob'ы паза: служебный 128-байтовый (матрица размещения)
  // не кандидат — запись prof/traj в него разрушала бы матрицу у пазов без
  // траектории (reader: prof — ПЕРВЫЙ геометрический blob, traj — второй).
  const blobs = (op.kids || []).filter((k) => k.type === 7 && k.raw && k.raw.length !== 128);
  for (const [key, fieldHint] of [['prof', ['Prof', 'Profile']], ['traj', ['Traj', 'Trajectory']]]) {
    const c = cut[key];
    const elems = (c && c.elems) || [];
    if (!elems.length) continue;
    const rec = blobs.find((b) => fieldHint.includes(b.name))
      || (key === 'prof' ? blobs[0] || null : blobs[1] || null);
    if (!rec) continue;
    const want = elemsToPrimsLocal(elems);
    let cur;
    try { cur = decodeBlob(rec.raw); } catch { continue; }
    const canon = elemsToPrimsLocal(contourFromPrims(cur).elems);
    if (samePrims(canon, want)) continue;
    rec.raw = encodeBlobLocal(want);
  }
  // Служебный 128-байтовый blob паза — матрица размещения 4×4 (16 double).
  // В боевых файлах всегда единичная (666/666 пазов корпуса); у пазов,
  // клонированных из seed-шаблона, была нулевой — нормализуем.
  for (const b of (op.kids || []).filter((k) => k.type === 7 && k.raw)) {
    if (b.raw.length !== 128 || b.raw.some((x) => x !== 0)) continue;
    const buf = new Uint8Array(128);
    const dv = new DataView(buf.buffer);
    for (const i of [0, 5, 10, 15]) dv.setFloat64(i * 8, 1, true);
    b.raw = buf;
  }
}

function cutKey(rec) {
  const kids = rec.kids || [];
  const nk = nameKid(rec);
  const name = String(nk && nk.v != null ? nk.v : '');
  const u8 = kids.find((k) => k.type === 3 && typeof k.v === 'number');
  const flt = kids.find((k) => (k.type === 5 || k.type === 10) && typeof k.v === 'number');
  if (!nk && !u8 && !flt) return null;
  return `${name}|${u8 ? u8.v : ''}|${flt ? num(flt.v) : ''}`;
}

function patchCuts(rec, node, roots) {
  const cuts = (node.panel && node.panel.cuts) || [];
  let box = opsKid(rec);
  if (!cuts.length) {
    // пазов в модели нет: существующие операции удаляем, контейнер не создаём
    if (box) box.kids = (box.kids || []).filter((k) => k.type !== 0);
    return;
  }
  const tpl = seedCutTemplate(roots);
  if (!box) {
    // Контейнера операций в записи нет (панель собрана скриптом) — создаём
    // контейнер с именем из шаблона (имена полей per-file, Базис читает
    // структуру по типам). Записи-образцы ниже клонируются из настоящего паза.
    if (!tpl) return;
    box = { name: tpl.box, type: 0, kids: [] };
    rec.kids.push(box);
  }
  const recs = (box.kids || []).filter((k) => k.type === 0);
  // Одинаковое число — сопоставляем по порядку (самый частый случай).
  if (recs.length === cuts.length) {
    for (let i = 0; i < cuts.length; i++) patchCut(recs[i], cuts[i]);
    return;
  }
  // Удаление/вставка: ключ паза = имя + u8-тип + толщина.
  const buckets = new Map();
  for (const r of recs) {
    const key = cutKey(r);
    if (key === null) continue;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(r);
  }
  const used = new Set();
  const tplOp = recs[0] || (tpl && tpl.op);
  for (const c of cuts) {
    const key = `${str(c.name)}|${num(c.type) & 0xff}|${num(c.thick)}`;
    const list = buckets.get(key) || [];
    let r = list.find((x) => !used.has(x));
    if (!r) {
      // нет пары — паз ДОБАВЛЕН: клонируем шаблонную запись операции
      if (!tplOp) continue;
      r = cloneRec(tplOp);
      box.kids.push(r);
    }
    used.add(r);
    patchCut(r, c);
  }
  // Лишние распознанные пазы — удалённые пользователем. Записи без ключа
  // (не разобрались адаптером) не трогаем.
  box.kids = (box.kids || []).filter((k) => k.type !== 0 || !cutKey(k) || used.has(k));
}

/** Запись — настоящий паз? Признак — служебный 128-байтовый blob (матрица
 *  размещения). Он есть у 100 % пазов корпуса (666/666) и НЕТ у панелей и
 *  блоков, хотя контурный blob у них тоже есть: без этой проверки шаблоном
 *  становилась панель, и «паз из ничего» получался записью панели (4002). */
function isCutOp(rec) {
  return ((rec && rec.kids) || []).some((k) => k.type === 7 && k.raw && k.raw.length === 128);
}

/** Шаблон записи паза: {op, box} — первая настоящая операция с blob-геометрией
 *  и имя её контейнера (имена полей в .b3d пофайловые, поэтому контейнер
 *  клонируется с именем шаблона). roots — корни payload'а. */
function cutTemplateIn(roots) {
  let found = null;
  const walk = (rec) => {
    if (found || !rec) return;
    const box = opsKid(rec);
    if (box) {
      const op = (box.kids || []).find((k) => k.type === 0 && isCutOp(k));
      if (op) { found = { op, box: box.name }; return; }
    }
    for (const k of rec.kids || []) walk(k);
  };
  for (const r of roots || []) walk(r);
  return found;
}

let seedRootsCache = null;
/** Корни payload'а seed-схемы: в ней есть панель-шаблон с настоящим пазом
 *  (структура полей Базиса 2026), поэтому паз можно добавить и в файл,
 *  у которого своих пазов нет (частый случай: чистая модель заказа). */
function seedRoots() {
  if (seedRootsCache) return seedRootsCache;
  try {
    const c = parseContainer(SEED_B3D);
    seedRootsCache = parseRecords(inflateSync(SEED_B3D, c.payloadStart, c.payloadEnd).data).roots;
  } catch {
    seedRootsCache = [];
  }
  return seedRootsCache;
}

/** Образец записи паза: сначала из самого шаблона, иначе из seed-схемы.
 *  Экспортируется для теста (tools/b3d.write.test.mjs): проверяется, что
 *  образцом становится паз, а не панель. */
export function seedCutTemplate(roots) {
  return cutTemplateIn(roots) || cutTemplateIn(seedRoots());
}

/** Шаблонная запись кромки из seed-схемы (раскладка кромок текущего Базиса). */
function seedButtTemplate() {
  let found = null;
  const walk = (rec) => {
    if (found || !rec) return;
    const list = edgeListKid(rec);
    if (list) {
      const b = (list.kids || []).find((k) => k.type === 0 && edgeOf(k));
      if (b) { found = b; return; }
    }
    for (const k of rec.kids || []) walk(k);
  };
  for (const r of seedRoots()) walk(r);
  return found;
}

function patchButt(br, b) {
  const kids = br.kids || [];
  const strs = kids.filter((k) => k.type === 6);
  const mat = str(b.mat);
  const art = str(b.matArt);
  if (strs[0]) {
    const full = art && !/[\r\n]/.test(mat) ? `${mat}\r${art}` : mat;
    if (String(strs[0].v || '') !== full) strs[0].v = full;
  }
  if (strs[1] && String(strs[1].v || '') !== str(b.sign)) strs[1].v = str(b.sign);
  const nums = kids.filter((k) => (k.type === 3 || k.type === 4 || k.type === 5 || k.type === 10) && typeof k.v === 'number');
  // Слот грани (cutIndex): у Базиса — 6-е число ПОСЛЕ allow, ПЕРЕД bool-флагом
  // (замер MEBCOM1221 «Дно ящ.»: …,allow=1,Anim u8=0,List=true; 158 кромок без
  // слота, 10 — со слотом). В записи без слота (5 чисел) при cutIndex ≥ 0
  // вставляем u8/i32 перед флагом — иначе грань терялась (0 → −1).
  if (b.cutIndex !== undefined && b.cutIndex !== null && num(b.cutIndex) >= 0 && nums.length === 5) {
    const flagAt = kids.indexOf(kids.find((k) => k.type === 1 || k.type === 2));
    const ci = num(b.cutIndex);
    const rec = ci >= 0 && ci <= 255
      ? { name: 'Anim', type: 3, v: ci }
      : { name: 'Anim', type: 4, v: ci };
    kids.splice(flagAt < 0 ? kids.length : flagAt, 0, rec);
    nums.push(rec);
  }
  const vals = [b.thick, b.width, b.elem, b.over, b.allow, b.cutIndex];
  for (let i = 0; i < Math.min(nums.length, vals.length); i++) {
    if (vals[i] === undefined || vals[i] === null) continue;
    if (Math.abs(num(nums[i].v) - num(vals[i])) > 1e-9) nums[i].v = num(vals[i]);
  }
  const bool = kids.find((k) => k.type === 1 || k.type === 2);
  if (bool && b.clip !== undefined) {
    const want = !!b.clip;
    if ((bool.type === 2) !== want) bool.type = want ? 2 : 1;
  }
}

function patchButts(rec, node, roots) {
  const butts = (node.panel && node.panel.butts) || [];
  let list = edgeListKid(rec);
  if (!butts.length) {
    // кромок в модели нет: существующие записи удаляем, список не создаём
    if (list) list.kids = (list.kids || []).filter((k) => k.type !== 0);
    return;
  }
  if (!list) {
    // Списка кромок нет — синтезируем контейнер (структура — по боевой схеме:
    // type-0 ребёнок панели, каждая кромка — type-0 запись с 2 строками
    // (материал, знак) и числами толщина/ширина/элемент/over/allow/грань).
    // Базис читает по типам/позициям, имена полей per-file.
    list = { name: 'Butts', type: 0, kids: [] };
    // Кромки идут до контейнера пазов (замер: кромки не последнии только
    // когда после них пазы) — вставляем перед контейнером операций.
    const ops = opsKid(rec);
    const at = ops ? rec.kids.indexOf(ops) : rec.kids.length;
    rec.kids.splice(at < 0 ? rec.kids.length : at, 0, list);
  }
  const recs = (list.kids || []).filter((k) => k.type === 0);
  if (recs.length === butts.length) {
    for (let i = 0; i < butts.length; i++) patchButt(recs[i], butts[i]);
    return;
  }
  // Удаление кромки: ключ ребра = грань (cutIndex) + элемент контура (elem).
  const bucket = new Map();
  for (const r of recs) {
    const b = edgeOf(r);
    if (!b || b.elem === undefined) continue;
    const key = `${b.cutIndex}|${b.elem}`;
    if (!bucket.has(key)) bucket.set(key, []);
    bucket.get(key).push(r);
  }
  const used = new Set();
  // Шаблон кромки: существующая запись списка, иначе кромка из seed-схемы
  // (раскладка кромки 2026.9 — [строка марка\арт][f64 толщ][f64 шир][u8 грань]
  // [строка][f64][f64][bool] — синтез «с нуля» даёт чужую раскладку).
  const buttTpl = recs[0] || seedButtTemplate();
  for (const b of butts) {
    const list2 = bucket.get(`${b.cutIndex ?? -1}|${b.elem}`) || [];
    let r = list2.find((x) => !used.has(x));
    if (!r) {
      // нет пары — кромка ДОБАВЛЕНА: клонируем шаблонную запись
      if (!buttTpl) continue;
      r = cloneRec(buttTpl);
      list.kids.push(r);
    }
    used.add(r);
    patchButt(r, b);
  }
  list.kids = (list.kids || []).filter((k) => k.type !== 0 || !edgeOf(k) || used.has(k));
}

/** UID-лист ровно по правилу roles.uidOf (первое число после имени, не позиция). */
function uidField(rec) {
  const kids = rec.kids || [];
  const nk = nameKid(rec);
  const pk = posKid(rec);
  const start = nk ? kids.indexOf(nk) + 1 : 0;
  for (let i = start; i < kids.length; i++) {
    const k = kids[i];
    if (k === pk || k === nk) continue;
    if (typeof k.v === 'number' && (k.type === 3 || k.type === 4 || k.type === 5 || k.type === 10)) return k;
  }
  return null;
}


/**
 * Записать uid узла в uid-слот записи (первое число после имени).
 * В файлах Базиса слот бывает u8 (uid < 256) и int32 (uid >= 256) — при
 * большом uid слот переводится в int32 НА ТОМ ЖЕ месте: дописывать поле
 * нельзя, Базис читает поля по порядку и запись «съезжает».
 */
function writeUid(rec, node) {
  const uid = Number(node && node.uid);
  if (!Number.isFinite(uid)) return;
  const uf = uidField(rec);
  if (!uf) return;
  if (uf.type === 3) {
    // u8-слот трогаем только когда значение реально не влезает: иначе
    // сохранение без правок переставало быть байт-в-байт.
    if (uid >= 0 && uid <= 255) { if (uf.v !== uid) uf.v = uid; return; }
    uf.type = 4;
  }
  uf.v = uid;
}
function cloneRec(rec) {
  if (!rec) return rec;
  return {
    name: rec.name,
    idx: rec.idx,
    nameIndex: rec.nameIndex,
    type: rec.type,
    v: rec.v,
    raw: rec.raw,
    kids: (rec.kids || []).map(cloneRec),
  };
}

function patchOne(rec, node, roots, carriers, catalog, seedSchema = false, world = null, stats = null, formLinkMap = null) {
  if (node.type === 'panel') { patchPanel(rec, node, roots, carriers, seedSchema, world); return; }
  if (node.type === 'fastener') { patchFastener(rec, node, catalog, world, seedSchema, formLinkMap); return; }
  patchName(rec, node);
  patchPos(rec, node, world);
  if (node.type === 'block' || node.type === 'asm' || node.type === 'asmkit') {
    patchBlockElastic(rec, node, stats);
    return;
  }
  if (node.type === 'limits') { patchLimitsDims(rec, node); return; }
  if (node.type === 'size3d') { patchSizeDims(rec, node); return; }
}

/** Номер оси плоскости: 0=X, 1=Y, 2=Z (число или строка). */
function planeAxis(a) {
  const n = typeof a === 'number' ? a : parseInt(String(a == null ? '' : a), 10);
  if (!Number.isFinite(n)) return 0;
  return n === 1 ? 1 : n === 2 ? 2 : 0;
}

/**
 * Секущие плоскости блока → в запись .b3d (листки «ось/позиция/флаг»).
 *
 * Плоскости в .b3d лежат в СОБСТВЕННЫХ свойствах записи блока; имена полей
 * пляшут ⇒ пишем в существующие листки, новые — копией существующего.
 * Если листков в записи нет, записать плоскость НЕЛЬЗЯ ⇒ счётчик потерь.
 */
function patchBlockElastic(rec, node, stats) {
  const el = node.elastic;
  if (!el || !Array.isArray(el.planes)) return;      // данных об эластичности нет — запись не трогаем
  const want = el.planes
    .filter((p) => p && !p.auto && Number.isFinite(Number(p.pos)))
    .map((p) => ({
      axis: planeAxis(p.axis),
      pos: Number(p.pos),
      recurse: p.recurse != null ? Number(p.recurse) : 1,
    }));
  const r = patchElasticPlanes(rec, want);
  if (!stats) return;
  if (r.unserializable) stats.elasticLost = (stats.elasticLost || 0) + r.unserializable;
  if (r.added || r.removed) stats.elasticPlanes = (stats.elasticPlanes || 0) + r.added + r.removed;
}

/** Числовые f64-поля после последнего под-объекта записи (как roles.f64Tail). */
function f64TailLeaves(rec) {
  const kids = (rec && rec.kids) || [];
  let lastSub = -1;
  for (let i = 0; i < kids.length; i++) if (kids[i].type === 0) lastSub = i;
  const out = [];
  for (let i = lastSub + 1; i < kids.length && out.length < 5; i++) {
    const k = kids[i];
    if ((k.type === 5 || k.type === 10) && typeof k.v === 'number') out.push(k);
    else if (k.type !== 0) break;
  }
  return out;
}

/** Габаритная рамка (limits): размеры Width × Height × Depth в хвосте записи. */
function patchLimitsDims(rec, node) {
  const b = node.body;
  if (!b) return;
  const t = f64TailLeaves(rec);
  if (t.length < 3) return;
  const vals = [b.w, b.h, b.d];
  for (let i = 0; i < 3; i++) {
    const v = Number(vals[i]);
    if (!Number.isFinite(v)) continue;
    // допуск = округление адаптера до 3 знаков: иначе «пустое» сохранение
    // переписывало бы точность исходного файла.
    if (Math.abs(Number(t[i].v) - v) > 6e-4) t[i].v = v;
  }
}

/** Размерный объект (size3d): size / len / val в хвосте записи. */
function patchSizeDims(rec, node) {
  const b = node.body;
  if (!b) return;
  const t = f64TailLeaves(rec);
  if (t.length < 2) return;
  const vals = [b.size, b.len, b.val];
  for (let i = 0; i < Math.min(3, t.length); i++) {
    if (vals[i] == null) continue;
    const v = Number(vals[i]);
    if (!Number.isFinite(v)) continue;
    if (Math.abs(Number(t[i].v) - v) > 6e-4) t[i].v = v;
  }
}

function patchFastener(rec, node, catalog, world, seedSchema = false, formLinkMap = null) {
  patchName(rec, node);
  patchPos(rec, node, world);
  // Что ридер извлёк бы из ЭТОЙ записи родной механикой (fieldref) — база
  // для «правки не было ⇒ запись не трогаем» (идемпотентность сохранения).
  const origParts = formLinkMap ? formPartsOf(formLinkMap, rec, 'fieldref') : undefined;
  applyFastenerForm(rec, node, catalog, seedSchema, origParts);
}

/** Все объектные записи ветки модели — в том же порядке, что узлы адаптера. */
function collectObjectRecords(branch) {
  const out = [];
  const walk = (rec, parentRec, parentKids) => {
    const type = objectType(rec);
    if (type) out.push({ rec, type, parentRec, parentKids });
    const lk = childListKid(rec);
    if (lk) for (const k of lk.kids || []) walk(k, rec, lk.kids);
  };
  for (const k of branch.kids || []) walk(k, branch, branch.kids);
  return out;
}

function collectNodes(root) {
  const out = [];
  const walk = (n) => {
    if (n.type !== 'model') out.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return out;
}

function posKey(pos) {
  return [pos && pos.x, pos && pos.y, pos && pos.z].map((v) => Math.round(Number(v || 0) * 1000) / 1000).join(',');
}

function recKey(entry) {
  const rec = entry.rec || entry;
  const type = entry.type || objectType(rec) || '?';
  const uid = uidOf(rec);
  if (uid !== undefined && uid !== null) return type + ':u:' + uid;
  const name = String((nameKid(rec) || {}).v || '').split('\r')[0];
  const pk = posKid(rec);
  return type + ':n:' + name + ':' + (pk ? posKey(posComponentsLite(pk)) : '');
}

function nodeKey(node) {
  if (node.uid !== undefined && node.uid !== null) return node.type + ':u:' + node.uid;
  return node.type + ':n:' + String(node.name || '').split('\r')[0] + ':' + posKey(node.pos);
}

function posComponentsLite(pk) {
  const kids = (pk && pk.kids) || [];
  const f = (n) => kids.find((x) => x.name === n);
  const rx = f('Rx'), ry = f('Ry'), rz = f('Rz');
  if (rx && ry && rz) return { x: rx.v, y: ry.v, z: rz.v };
  const n = kids.filter((x) => typeof x.v === 'number').slice(0, 3);
  return { x: n[0] && n[0].v, y: n[1] && n[1].v, z: n[2] && n[2].v };
}

function patchRootExtras(rootRec, model) {
  const kids = rootRec.kids || [];
  for (const k of kids) {
    if (!k || k.type !== 0) continue;
    if (k.name === 'Header') {
      const nk = nameKid(k);
      if (nk && model.name) nk.v = str(model.name);
    }
  }
}

/** Имя изделия в header'е контейнера (Header/Thumbnail — строковые поля). */
function patchHeaderName(roots, name) {
  const root = roots && roots[0];
  if (!root || !name) return false;
  let changed = false;
  for (const k of root.kids || []) {
    if (!k || k.type !== 6) continue;
    if (k.name !== 'Header' && k.name !== 'Thumbnail') continue;
    if (k.v === name) continue;
    k.v = name;
    k.raw = null;
    changed = true;
  }
  return changed;
}

/** Дописать журнал в существующую ветку Front (не создавая новую). */
function appendJournal(rootRec, journal) {
  if (!Array.isArray(journal) || !journal.length) return;
  const front = (rootRec.kids || []).find((k) => k && k.name === 'Front');
  if (!front) return;
  let ci = (front.kids || []).find((k) => k && k.name === 'CuttingInfo');
  if (!ci) { ci = { name: 'CuttingInfo', type: 0, kids: [] }; front.kids.push(ci); }
  ci.kids = (ci.kids || []).concat(journal.map(journalRecord));
}

/**
 * Сохранить модель поверх исходного .b3d.
 * @param {object} model модель вьюера {root, file, article}
 * @param {Uint8Array} template исходный .b3d (шапка, превью, имена полей)
 * @param {object} [opts] {journal, headerName, seedSchema, thumb}
 *   `thumb` — PNG-превью изделия: подменяет картинку шаблона (иначе в файле
 *   оставалось превью ЧУЖОГО файла — сцена с сохранения бралась из шаблона).
 * @returns {{bytes: Uint8Array, panelCount: number, fastenerCount: number}}
 */
export function writeTemplateB3d(model, template, opts = {}) {
  if (!template || !template.length) throw new Error('нет шаблона .b3d');
  const c = parseContainer(template);
  const inf = inflateSync(template, c.payloadStart, c.payloadEnd);
  const parsed = parseRecords(inf.data);
  const roots = parsed.roots;
  const rootRec = roots[0];
  if (!rootRec || !rootRec.kids || rootRec.kids.length <= MODEL_ROOT_INDEX) {
    throw new Error('в шаблоне нет ветки модели (ребёнок № 4)');
  }
  const branch = rootRec.kids[MODEL_ROOT_INDEX];
  const records = collectObjectRecords(branch);
  const nodes = collectNodes(model.root);
  // Мировые позиции узлов: записи .b3d хранят МИРОВУЮ позу (как Базис),
  // node.pos — локальную в родителе (скриптовые модели). Для прочитанных
  // из .b3d узлов локальная = мировая (родитель — корень).
  const worlds = new Map();
  {
    const walk = (node, pq, pp) => {
      if (!node || typeof node !== 'object') return;
      const q = quatMul(pq, quatArr(node.quat));
      const lp = node.pos || {};
      const p = quatRot(pq, [num(lp.x), num(lp.y), num(lp.z)]).map((v, i) => v + pp[i]);
      worlds.set(node, { pos: { x: p[0], y: p[1], z: p[2] }, quat: { x: q[0], y: q[1], z: q[2], w: q[3] } });
      for (const c of node.children || []) walk(c, q, p);
    };
    for (const c of (model.root && model.root.children) || []) walk(c, [0, 0, 0, 1], [0, 0, 0]);
  }
  const carriers = frontTexCarriers(roots);
  const formCatalog = findFormCatalog(roots);
  // Карта форм ридера (хеш-ссылки/имена → детали) — эталон «что было в файле»;
  // клон seed-схемы (seedSchema) не нуждается: там пересбор всегда.
  const formLinkMap = opts.seedSchema ? null : fastenerCatalog(roots);
  const formsBefore = formCatalog ? (formCatalog.kids || []).length : 0;
  const recMap = new Map();
  for (const entry of records) {
    const k = recKey(entry);
    if (!recMap.has(k)) recMap.set(k, entry.rec);
  }
  const nodeToRec = new Map();
  const matched = new Set();
  const added = [];
  // Счётчики эластичности: сколько плоскостей не удалось записать в .b3d
  // (в записи блока нет листков-плоскостей) и сколько добавлено/удалено.
  const stats = { elasticLost: 0, elasticPlanes: 0 };
  let panels = 0, fasteners = 0;
  for (const node of nodes) {
    const rec = recMap.get(nodeKey(node));
    if (!rec) { added.push(node); continue; }
    matched.add(rec);
    // existing-запись уже лежит в СК своего родителя-записи (блока) и хранит
    // ЛОКАЛЬНУЮ позу узла; мир тут не нужен — он сдвинул бы панель на позу
    // блока (проверено MEBCOM1221: «Царга ящ» уезжала на −1083.5).
    patchOne(rec, node, roots, carriers, formCatalog, opts.seedSchema, null, stats, formLinkMap);
    writeUid(rec, node);
    nodeToRec.set(node, rec);
    if (node.type === 'panel') panels++;
    else if (node.type === 'fastener') fasteners++;
  }

  // Удалённые объекты: записи, оставшиеся без пары.
  const remove = new Set(records.map((x) => x.rec).filter((r) => !matched.has(r)));
  if (remove.size) {
    const prune = (rec) => {
      rec.kids = (rec.kids || []).filter((k) => !remove.has(k));
      for (const k of rec.kids) prune(k);
    };
    prune(branch);
  }

  // Добавленные объекты: клонировать запись того же типа (оригинальные имена
  // полей) и вставить в список родителя.
  if (added.length) {
    const parentOf = new Map();
    const walkParent = (n, parent) => {
      parentOf.set(n, parent);
      for (const c of n.children || []) walkParent(c, n);
    };
    for (const c of model.root.children || []) walkParent(c, model.root);
    for (const node of added) {
      let parent = parentOf.get(node);
      // Предок может не иметь своей записи (ветка Trans и т.п.) — поднимаемся
      // до первого предка с записью; его список детей и есть цель вставки.
      while (parent && parent.type !== 'model' && !nodeToRec.has(parent)) {
        parent = parentOf.get(parent) || null;
      }
      let target = null;
      let world = worlds.get(node);        // поза по умолчанию — МИРОВАЯ (плоская вставка)
      if (!parent || parent.type === 'model') target = branch.kids;
      else {
        const pr = nodeToRec.get(parent);
        const lk = pr && childListKid(pr);
        // Нет списка детей (панель без вложений) — НЕ пишем в поля записи:
        // объект-ребёнок без контейнера станет чужим полем. Уровень ветки.
        target = lk ? lk.kids : branch.kids;
        // Запись ложится ВНУТРЬ childList блока — её поза читается в СК блока,
        // а не мира. Мир здесь удваивал бы позу блока (полка 337 → 674).
        if (lk) world = null;              // локальная поза узла (node.pos)
      }
      const tpl = records.find((x) => x.type === node.type);
      if (!target || !tpl) continue;
      const copy = cloneRec(tpl.rec);
      patchOne(copy, node, roots, carriers, formCatalog, opts.seedSchema, world, stats, formLinkMap);
      if (Number.isFinite(Number(node.uid))) {
        // uid пишется в СВОЙ слот записи (первое число после имени). Раньше,
        // когда в слоте стоял u8 (Базис пишет u8, пока uid < 256), при большом
        // uid ДОПИСЫВАЛОСЬ лишнее поле Obj: слот оставался со старым малым uid
        // (у всех панелей один и тот же), а полей в записи становилось больше —
        // Базис читает поля по порядку, и присадка/пазы панели терялись.
        if (uidField(copy)) writeUid(copy, node);
        else {
          const nk = nameKid(copy);
          const at = nk ? (copy.kids || []).indexOf(nk) + 1 : 0;
          (copy.kids || []).splice(at, 0, { name: 'Obj', type: 4, v: Number(node.uid) });
        }
      }
      target.push(copy);
      nodeToRec.set(node, copy);
      if (node.type === 'panel') panels++;
      else if (node.type === 'fastener') fasteners++;
    }
  }
  patchRootExtras(rootRec, model);
  appendJournal(rootRec, opts.journal);
  // Собственные данные вьюера (suppression обработок, эскиз панели) —
  // анонимной записью с маркером; Базис её не читает, наш адаптер восстанавливает.
  patchViewerMeta(rootRec, model);
  // Параметры изделия живут в header-объекте контейнера (не в payload):
  // Header/Name/ShortSign/OrderName — существующие строковые поля.
  const header = parseHeader(template, c);
  const headerBefore = template.subarray(c.headerStart, c.headerEnd);
  let headerChanged = patchHeaderName(header.roots, opts.headerName);
  headerChanged = patchHeaderArticle(header.roots, model.article, (c.fileFields || []).indexOf('OrderName')) || headerChanged;
  const headerBytes = headerChanged ? serializeHeader(header.roots, header.tail) : headerBefore;

  const pool = parsePool(inf.data);
  const poolBytes = inf.data.subarray(0, pool.end);
  const payload = serializeRecordsWithPool(roots, poolBytes, pool.names);
  // Ни payload, ни header не изменились — отдаём исходный контейнер
  // байт-в-байт. Иначе пересжатие меняет размер файла и «Сохранить» врёт
  // про изменение модели.
  const formsAdded = formCatalog ? Math.max(0, (formCatalog.kids || []).length - formsBefore) : 0;
  const elasticLost = stats.elasticLost || 0;
  const elasticPlanes = stats.elasticPlanes || 0;
  const thumb = opts.thumb && opts.thumb.length ? opts.thumb : null;
  const thumbChanged = !!(thumb && !sameBytes(thumb, c.thumb || new Uint8Array(0)));
  if (!headerChanged && !thumbChanged && sameBytes(payload, inf.data)) {
    return { bytes: template, panelCount: panels, fastenerCount: fasteners, formsAdded, elasticLost, elasticPlanes };
  }
  const z = deflateSync(payload);
  let prefix;
  if (headerChanged) {
    const head = thumb ? prefixWithThumb(template, c, thumb, c.headerStart) : template.subarray(0, c.headerStart);
    prefix = new Uint8Array(head.length + headerBytes.length);
    prefix.set(head, 0);
    prefix.set(headerBytes, head.length);
  } else if (thumb) {
    prefix = prefixWithThumb(template, c, thumb);
  } else {
    prefix = template.subarray(0, c.payloadStart);
  }
  const body = new Uint8Array(prefix.length + z.length);
  body.set(prefix, 0); body.set(z, prefix.length);
  const hadTail = inf.streamEnd > 0 && (template.length - inf.streamEnd === 64);
  if (!hadTail) return { bytes: body, panelCount: panels, fastenerCount: fasteners, formsAdded, elasticLost, elasticPlanes };
  const salted = new Uint8Array(body.length + B3D_SALT.length);
  salted.set(body, 0); salted.set(B3D_SALT, body.length);
  const tail = sha512(salted);
  const out = new Uint8Array(body.length + tail.length);
  out.set(body, 0); out.set(tail, body.length);
  return { bytes: out, panelCount: panels, fastenerCount: fasteners, formsAdded, elasticLost, elasticPlanes };
}
