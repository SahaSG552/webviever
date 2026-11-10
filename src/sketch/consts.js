// Константы и именованные размеры скетча — разрешение выражений (БАЗИС-термины).
//
// В скетче:
//   sk.consts — пользовательские константы панели: [{name, value}]
//   sk.dims   — размеры; у именованного размера есть name и expr:
//                имя — для выражения, expr — формула (например «Ширина - 2*Кромка»).
//
// Числовое значение именованного размера хранится в его ограничении
// (см. model.dimConstraint: у новых размеров — ссылка на объект ограничения,
//  у старых — индекс в constraints) — выражение его перезаписывает при расчёте.

import { evaluate } from './expr.js';
import * as M from './model.js';

export function constList(sk) {
  return (sk && Array.isArray(sk.consts)) ? sk.consts : [];
}

export function namedDims(sk) {
  return ((sk && sk.dims) || []).filter(d => d && d.name);
}

/**
 * Вычисляет выражения констант и именованных размеров.
 * @param {object} sk скетч
 * @param {object} [sys] системные величины панели («база размеров»: Ширина/Высота/Толщина)
 * @returns {{ok:boolean, errors:string[], warnings:string[], applied:Array, values:Object}}
 */
export function resolveExpressions(sk, sys) {
  const errors = [];
  const warnings = [];
  const consts = new Map();
  // системные параметры панели — приоритетны: пользовательская константа с тем же
  // именем не должна подменять реальный габарит панели
  for (const [k, v] of Object.entries(sys || {})) {
    if (!k) continue;
    const val = Number(v);
    if (isFinite(val)) consts.set(k, val);
  }
  for (const c of constList(sk)) {
    if (!c || !c.name) continue;
    const v = Number(c.value);
    if (!isFinite(v)) { errors.push('Константа «' + c.name + '»: значение не число'); continue; }
    if (consts.has(c.name)) { warnings.push('Константа «' + c.name + '» перекрыта параметром панели'); continue; }
    consts.set(c.name, v);
  }

  const dims = (sk && sk.dims) || [];
  const cons = (sk && sk.constraints) || [];
  const named = new Map();
  for (const d of dims) if (d && d.name) named.set(d.name, d);

  const cache = new Map();
  const stack = new Set();
  const evalNamed = name => {
    if (cache.has(name)) return cache.get(name);
    if (stack.has(name)) { errors.push('Цикл в размерах: ' + name); return null; }
    const d = named.get(name);
    if (!d) { errors.push('Неизвестный размер: ' + name); return null; }
    stack.add(name);
    let v = null;
    try {
      if (d.expr) {
        v = evaluate(d.expr, n => (consts.has(n) ? consts.get(n) : evalNamed(n)));
      } else {
        const c = M.dimConstraint(sk, d);
        v = c ? Number(c.value) : 0;
        if (!isFinite(v)) v = 0;
      }
    } catch (e) {
      errors.push('Размер «' + name + '»: ' + e.message);
    }
    stack.delete(name);
    if (v != null) cache.set(name, v);
    return v;
  };

  const applied = [];
  for (const d of dims) {
    if (!d || !d.expr) continue;
    let v = null;
    if (d.name) {
      v = evalNamed(d.name);
    } else {
      // размер без имени, но с выражением (авторазмер по параметру панели,
      // размер из диалога) — тоже ведущий: значение пересчитывается
      try {
        v = evaluate(d.expr, n => (consts.has(n) ? consts.get(n) : evalNamed(n)));
      } catch (e) {
        errors.push('Размер «' + (d.id != null ? d.id : '?') + '»: ' + e.message);
      }
    }
    if (v == null || !isFinite(v)) continue;
    const c = M.dimConstraint(sk, d);
    if (c) c.value = v;
    applied.push({ id: d.id, name: d.name || null, value: v });
  }

  const values = {};
  for (const [k, v] of cache) values[k] = v;
  return { ok: errors.length === 0, errors, warnings, applied, values };
}

/** Текст размера для показа: выражение, если есть, иначе число. */
export function dimLabel(d) {
  if (d && d.expr) return d.expr;
  if (d && d.text != null) return String(d.text);
  return '';
}
