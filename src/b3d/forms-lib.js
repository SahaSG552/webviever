// src/b3d/forms-lib.js — библиотечный путь форм сверления (см. §architecture).
//
// Ключ формы (Weight крепежа) — хеш содержимого записи формы: Базис вычисляет
// его при создании формы и валидирует при загрузке (диагностика 2026-11:
// verbatim-форма донора с родным ключом живёт; та же запись со сдвинутым
// ключом или правленой строкой — мертва; синтез содержимого невозможен).
// Поэтому форма не строится — подбирается из библиотеки реальных записей
// (src/b3d/forms-library.js, собирается tools/forms-harvest.mjs) и вставляется
// ЦЕЛИКОМ, со своим родным ключом и recName.
//
// Сопоставление — по сигнатуре деталей (позиция, ось/знак, r, depth, режим):
// детали формы задают сверление относительно якоря крепежа, поэтому форма
// разделяема между крепежами с одинаковым рисунком сверления (в боевом файле
// 470 форм на 1118 крепежей). Точное совпадение — с глубиной; при отсутствии
// точного — минимальное расхождение глубины (глубина формы = толщина панели
// донора, у резайза она «плавает» в младших битах f64).
import { FORMS_LIBRARY } from './forms-library.js';

const q = (v) => Math.round(v * 1e6) / 1e6;

/** Оживить JSON-дерево записи формы: base64 → Uint8Array (t7), строка → BigInt (t9). */
export function reviveRec(o) {
  const rec = { name: o.n ?? null, type: o.t, kids: [] };
  if (o.t === 7) {
    if (typeof Buffer !== 'undefined') rec.raw = Uint8Array.from(Buffer.from(o.b, 'base64'));
    else {
      const bin = atob(o.b);
      rec.raw = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    }
  } else if (o.t === 9) rec.v = BigInt(o.v);
  else if (o.v !== undefined) rec.v = o.v;
  if (o.k) rec.kids = o.k.map(reviveRec);
  return rec;
}

/** Обратное к reviveRec: живая запись → JSON-безопасное дерево (t7 → base64,
 *  t9 → строка). Модель вьюера может пройти через JSON — blob и BigInt в ней
 *  рвутся/бросят, поэтому на узел крепежа запись формы кладётся замороженной. */
export function freezeRec(rec) {
  const o = { t: rec.type, n: rec.name ?? null };
  if (rec.type === 7) {
    const u8 = rec.raw instanceof Uint8Array ? rec.raw : new Uint8Array(0);
    if (typeof Buffer !== 'undefined') o.b = Buffer.from(u8).toString('base64');
    else {
      let s = '';
      for (const byte of u8) s += String.fromCharCode(byte);
      o.b = btoa(s);
    }
  } else if (rec.type === 9) o.v = String(rec.v);
  else if (rec.v !== undefined) o.v = rec.v;
  if ((rec.kids || []).length) o.k = rec.kids.map(freezeRec);
  return o;
}

/** Деталь want (из applyFastenerForm: axis/sign) → флаги [fx,fy,fz]. */
function flagsOf(p) {
  if (Array.isArray(p.flags)) return p.flags.map((v) => (Math.abs(v) > 0.5 ? (v < 0 ? -1 : 1) : 0));
  const flags = [0, 0, 0];
  const ax = Math.round(p.axis === undefined ? 2 : p.axis);
  if (ax >= 0 && ax < 3) flags[ax] = (p.sign === undefined ? 1 : p.sign) < 0 ? -1 : 1;
  return flags;
}

const partSig = (p, withDepth) => [
  q(p.x), q(p.y), q(p.z), flagsOf(p).map(q), q(p.r),
  withDepth ? q(p.depth) : 0, p.mode | 0, p.hasMode === false ? 0 : 1,
];
const sigOf = (parts, withDepth) => JSON.stringify(parts.map((p) => partSig(p, withDepth)));

/**
 * Подобрать форму из библиотеки.
 * @param {{parts: Array}} want части сверления ({x,y,z,axis,sign,r,depth,mode} или {flags});
 *   часть без hasMode считается сверлящейся (hasMode=1) — сверло вьювера всегда
 *   описывает реальное отверстие в панели
 * @returns {{key:number, rec:object, exact:boolean, depthDelta:number}|null}
 */
export function matchDonorForm(want) {
  const parts = (want && Array.isArray(want.parts)) ? want.parts : [];
  if (!parts.length) return null;
  const sigExact = sigOf(parts, true);
  const sigFree = sigOf(parts, false);
  let best = null;
  for (const d of FORMS_LIBRARY) {
    // деталь донора без 9-го поля — собственное отверстие фурнитуры, в панель
    // не сверлится (§roles catalogParts); для сверления панели не годится
    if (d.parts.some((p) => !p.hasMode)) continue;
    if (JSON.stringify(d.parts.map((p) => partSig(p, true))) === sigExact) {
      return { key: d.key, rec: reviveRec(d.rec), exact: true, depthDelta: 0 };
    }
    if (JSON.stringify(d.parts.map((p) => partSig(p, false))) === sigFree) {
      let delta = 0;
      for (let i = 0; i < parts.length; i++) delta += Math.abs(d.parts[i].depth - parts[i].depth);
      if (!best || delta < best.depthDelta) best = { key: d.key, rec: reviveRec(d.rec), exact: false, depthDelta: delta };
    }
  }
  return best;
}
