// plan.js — расчёт плана установки схемы крепежа на стык.
//
// Что берётся из данных схемы (docs/agents/furniture-rules.md §4):
//   таблица «длина → количество»  → сколько узлов крепежа на стык;
//   PrimStep / AdditStep            → шаги основного и дополнительного крепежа;
//   StartIndent / EndIndent         → отступы от краёв стыка;
//   MinWidth / MinLength            → минимальные габариты стыка;
//   Thick1 / Thick2                 → толщины соединяемых деталей;
//   furniture/positions             → состав схемы (что входит в узел).
//
// Чего здесь нет: координат узлов. Из данных схемы они не следуют однозначно —
// шаг, записанный в схеме, и шаг, вычисляемый из таблицы, могут расходиться
// (у петель PrimStep = 32 мм, а интервал по таблице для 1700 мм — 820 мм).
// Placement применяет `layout` сам; план отдаёт всё, что для этого нужно.

import { schemeApplies, schemeQuantity, tableFor, schemePositions, roleOf, roleTitle } from './catalog.js';

/** Режим раскладки по полю type схемы: 0 — базовый, 1 — симметричный, 2 — переменный. */
export function schemeMode(scheme) {
  const t = Number(scheme && scheme.type);
  if (t === 1) return 'symmetric';
  if (t === 2) return 'variable';
  return 'base';
}

/** Число из поля параметров (null, если значения нет или оно не число). */
function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * План установки схемы на стык.
 *
 * @param {object} scheme схема каталога (или позиция с таблицей)
 * @param {object} joint стык: {length, width, thick1, thick2}
 * @param {object} [opts] {saturate} — если в таблице нет строки для длины,
 *        взять последнюю (по умолчанию — да, как в Базисе)
 * @returns {object} план: применимость, число узлов, состав, параметры раскладки
 */
export function planScheme(scheme, joint = {}, opts = {}) {
  if (!scheme) return { ok: false, reasons: ['схема не задана'], count: null, composition: [], layout: null };

  const p = (scheme.params && typeof scheme.params === 'object') ? scheme.params : {};
  const length = num(joint.length);
  const width = num(joint.width);
  const thick1 = num(joint.thick1);
  const thick2 = num(joint.thick2);

  const applies = schemeApplies(scheme, { length, width, thick1, thick2 });
  const row = length != null ? tableFor(scheme, length, { saturate: opts.saturate !== false }) : null;
  const count = applies.ok && length != null ? schemeQuantity(scheme, length, { saturate: opts.saturate !== false }) : null;

  const composition = schemePositions(scheme).map(pos => ({
    name: pos.name,
    role: pos.class != null ? roleOf({ class: pos.class, name: pos.name }, '') : 'unknown',
    class: pos.class,
    type: pos.type,
    dims: pos.dims || null,
  })).map(item => ({ ...item, roleTitle: roleTitle(item.role) }));

  const layout = {
    mode: schemeMode(scheme),
    primStep: num(p.PrimStep),
    additStep: num(p.AdditStep),
    startIndent: num(p.StartIndent),
    endIndent: num(p.EndIndent),
    minWidth: num(p.MinWidth),
    minLength: num(p.MinLength),
    thick1: num(p.Thick1),
    thick2: num(p.Thick2),
  };

  const notes = [];
  if (!applies.ok) notes.push('схема неприменима к стыку: ' + applies.reasons.join('; '));
  if (length != null && row == null) notes.push('в таблице нет строки для длины ' + length + ' мм');
  if (count == null && applies.ok && length == null) notes.push('не задана длина стыка — количество неизвестно');
  if (composition.length === 0) notes.push('состав схемы неизвестен (позиции не разрешены в каталоге)');

  return {
    id: scheme.id != null ? String(scheme.id) : null,
    name: scheme.name || null,
    ok: applies.ok,
    applies,
    count,
    row,
    composition,
    layout,
    notes,
  };
}
