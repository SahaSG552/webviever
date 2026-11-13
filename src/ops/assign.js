// src/ops/assign.js — НАЗНАЧЕНИЕ СУЩНОСТИ: какая операция получается из
// нарисованной геометрии, какой у неё профиль, какие параметры.
//
// Формат записи — общий формат Базиса (node.panel.cuts[] / node.panel.holes[]).
// Виды операций — общий словарь src/ops/kinds.js (владелец — 3D-сторона).
//
// Профили пазов — единый словарь src/ops/profiles.js (владелец — 3D-сторона):
// прямой паз (ptype 3) — прямоугольник, угловой (4) — треугольник во всю
// толщину, скос (5) — треугольник глубины d, скругление (7) — четверть-круг.
// Здесь они только ре-экспортируются (потребители зовут их из assign.js).
// «Паз с профилем» (нестандартное сечение) — с библиотекой профилей (итерация 47).
//
// Модуль живёт в L2: работает только с ДАННЫМИ скетча и каталогом профилей,
// который приходит СНАРУЖИ (`opts.catalog`). Про localStorage он не знает —
// этим занимается фасад L3 (src/sketch/profilelib.js).

import { pointOf } from './entity-geom.js';
import { contourArea } from '../geom/contour.js';
import { contourSign, cutMetrics, resizeCut } from './edit.js';
import {
  rectProfile, cornerProfile, chamferProfile, filletProfile,
  profileGeom, profileNormalize, mirrorProfileY, PROFILE_KIND_BY_OPERATION
} from './profiles.js';
import {
  geomOf, anchorProfile, sectionBounds, matchProfile,
  catalogById, catalogOptions, builtinProfiles
} from './profile-catalog.js';
import { cutSide, holeSide, sideState } from './side.js';

export { rectProfile, cornerProfile, chamferProfile, filletProfile };

/**
 * Каталог профилей для операции: переданный извне либо встроенные.
 * Пользовательские записи живут в localStorage (фасад L3) — их сюда приносят.
 */
const catalogOf = (opts) => (opts && opts.catalog) || builtinProfiles();

/** Виды операций по типу нарисованной геометрии (спека §8). */
export const KINDS_BY_GEOM = {
  circle: ['drill'],
  closed: ['pocket', 'slot', 'corner', 'chamfer', 'fillet', 'profileGroove'],
  open: ['slot', 'corner', 'chamfer', 'fillet', 'profileGroove']
};

/** Порядок видов в списке выбора. */
export const KIND_ORDER = ['drill', 'pocket', 'slot', 'corner', 'chamfer', 'fillet', 'profileGroove'];

/** Подпись вида операции (из общего словаря). */
export function kindLabel(kind) {
  return ({
    drill: 'Сверление',
    pocket: 'Выборка',
    slot: 'Прямой паз',
    corner: 'Угловой паз',
    chamfer: 'Скос',
    fillet: 'Скругление',
    profileGroove: 'Паз с профилем',
    mill: 'Фрезеровка',
    groove: 'Паз',
    slotGroove: 'Паз'
  })[kind] || 'Операция';
}

const same = (a, b) => !!a && !!b && Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;

/**
 * Упорядоченная цепочка выбранных элементов.
 * @param {object} sk скетч
 * @param {Array} ents выбранные сущности
 * @returns {Array<{e:object,rev:boolean}>|null} null — цепочка разорвана
 */
export function chainOf(sk, ents) {
  if (!ents || !ents.length) return null;
  const rest = ents.slice();
  const chain = [];
  let cur = rest.shift();
  chain.push({ e: cur, rev: false });
  while (rest.length) {
    const tail = pointOf(sk, cur.p2);
    if (!tail) return null;
    let found = -1, rev = false;
    for (let i = 0; i < rest.length; i++) {
      const e = rest[i];
      const a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
      if (!a || !b) continue;
      if (same(a, tail)) { found = i; rev = false; break; }
      if (same(b, tail)) { found = i; rev = true; break; }
    }
    if (found < 0) return null;               // разрыв — назначать нечего
    cur = rest.splice(found, 1)[0];
    chain.push({ e: cur, rev });
  }
  return chain;
}

/**
 * Связанная цепочка элементов, начиная с указанного.
 *
 * Поведение CAD: клик по отрезку замкнутого контура выбирает ВЕСЬ контур
 * (AutoCAD «выбрать цепь», SOLIDCRAFT — цепь по общей вершине). Цепочка
 * прерывается в стыке, где сходятся больше двух элементов (развилка).
 *
 * @param {object} sk скетч
 * @param {object} ent начальный элемент
 * @returns {Array<object>} элементы цепочки в порядке обхода
 */
export function chainFromEntity(sk, ent) {
  if (!ent) return null;
  if (ent.type === 'circle') return [ent];
  const endsOf = e => (e.type === 'line' || e.type === 'arc') ? [e.p1, e.p2] : [];
  const byPoint = new Map();
  for (const e of sk.entities) {
    if (e.type !== 'line' && e.type !== 'arc') continue;
    for (const pid of endsOf(e)) {
      if (!byPoint.has(pid)) byPoint.set(pid, []);
      byPoint.get(pid).push(e);
    }
  }
  /* единственный сосед по концу; в развилке (>1) цепочка прерывается */
  const neighbour = (e, pid) => {
    const cands = (byPoint.get(pid) || []).filter(x => x.id !== e.id);
    return cands.length === 1 ? cands[0] : null;
  };
  const used = new Set([ent.id]);
  const out = [ent];
  let cur = ent;
  while (cur) {                       // вперёд по p2
    const nb = neighbour(cur, cur.p2);
    if (!nb || used.has(nb.id)) break;
    out.push(nb); used.add(nb.id); cur = nb;
  }
  const back = [];
  cur = ent;
  while (cur) {                       // назад по p1
    const nb = neighbour(cur, cur.p1);
    if (!nb || used.has(nb.id)) break;
    back.unshift(nb); used.add(nb.id); cur = nb;
  }
  return back.concat(out);
}

/**
 * Тип нарисованной геометрии.
 * @returns {'circle'|'closed'|'open'|null}
 */
export function geomKindOf(sk, ents) {
  if (!ents || !ents.length) return null;
  if (ents.length === 1 && ents[0].type === 'circle') return 'circle';
  const chain = chainOf(sk, ents);
  if (!chain) return null;
  const first = chain[0].e, last = chain[chain.length - 1].e;
  const a = pointOf(sk, first.p1), b = pointOf(sk, last.p2);
  return same(a, b) ? 'closed' : 'open';
}

/**
 * Контур траектории по упорядоченной цепочке (в СК панели).
 * @param {object} sk скетч
 * @param {Array<{e:object,rev:boolean}>} chain цепочка
 * @param {boolean} closed замкнута ли цепочка
 */
export function chainContour(sk, chain, closed) {
  const elems = [];
  for (const step of chain || []) {
    const e = step.e;
    const a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
    if (!a || !b) continue;
    if (e.type === 'line') {
      elems.push({ t: 'line', p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y } });
    } else if (e.type === 'arc') {
      const c = pointOf(sk, e.c);
      if (!c) continue;
      elems.push({
        t: 'arc', c: { x: c.x, y: c.y }, p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y },
        r: e.r, dir: step.rev ? !e.dir : e.dir
      });
    }
  }
  if (!elems.length) return null;
  // знак ориентации — только для замкнутого контура (как в bazis.js → signArea)
  const area = closed ? contourArea(elems) : 0;
  return { ccw: area ? area >= 0 : true, elems };
}

/** Виды, допустимые для данной геометрии. */
export function kindsFor(geom) {
  return KINDS_BY_GEOM[geom] || [];
}

/* ─────────────────────────── сечения (профили) ─────────────────────────── */

/**
 * Сечение по виду ОПЕРАЦИИ — через общий словарь профилей.
 * «Выборка», фрезеровка и «паз с профилем» — произвольное сечение: оно
 * приходит в opts.prof, иначе сечения нет.
 */
export function profileFor(kind, p, thk, opts) {
  const pk = PROFILE_KIND_BY_OPERATION[kind];
  if (!pk) return null;
  return pk === 'custom'
    ? (opts && opts.prof ? profileGeom(pk, p, thk, opts) : null)
    : profileGeom(pk, p, thk);
}

/**
 * id библиотеки, которому соответствует сечение (по геометрии, без хранения id).
 * @param {object|Array} prof сечение
 * @param {number} thk толщина
 * @param {object} [opts] { catalog } — каталог профилей
 */
export function profileIdOf(prof, thk, opts) {
  const found = matchProfile(prof, { thk, catalog: catalogOf(opts) });
  return found ? found.id : '';
}

/**
 * Сечение «паза с профилем»: из библиотеки по id либо нарисованное вручную.
 *
 * Привязка к (0;0) обязательна: сравнение с библиотекой и постановка сечения
 * на грань (`placeProfileToFace`) считают габарит сечения, а нарисовано оно
 * может быть где угодно в плоскости скетча.
 *
 * @param {object} o { profile — id библиотеки, prof — нарисованное сечение }
 * @param {number} thk толщина панели
 * @param {object} [opts] { keep: true } — НЕ привязывать к началу.
 *   Привязка убивает позицию сечения поперёк траектории (она живёт в X
 *   координат prof), поэтому редактор сечения работает без неё.
 *   `catalog` — каталог профилей (по умолчанию — свои + встроенные).
 * @returns {{prof:object, anchor:{x,y}, bb:object}|null}
 */
export function resolveSection(o, thk, opts) {
  const t = Math.abs(Number(thk) || 16);
  let src = null;
  if (o && o.profile) {
    const rec = catalogById(catalogOf(opts), o.profile);
    if (rec) src = geomOf(rec, t);
  }
  if (!src && o && o.prof) src = profileNormalize(o.prof);
  if (!src || !src.elems || !src.elems.length) return null;
  if (opts && opts.keep) {
    const bb = sectionBounds(src);
    if (!bb) return null;
    return { prof: src, anchor: { x: bb.x0, y: bb.y0 }, bb };
  }
  const anchored = anchorProfile(src);
  if (!anchored) return null;
  return { prof: anchored.prof, anchor: anchored.anchor, bb: sectionBounds(anchored.prof) };
}

/* ─────────────────────────── запись Базиса ─────────────────────────── */

/**
 * Контур, прилетевший из скетча (`chainContour`), в XML-готовом виде: у дуг
 * там нет `a1`/`a2`, а `modelxml.js → serContour` пишет их безусловно —
 * без досчёта в файл уйдёт `a1="undefined"` и Базис дугу не восстановит.
 */
const contourOf = traj => (traj ? profileNormalize({ ccw: true, elems: traj.elems }) : null);

/** Число с точностью выгрузки Базиса (3 знака) — для w/d из габарита сечения. */
const r3 = v => Math.round(Number(v) * 1000) / 1000;

/** Копия элементов контура — карта правок не должна aliasить живую запись. */
const cloneElems = elems => elems.map(e => ({
  ...e,
  ...(e.p1 ? { p1: { ...e.p1 } } : {}),
  ...(e.p2 ? { p2: { ...e.p2 } } : {}),
  ...(e.c ? { c: { ...e.c } } : {}),
}));

/**
 * Новая операция-паз/выборка (общий формат Базиса).
 * @param {string} kind вид операции
 * @param {object} o { traj, thk, side, params, prof, keep, catalog }
 */
export function buildNewCut(kind, o) {
  const thk = Math.abs(Number(o.thk) || 16);
  const side = o.side === 'top' ? 'top' : 'bottom';
  const front = side === 'top' ? 1 : 0;
  const p = o.params || {};
  const traj = o.traj || null;
  const base = {
    type: '0', front, thick: 0,
    w: 0, d: 0, ang: 0, r: 0, off: 0, off2: 0
  };
  let rec;
  switch (kind) {
    case 'pocket': {
      // выборка: профиля-области нет траектории — prof в СК панели, глубина = |thick|
      const depth = Math.abs(Number(p.depth) || thk);
      rec = {
        ...base, type: '2', thick: side === 'top' ? -depth : depth,
        d: depth, w: 0, ang: 0, r: 0, off: 0, off2: 0,
        prof: contourOf(traj)
      };
      break;
    }
    case 'slot':
      rec = { ...base, ptype: '3', w: Math.abs(Number(p.w) || 0), d: Math.abs(Number(p.d) || 0), prof: rectProfile(p.w, p.d) };
      break;
    case 'corner':
      rec = { ...base, ptype: '4', ang: Number(p.ang) || 45, prof: cornerProfile(p.ang, thk) };
      break;
    case 'chamfer': {
      const depth = Math.abs(Number(p.d) || 0);
      rec = { ...base, ptype: '5', ang: Number(p.ang) || 45, off: depth, prof: chamferProfile(depth, p.ang) };
      break;
    }
    case 'fillet':
      rec = { ...base, ptype: '7', r: Math.abs(Number(p.r) || 0), prof: filletProfile(p.r, thk) };
      break;
    case 'profileGroove': {
      /* Паз с профилем: сечение — из библиотеки (id) или нарисованное.
         id НЕ пишется в запись: формат model.xml поля «профиль» не знает
         (passthrough() залил бы его в файл), поэтому вид и имя восстанавливаются
         по геометрии (`matchProfile`).
         keep — сечение НЕ привязывается к началу: позиция поперёк траектории
         живёт в X координат prof (редактор сечения, спека §4.5). */
      const sec = resolveSection({ profile: p.profile, prof: o.prof || p.prof }, thk, { keep: o.keep, catalog: o.catalog });
      if (!sec) return null;
      rec = { ...base, ptype: '1', w: r3(sec.bb.w), d: r3(sec.bb.h), prof: sec.prof };
      break;
    }
    default:
      return null;
  }
  if (traj && kind !== 'pocket') rec.traj = contourOf(traj);
  const sign = kindLabel(kind);
  rec.name = sign;
  rec.sign = sign;
  return rec;
}

/**
 * Новое отверстие (общий формат Базиса).
 * @param {object} o { x, y, d, depth, side, thk }
 */
export function buildNewHole(o) {
  const thk = Math.abs(Number(o.thk) || 16);
  const side = o.side === 'top' ? 'top' : 'bottom';
  const d = Math.abs(Number(o.d) || 0);
  const depth = Math.abs(Number(o.depth) || 0);
  const through = depth >= thk - 0.01;
  return {
    x: Number(o.x) || 0,
    y: Number(o.y) || 0,
    z: side === 'top' ? thk : 0,     // точка входа на грани
    dx: 0, dy: 0,
    dz: side === 'top' ? -1 : 1,     // сверло — в материал
    d, r: d / 2,
    depth: through ? thk : depth,
    mode: through ? '1' : '2'
  };
}

/* ─────────────────────────── параметры ─────────────────────────── */

const SIDE_OPTIONS = [
  { value: 'top', label: 'Лицевая (Z+)' },
  { value: 'bottom', label: 'Обратная (Z−)' }
];

/* Сверление может быть сквозным — тогда грань «обе» (контракт paramsOfKind). */
const DRILL_SIDE_OPTIONS = SIDE_OPTIONS.concat([{ value: 'both', label: 'Обе (сквозное)' }]);

/**
 * Поля параметров операции по виду — для панели.
 * @param {string} kind вид операции
 * @param {object} p значения (paramsOfKind или свои)
 * @param {number} thk толщина панели
 * @param {object} [opts] { catalog } — каталог профилей (для «паза с профилем»)
 */
export function paramFields(kind, p, thk, opts) {
  const t = Math.abs(Number(thk) || 16);
  const side = {
    key: 'side', label: 'Грань', type: 'select', value: p.side || 'top',
    options: kind === 'drill' ? DRILL_SIDE_OPTIONS : SIDE_OPTIONS
  };
  // null = «параметра нет» (контракт paramsOfKind) — поле не редактируется
  const numOrNull = v => (v == null ? null : Number(v) || 0);
  switch (kind) {
    case 'drill':
      return [
        { key: 'd', label: 'Ø', unit: 'мм', value: numOrNull(p.d) },
        { key: 'depth', label: 'Глубина', unit: 'мм', value: numOrNull(p.depth), readonly: p.depth == null },
        side
      ];
    case 'pocket':
      return [
        { key: 'depth', label: 'Глубина', unit: 'мм', value: numOrNull(p.depth), readonly: p.depth == null },
        side
      ];
    case 'slot':
      return [
        { key: 'w', label: 'Ширина', unit: 'мм', value: numOrNull(p.w) },
        { key: 'd', label: 'Глубина', unit: 'мм', value: numOrNull(p.d) },
        side
      ];
    case 'corner':
      return [
        { key: 'ang', label: 'Угол', unit: '°', value: numOrNull(p.ang) },
        { key: 'depth', label: 'Глубина', unit: 'мм', value: t, readonly: true },
        side
      ];
    case 'chamfer':
      return [
        { key: 'd', label: 'Глубина', unit: 'мм', value: numOrNull(p.d) },
        { key: 'ang', label: 'Угол', unit: '°', value: numOrNull(p.ang) },
        side
      ];
    case 'fillet':
      return [
        { key: 'r', label: 'Радиус', unit: 'мм', value: numOrNull(p.r) },
        { key: 'depth', label: 'Глубина', unit: 'мм', value: t, readonly: true },
        side
      ];
    case 'profileGroove':
      /* Ширина и глубина — из габарита сечения, правятся только самим сечением
         (или выбором профиля из библиотеки), поэтому поля только читаемые.
         Значение списка: явный id → id из назначения (строка!) → по геометрии.
         У активной операции p.profile — БУЛЕВО (см. entities.js → paramsOfKind),
         поэтому строковое поле различается по типу, а не по «есть ли значение». */
      return [
        {
          key: 'profile', label: 'Профиль', type: 'select',
          value: p.profileId || (typeof p.profile === 'string' ? p.profile : '') || profileIdOf(p.prof, t, opts),
          options: catalogOptions(catalogOf(opts))
        },
        { key: 'w', label: 'Ширина', unit: 'мм', value: numOrNull(p.w), readonly: true },
        { key: 'd', label: 'Глубина', unit: 'мм', value: numOrNull(p.d), readonly: true },
        side
      ];
    default:
      return [];
  }
}

/**
 * Сечение «паза с профилем»: из библиотеки по id либо нарисованное вручную.
 * Габарит привязанного сечения диктует `w`/`d` — иначе параметры разошлись бы
 * с геометрией (3D читает w/d именно из габарита профиля).
 * @returns {boolean} записано ли
 */
function applySectionTo(rec, profileId, drawn, thk, opts) {
  const sec = resolveSection({ profile: profileId, prof: drawn }, thk, opts);
  if (!sec) return false;
  rec.prof = sec.prof;
  rec.w = r3(sec.bb.w);
  rec.d = r3(sec.bb.h);
  // замена сечения = «паз с профилем»: ptype 1, иначе запись осталась бы в
  // прежнем виде (скругление/скос) и kindOfCut продолжал бы её так классифицировать
  rec.ptype = '1';
  return true;
}

/**
 * Записать значение параметра в запись операции (общий формат Базиса).
 * Профиль пересобирается — иначе сечение разойдётся с параметром.
 * @param {object} [opts] { catalog } — каталог профилей
 * @returns {boolean} записано ли
 */
export function applyParamTo(rec, kind, key, value, thk, opts) {
  if (!rec) return false;
  const t = Math.abs(Number(thk) || 16);
  // грань — строковое значение ('top'/'bottom'), поэтому разбираем её раньше чисел
  if (key === 'side') {
    const top = value === 'top';
    if (kind === 'drill') { rec.z = top ? t : 0; rec.dz = top ? -1 : 1; return true; }
    if (kind === 'pocket') {
      rec.front = top ? 1 : 0;
      rec.thick = top ? -Math.abs(rec.d || t) : Math.abs(rec.d || t);
      return true;
    }
    rec.front = top ? 1 : 0;
    return true;
  }
  // профиль — тоже строка (id библиотеки), разбираем до числового гейта
  if (key === 'profile') {
    return kind === 'profileGroove' && applySectionTo(rec, value, null, t, opts);
  }
  const v = Number(value);
  if (!isFinite(v)) return false;
  switch (kind) {
    case 'drill':
      if (key === 'd') { rec.d = Math.abs(v); rec.r = Math.abs(v) / 2; return true; }
      if (key === 'depth') {
        const through = Math.abs(v) >= t - 0.01;
        rec.depth = through ? t : Math.abs(v);
        rec.mode = through ? '1' : '2';
        return true;
      }
      return false;
    case 'pocket':
      if (key === 'depth') {
        const depth = Math.abs(v);
        rec.d = depth;
        rec.thick = rec.front ? -depth : depth;
        return true;
      }
      return false;
    case 'slot':
      if (key === 'w') { rec.w = Math.abs(v); rec.prof = rectProfile(rec.w, rec.d); return true; }
      if (key === 'd') { rec.d = Math.abs(v); rec.prof = rectProfile(rec.w, rec.d); return true; }
      return false;
    case 'corner':
      if (key === 'ang') { rec.ang = v; rec.prof = cornerProfile(rec.ang, t); return true; }
      return false;
    case 'chamfer':
      if (key === 'd') { rec.off = Math.abs(v); rec.prof = chamferProfile(rec.off, rec.ang); return true; }
      if (key === 'ang') { rec.ang = v; rec.prof = chamferProfile(rec.off, rec.ang); return true; }
      return false;
    case 'fillet':
      if (key === 'r') { rec.r = Math.abs(v); rec.prof = filletProfile(rec.r, t); return true; }
      return false;
    default:
      return false;
  }
}

/** Знак ориентированного контура (1 — против часовой). */
export { contourSign };

/** Параметры-строки: числовой гейт в applyParamEdit их отбросил бы. */
const STRING_KEYS = new Set(['side', 'profile']);

/**
 * Правка параметра операции — запись + карта правок.
 * Карта нужна, чтобы правка ПЕРЕЖИЛА «Применить»: applyEdits() собирает
 * выходную панель с исходной копии node.panel (итерация 44).
 * @param {object} rec запись операции
 * @param {string} kind вид операции
 * @param {string} key параметр
 * @param {number|string} value значение
 * @param {number} thk толщина
 * @param {number} idx индекс операции
 * @param {object} edits карта правок (cutEdits / holeEdits)
 * @param {object} [opts] { catalog } — каталог профилей
 * @returns {boolean} записано ли
 */
export function applyParamEdit(rec, kind, key, value, thk, idx, edits, opts) {
  const v = STRING_KEYS.has(key) ? value : Number(value);
  if (!STRING_KEYS.has(key) && !isFinite(v)) return false;
  const t = Math.abs(Number(thk) || 16);
  /* привязка сечения к грани ДО пересборки: applyParamTo строит канонический
     профиль (у нижней грани) — без снимка операция «переезжает» на другую
     грань (скос у верхней грани → паз уезжает вниз) */
  const m = cutMetrics(rec, thk);
  const prev = (edits && idx != null) ? (edits[idx] || {}) : null;
  /* нарисованное сечение живёт по своей грани (applySectionEdit →
     placeSectionOnFace): смена грани переносит его на другую сторону толщины */
  const drawn = !!(prev && prev.profEdited && rec && rec.prof);
  if (!applyParamTo(rec, kind, key, v, thk, opts)) return false;
  if (drawn && key === 'side') moveSectionToSide(rec, t, v);
  if (edits && idx != null) {
    /* ВСЕ параметры операции храним в карте params: одна запись на параметр
       затирала бы предыдущий (правка w, потом d — в модель уходило старое w). */
    const next = {
      ...prev,
      param: key,
      value: v,
      kind,
      params: { ...(prev.params || {}), [key]: v },
      metrics: prev.metrics || m,
    };
    /* выбор профиля из библиотеки ПЕРЕСТРАИВАЕТ сечение: снимок нарисованного
       и его габариты больше не в силе — иначе «Применить» растянул бы новый
       профиль по старым w/d (resizeCut на прямоугольном сечении их перестраивает) */
    if (key === 'profile') {
      delete next.profEdited;
      delete next.profElems;
      delete next.profCc;
      delete next.w;
      delete next.d;
    }
    edits[idx] = next;
  }
  return true;
}

/**
 * Сечение операции — нарисованное вручную (итерация 47, «паз с профилем»).
 *
 * От applyParamEdit отличается тем, что профиль больше НЕ перестраивается
 * параметром: карта правок помечается `profEdited`, и applyEditsToPanel
 * пропускает пересборку — остаётся только поставить сечение на грань
 * операции (из скетча оно приходит в произвольном месте).
 *
 * `profElems` + `w`/`d` — перенос GEOMETRY: applyEdits() (src/sketch/ui.js)
 * собирает выходную панель из скетча, и без снимка нарисованное сечение
 * попало бы в resizeCut (то есть было бы растянуто по старым w/d).
 *
 * @param {object} rec запись операции
 * @param {string} kind вид операции
 * @param {object} prof нарисованное сечение (контур Базиса)
 * @param {number} thk толщина
 * @param {number} idx индекс операции
 * @param {object} edits карта правок
 * @returns {boolean} записано ли
 */
export function applySectionEdit(rec, kind, prof, thk, idx, edits, opts) {
  const t = Math.abs(Number(thk) || 16);
  const o = opts || {};
  const m = cutMetrics(rec, t);
  if (!applySectionTo(rec, null, prof, t, { keep: o.keep })) return false;
  placeSectionOnFace(rec, t, m);
  if (edits && idx != null) {
    const prev = edits[idx] || {};
    const params = { ...(prev.params || {}) };
    /* нарисованное сечение важнее выбора из библиотеки: профиль параметром
       больше не перестраивается (последнее действие — в силе) */
    delete params.profile;
    if (prev.param === 'profile') { delete prev.param; delete prev.value; }
    /* грань операции — в карту правок: без неё «Применить» вернул бы прежнюю
       грань, а сечение осталось бы посаженным по старой (final — уже посажено,
       двигать его второй раз нельзя) */
    if (o.final) params.side = rec.front ? 'top' : 'bottom';
    edits[idx] = {
      ...prev,
      kind: 'profileGroove',
      profEdited: true,
      profElems: cloneElems(rec.prof.elems),
      profCc: rec.prof.ccw !== false,
      w: rec.w,
      d: rec.d,
      params,
      metrics: prev.metrics || m,
      /* final — сечение УЖЕ посажено на грань (редактор сечения), при смене
         грани двигать его второй раз нельзя (для сечения вне толщины
         moveSectionToSide отзеркалил бы его повторно) */
      ...(o.final ? { profFinal: true } : {}),
    };
  }
  return true;
}

/**
 * Перенос карт правок в выходную панель (вызывается из applyEdits()).
 *
 * Вызывается ПОСЛЕ sketchToOps(): тот пересобирает профиль операции из
 * геометрии скетча, и без переноса правка параметра (R5 → R10) затиралась бы.
 * applyParamTo сам разбирает и 'side': для сверления это z/dz, для выборки
 * front/thick, для прочих — front.
 *
 * @param {object} panel выходная панель
 * @param {object} cutEdits правки операций
 * @param {object} holeEdits правки отверстий
 * @param {number} thk толщина детали (профиль пересобирается под неё)
 * @param {string|null} [face] текущая грань — правило стороны (итерация A)
 * @param {(msg:string)=>void} [warn] сборщик предупреждений
 * @returns {object} та же панель
 */
export function applyEditsToPanel(panel, cutEdits, holeEdits, thk, face, warn) {
  const t = Math.abs(Number(thk) || 16);
  for (const [i, ed] of Object.entries(cutEdits || {})) {
    const c = panel.cuts && panel.cuts[i];
    if (!c) continue;
    /* ПРАВИЛО СТОРОНЫ (итерация A): правка чужой стороны в модель не идёт */
    if (face && !sideState(cutSide(c, t), face).own) {
      if (warn) warn('Правка паза на другой стороне не применена');
      continue;
    }
    const params = ed.params || (ed.param ? { [ed.param]: ed.value } : null);
    /* сечение правили вручную — параметром оно не перестраивается. На грань
       операции его уже поставили при назначении (applySectionEdit →
       placeSectionOnFace): сдвигать его обратно нельзя — посадка на верхнюю
       грань это ЗЕРКАЛИРОВАНИЕ, а сдвиг сломал бы посадку. */
    if (!params) continue;
    for (const [key, value] of Object.entries(params)) {
      /* привязка к грани: снимок из карты правок (грань ДО первой правки),
         иначе — метрики текущего сечения */
      const m = ed.metrics || cutMetrics(c, t);
      if (ed.kind === 'slot' && (key === 'w' || key === 'd')) {
        /* прямоугольное сечение: перестраиваем С ПРИВЯЗКОЙ К ГРАНИ
           (resizeCut сохраняет грань и якорь по X) */
        if (key === 'w') c.w = Math.abs(value);
        if (key === 'd') c.d = Math.abs(value);
        resizeCut(c, t, c.w, c.d);
        if (m) placeProfileToFace(c, m, t);
        continue;
      }
      if (ed.profEdited && key === 'side') {
        /* смена грани переносит нарисованное сечение на другую сторону толщины.
           profFinal — сечение уже посажено на грань (редактор сечения): двигать
           его второй раз нельзя, отражение повторилось бы. */
        if (!ed.profFinal) moveSectionToSide(c, t, value);
        applyParamTo(c, ed.kind || 'slot', key, value, t);
        continue;
      }
      if (!applyParamTo(c, ed.kind || 'slot', key, value, t)) continue;
      if (m) placeProfileToFace(c, m, t);
    }
  }
  for (const [i, ed] of Object.entries(holeEdits || {})) {
    const h = panel.holes && panel.holes[i];
    if (!h) continue;
    /* ПРАВИЛО СТОРОНЫ (итерация A): правка чужой стороны в модель не идёт */
    if (face && !sideState(holeSide(h, t), face).own) {
      if (warn) warn('Правка отверстия на другой стороне не применена');
      continue;
    }
    const params = ed.params || (ed.param ? { [ed.param]: ed.value } : null);
    if (!params) continue;
    for (const [key, value] of Object.entries(params)) {
      applyParamTo(h, 'drill', key, value, t);
    }
  }
  return panel;
}

/**
 * Вернуть пересобранное сечение на ту же грань, что была до правки.
 *
 * Сечение строится канонически (у нижней или верхней грани), а операция может
 * быть на другой грани — без возврата паз «переезжает» на другую сторону
 * толщины (Базис: профиль живёт в prof, Y — координата толщины 0..thk).
 *
 * @param {object} cut запись операции
 * @param {object} m метрики ДО правки (cutMetrics)
 * @param {number} thk толщина
 */
export function placeProfileToFace(cut, m, thk) {
  const prof = cut && cut.prof && cut.prof.elems;
  if (!prof || !prof.length) return;
  const bb = cutMetrics(cut, thk);
  if (!bb) return;
  const h = bb.y1 - bb.y0;
  let y0;
  if (m.face === 'high') y0 = m.thk - h;
  else if (m.face === 'low') y0 = 0;
  else if (m.face === 'mid') y0 = (m.y0 + m.y1) / 2 - h / 2;
  else return;                          // mill — сечение вне толщины, не трогаем
  const dy = y0 - bb.y0;
  const dx = m.x0 - bb.x0;
  if (!dy && !dx) return;
  for (const e of prof) {
    for (const q of [e.p1, e.p2, e.c]) { if (!q) continue; q.x += dx; q.y += dy; }
  }
}

/* ─────────────────── посадка НАРИСОВАННОГО сечения на грань ───────────────────
   Нарисованное сечение привязано к (0;0): грань сечения — точка (0;0),
   глубина — в +Y (docs/agents/cuts.md, «Паз с профилем»). На нижней грани
   панели сечение лежит как есть (Y 0…d), на верхней — зеркально относительно
   середины толщины (Y thk−d…thk): так Базис хранит паз с профилем на верхней
   грани (эталон public/samples/MEBCOM1245.model.xml: front="1" → prof ccw="0"
   Y[4;16] — точки и порядок обхода зеркальны front="0" Y[0;12]). */

/**
 * Грань операции для нарисованного сечения.
 *
 * Источник — флаг front (Базис: 1 — верхняя грань, 0 — нижняя); если флага
 * нет — прежнее положение сечения (по метрикам).
 *
 * @param {object} rec запись операции
 * @param {number} thk толщина
 * @param {object} [m] метрики ПРЕЖДЕГО сечения
 * @returns {'top'|'bottom'|'mid'} грань ('mid' — грань не задана, сечение в середине)
 */
export function sectionFaceOf(rec, thk, m) {
  const f = rec && rec.front;
  if (f === 1 || f === '1') return 'top';
  if (f === 0 || f === '0') return 'bottom';
  const mm = m || cutMetrics(rec, thk);
  if (!mm) return 'bottom';
  if (mm.face === 'high') return 'top';
  if (mm.face === 'mid') return 'mid';
  return 'bottom';
}

/**
 * Поставить нарисованное сечение на грань операции.
 *
 * Сечение приходит каноном (привязка к (0;0): грань при Y=0, X — поперёк паза,
 * локальная система, как в эталоне). На нижней грани его двигать не надо; на
 * верхней — зеркало относительно середины толщины (Y → thk−Y, порядок точек
 * ТОТ ЖЕ, знак обхода меняется): так Базис хранит паз с профилем на верхней
 * грани (эталон public/samples/Test.model.xml, thk 19: front="1" → prof ccw="0"
 * Y[15;19], front="0" → prof ccw="1" Y[0;4]).
 *
 * @param {object} cut запись операции
 * @param {number} thk толщина
 * @param {object} [m] метрики прежнего сечения
 */
export function placeSectionOnFace(cut, thk, m) {
  if (!cut || !cut.prof) return;
  const t = Math.abs(Number(thk) || 16);
  const face = sectionFaceOf(cut, t, m);
  if (face === 'top') {
    cut.prof = mirrorProfileY(cut.prof, t);
    return;
  }
  if (face === 'mid') {
    /* грань не задана — держим СЕРЕДИНУ прежнего сечения (как раньше) */
    placeSectionMid(cut, m, t);
    return;
  }
  /* нижняя грань: канон уже Y 0…d */
}

/**
 * Сдвинуть сечение по Y так, чтобы его середина совпала с серединой прежнего
 * сечения (грань операции не задана — сечение «висит» в толщине).
 */
function placeSectionMid(cut, m, thk) {
  const prof = cut && cut.prof && cut.prof.elems;
  if (!prof || !prof.length || !m) return;
  const bb = cutMetrics(cut, thk);
  if (!bb) return;
  const dy = (m.y0 + m.y1) / 2 - (bb.y0 + bb.y1) / 2;
  if (!dy) return;
  for (const e of prof) {
    for (const q of [e.p1, e.p2, e.c]) { if (!q) continue; q.y += dy; }
  }
}

/**
 * Перенести нарисованное сечение на другую грань (правка параметра «Грань»).
 *
 * Зеркалирование относительно середины толщины обратимо, поэтому сечение
 * сначала возвращается в канон (грань при Y=0), потом кладётся на новую грань.
 *
 * @param {object} cut запись операции
 * @param {number} thk толщина
 * @param {string} side 'top' | 'bottom'
 */
export function moveSectionToSide(cut, thk, side) {
  if (!cut || !cut.prof) return;
  const t = Math.abs(Number(thk) || 16);
  const m = cutMetrics(cut, t);
  const face = m ? m.face : 'low';
  const nowTop = side === 'top';
  if ((face === 'high') === nowTop) return;
  /* в канон (грань при Y=0): с верхней грани — зеркалом, из середины — сдвигом */
  let canonical = cut.prof;
  if (face === 'high') canonical = mirrorProfileY(cut.prof, t);
  else if (face === 'mid') canonical = shiftSectionToY0(cut.prof, m);
  cut.prof = nowTop ? mirrorProfileY(canonical, t) : canonical;
}

/** Сдвинуть сечение по Y так, чтобы нижняя кромка была при Y=0 (канон). */
function shiftSectionToY0(prof, m) {
  return {
    ccw: prof.ccw,
    elems: prof.elems.map(e => {
      const o = { ...e };
      for (const k of ['p1', 'p2', 'c']) {
        if (o[k]) o[k] = { ...o[k], y: o[k].y - m.y0 };
      }
      return o;
    }),
  };
}
