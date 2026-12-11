// group.js — группировка деталей раскроя по материалу (фаза N2).
//
// Детали одного материала кроятся вместе на листах этого материала; разные
// материалы (в т.ч. один декор иной толщины — см. materialKeyOf) не смешиваются.
// Внутри группы qty разворачивается в экземпляры: `instances` идут по убыванию
// площади заготовки (порядок солвера), исходные `parts` остаются в модельном
// порядке для отчёта. instanceId стабилен в порядке развёртки (до сортировки).

import { materialKeyOf, resolveMaterialParams } from './material-params.js';

const blankWOf = (part) => Number(part?.blank?.blankW) > 0 ? Number(part.blank.blankW) : (Number(part?.size?.w) || 0);
const blankHOf = (part) => Number(part?.blank?.blankH) > 0 ? Number(part.blank.blankH) : (Number(part?.size?.h) || 0);

function paramsFrom(paramsByKey, key, part) {
  const hit = paramsByKey instanceof Map ? paramsByKey.get(key) : (paramsByKey && paramsByKey[key]);
  return hit || resolveMaterialParams(part, null, null);
}

/**
 * @param {Array<object>} parts детали nestingDocument (с material/matArt/thickness)
 * @param {Map<string,object>|object} [paramsByKey] параметры по materialKeyOf
 * @returns {Array<{key,params,parts,instances,qty,blankArea}>}
 */
export function groupParts(parts, paramsByKey) {
  const groups = [];
  const byKey = new Map();
  for (const part of parts || []) {
    if (!part) continue;
    const key = materialKeyOf(part);
    let g = byKey.get(key);
    if (!g) {
      g = {
        key,
        params: paramsFrom(paramsByKey, key, part),
        parts: [],
        instances: [],
        qty: 0,
        blankArea: 0,
      };
      byKey.set(key, g);
      groups.push(g);
    }
    g.parts.push(part);
    const qty = Math.max(1, Number(part.qty) || 1);
    const bw = blankWOf(part);
    const bh = blankHOf(part);
    for (let i = 0; i < qty; i++) {
      g.instances.push({
        instanceId: `i${g.instances.length}`,
        part,
        part_id: String(part.part_id ?? part.pos ?? ''),
        pos: part.pos ?? null,
        w: bw,
        h: bh,
        area: bw * bh,
      });
      g.qty += 1;
      g.blankArea += bw * bh;
    }
  }
  for (const g of groups) {
    // стабильная сортировка: равные площади — в исходном порядке развёртки
    g.instances = g.instances
      .map((inst, i) => ({ inst, i }))
      .sort((a, b) => (b.inst.area - a.inst.area) || (a.i - b.i))
      .map((x) => x.inst);
  }
  return groups;
}

/** Карта instanceId -> деталь по группам (для экспорта по размещениям). */
export function instancePartMap(groups) {
  const map = new Map();
  for (const g of groups || []) {
    for (const inst of g.instances || []) map.set(inst.instanceId, inst.part);
  }
  return map;
}
