// src/sketch/selection.js — ЕДИНИЦА ВЫДЕЛЕНИЯ (итерация 44).
//
// По умолчанию выделяется ЕДИНИЦА: контур детали, операция (паз/выборка/
// сверление) или нарисованная цепочка. Отдельные элементы и точки — только
// по Ctrl+Shift (режим «элементы»).
//
// Мир (worlds.js) отвечает за СКЛЕЙКУ точек, единица — за ВЫБОР: отрезок,
// нарисованный в контуре детали, склеивается с контуром по узлу, но
// ВЫБИРАЕТСЯ ОТДЕЛЬНО (иначе клик по нему выделял бы всю деталь).
//
// Геометрию рамки берём из src/sketch/select.js: там уже есть нормализация
// прямоугольника (углы приходят в любом порядке), точный габарит элемента
// и пересечение с рамкой («в окне» / «через»).
import { chainFromEntity } from '../ops/assign.js';
import { normBox, entityBounds, entityHitsBox, xlineHitsBox } from './select.js';

/**
 * Единицы, целиком попавшие в выделение.
 *
 * Единица считается выделенной, только если выделены ВСЕ её элементы:
 * выделенное одно ребро контура — это ещё не контур.
 *
 * @param {object} sk скетч
 * @param {object} state состояние редактора (sel, selGranular)
 * @returns {Set<string>} ключи единиц ('contour:0', 'cut:3', 'hole:1')
 */
export function computeUnits(sk, state) {
  if (state.selGranular) return new Set();
  const out = new Set();
  // группа: ключ единицы + все её элементы
  const groups = new Map();
  for (const e of sk.entities) {
    if (!state.sel.has(e.id)) continue;
    const u = unitOf(sk, e);
    if (!u || u.kind === 'chain') continue;
    const key = u.kind + '|' + u.key;
    let g = groups.get(key);
    if (!g) { g = { key: u.key, ids: new Set() }; groups.set(key, g); }
    for (const x of unitElements(sk, u)) g.ids.add(x.id);
  }
  for (const g of groups.values()) {
    let all = true;
    for (const id of g.ids) if (!state.sel.has(id)) { all = false; break; }
    if (all) out.add(g.key);
  }
  return out;
}

/**
 * Кэш единиц выделения: считаются ОДИН раз на кадр.
 *
 * computeUnits — O(сущностей): на 10 500 сущностях это 63 мс, в цикле
 * отрисовки кадр «дёргается». Поэтому единицы считаются один раз и
 * переиспользуются, пока не изменится выделение или сам скетч.
 *
 * Подпись: объект скетча (замена скетча = новый объект) + число элементов +
 * контрольная сумма id выделения + признак посегментного режима.
 * invalidate() — ручной сброс (ui.js → draw() в начале кадра).
 *
 * @param {object|function} skOrGetter скетч или функция, возвращающая его
 * @param {object} state состояние редактора
 */
export function makeUnitsCache(skOrGetter, state) {
  const getSk = () => (typeof skOrGetter === 'function' ? skOrGetter() : skOrGetter);
  const ids = new WeakMap();
  let nextId = 1;
  let skRef = null, skId = 0, sig = null, val = null;
  return {
    get() {
      const s = getSk();
      if (s !== skRef) {
        skRef = s;
        if (!ids.has(s)) ids.set(s, nextId++);
        skId = ids.get(s);
        sig = null;
      }
      let n = 0, sum = 0;
      const sel = state.sel;
      if (sel) for (const id of sel) { n++; sum += id; }
      const sg = skId + '|' + n + '|' + sum + '|'
        + (s && s.entities ? s.entities.length : 0) + '|' + (state.selGranular ? 1 : 0);
      if (sg !== sig) { sig = sg; val = computeUnits(s, state); }
      return val;
    },
    invalidate() { sig = null; val = null; }
  };
}

/**
 * Ключ единицы элемента.
 *
 * Порядок ВАЖЕН: сначала РОЛЬ операции, потом мир-владелец 'cut:3' / 'hole:3'
 * (дорисованный сегмент), потом контур, иначе — цепочка построения.
 * Роль впереди контура: профиль выборки приходит с role='cut' + loop:0
 * (opsToSketch) — иначе профиль попал бы в контур детали.
 * Отличие от worlds.js → worldOf (там владелец впереди роли) — осознанное:
 * в единице выделения операция должна побеждать контур.
 *
 * @param {object} sk скетч
 * @param {object} e элемент
 * @returns {{kind:'contour'|'cut'|'hole'|'chain', key:string}|null}
 */
export function unitKeyOf(sk, e) {
  if (!e) return null;
  const m = e.meta || {};
  if (m.role === 'cut') return { kind: 'cut', key: 'cut:' + (m.idx != null ? m.idx : 0) };
  if (m.role === 'hole') return { kind: 'hole', key: 'hole:' + (m.idx != null ? m.idx : 0) };
  // дорисованный в операцию сегмент: мир задан entityId ('cut:3' / 'hole:3')
  const w = m.entityId ? String(m.entityId) : null;
  if (w && w.startsWith('cut:')) return { kind: 'cut', key: w };
  if (w && w.startsWith('hole:')) return { kind: 'hole', key: w };
  if (m.loop != null) return { kind: 'contour', key: 'contour:' + m.loop };
  return { kind: 'chain', key: 'chain:' + e.id };
}

/**
 * Единица элемента.
 * @returns {{kind:string, key:string, startId?:number}}
 */
export function unitOf(sk, e) {
  const u = unitKeyOf(sk, e);
  if (!u) return null;
  return u.kind === 'chain' ? { ...u, startId: e.id } : u;
}

/**
 * Элементы единицы.
 * @returns {Array<object>}
 */
export function unitElements(sk, unit) {
  if (!unit) return [];
  if (unit.kind === 'chain') {
    const startId = unit.startId != null ? unit.startId : +String(unit.key).split(':')[1];
    const e = sk.entities.find(x => x.id === startId);
    if (!e) return [];
    /* цепочка построения — только свои элементы: чужой мир (контур детали)
       в цепочку не входит, иначе клик по дорисованному в контур сегменту
       выделил бы весь контур */
    const group = buildGroupOf(e);
    return (chainFromEntity(sk, e) || [e]).filter(x => buildGroupOf(x) === group);
  }
  return sk.entities.filter(e => {
    const k = unitKeyOf(sk, e);
    return !!k && k.kind === unit.kind && k.key === unit.key;
  });
}

/**
 * Группа построения: элементы, нарисованные в одну сущность (entityId),
 * образуют цепочку; элементы контура (meta.loop) — отдельная группа.
 */
function buildGroupOf(e) {
  const m = (e && e.meta) || {};
  if (m.loop != null) return 'loop:' + m.loop;
  return m.entityId ? 'own:' + String(m.entityId) : 'free';
}

/**
 * Выделить единицу: все её элементы.
 *
 * Кэша единиц нет (итерация 44): состав выделенных единиц выводится на лету
 * из state.sel — см. selUnitsNow() в src/sketch/ui.js. Писать state.selUnits
 * здесь нельзя: кэш расходился с выделением при Esc/Delete/«выделить всё».
 *
 * @param {object} sk скетч
 * @param {object} state состояние редактора (state.sel)
 * @param {object} unit единица
 */
export function selectUnit(sk, state, unit) {
  const ents = unitElements(sk, unit);
  state.sel = new Set(ents.map(e => e.id));
  return state.sel;
}

/**
 * Выделить отдельные элементы (режим Ctrl+Shift).
 */
export function selectElements(sk, state, ids) {
  state.sel = new Set(ids || []);
  return state.sel;
}

/**
 * Переключить элемент в посегментном выделении (Ctrl+Shift): уже выбранный —
 * снимается, невыбранный — добавляется.
 *
 * Множественный выбор элементов (итерация 49, жалоба: «выделение элементов
 * CTRL+SHIFT на чертеже может быть множественное, а сейчас я могу только один
 * элемент выделить»). Первый Ctrl+Shift-клик входит в режим элементов
 * (выбор ЗАМЕНЯЕТСЯ — selectElements), последующие — переключают.
 */
export function toggleElement(sk, state, id) {
  const s = state.sel || (state.sel = new Set());
  if (id == null) return s;
  if (s.has(id)) s.delete(id); else s.add(id);
  return s;
}

/**
 * Отбор единиц рамкой.
 * @param {'window'|'crossing'} mode «в окне» / «через»
 * @returns {Array<object>} элементы выбранных единиц
 */
export function boxSelectUnits(sk, box, mode) {
  const b = normBox(box);
  const out = [];
  const seen = new Set();
  const done = new Set();
  for (const e of sk.entities) {
    const u = unitOf(sk, e);
    if (!u) continue;
    const id = u.kind + '|' + u.key;
    if (done.has(id)) continue;
    done.add(id);
    const ents = unitElements(sk, u);
    if (!ents.length) continue;
    /* «в окне» — единица целиком внутри; «через» — пересекает рамку */
    const ok = mode === 'window'
      ? ents.every(x => unitInside(sk, x, b))
      : ents.some(x => unitCrosses(sk, x, b));
    if (!ok) continue;
    for (const x of ents) {
      if (seen.has(x.id)) continue;
      seen.add(x.id);
      out.push(x);
    }
  }
  return out;
}

/**
 * «в окне» — габарит элемента целиком внутри рамки.
 * Бесконечная прямая в окно не помещается никогда (у неё нет габарита).
 */
function unitInside(sk, e, b) {
  if (e.type === 'xline') return false;
  const bb = entityBounds(sk, e);
  return !!bb && bb.x0 >= b.x0 && bb.x1 <= b.x1 && bb.y0 >= b.y0 && bb.y1 <= b.y1;
}

/**
 * «через» — элемент пересекает рамку либо лежит в ней целиком.
 * Прямая (xline) — только по пересечению (бесконечна, внутри не помещается).
 */
function unitCrosses(sk, e, b) {
  if (e.type === 'xline') return xlineHitsBox(sk, e, b);
  const bb = entityBounds(sk, e);
  const inside = !!bb && bb.x0 >= b.x0 && bb.x1 <= b.x1 && bb.y0 >= b.y0 && bb.y1 <= b.y1;
  return inside || entityHitsBox(sk, e, b);
}
