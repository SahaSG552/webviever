/**
 * Производственный DFM-контроль (Design for Manufacturability) мебельных панелей.
 * Чистый модуль без DOM-зависимостей: проверяет сверление, кромки, габариты
 * и рассчитывает пильный размер заготовки.
 */

const DEFAULTS = {
  minWallMm: 2.5,
  minBottomMm: 2.0,
  minPartMm: 70,
};

function num(v, fb = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fb;
}

function panelDimensions(node) {
  const p = node && node.panel;
  if (!p) return null;
  const thick = num(p.thick, 0);
  let w = num(p.w, 0);
  let h = num(p.h, 0);
  if ((!(w > 0) || !(h > 0)) && p.contour && Array.isArray(p.contour.outer)) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const pt of p.contour.outer) {
      const x = num(pt.x, NaN), y = num(pt.y, NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    if (Number.isFinite(minX) && Number.isFinite(maxX)) w = maxX - minX;
    if (Number.isFinite(minY) && Number.isFinite(maxY)) h = maxY - minY;
  }
  return { w, h, thick };
}

function isThroughHole(h, thick) {
  if (h.through === true || h.through === 1 || h.through === '1') return true;
  return thick > 0 && num(h.depth, 0) >= thick - 0.01;
}

function holeZBand(h, thick) {
  const z0 = num(h.z, 0);
  const dz = num(h.dz ?? h.dirZ ?? h.nz, 0);
  const d = Math.max(0, num(h.depth, 0));
  if (isThroughHole(h, thick) || Math.abs(dz) > 0.5) {
    if (dz < -0.5) return [z0 - d, z0];
    if (dz > 0.5) return [z0, z0 + d];
    return [0, Math.max(thick, d)];
  }
  const r = num(h.d ?? h.diam, 0) / 2;
  return [z0 - r, z0 + r];
}

function bandsOverlap(a, b) {
  return Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > 0.1;
}

/**
 * Проверяет одну панель на технологичность (сверление, кромка, габарит).
 * @returns {Array<{severity:'error'|'warn'|'info', code:string, uid:number, name:string, message:string}>}
 */
export function checkPanelDfm(node, opts = {}) {
  const cfg = { ...DEFAULTS, ...opts };
  const p = node && node.panel;
  if (!p) return [];
  const uid = node.uid;
  const name = node.name || `Панель #${uid}`;
  const dims = panelDimensions(node);
  const thick = dims ? dims.thick : 0;
  const issues = [];

  // 1. Минимальный габарит детали (кромление / присадка)
  if (dims && dims.w > 0 && dims.h > 0) {
    const minSide = Math.min(dims.w, dims.h);
    if (minSide < cfg.minPartMm) {
      issues.push({
        severity: 'info',
        code: 'MIN_PART_SIZE',
        uid,
        name,
        message: `Малый габарит (${minSide.toFixed(1)} мм < ${cfg.minPartMm} мм) — возможны ограничения на кромкооблицовке/ЧПУ`,
      });
    }
  }

  // 2. Сверления: остаточная толщина и стенка между отверстиями
  const holes = Array.isArray(p.holes) ? p.holes : [];
  for (let i = 0; i < holes.length; i++) {
    const h = holes[i];
    const d = num(h.d ?? h.diam, 0);
    const depth = num(h.depth, 0);
    const dz = Math.abs(num(h.dz ?? h.dirZ ?? h.nz, 0));

    // Глухое пластевое отверстие слишком близко к обратной пласти
    if (thick > 0 && dz > 0.5 && !isThroughHole(h, thick) && depth > 0) {
      const rem = thick - depth;
      if (rem > 0.05 && rem < cfg.minBottomMm) {
        issues.push({
          severity: 'warn',
          code: 'THIN_HOLE_BOTTOM',
          uid,
          name,
          message: `Глубина сверления Ø${d} (${depth.toFixed(1)} мм) оставляет ${rem.toFixed(1)} мм до обратной пласти (< ${cfg.minBottomMm} мм)`,
        });
      }
    }

    for (let j = i + 1; j < holes.length; j++) {
      const h2 = holes[j];
      const d2 = num(h2.d ?? h2.diam, 0);
      if (!(d > 0) || !(d2 > 0)) continue;
      if (!bandsOverlap(holeZBand(h, thick), holeZBand(h2, thick))) continue;
      const dx = num(h.x, 0) - num(h2.x, 0);
      const dy = num(h.y, 0) - num(h2.y, 0);
      const dist = Math.hypot(dx, dy);
      const wall = dist - (d + d2) / 2;
      if (wall < 0) {
        issues.push({
          severity: 'error',
          code: 'HOLE_COLLISION',
          uid,
          name,
          message: `Пересечение отверстий Ø${d} и Ø${d2} (межосевое ${dist.toFixed(1)} мм)`,
        });
      } else if (wall < cfg.minWallMm) {
        issues.push({
          severity: 'warn',
          code: 'THIN_HOLE_WALL',
          uid,
          name,
          message: `Тонкая перемычка ${wall.toFixed(1)} мм между отверстиями Ø${d} и Ø${d2} (< ${cfg.minWallMm} мм)`,
        });
      }
    }
  }

  // 3. Кромка: ширина ленты < толщины плиты
  const butts = Array.isArray(p.butts) ? p.butts : [];
  for (const b of butts) {
    const bw = num(b.width, 0);
    const over = num(b.over, 0);
    if (thick > 0 && bw > 0 && bw < thick + 2 * over) {
      issues.push({
        severity: 'warn',
        code: 'EDGE_NARROW',
        uid,
        name,
        message: `Ширина кромки (${bw} мм) меньше толщины плиты (${thick} мм)`,
      });
    }
  }

  return issues;
}

/**
 * Рассчитывает пильный размер заготовки по кромкам (clip / thick / allow).
 */
export function computeBlankSize(node) {
  const dims = panelDimensions(node);
  if (!dims) return null;
  const butts = Array.isArray(node.panel.butts) ? node.panel.butts : [];
  let clipSum = 0;
  let allowMax = 0;
  for (const b of butts) {
    const clip = b.clip === true || b.clip === 1 || b.clip === '1';
    if (clip) clipSum += num(b.thick, 0);
    allowMax = Math.max(allowMax, num(b.allow, 0));
  }
  return {
    finished: dims,
    clipTotal: clipSum,
    allowMax,
  };
}

/**
 * Проходит дерево модели и собирает сводку DFM-проверки.
 */
export function checkModelDfm(root, opts = {}) {
  const issues = [];
  let panelsChecked = 0;
  const walk = (n) => {
    if (!n) return;
    if (n.panel && n.visible !== 0 && n.visible !== false) {
      panelsChecked++;
      issues.push(...checkPanelDfm(n, opts));
    }
    if (Array.isArray(n.children)) {
      for (const c of n.children) walk(c);
    }
  };
  walk(root);
  let errors = 0, warnings = 0, info = 0;
  for (const it of issues) {
    if (it.severity === 'error') errors++;
    else if (it.severity === 'warn') warnings++;
    else info++;
  }
  return { issues, summary: { errors, warnings, info, panelsChecked } };
}
