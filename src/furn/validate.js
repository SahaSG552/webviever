// src/furn/validate.js — проверка установки параметрической фурнитуры.
//
// Отверстия — производные фурнитуры (h.fast = UID), поэтому проверяем пару:
//   * каждое отверстие целиком лежит в материале панели (или частично вышло);
//   * у крепежа с формой сверления есть хотя бы одно сформированное отверстие,
//     иначе он «висит в воздухе».
// Результат кладётся на модель как _health (не сериализуется): панель рисует
// проблемные отверстия красным/жёлтым проволочным контуром.

import { chainElems, contourArea } from '../contour.js';
import { contourPolygon } from '../geom/xform.js';
import { pointInPolygon } from '../geom/poly.js';
import { holeCylinder } from '../ops/edit.js';

const EPS = 0.6;

function panelPoly(panel) {
  const elems = panel && panel.contour && panel.contour.elems;
  if (!elems || !elems.length) return null;
  return contourPolygon({ chains: chainElems(elems) }, contourArea);
}

function ringPoints(cx, cy, r, n = 12) {
  const out = [{ x: cx, y: cy }];
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2;
    out.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return out;
}

/** Проверить одно отверстие в ЛСК панели. */
export function validateHole(h, panel) {
  const thk = Math.abs(Number(panel && panel.thickness) || 16);
  const poly = panelPoly(panel);
  if (!poly) return { status: 'warning', code: 'no-contour', text: 'у панели нет контура — попадание отверстия не проверить' };
  const c = holeCylinder(h, thk);
  if (!(c.r > 0) || !(c.depth > 0)) {
    return { status: 'error', code: 'bad-geometry', text: 'нулевой диаметр или глубина' };
  }
  const end = {
    x: c.entry.x + c.dir.x * c.depth,
    y: c.entry.y + c.dir.y * c.depth,
    z: c.entry.z + c.dir.z * c.depth,
  };
  const inside = (p) => pointInPolygon(poly, p.x, p.y);
  const zMin = Math.min(c.entry.z, end.z);
  const zMax = Math.max(c.entry.z, end.z);
  const zBad = zMin < -EPS || zMax > thk + EPS;

  let outside = 0;
  let total = 0;
  if (c.vertical) {
    // Перпендикулярно пласти: проверяем весь диаметр у входа и у дна/выхода.
    for (const p of [...ringPoints(c.entry.x, c.entry.y, c.r), ...ringPoints(end.x, end.y, c.r)]) {
      total++;
      if (!inside(p)) outside++;
    }
  } else {
    // В кромку: вход лежит на контуре (он «снаружи» по определению); проверяем
    // ось в материале — середину и конец сверла.
    const mid = { x: (c.entry.x + end.x) / 2, y: (c.entry.y + end.y) / 2 };
    for (const p of [mid, end]) {
      total++;
      if (!inside(p)) outside++;
    }
  }

  if (outside >= total) return { status: 'error', code: 'outside', text: 'отверстие вне материала панели' };
  if (outside > 0) return { status: 'warning', code: 'partial', text: `отверстие частично выходит за панель (${outside}/${total} точек)` };
  if (zBad) return { status: 'warning', code: 'depth', text: 'глубина отверстия выходит за толщину панели' };
  return { status: 'ok', code: 'ok', text: 'отверстие в материале' };
}

function collect(root) {
  const panels = [];
  const fasteners = [];
  const walk = (n) => {
    if (n.panel) panels.push(n);
    if (n.type === 'fastener') fasteners.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return { panels, fasteners };
}

/**
 * Пересчитать здоровье фурнитуры и её отверстий.
 * @returns {{fasteners:number, errors:number, warnings:number}}
 */
export function validateFurniture(root) {
  if (!root) return { fasteners: 0, errors: 0, warnings: 0 };
  const { panels, fasteners } = collect(root);
  // сброс прошлых отметок
  for (const p of panels) {
    for (const h of p.panel.holes || []) { delete h._health; }
  }
  for (const f of fasteners) delete f._fastHealth;

  const byFast = new Map(); // uid → holes
  for (const p of panels) {
    for (const h of p.panel.holes || []) {
      h._health = validateHole(h, p.panel);
      if (h.fast == null) continue;
      const id = String(h.fast);
      if (!byFast.has(id)) byFast.set(id, []);
      byFast.get(id).push({ hole: h, panel: p });
    }
  }

  let errors = 0, warnings = 0, checked = 0;
  for (const f of fasteners) {
    const drill = (f.fast && Array.isArray(f.fast.drill)) ? f.fast.drill : [];
    const holes = byFast.get(String(f.uid)) || [];
    const state = { status: 'none', code: 'no-drill', text: 'форма сверления не задана', holes: holes.length, parts: drill.length };
    if (drill.length) {
      checked++;
      const bad = holes.filter((x) => x.hole._health && x.hole._health.status !== 'ok');
      if (!holes.length) {
        state.status = 'error';
        state.code = 'hanging';
        state.text = 'фурнитура не образует отверстий — висит в воздухе';
      } else if (bad.some((x) => x.hole._health.status === 'error')) {
        state.status = 'error';
        state.code = 'hole-outside';
        state.text = 'отверстие фурнитуры вне материала панели';
      } else if (bad.length) {
        state.status = 'warning';
        state.code = 'hole-partial';
        state.text = 'часть отверстий фурнитуры выходит за панель';
      } else if ((f._lostParts || []).length) {
        state.status = 'warning';
        state.code = 'lost-parts';
        state.text = `после переноса ${f._lostParts.length} форм(ы) не попали в панель`;
      } else {
        state.status = 'ok';
        state.code = 'ok';
        state.text = `установлена: отверстий ${holes.length}`;
      }
    }
    f._fastHealth = state;
    if (state.status === 'error') errors++;
    else if (state.status === 'warning') warnings++;
  }
  return { fasteners: checked, errors, warnings };
}
