// positions.js — расстановка и проверка позиций (artPos) узлов модели.
//
// Параметры — по БАЗИС («Настройка расстановки позиций»):
// стартовый номер, шаг, промежуток между группами объектов (панели /
// фурнитура — раздельная нумерация), порядок групп, одинаковые детали
// (ключ группировки collectDrawing: обозначение+габарит+материал+обработка)
// получают один номер. Проверка: одинаковые позиции у различающихся
// объектов и разные позиции у одинаковых — ошибки.

import { panelSize } from './draw/collect.js';

function walkNodes(root) {
  const out = [];
  const walk = (n) => { if (!n) return; out.push(n); for (const c of n.children || []) walk(c); };
  walk(root);
  return out;
}

const isPanel = (n) => !!(n && n.panel && n.type !== 'block');
const isFastener = (n) => !!(n && (n.type === 'fastener' || n.fast));

/**
 * Ключ «одинаковости» панели (Базис: одинаковые размеры и материал):
 * габарит + толщина + материал + сигнатура обработки. Имя/обозначение НЕ
 * участвуют (partKey collectDrawing включает desig — для группировки
 * позиций он слишком строгий).
 */
function keyOfPanel(n) {
  const p = (n && n.panel) || {};
  const s = panelSize(p);
  const r1 = (v) => Math.round((Number(v) || 0) * 10) / 10;
  const holes = (p.holes || []).map((h) => [r1(h.x), r1(h.y), r1(h.r ?? (h.d != null ? Number(h.d) / 2 : 0)), r1(h.depth)].join(',')).sort().join(';');
  const cuts = (p.cuts || []).map((c) => [c.type, c.w, c.d].join(',')).sort().join(';');
  const butts = (p.butts || []).map((b) => [b.elem, b.cutIndex ?? -1, b.mat || '', b.thick ?? '', b.width ?? ''].join(',')).sort().join(';');
  return [s.w.toFixed(1), s.h.toFixed(1), p.thickness, String(p.mat || ''), holes, cuts, butts].join('|');
}

function panelKeysByUid(model) {
  const map = new Map();
  for (const n of walkNodes(model && model.root)) {
    if (isPanel(n)) map.set(String(n.uid), keyOfPanel(n));
  }
  return map;
}

const fastKey = (n) => [n.name || '', (n.fast && n.fast.mat) || '', n.desig || n.artPos || ''].join('|');
/** Позиция как строка (поддержка иерархических «1.3»); пустая → null. */
const posStr = (n) => {
  const s = String((n && n.artPos) || '').trim();
  return s || null;
};
const posInt = (s) => (/^\d+$/.test(String(s || '')) ? +s : null);

/**
 * Проверка расстановки: {missing:[uid], dup:[{num,uids}], same:[{key,nums,uids}]}.
 * dup — один номер у разных деталей; same — один ключ детали с разными номерами.
 */
export function checkPositions(model) {
  const root = model && model.root;
  const nodes = walkNodes(root).filter(isPanel);
  const keys = panelKeysByUid(model);
  const byNum = new Map();
  const byKey = new Map();
  const missing = [];
  for (const n of nodes) {
    const num = posStr(n);
    if (num == null) { missing.push(String(n.uid)); continue; }
    if (!byNum.has(num)) byNum.set(num, []);
    byNum.get(num).push(n);
    const key = keys.get(String(n.uid)) || ('uid:' + n.uid);
    if (!byKey.has(key)) byKey.set(key, new Set());
    byKey.get(key).add(num);
  }
  const dup = [];
  for (const [num, list] of byNum) {
    const keySet = new Set(list.map((n) => keys.get(String(n.uid)) || ('uid:' + n.uid)));
    if (keySet.size > 1) dup.push({ num: posInt(num) ?? num, uids: list.map((n) => String(n.uid)) });
  }
  const same = [];
  for (const [key, nums] of byKey) {
    if (nums.size > 1) {
      same.push({
        key,
        nums: [...nums].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true })),
        uids: nodes.filter((n) => (keys.get(String(n.uid)) || ('uid:' + n.uid)) === key).map((n) => String(n.uid)),
      });
    }
  }
  return { missing, dup, same, total: nodes.length };
}

/**
 * Расстановка: возвращает Map(uid → artPos) назначений (модель НЕ меняет).
 * opts: {start, step, gap, panels, fasteners, order:'panels'|'fasteners',
 *        groupSame, onlyNew, onlyUids:Set|null}
 */
export function arrangePositions(model, opts = {}) {
  const root = model && model.root;
  const nodes = walkNodes(root);
  const keys = panelKeysByUid(model);
  const start = Math.max(0, Math.floor(Number(opts.start) || 1));
  const step = Math.max(1, Math.floor(Number(opts.step) || 1));
  const gap = Math.max(0, Math.floor(Number(opts.gap) || 0));
  const groups = [];
  const panelGroup = () => nodes.filter(isPanel);
  const fastGroup = () => nodes.filter(isFastener);
  if (opts.order === 'fasteners') {
    if (opts.fasteners !== false) groups.push({ list: fastGroup(), keyOf: (n) => fastKey(n) });
    if (opts.panels !== false) groups.push({ list: panelGroup(), keyOf: (n) => keys.get(String(n.uid)) || ('uid:' + n.uid) });
  } else {
    if (opts.panels !== false) groups.push({ list: panelGroup(), keyOf: (n) => keys.get(String(n.uid)) || ('uid:' + n.uid) });
    if (opts.fasteners !== false) groups.push({ list: fastGroup(), keyOf: (n) => fastKey(n) });
  }
  const out = new Map();
  let counter = start;
  groups.forEach((g, gi) => {
    if (gi > 0) counter += gap;
    const byKeyNum = new Map();
    for (const n of g.list) {
      const uid = String(n.uid);
      if (opts.onlyUids && !opts.onlyUids.has(uid)) continue;
      if (opts.onlyNew && String(n.artPos || '').trim()) continue;
      if (opts.groupSame) {
        const key = g.keyOf(n);
        if (byKeyNum.has(key)) { out.set(uid, String(byKeyNum.get(key))); continue; }
        byKeyNum.set(key, counter);
      }
      out.set(uid, String(counter));
      counter += step;
    }
  });
  return out;
}

/** Все uid, участвующие в конфликтах (дубли номеров + одна деталь — разные номера). */
export function selectConflictUids(check) {
  const out = new Set();
  for (const d of (check && check.dup) || []) for (const u of d.uids) out.add(String(u));
  for (const s of (check && check.same) || []) for (const u of s.uids) out.add(String(u));
  return [...out];
}

/**
 * Исправление ТОЛЬКО конфликтов: корректные проставленные номера не трогаем.
 * Первый (по дереву) владелец номера сохраняет его; поздние дубликаты (напр.
 * скопированная и изменённая деталь) и детали без позиции получают новые
 * номера после максимального занятого; одна деталь с разными номерами
 * приводится к первому. Возвращает Map(uid → новый artPos) ТОЛЬКО изменённых.
 * opts: {start, step, groupSame=true, onlyUids:Set|null}
 */
export function fixPositionConflicts(model, opts = {}) {
  const nodes = walkNodes(model && model.root).filter(isPanel);
  const keys = panelKeysByUid(model);
  const step = Math.max(1, Math.floor(Number(opts.step) || 1));
  const scoped = (uid) => !opts.onlyUids || opts.onlyUids.has(uid);
  const out = new Map();
  const usedBy = new Map();       // posStr → key владельца
  const keyPos = new Map();       // key → сохранённый номер
  const needNew = [];
  let maxNum = 0;
  for (const n of nodes) {
    const uid = String(n.uid);
    const key = keys.get(uid) || ('uid:' + n.uid);
    const pos = posStr(n);
    if (pos == null) { if (scoped(uid)) needNew.push(n); continue; }
    const pi = posInt(pos);
    if (pi != null) maxNum = Math.max(maxNum, pi);
    if (opts.groupSame !== false && keyPos.has(key)) {
      if (pos !== keyPos.get(key) && scoped(uid)) out.set(uid, keyPos.get(key));
      continue;
    }
    if (!usedBy.has(pos)) {
      usedBy.set(pos, key);
      if (opts.groupSame !== false) keyPos.set(key, pos);
      continue;
    }
    // тот же номер уже занят другой деталью — конфликт
    if (scoped(uid)) needNew.push(n);
  }
  let next = Math.max(Math.floor(Number(opts.start) || 1), maxNum ? maxNum + step : Math.floor(Number(opts.start) || 1));
  const freeNum = () => {
    while (usedBy.has(String(next))) next += step;
    const v = String(next);
    next += step;
    return v;
  };
  for (const n of needNew) {
    const uid = String(n.uid);
    const key = keys.get(uid) || ('uid:' + n.uid);
    if (opts.groupSame !== false && keyPos.has(key)) {
      out.set(uid, keyPos.get(key));
      continue;
    }
    const v = freeNum();
    usedBy.set(v, key);
    if (opts.groupSame !== false) keyPos.set(key, v);
    out.set(uid, v);
  }
  return out;
}

/**
 * Иерархическая расстановка (сборки): блокам (type 'block') — номера из
 * общего счётчика; панелям внутри сборки — «<номер сборки>.<n>» внутри
 * сборки (одинаковые — один номер); панелям вне сборок — обычные номера
 * после сборок (+промежуток). Возвращает {assign, desig} Map(uid → строка);
 * desig заполняется для потомков сборок тем же иерархическим значением.
 * opts: как arrangePositions + {onlyNew, onlyUids}
 */
export function arrangeHierarchical(model, opts = {}) {
  const root = model && model.root;
  const nodes = walkNodes(root);
  const keys = panelKeysByUid(model);
  const start = Math.max(1, Math.floor(Number(opts.start) || 1));
  const step = Math.max(1, Math.floor(Number(opts.step) || 1));
  const gap = Math.max(0, Math.floor(Number(opts.gap) || 0));
  const scoped = (uid) => !opts.onlyUids || opts.onlyUids.has(uid);
  const skipNew = (n) => opts.onlyNew && String(n.artPos || '').trim();
  // родительская карта для поиска ближайшей сборки
  const parentOf = new Map();
  for (const n of nodes) for (const c of n.children || []) parentOf.set(String(c.uid), n);
  const nearestAsm = (n) => {
    let cur = parentOf.get(String(n.uid));
    while (cur) {
      if (cur.type === 'block') return cur;
      cur = parentOf.get(String(cur.uid));
    }
    return null;
  };
  const assign = new Map(), desig = new Map();
  let counter = start;
  const asmNum = new Map();
  for (const n of nodes) {
    if (n.type !== 'block' || n === root) continue;
    if (!scoped(String(n.uid)) || skipNew(n)) continue;
    asmNum.set(String(n.uid), counter);
    assign.set(String(n.uid), String(counter));
    counter += step;
  }
  if (asmNum.size) counter += gap;
  const innerCounter = new Map();   // asmUid → следующий внутренний номер
  const innerByKey = new Map();     // asmUid + key → значение
  const outByKey = new Map();       // ключ панели вне сборок → номер
  for (const n of nodes) {
    if (!isPanel(n)) continue;
    const uid = String(n.uid);
    if (!scoped(uid) || skipNew(n)) continue;
    const asm = nearestAsm(n);
    const key = keys.get(uid) || ('uid:' + n.uid);
    if (asm && asmNum.has(String(asm.uid))) {
      const aUid = String(asm.uid);
      const byKey = innerByKey.get(aUid) || new Map();
      innerByKey.set(aUid, byKey);
      if (opts.groupSame !== false && byKey.has(key)) {
        assign.set(uid, byKey.get(key));
      } else {
        const inner = innerCounter.get(aUid) ?? start;
        const val = `${asmNum.get(aUid)}.${inner}`;
        innerCounter.set(aUid, inner + step);
        if (opts.groupSame !== false) byKey.set(key, val);
        assign.set(uid, val);
      }
      desig.set(uid, assign.get(uid));
    } else if (opts.groupSame !== false && outByKey.has(key)) {
      assign.set(uid, outByKey.get(key));
    } else {
      assign.set(uid, String(counter));
      if (opts.groupSame !== false) outByKey.set(key, String(counter));
      counter += step;
    }
  }
  return { assign, desig };
}
