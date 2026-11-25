// src/b3d/forms.js — каталог форм сверления в payload'е .b3d.
//
// Базис связывает свойства по ИМЕНАМ: форма — запись с полями Model/DateTime/
// Fixed/Holes/Undo/Color/Depth/Trans(Objs). Крепёж ссылается на форму числом
// DateTime. Ключ не является хешем геометрии (в боевых файлах одна и та же
// форма 3x1 встречается с разными ключами), поэтому новую форму можно
// синтезировать: клонировать существующую и поменять геометрию/ключ.
//
// Модуль чистый ESM: браузер + node-тесты.

const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const str = (v) => (v === undefined || v === null ? '' : String(v));

function kid(rec, name) {
  return ((rec && rec.kids) || []).find((k) => k && k.name === name) || null;
}

/** Схема формы из реальных файлов Базиса: ключ Recurse, имя Holes, без DateTime/Model. */
function isRecurseSchema(rec) {
  return !kid(rec, 'DateTime') && !!kid(rec, 'Recurse');
}

/** Запись каталога сверления? (Model — строка, DateTime — int32). */
export function isFormRecord(rec) {
  if (!rec || rec.type !== 0) return false;
  const m = kid(rec, 'Model');
  const d = kid(rec, 'DateTime');
  if (m && m.type === 6 && d && d.type === 4) return true;
  // Реальная схема: имя — Holes (строка), ключ — Recurse (int32); у крепежа нет Undo/Color.
  const h = kid(rec, 'Holes');
  const rs = kid(rec, 'Recurse');
  return !!(h && h.type === 6 && rs && rs.type === 4 && (kid(rec, 'Undo') || kid(rec, 'Color')));
}

/** Ветка каталога форм: обычно ребёнок корня № 3, иначе — первая подходящая. */
export function findFormCatalog(roots) {
  const root = roots && roots[0];
  if (!root) return null;
  const candidates = [];
  for (const [i, k] of (root.kids || []).entries()) {
    if (!k || k.type !== 0 || !Array.isArray(k.kids)) continue;
    if (!k.kids.some(isFormRecord)) continue;
    candidates.push({ rec: k, index: i });
  }
  if (!candidates.length) return null;
  const preferred = candidates.find((c) => c.index === 3);
  return (preferred || candidates[0]).rec;
}

/** Геометрия формы: радиус/диаметр и глубина. */
export function formInfo(rec) {
  if (!rec) return null;
  const rs = isRecurseSchema(rec);
  const keyKid = kid(rec, 'DateTime') || kid(rec, 'Recurse');
  const modelKid = kid(rec, 'Model') || kid(rec, 'Holes');
  // Radius: Fixed → Undo → Holes (в реальной схеме Holes — ИМЯ формы, строка).
  const fixed = kid(rec, 'Fixed') || kid(rec, 'Undo') || kid(rec, 'Holes');
  // В реальной схеме глубина — Color, а Depth = -r.
  const depth = rs ? kid(rec, 'Color') : kid(rec, 'Depth');
  let r = fixed ? Math.abs(num(fixed.v)) : 0;
  let d = depth ? Math.abs(num(depth.v)) : 0;
  if ((!r || !d)) {
    const objs = kid(rec, 'Trans');
    const inner = objs && kid(objs, 'Objs');
    const grid = inner && kid(inner, 'GridSize');
    const scale = inner && kid(inner, 'Scale');
    if (!r && grid) r = Math.abs(num(grid.v));
    if (!d && scale) d = Math.abs(num(scale.v));
  }
  return {
    key: keyKid ? num(keyKid.v) : null,
    name: str(modelKid && modelKid.v),
    r,
    depth: d,
  };
}

const close = (a, b) => Math.abs(num(a) - num(b)) <= 1e-6;

function sameForm(info, want) {
  return !!info && close(info.r, want.r) && close(info.depth, want.depth);
}

/** Совпадают ли детали формы-записи с желаемыми (позиция/ось/знак/r/глубина). */
function sameParts(rec, parts) {
  // детали записи — те же, что читает roles.js formParts: дети Trans с ≥7 числами
  const trans = kid(rec, 'Trans');
  const got = [];
  for (const o of (trans && trans.kids) || []) {
    const nums = (o.kids || []).filter((k) => [3, 4, 5, 10].includes(k.type) && typeof k.v === 'number');
    if (nums.length >= 7) got.push(nums.map((k) => num(k.v)));
  }
  const real = parts.filter((p) => num(p.r) > 0 && Math.abs(num(p.depth)) > 0);
  if (got.length !== real.length) return false;
  for (let i = 0; i < got.length; i++) {
    const g = got[i];
    const p = real[i];
    const flags = [0, 0, 0];
    const ax = Math.round(num(p.axis, 2));
    if (ax >= 0 && ax < 3) flags[ax] = num(p.sign, 1) < 0 ? -1 : 1;
    const vals = [num(p.x), num(p.y), num(p.z), flags[0], flags[1], flags[2], Math.abs(num(p.r)), Math.abs(num(p.depth))];
    for (let j = 0; j < 8; j++) {
      if (Math.abs(g[j] - vals[j]) > 1e-3) return false;
    }
  }
  return true;
}

function setNum(rec, name, value) {
  const k = kid(rec, name);
  if (k && (k.type === 3 || k.type === 4 || k.type === 5 || k.type === 10)) k.v = value;
}

function setStr(rec, name, value) {
  const k = kid(rec, name);
  if (k && k.type === 6) { k.v = value; k.raw = null; }
}

function cloneRec(rec) {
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

function usedKeys(catalog) {
  const s = new Set();
  for (const rec of (catalog && catalog.kids) || []) {
    const info = formInfo(rec);
    if (info && Number.isFinite(info.key)) s.add(info.key);
  }
  return s;
}

/**
 * Найти или синтезировать форму под отверстие.
 * @param {object} catalog ветка каталога (findFormCatalog)
 * @param {{name:string, r:number, depth:number}} want
 * @returns {number|null} ключ DateTime для ссылки из крепежа
 */
export function ensureForm(catalog, want) {
  if (!catalog || !Array.isArray(catalog.kids)) return null;
  const r = Math.abs(num(want && want.r));
  const depth = Math.abs(num(want && want.depth));
  if (!r || !depth) return null;
  const name = str(want && want.name).split('\r')[0];
  const spec = { r, depth };
  // 1) Та же геометрия, то же имя И те же детали (позиции/оси) — переиспользуем
  //    форму. Без сверки деталей зеркальные крепежи (левая/правая направляющая)
  //    ловили бы форму-зеркало с чужими координатами сверления.
  const wantParts = Array.isArray(want && want.parts) ? want.parts : null;
  for (const rec of catalog.kids) {
    const info = formInfo(rec);
    if (!sameForm(info, spec) || info.name !== name) continue;
    if (wantParts && !sameParts(rec, wantParts)) continue;
    return info.key;
  }
  // 2) Другое имя при той же геометрии — тоже годится геометрически, но
  //    Базис показывает имя формы; поэтому создаём свою (как делает сам Базис).
  const tpl = catalog.kids.find(isFormRecord);
  if (!tpl) return null;
  const used = usedKeys(catalog);
  let key = 1000000000 + catalog.kids.length;
  while (used.has(key) || key > 0x7fffffff) key++;
  const rec = cloneRec(tpl);
  rec.name = 'F' + key;
  rec.nameIndex = undefined;
  if (isRecurseSchema(rec)) {
    setStr(rec, 'Holes', name);
    setNum(rec, 'Recurse', key);
    setNum(rec, 'Fixed', -r);
    setNum(rec, 'Undo', r);
    setNum(rec, 'Color', depth);
    setNum(rec, 'Depth', -r);
  } else {
    setStr(rec, 'Model', name);
    setNum(rec, 'DateTime', key);
    setNum(rec, 'Fixed', -r);
    setNum(rec, 'Holes', -r);
    setNum(rec, 'Undo', r);
    setNum(rec, 'Color', r);
    setNum(rec, 'Depth', depth);
  }
  const trans = kid(rec, 'Trans');
  if (trans && Array.isArray(want && want.parts) && want.parts.length > 1) {
    // N-детальная форма: детали — прямые дети Trans (≥7 чисел каждая;
    // roles.js formParts). Шаблон даёт одну — клонируем под каждую деталь.
    const nums = (trans.kids || []).filter((k) =>
      k.type === 0 && (k.kids || []).filter((x) => typeof x.v === 'number' && [3, 4, 5, 10].includes(x.type)).length >= 7);
    const tplObjs = nums[0];
    if (tplObjs) {
      // удалить лишние существующие, оставить первую как шаблон
      for (const k of nums.slice(1)) {
        const i = trans.kids.indexOf(k);
        if (i >= 0) trans.kids.splice(i, 1);
      }
      for (let pi = 1; pi < want.parts.length; pi++) {
        trans.kids.push(cloneRec(tplObjs));
      }
    }
  }
  const oIdx = new Map();
  for (const o of (trans && trans.kids) || []) {
    const part = want && want.parts && want.parts[oIdx.size];
    // Деталь — 8 чисел по позиции (roles.js formParts): x,y,z, flags[3], r,
    // depth (+ 9-е — режим сверления). Патчим все, позиции деталей терять нельзя —
    // от них зависит, куда попадёт сверление в панель.
    const pr = part ? Math.abs(num(part.r)) : r;
    const pd = part ? Math.abs(num(part.depth)) : depth;
    const pm = part ? num(part.mode) : num(want && want.mode);
    const nums = (o.kids || []).filter((k) => [3, 4, 5, 10].includes(k.type) && typeof k.v === 'number');
    if (part && nums.length >= 8) {
      const flags = [0, 0, 0];
      const ax = Math.round(num(part.axis, 2));
      if (ax >= 0 && ax < 3) flags[ax] = num(part.sign, 1) < 0 ? -1 : 1;
      const vals = [num(part.x), num(part.y), num(part.z), flags[0], flags[1], flags[2], pr, pd];
      for (let i = 0; i < 8; i++) nums[i].v = vals[i];
    } else {
      setNum(o, 'GridSize', pr);
      setNum(o, 'Scale', pd);
    }
    // 9-е поле детали — РЕЖИМ СВЕРЛЕНИЯ (DrillMode, u8; §drilling):
    // 0 — auto, 1 — сквозное, 2 — глухое. Его нет в шаблонных формах —
    // деталь без 9-го поля не сверлится в панель (это «база» фурнитуры).
    if (Number.isFinite(pm) && pm > 0) {
      if (nums.length === 8) o.kids.push({ name: 'Mode', type: 3, v: pm & 0xff });
      else if (nums.length >= 9 && nums[8].type === 3) nums[8].v = pm & 0xff;
    }
    oIdx.set(o, true);
  }
  catalog.kids.push(rec);
  return key;
}

/**
 * Привязать крепёж к форме по его отверстию. Если у крепежа уже есть
 * подходящая форма — не трогаем (сохраняем исходный ключ и имя формы).
 * @returns {number|null} ключ формы
 */
export function applyFastenerForm(rec, node, catalog) {
  const drills = (node && node.fast && node.fast.drill) || [];
  const keyKid = kid(rec, 'DateTime') || kid(rec, 'Recurse');
  if (!drills.length) {
    // Крепёж без деталей формы (крышки/заглушки): сбрасываем ссылку на
    // форму — иначе клон seed-крепежа тянет за собой 3x1 и «сверлит» панель.
    if (keyKid && num(keyKid.v)) keyKid.v = 0;
    return null;
  }
  if (!catalog) return null;
  const d = drills[0] || {};
  const r = Math.abs(num(d.r, num(d.d) / 2));
  const depth = Math.abs(num(d.depth));
  if (!r || !depth) return null;
  const current = keyKid ? num(keyKid.v) : null;
  const name = str(node && node.name).split('\r')[0];
  // Ранний возврат — только когда у записи уже верная форма: то же имя,
  // та же геометрия И то же ЧИСЛО деталей (многодетельные формы с зеркальными
  // крепежами имеют разные позиции деталей — их создаём ниже как свою форму).
  const single = drills.length === 1;
  if (single) {
    for (const form of catalog.kids) {
      const info = formInfo(form);
      if (info && info.key === current && info.name === name && sameForm(info, { r, depth })) return current;
    }
  }
  // ВСЕ детали формы: ридер читает детали из детей Trans (каждая — ≥7 чисел),
  // поэтому N-детальная форма (напр. после NewHole) — N клонов Objs.
  const parts = drills.map((x) => {
    const part = { r: Math.abs(num(x.r, num(x.d) / 2)), depth: Math.abs(num(x.depth)), mode: num(x.mode) };
    if (part.r && part.depth) {
      // позиция детали и ось/знак — для ensureForm (иначе сверление уедет)
      part.x = num(x.x); part.y = num(x.y); part.z = num(x.z);
      if (x.axis !== undefined || x.sign !== undefined) {
        part.axis = num(x.axis, 2); part.sign = num(x.sign, 1);
      } else if (Array.isArray(x.flags)) {
        const ax = x.flags.findIndex((v) => Math.abs(num(v)) > 0.5);
        part.axis = ax; part.sign = ax >= 0 ? (num(x.flags[ax]) < 0 ? -1 : 1) : 1;
      }
    }
    return part;
  }).filter((x) => x.r && x.depth);
  const key = ensureForm(catalog, { name, r, depth, mode: num(d.mode), parts });
  if (key === null) return null;
  if (keyKid) keyKid.v = key;
  return key;
}
