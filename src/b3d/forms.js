// src/b3d/forms.js — каталог форм сверления в payload'е .b3d.
//
// Базис связывает свойства по ИМЕНАМ: форма — запись с полями Model/DateTime/
// Fixed/Holes/Undo/Color/Depth/Trans(Objs). Крепёж ссылается на форму числом
// DateTime.
//
// ВАЖНО (диагностика 2026-11, живой Базис 2026.9.11): ключ формы — ХЕШ
// СОДЕРЖИМОГО записи. Verbatim-форма донора с родным ключом живёт; та же
// запись со сдвинутым ключом или правленой строкой отбрасывается (крепёж
// остаётся без габаритов и сверлений). Поэтому структурная форма (схема
// 2026.9) НЕ синтезируется: с деталями сверления она подбирается из
// библиотеки реальных записей (forms-lib.js / forms-library.js); синтез
// остался только для старых именных схем (Model/DateTime, Holes/Recurse).
//
// Модуль чистый ESM: браузер + node-тесты.

import { FORMS_LIBRARY } from './forms-library.js';
import { matchDonorForm, reviveRec } from './forms-lib.js';

const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const str = (v) => (v === undefined || v === null ? '' : String(v));

const isNumT = (k) => [3, 4, 5, 10].includes(k && k.type) && typeof k.v === 'number';

/**
 * Контейнер ДЕТАЛЕЙ формы — t0, среди детей которого есть t0 с ≥7 числами
 * (структурно: имена полей пофайловые, у реальных файлов контейнер зовётся
 * то Trans, то Scale — искать по имени нельзя).
 */
function partsBoxOf(rec) {
  return ((rec && rec.kids) || []).find((k) => k && k.type === 0
    && (k.kids || []).some((g) => g && g.type === 0 && (g.kids || []).filter(isNumT).length >= 7)) || null;
}

function kid(rec, name) {
  return ((rec && rec.kids) || []).find((k) => k && k.name === name) || null;
}

/** Схема формы из реальных файлов Базиса: ключ Recurse, имя Holes, без DateTime/Model. */
function isRecurseSchema(rec) {
  return !kid(rec, 'DateTime') && !!kid(rec, 'Recurse');
}

/**
 * Запись каталога сверления?
 *
 * Три схемы (все — [имя-строка][ключ-int32][…][контейнер деталей]):
 *   1) именная: Model (строка) + DateTime (int32);
 *   2) именная старая: Holes (строка) + Recurse (int32) + Undo/Color;
 *   3) СТРУКТУРНАЯ (2026.9, имена пляшут — sign/Weight, name/Weight…):
 *      первая запись-строка = имя, вторая int32 = ключ, дальше ≥ 12 детей,
 *      есть контейнер деталей (t0-ребёнок с t0-внуками по ≥ 7 чисел) и НЕТ
 *      группы позиции (o7) и кода класса — отличает от панели/крепежа.
 */
export function isFormRecord(rec) {
  if (!rec || rec.type !== 0) return false;
  const m = kid(rec, 'Model');
  const d = kid(rec, 'DateTime');
  if (m && m.type === 6 && d && d.type === 4) return true;
  // Реальная схема: имя — Holes (строка), ключ — Recurse (int32); у крепежа нет Undo/Color.
  const h = kid(rec, 'Holes');
  const rs = kid(rec, 'Recurse');
  if (h && h.type === 6 && rs && rs.type === 4 && (kid(rec, 'Undo') || kid(rec, 'Color'))) return true;
  const kids = rec.kids || [];
  if (kids.length < 12) return false;
  if (!kids[0] || kids[0].type !== 6) return false;
  if (!kids[1] || kids[1].type !== 4 || typeof kids[1].v !== 'number') return false;
  if (posKidLike(rec)) return false;
  return !!partsBoxOf(rec);
}

/** Группа позиции (o7 с числами в первых трёх полях) — как posKid в roles.js. */
function posKidLike(rec) {
  return ((rec && rec.kids) || []).some((k) => {
    if (k.type !== 0) return false;
    const kk = k.kids || [];
    if (kk.filter((x) => typeof x.v === 'number').length < 7) return false;
    return kk.slice(0, 3).every((x) => typeof x.v === 'number');
  });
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
  // Структурная схема 2026.9: ключ — второе поле (int32), имя — первое (строка);
  // r/depth — из ПЕРВОЙ детали (слоты 6/7: [x,y,z,fx,fy,fz,r,depth,режим]).
  const kids = rec.kids || [];
  if ((!keyKid || !modelKid) && kids.length >= 12 && kids[0].type === 6 && kids[1].type === 4) {
    const box = partsBoxOf(rec);
    const part = box && (box.kids || []).find((o) => (o.kids || []).filter(isNumT).length >= 7);
    const pn = part ? (part.kids || []).filter(isNumT).map((k) => num(k.v)) : [];
    return {
      key: num(kids[1].v),
      name: str(kids[0].v),
      r: r || Math.abs(pn[6] || 0),
      depth: d || Math.abs(pn[7] || 0),
    };
  }
  return {
    key: keyKid ? num(keyKid.v) : null,
    name: str(modelKid && modelKid.v),
    r,
    depth: d,
  };
}

const close = (a, b) => Math.abs(num(a) - num(b)) <= 1e-6;

/**
 * Габаритная рамка формы (6 чисел перед контейнером деталей в текущей схеме
 * Базиса) — объединение цилиндров деталей: деталь (x,y,z), ось/знак, r,
 * глубина. Сверено с реальными формами: 3x1 → (−1.5,−1.5,−1, 1.5,1.5,0),
 * 8x15 → (−4,−4,−15, 4,4,0), шкант 8х30 (две детали вдоль X) →
 * (3,−4,−4, 37,4,4). Без деталей — вертикальное отверстие вдоль −Z.
 */
export function formBbox(parts, r, depth) {
  const list = (Array.isArray(parts) && parts.length ? parts : [])
    .filter((p) => p && (Math.abs(num(p.r)) > 0 || Math.abs(num(p.depth)) > 0));
  if (!list.length) return [-r, -r, -depth, r, r, 0];
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of list) {
    const pr = Math.abs(num(p.r, r)) || r;
    const pd = Math.abs(num(p.depth, depth)) || depth;
    const p0 = [num(p.x), num(p.y), num(p.z)];
    const p1 = p0.slice();
    const ax = Math.round(num(p.axis, 2));
    if (ax >= 0 && ax < 3) p1[ax] = p0[ax] + (num(p.sign, 1) < 0 ? -1 : 1) * pd;
    for (let i = 0; i < 3; i++) {
      const pad = ax === i ? 0 : pr;
      lo[i] = Math.min(lo[i], Math.min(p0[i], p1[i]) - pad);
      hi[i] = Math.max(hi[i], Math.max(p0[i], p1[i]) + pad);
    }
  }
  return [...lo, ...hi];
}

function sameForm(info, want) {
  return !!info && close(info.r, want.r) && close(info.depth, want.depth);
}

/** Совпадают ли детали формы-записи с желаемыми (позиция/ось/знак/r/глубина). */
function sameParts(rec, parts) {
  // детали записи — те же, что читает roles.js formParts: дети контейнера
  // деталей (структурный поиск — имя контейнера пофайловое) с ≥7 числами
  const trans = partsBoxOf(rec);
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
    // 9-е число детали — режим сверления (DrillMode, §drilling). Его нет у
    // форм-шаблонов (8 чисел ⇒ режим «авто»), поэтому форма без поля режима
    // не может обслуживать отверстие с режимом: иначе при сохранении режим
    // терялся (round-trip «режим 2 → 0») и крепёж в БАЗИСе сверлил не так.
    if (Math.round(num(g[8])) !== Math.round(num(p.mode))) return false;
  }
  return true;
}

/** Детали ридера ({x,y,z,flags[3],r,depth,mode}) против наших ({axis,sign}) —
 *  совпадают ли сверления с точностью round3 (ридер округляет до 3 знаков). */
function samePartsArr(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const g = a[i], p = b[i];
    const flags = [0, 0, 0];
    const ax = Math.round(num(p.axis, 2));
    if (ax >= 0 && ax < 3) flags[ax] = num(p.sign, 1) < 0 ? -1 : 1;
    const gv = [num(g.x), num(g.y), num(g.z), num(g.flags && g.flags[0]), num(g.flags && g.flags[1]), num(g.flags && g.flags[2]), Math.abs(num(g.r)), Math.abs(num(g.depth))];
    const pv = [num(p.x), num(p.y), num(p.z), flags[0], flags[1], flags[2], Math.abs(num(p.r)), Math.abs(num(p.depth))];
    for (let j = 0; j < 8; j++) {
      if (Math.abs(gv[j] - pv[j]) > 1e-3) return false;
    }
    if (Math.round(num(g.mode)) !== Math.round(num(p.mode))) return false;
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

/**
 * Слот ключа формы в записи крепежа: именной (DateTime/Recurse) или
 * СТРУКТУРНЫЙ — первый int32 ПОСЛЕ группы позиции (замер корпуса 2026.9:
 * …[uid][флаг u8?][pos o7][Elastic o0/o1][KEY i32][хвост]; именные схемы
 * DateTime/Recurse стоят на том же месте — правило покрывает их тоже).
 */
function keyKidOf(rec) {
  const named = kid(rec, 'DateTime') || kid(rec, 'Recurse');
  if (named) return named;
  const kids = (rec && rec.kids) || [];
  const pk = kids.findIndex((k) => {
    if (k.type !== 0) return false;
    const kk = k.kids || [];
    return kk.filter((x) => typeof x.v === 'number').length >= 7 && kk.slice(0, 3).every((x) => typeof x.v === 'number');
  });
  for (let i = (pk >= 0 ? pk + 1 : 0); i < kids.length; i++) {
    const k = kids[i];
    if (k && k.type === 4 && typeof k.v === 'number') return k;
  }
  return null;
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
  // 1) Та же геометрия И те же детали (позиции/оси) — переиспользуем форму
  //    КАТАЛОГА, имя не требуем: имя формы — ярлык, ключ = хеш содержимого,
  //    а запись переиспользуется целиком (имя остаётся её родным). Это даёт
  //    seed-формам приоритет: они вербатим-доноры текущей версии Базиса,
  //    доказанно живые (t1/t4c). Без сверки деталей зеркальные крепежи
  //    (левая/правая направляющая) ловили бы форму-зеркало с чужими
  //    координатами сверления.
  const wantParts = Array.isArray(want && want.parts) ? want.parts : null;
  for (const rec of catalog.kids) {
    const info = formInfo(rec);
    if (!sameForm(info, spec)) continue;
    if (wantParts && !sameParts(rec, wantParts)) continue;
    return info.key;
  }
  // 1b) Библиотека доноров (структурная схема 2026.9): verbatim-запись с
  //     родным ключом. Ключ = хеш содержимого — синтезировать нельзя, поэтому
  //     при отсутствии донора формы не будет вовсе (крепёж в Базисе без
  //     габаритов/сверлений — честный отказ вместо мёртвой ссылки).
  if (wantParts && wantParts.length) {
    const m = matchDonorForm({ parts: wantParts });
    // ТОЛЬКО точное совпадение: форма с другой глубиной/радиусом сверлила бы
    // панель не тем сверлом — честный отказ лучше чужой геометрии.
    if (m && m.exact) {
      const present = (catalog.kids || []).some((f) => {
        const i = formInfo(f);
        return i && (i.key >>> 0) === m.key;
      });
      if (!present) catalog.kids.push(m.rec);
      return m.key;
    }
    return null;
  }
  // 2) Старые именные схемы (Model/DateTime, Holes/Recurse): клон шаблона —
  const tpl = catalog.kids.find(isFormRecord);
  if (!tpl) return null;
  // Структурная схема 2026.9: клон шаблона с правками и новым ключом
  // синтезировать НЕЛЬЗЯ — ключ формы (Weight) = хеш содержимого, Базис
  // валидирует его при загрузке, правленый клон ⇒ крепёж без габаритов и
  // сверлений (диагностика 2026-11, «деградация»). Честный отказ: форма не
  // пишется, крепёж остаётся без ссылки (см. applyFastenerForm).
  const structuralTpl = !kid(tpl, 'DateTime') && !isRecurseSchema(tpl)
    && (tpl.kids || []).length >= 12 && tpl.kids[0] && tpl.kids[0].type === 6 && tpl.kids[1] && tpl.kids[1].type === 4;
  if (structuralTpl) return null;
  const used = usedKeys(catalog);
  let key = 1000000000 + catalog.kids.length;
  while (used.has(key) || key > 0x7fffffff) key++;
  const rec = cloneRec(tpl);
  rec.name = 'F' + key;
  rec.nameIndex = undefined;
  // Структурная схема 2026.9: имя — kids[0] (строка), ключ — kids[1] (int32);
  // bbox и детали патчатся ниже позиционно. Именные ветки — для старых схем.
  const skids = rec.kids || [];
  const structural = !kid(rec, 'DateTime') && !isRecurseSchema(rec)
    && skids.length >= 12 && skids[0] && skids[0].type === 6 && skids[1] && skids[1].type === 4;
  if (structural) {
    skids[0].v = name;
    skids[0].raw = null;
    skids[1].v = key;
  } else if (isRecurseSchema(rec)) {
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
  // Текущая схема Базиса (замер 2026.9.11): перед контейнером деталей — 6
  // чисел bbox (объединение цилиндров деталей). По ним Базис показывает
  // габариты фурнитуры; шаблон-донор даёт вырожденную рамку — пересчитываем.
  // Признак схемы — нет именного Fixed (старая схема) и контейнер деталей
  // стоит на позиции ≥ 6.
  const pb = partsBoxOf(rec);
  const pi = pb ? (rec.kids || []).indexOf(pb) : -1;
  if (pb && pi >= 6 && !kid(rec, 'Fixed')) {
    const bbox = formBbox(want && want.parts, r, depth);
    for (let i = 0; i < 6; i++) {
      const s = rec.kids[pi - 6 + i];
      if (s && (s.type === 5 || s.type === 10)) s.v = bbox[i];
    }
  }
  const trans = partsBoxOf(rec);
  if (trans && Array.isArray(want && want.parts) && want.parts.length) {
    // N-детальная форма: детали — прямые дети Trans (≥7 чисел каждая;
    // roles.js formParts). Число деталей приводится к N ТОЧНО: шаблон-донор
    // может нести 2 детали — без удаления лишних форма с одной деталью
    // уезжала в Базис с фантомным сверлением (Евровинт: 1 → 2 детали).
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
    // 0 — auto, 1 — сквозное, 2 — глухое. В текущей схеме поле есть всегда
    // (замер корпуса), шаблон-донор несёт 2 — при mode=0 (авто) гасим его в 0,
    // иначе отверстие сверлилось бы глухим вместо сквозного.
    if (Number.isFinite(pm) && pm > 0) {
      if (nums.length === 8) o.kids.push({ name: 'Mode', type: 3, v: pm & 0xff });
      else if (nums.length >= 9 && nums[8].type === 3) nums[8].v = pm & 0xff;
    } else if (pm === 0 && nums.length >= 9 && nums[8].type === 3) {
      nums[8].v = 0;
    }
    oIdx.set(o, true);
  }
  catalog.kids.push(rec);
  return key;
}

/**
 * Привязать крепёж к форме по его отверстию.
 *
 * Шаблонный путь (запись из боевого файла): узел не трогаем, пока сверление
 * узла совпадает с тем, что даёт РОДНАЯ механика ридера (fastenerCatalog +
 * formPartsOf — origParts). Совпало ⇒ сохранение без правок байт-в-байт;
 * разошлось (правка сверления в редакторе) ⇒ пересобираем форму и пишем ключ.
 * formInfo.r/depth у составных форм ненадёжны (CAMAR: r=12 при сверле 5) —
 * потому сверяются именно детали, а не info.
 * @param {boolean} [seedSchema] — запись клонирована из seed-схемы: сначала
 *   verbatim-форма узла (formRec, если сверление не правилось), затем библиотека
 *   доноров (точное совпадение); донора нет — ключ обнуляется (честный отказ).
 * @param {Array|null} [origParts] — детали формы, которые ридер извлёк бы из
 *   исходной записи (catalogParts); undefined — механизм ридера недоступен.
 * @returns {number|null} ключ формы
 */
// ── Ригидный подбор донора (сверления не совпадают «как есть», но совпадают
// после жёсткого перемещения якоря) ──────────────────────────────────────
//
// Скриптовые крепежи (Фасады_мастер и др.) ставят якорь НЕ на грань входа
// сверла: отверстие лежит на z = толщине панели с направлением +z, тогда как
// донорские формы Базиса описывают сверление от якоря (z = 0, −z). Форму
// синтезировать нельзя (ключ = хеш содержимого), но ЖЁСТКОЕ перемещение не
// меняет содержимого: поворот на 90°-краты + сдвиг переводит сверления узла
// в детали донора, а якорь записи перепривязывается — сверления в МИРЕ не
// меняются, меняется лишь то, где Базис считает «началом» крепежа (его
// собственная конвенция: якорь на грани входа — так лежат родные 5x13).

/** 24 осевых поворота (подстановки осей со знаками, det = +1) — матрицы 3×3. */
const ROT24 = (() => {
  const out = [];
  const perm = (a) => {
    const res = [];
    const go = (cur, rest) => {
      if (!rest.length) { res.push(cur); return; }
      for (let i = 0; i < rest.length; i++) go(cur.concat(rest[i]), rest.slice(0, i).concat(rest.slice(i + 1)));
    };
    go([], a);
    return res;
  };
  for (const p of perm([0, 1, 2])) {
    for (const s0 of [1, -1]) for (const s1 of [1, -1]) for (const s2 of [1, -1]) {
      const s = [s0, s1, s2];
      const det = s[0] * s[1] * s[2] * ((p[0] === 1 && p[1] === 0 && p[2] === 2) ? -1 : 1);
      // знак перестановки: только цикл (1,0,2) — нечётная
      if (det !== 1) continue;
      const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
      for (let i = 0; i < 3; i++) m[i][p[i]] = s[i];
      out.push(m);
    }
  }
  return out;
})();

const mulMatVec = (m, v) => [0, 1, 2].map((i) => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]);
const transp = (m) => [[m[0][0], m[1][0], m[2][0]], [m[0][1], m[1][1], m[2][1]], [m[0][2], m[1][2], m[2][2]]];

function quatMul(q, r) {
  return [
    q[3] * r[0] + q[0] * r[3] + q[1] * r[2] - q[2] * r[1],
    q[3] * r[1] - q[0] * r[2] + q[1] * r[3] + q[2] * r[0],
    q[3] * r[2] + q[0] * r[1] - q[1] * r[0] + q[2] * r[3],
    q[3] * r[3] - q[0] * r[0] - q[1] * r[1] - q[2] * r[2],
  ];
}
function quatRotVec(q, v) {
  // v' = q v q⁻¹
  const [x, y, z, w] = q;
  const uv = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
  return [
    v[0] + w * uv[0] + (y * uv[2] - z * uv[1]),
    v[1] + w * uv[1] + (z * uv[0] - x * uv[2]),
    v[2] + w * uv[2] + (x * uv[1] - y * uv[0]),
  ];
}
function quatOfMat(m) {
  const tr = m[0][0] + m[1][1] + m[2][2];
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    return [(m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s, 0.25 * s];
  }
  let i = 0;
  if (m[1][1] > m[0][0]) i = 1;
  if (m[2][2] > m[i][i]) i = 2;
  const j = (i + 1) % 3, k = (j + 1) % 3;
  const s = Math.sqrt(1 + m[i][i] - m[j][j] - m[k][k]) * 2;
  const q = [0, 0, 0, 0];
  q[i] = 0.25 * s;
  q[j] = (m[j][i] + m[i][j]) / s;
  q[k] = (m[k][i] + m[i][k]) / s;
  q[3] = (m[k][j] - m[j][k]) / s;
  return q;
}

/** Доминирующая ось/знак вектора направления (у флагов донора бывают ~1e-16 хвосты). */
function domDir(v) {
  let ax = -1, m = 0.5;
  for (let i = 0; i < 3; i++) { const a = Math.abs(v[i]); if (a > m) { m = a; ax = i; } }
  return ax < 0 ? null : { ax, sg: v[ax] < 0 ? -1 : 1 };
}
const dirVecOf = (h) => {
  const v = [0, 0, 0];
  const ax = Math.round(num(h.axis, 2));
  if (ax >= 0 && ax < 3) v[ax] = num(h.sign, 1) < 0 ? -1 : 1;
  return v;
};

/** Детали записи формы каталога — те же {x,y,z,flags,r,depth,mode,hasMode}, что у библиотеки. */
function catalogPartsOf(rec) {
  const box = partsBoxOf(rec);
  if (!box) return null;
  const out = [];
  for (const o of box.kids || []) {
    const nums = (o.kids || []).filter(isNumT).map((k) => num(k.v));
    if (nums.length < 7) continue;
    out.push({ x: nums[0], y: nums[1], z: nums[2], flags: [nums[3], nums[4], nums[5]], r: Math.abs(nums[6]), depth: Math.abs(nums[7]), mode: Math.round(num(nums[8])), hasMode: true });
  }
  return out.length ? out : null;
}

const close3 = (a, b, eps = 1e-4) => Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps && Math.abs(a[2] - b[2]) <= eps;

/**
 * Подобрать форму-донор под сверления узла с жёстким перемещением:
 * поворот R (из 24 осевых) + сдвиг t переводят позиции сверлений узла в
 * позиции деталей донора (оси/знаки, r, depth, режим — точно). Возвращает
 * { key, rec, R, t } или null. Каталог документа приоритетнее библиотеки
 * (его формы уже живут в этом файле).
 * @param {Array} holes [{x,y,z,axis,sign,r,depth,mode}]
 * @param {Array} [catalogRecs] записи форм каталога документа
 */
export function matchDonorRigid(holes, catalogRecs) {
  if (!Array.isArray(holes) || !holes.length) return null;
  const H = holes.map((h) => ({
    x: num(h.x), y: num(h.y), z: num(h.z),
    r: Math.abs(num(h.r)), depth: Math.abs(num(h.depth)), mode: Math.round(num(h.mode)),
    dir: dirVecOf(h),
  }));
  if (H.some((h) => !domDir(h.dir))) return null;
  const donors = [];
  for (const rec of (catalogRecs || [])) {
    const info = formInfo(rec);
    const parts = info ? catalogPartsOf(rec) : null;
    if (info && parts) donors.push({ key: info.key >>> 0, rec, parts });
  }
  for (const d of FORMS_LIBRARY) {
    if (Array.isArray(d.parts) && d.parts.length) donors.push({ key: d.key >>> 0, rec: null, parts: d.parts, lib: true });
  }
  for (const dn of donors) {
    const D = dn.parts.map((p) => ({
      x: num(p.x), y: num(p.y), z: num(p.z),
      r: Math.abs(num(p.r)), depth: Math.abs(num(p.depth)), mode: Math.round(num(p.mode)),
      dir: Array.isArray(p.flags) ? p.flags : dirVecOf(p),
      hasMode: p.hasMode !== false,
    }));
    if (D.length !== H.length) continue;
    if (dn.lib && D.some((p) => !p.hasMode)) continue; // деталь без режима — своё отверстие фурнитуры
    const Dd = D.map((p) => domDir(p.dir));
    if (Dd.some((x) => !x)) continue;
    for (const R of ROT24) {
      for (let j0 = 0; j0 < H.length; j0++) {
        const dir0 = mulMatVec(R, H[0].dir);
        if (domDir(dir0).ax !== Dd[j0].ax || domDir(dir0).sg !== Dd[j0].sg) continue;
        const Rp0 = mulMatVec(R, [H[0].x, H[0].y, H[0].z]);
        const t = [D[j0].x - Rp0[0], D[j0].y - Rp0[1], D[j0].z - Rp0[2]];
        const used = new Set();
        let ok = true;
        for (let i = 0; i < H.length && ok; i++) {
          const Rpi = mulMatVec(R, [H[i].x, H[i].y, H[i].z]);
          const target = [Rpi[0] + t[0], Rpi[1] + t[1], Rpi[2] + t[2]];
          const Ri = mulMatVec(R, H[i].dir);
          const di = domDir(Ri);
          let found = -1;
          for (let k = 0; k < D.length; k++) {
            if (used.has(k)) continue;
            const q = D[k];
            if (!close3([q.x, q.y, q.z], target)) continue;
            if (Dd[k].ax !== di.ax || Dd[k].sg !== di.sg) continue;
            if (Math.abs(q.r - H[i].r) > 1e-3) continue;
            if (Math.abs(q.depth - H[i].depth) > 1e-3) continue;
            if (q.mode !== H[i].mode) continue;
            found = k; break;
          }
          if (found < 0) ok = false; else used.add(found);
        }
        if (ok) return { key: dn.key, rec: dn.rec, R, t };
      }
    }
  }
  return null;
}

/**
 * Перепривязать якорь записи крепежа под ригидного донора: поза в записи
 * читается как [x,y,z, qx,qy,qz,qw]; новые значения A' = A − M(q)·R⁻¹·t,
 * q' = q ⊗ quat(R⁻¹) — тогда A' + M(q')·q_i = A + M(q)·p_i (сверления в мире
 * не меняются). Группы позиции в записи нет (≥7 числовых полей) — не трогаем.
 */
function reanchorPose(rec, R, t) {
  const group = ((rec && rec.kids) || []).find((k) => {
    if (!k || k.type !== 0) return false;
    const nums = (k.kids || []).filter((x) => (x.type === 5 || x.type === 10) && typeof x.v === 'number');
    return nums.length >= 7 && nums.slice(0, 3).every((x) => typeof x.v === 'number');
  });
  if (!group) return false;
  const fields = (group.kids || []).filter((k) => (k.type === 5 || k.type === 10) && typeof k.v === 'number');
  const A = [num(fields[0].v), num(fields[1].v), num(fields[2].v)];
  const q = [num(fields[3].v), num(fields[4].v), num(fields[5].v), num(fields[6].v, 1)];
  const Rit = mulMatVec(transp(R), t);
  const shift = quatRotVec(q, Rit);
  const q2 = quatMul(q, quatOfMat(transp(R)));
  const vals = [A[0] - shift[0], A[1] - shift[1], A[2] - shift[2], q2[0], q2[1], q2[2], q2[3]];
  for (let i = 0; i < 7; i++) fields[i].v = vals[i];
  return true;
}

export function applyFastenerForm(rec, node, catalog, seedSchema = false, origParts = undefined) {
  const drills = (node && node.fast && node.fast.drill) || [];
  const keyKid = keyKidOf(rec);
  if (!drills.length) {
    // Крепёж без деталей формы (крышки/заглушки): сбрасываем ссылку на
    // форму — иначе клон seed-крепежа тянет за собой 3x1 и «сверлит» панель.
    // ТОЛЬКО в seed-пути: у записей из боевого файла ридер может не извлечь
    // детали формы (структурная схема 2026.9), а ссылка в Базисе рабочая —
    // обнулять её нельзя (Фиксатор: 0 деталей → цеплялась чужая форма).
    if (seedSchema && keyKid && num(keyKid.v)) keyKid.v = 0;
    return null;
  }
  if (!catalog) return null;
  const d = drills[0] || {};
  const r = Math.abs(num(d.r, num(d.d) / 2));
  const depth = Math.abs(num(d.depth));
  if (!r || !depth) return null;
  const name = str(node && node.name).split('\r')[0];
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
  // Живая ссылка на форму из исходного файла — авторитет Базиса: пока форма
  // отвечает текущему сверлению, не пересобираем и не перекидываем ключ
  // (иначе сохранение без правок меняло каталог: «деталей формы 0 → 2»).
  // Форма не найдена/не отвечает (нет ключа, мёртвая ссылка, правка сверления
  // в редакторе, seed-клон с ключом донора) — ищем/синтезируем свою.
  // VERBATIM-ПУТЬ (seed-сохранение прочитанной модели, правки сверления не
  // было — снимок drill0 совпадает): исходная запись формы из файла-донора
  // вставляется ЦЕЛИКОМ с родным ключом. Ключ формы = хеш содержимого
  // (диагностика 2026-11, живой Базис: verbatim живёт, синтез/правка ключа
  // мертвы), поэтому своя форма дороже любой библиотечной — работает и для
  // крепежа без донора в библиотеке (CAMAR 807, многосекционные направляющие).
  if (seedSchema && node && node.fast && node.fast.formRec
      && sameDrillArr(node.fast.drill0, drills)) {
    // на узле запись лежит замороженной (JSON-безопасное дерево, t7 = base64)
    const frec = node.fast.formRec.t !== undefined ? reviveRec(node.fast.formRec) : node.fast.formRec;
    const info = formInfo(frec);
    const vkey = info ? num(info.key) : 0;
    if (vkey) {
      const present = (catalog.kids || []).some((f) => {
        const i = formInfo(f);
        return i && (i.key >>> 0) === (vkey >>> 0);
      });
      if (!present) catalog.kids.push(frec);
      if (keyKid) keyKid.v = vkey;
      return vkey;
    }
  }
  const curKey = keyKid ? num(keyKid.v) : 0;
  if (!seedSchema && origParts !== undefined && samePartsArr(origParts, parts)) {
    // Сверление узла совпадает с тем, что читает ридер из этой записи —
    // правки не было, ссылку и каталог не трогаем.
    return curKey || null;
  }
  if (curKey && !seedSchema) {
    const linked = (catalog.kids || []).find((f) => {
      const i = formInfo(f);
      return i && i.key === curKey;
    });
    if (linked && sameParts(linked, parts)) return curKey;
  }
  const key = ensureForm(catalog, { name, r, depth, mode: num(d.mode), parts });
  if (key === null) {
    // Ригидный донор: сверления узла совпадают с деталями формы после
    // жёсткого перемещения (поворот + сдвиг) — форма живая, якорь записи
    // перепривязывается, сверления в мире не меняются.
    const hit = matchDonorRigid(parts, catalog.kids || []);
    if (hit) {
      const present = (catalog.kids || []).some((f) => {
        const i = formInfo(f);
        return i && (i.key >>> 0) === hit.key;
      });
      if (!present && hit.rec) catalog.kids.push(hit.rec);
      if (keyKid) keyKid.v = hit.key;
      reanchorPose(rec, hit.R, hit.t);
      return hit.key;
    }
    // Честный отказ (донора нет ни «как есть», ни под перемещением): ключ
    // обнуляется ВСЕГДА — у клона шаблона прежний ключ указывает на чужую
    // форму (Конфирмат вместо 5x13), и Базис сверлил бы не тем сверлом;
    // без формы крепёж просто не сверлит (диагностика 2026-11).
    if (keyKid) keyKid.v = 0;
    return null;
  }
  if (keyKid) keyKid.v = key;
  return key;
}

/** Сверление узла не менялось с момента чтения? (снимок drill0 против текущего) */
function sameDrillArr(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const g = a[i], p = b[i] || {};
    for (const k of ['x', 'y', 'z', 'r', 'depth', 'axis', 'sign', 'mode']) {
      if (Math.abs(num(g[k]) - num(p[k])) > 1e-3) return false;
    }
  }
  return true;
}
