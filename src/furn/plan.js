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
  if (Number.isFinite(layout.startIndent) && layout.startIndent > 0 && !(layout.endIndent > 0)) {
    notes.push('EndIndent не задан (0) — отступ конца принят равным отступу начала');
  }
  if (length != null && row == null) notes.push('в таблице нет строки для длины ' + length + ' мм');
  if (count == null && applies.ok && length == null) notes.push('не задана длина стыка — количество неизвестно');
  if (composition.length === 0) notes.push('состав схемы неизвестен (позиции не разрешены в каталоге)');
  if (scheme.checkIntersection === true) notes.push('схема требует проверки CheckIntersection (пересечение с соседним крепежом/фурнитурой)');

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
    intersectionRequired: scheme.checkIntersection === true,
  };
}

/**
 * Точки установки схемы вдоль ребра стыка.
 *
 * Раскладка — допущение (в схеме нет координат узлов): от `StartIndent` до
 * `length - EndIndent` равномерно, количество — из таблицы. `PrimStep` в
 * план отдаётся отдельно: он может не совпадать с интервалом таблицы
 * (у петель 32 мм против 820 мм для 1700 мм), поэтому не подменяем одно другим.
 *
 * @returns {Array<{t:number, point:{x,y,z}}>}
 */
export function layoutScheme(plan, joint) {
  const edge = joint && joint.edge;
  const count = plan && Number.isFinite(plan.count) ? Math.max(0, Math.round(plan.count)) : 0;
  if (!edge || !edge.p1 || !edge.p2 || !count) return [];
  const length = Math.hypot(edge.p2.x - edge.p1.x, edge.p2.y - edge.p1.y, edge.p2.z - edge.p1.z);
  if (!(length > 1e-6)) return [];
  const lay = plan.layout || {};
  const start = Number.isFinite(lay.startIndent) ? Math.max(0, lay.startIndent) : 0;
  // EndIndent = 0 в схемах Базиса — «не задано», а не нулевой отступ: по боевому
  // корпусу в 134 из 134 схем с EndIndent=0 и StartIndent>0 отступ конца равен
  // отступу начала (иначе последний крепёж встаёт ровно на торец стыка).
  const end = Number.isFinite(lay.endIndent) && lay.endIndent > 0 ? lay.endIndent : start;
  const rawSpan = length - start - end;
  const span = rawSpan > 1e-6 ? rawSpan : length;
  const from = rawSpan > 1e-6 ? start : 0;
  const ux = (edge.p2.x - edge.p1.x) / length;
  const uy = (edge.p2.y - edge.p1.y) / length;
  const uz = (edge.p2.z - edge.p1.z) / length;
  const out = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? from + span / 2 : from + (span * i) / (count - 1);
    out.push({
      t,
      point: { x: edge.p1.x + ux * t, y: edge.p1.y + uy * t, z: edge.p1.z + uz * t },
    });
  }
  return out;
}
