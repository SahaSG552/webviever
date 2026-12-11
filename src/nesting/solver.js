// solver.js — браузерный прямоугольный раскрой заготовок (фаза N3).
//
// MaxRects BSSF (best short side fit), детерминированно, без рандома.
// ponytail: один формат листа на прогон группы (наименьший по площади из
// форматов материала, куда влезает каждая деталь по отдельности; если такого
// нет — наибольший, а невместившиеся уходят в unplaced). Мультиформатная
// укладка в один прогон не нужна: выбор формата — настройка материала.
//
// Kerf: размещение считается по раздутым (+kerf) прямоугольникам заготовки,
// в выход идёт деталь в левый нижний угол раздутия + kerf/2 (зазор между
// деталями — ровно kerf). Координаты выхода — usable area (формат минус
// trimMm со всех сторон); сдвиг на trim — полем offset листа, применяют его
// экспорт/рендер.
//
// Повороты: allowedRotations(part, params) — пересечение rotation_allow
// детали, режима материала ('free'|'grain'|'fixed') и выравнивания осей
// зерна детали×листа (params.tex). Общая функция для всех стратегий
// (strategies.js); MaxRects ниже — фолбэк той же логики на прямоугольниках.

const EPS = 1e-6;
const r3 = (v) => Math.round((Number(v) || 0) * 1000) / 1000;

// Ось текстуры: 2 — вдоль Y (первый размер детали), 1 — вдоль X, иначе нет.
const grainAxisOf = (tex) => {
  const t = Number(tex) || 0;
  return t === 2 ? 'y' : t === 1 ? 'x' : null;
};

const CARDINAL = [0, 90, 180, 270];

function partAllowedSet(part) {
  let allow = part && part.rotation_allow != null ? Number(part.rotation_allow) : null;
  if (allow == null || !Number.isFinite(allow)) {
    const tex = Number(part && part.tex) || 0;
    allow = tex === 1 || tex === 2 ? 180 : 90;
  }
  if (allow === 0) return [0];
  if (allow === 180) return [0, 180];
  return [...CARDINAL]; // 90 и -1 (свободный): в браузере — кардинальная сетка
}

/**
 * Допустимые повороты детали (градусы 0/90/180/270): пересечение
 * rotation_allow детали, режима материала params.rotation
 * ('free' — все, 'grain' — 0/180, 'fixed' — только 0) и выравнивания осей
 * зерна детали (part.tex) × зерна листа (params.tex).
 * Если оси зерна перпендикулярны, пересечение пусто: деталь обязана лечь
 * повёрнутой на 90°/270° (зерно совпадает с листом важнее rotation_allow,
 * выведенного из tex детали) — кроме режима 'fixed', где остаётся пустой
 * набор (деталь честно уходит в unplaced по зерну).
 */
export function allowedRotations(part, params) {
  const rotMode = params && params.rotation;
  const matSet = rotMode === 'fixed' ? [0] : rotMode === 'grain' ? [0, 180] : CARDINAL;
  const partSet = partAllowedSet(part);
  const inter = CARDINAL.filter((r) => partSet.includes(r) && matSet.includes(r));
  const partAxis = grainAxisOf(part && part.tex);
  const sheetAxis = grainAxisOf(params && params.tex);
  if (!partAxis || !sheetAxis) return inter;
  const aligned = inter.filter((r) => {
    const keep = r % 180 === 0;
    const axis = keep ? partAxis : partAxis === 'x' ? 'y' : 'x';
    return axis === sheetAxis;
  });
  if (aligned.length) return aligned;
  return rotMode === 'fixed' ? [] : [90, 270];
}

/** Разрешён ли поворот на ±90° этому экземпляру при параметрах материала. */
export function rotation90Allowed(part, params) {
  return allowedRotations(part, params).some((r) => r === 90 || r === 270);
}

function orientations(inst, params) {
  return allowedRotations(inst.part, params).map((rot) => (rot === 90 || rot === 270
    ? { rot, w: inst.h, h: inst.w }
    : { rot, w: inst.w, h: inst.h }));
}

const usableOf = (format, trimMm) => ({
  w: Number(format.w) - 2 * (Number(trimMm) || 0),
  h: Number(format.h) - 2 * (Number(trimMm) || 0),
});

function fitsAnyFormat(inst, params, formats) {
  const kerf = Number(params.kerf) || 0;
  return formats.some((f) => {
    const u = usableOf(f, params.trimMm);
    return u.w > 0 && u.h > 0 && orientations(inst, params).some((o) => o.w + kerf <= u.w + EPS && o.h + kerf <= u.h + EPS);
  });
}

function chooseFormat(group, formats) {
  const usable = formats.filter((f) => {
    const u = usableOf(f, group.params.trimMm);
    return u.w > 0 && u.h > 0;
  });
  if (!usable.length) return null;
  const byArea = [...usable].sort((a, b) => (a.w * a.h) - (b.w * b.h));
  const fitsAll = byArea.find((f) => group.instances.every((inst) => fitsAnyFormat(inst, group.params, [f])));
  return fitsAll || byArea[byArea.length - 1];
}

// Кандидат в free-rect: раздутый прямоугольник (ow,oh) впихивается или нет.
// axis: 'x' — укладка преимущественно вдоль X (сначала низкие y, строка по X),
//       'y' — вдоль Y (сначала малые x, колонка по Y), null — прежний BSSF.
function bestInRect(rect, floors, axis) {
  let best = null;
  for (const o of floors) {
    if (o.ow > rect.w + EPS || o.oh > rect.h + EPS) continue;
    const shortLeftover = Math.min(rect.w - o.ow, rect.h - o.oh);
    const areaLeftover = rect.w * rect.h - o.ow * o.oh;
    const primary = axis === 'x' ? rect.y : axis === 'y' ? rect.x : 0;
    const cand = { ...o, shortLeftover, areaLeftover, primary };
    if (!best
      || cand.primary < best.primary - EPS
      || (Math.abs(cand.primary - best.primary) <= EPS && cand.shortLeftover < best.shortLeftover - EPS)
      || (Math.abs(cand.primary - best.primary) <= EPS && Math.abs(cand.shortLeftover - best.shortLeftover) <= EPS && cand.areaLeftover < best.areaLeftover - EPS)) {
      best = cand;
    }
  }
  return best;
}

function pruneFreeRects(rects) {
  const alive = rects.filter((r) => r.w > EPS && r.h > EPS);
  return alive.filter((r, i) => !alive.some((o, j) => {
    if (j === i) return false;
    const contains = o.x <= r.x + EPS && o.y <= r.y + EPS
      && o.x + o.w >= r.x + r.w - EPS && o.y + o.h >= r.y + r.h - EPS;
    if (!contains) return false;
    const bigger = o.w * o.h > r.w * r.h + EPS;
    return bigger || j < i; // дубликат: оставить первый
  }));
}

function splitFreeRects(freeRects, used) {
  const out = [];
  for (const f of freeRects) {
    const overlaps = used.x < f.x + f.w - EPS && used.x + used.w > f.x + EPS
      && used.y < f.y + f.h - EPS && used.y + used.h > f.y + EPS;
    if (!overlaps) {
      out.push(f);
      continue;
    }
    if (used.x > f.x + EPS) out.push({ x: f.x, y: f.y, w: used.x - f.x, h: f.h });
    if (used.x + used.w < f.x + f.w - EPS) out.push({ x: used.x + used.w, y: f.y, w: f.x + f.w - (used.x + used.w), h: f.h });
    if (used.y > f.y + EPS) out.push({ x: f.x, y: f.y, w: f.w, h: used.y - f.y });
    if (used.y + used.h < f.y + f.h - EPS) out.push({ x: f.x, y: used.y + used.h, w: f.w, h: f.y + f.h - (used.y + used.h) });
  }
  return pruneFreeRects(out);
}

function solveGroupAxis(group, sheets, unplaced, axis) {
  const params = group.params;
  const kerf = Number(params.kerf) || 0;
  const trimMm = Number(params.trimMm) || 0;
  const formats = (params.sheets || []).filter((f) => Number(f.w) > 0 && Number(f.h) > 0);
  const format = formats.length ? chooseFormat(group, formats) : null;
  if (!format) {
    for (const inst of group.instances) {
      unplaced.push({ instanceId: inst.instanceId, part_id: inst.part_id, reason: 'oversize: нет пригодного формата листа' });
    }
    return;
  }
  const usable = usableOf(format, trimMm);
  const usableArea = usable.w * usable.h;
  const runSheets = [];

  const openSheet = () => {
    const sheet = {
      groupKey: group.key,
      format: { w: format.w, h: format.h },
      offset: { x: trimMm, y: trimMm },
      placements: [],
      usedArea: 0,
      wastePct: 100,
      freeRects: [{ x: 0, y: 0, w: usable.w, h: usable.h }],
    };
    runSheets.push(sheet);
    sheets.push(sheet);
    return sheet;
  };

  for (const inst of group.instances) {
    const floors = orientations(inst, params).map((o) => ({ rot: o.rot, w: o.w, h: o.h, ow: o.w + kerf, oh: o.h + kerf }));
    if (!floors.length) {
      unplaced.push({
        instanceId: inst.instanceId,
        part_id: inst.part_id,
        reason: 'grain: направление текстуры детали не совпадает с текстурой листа при фиксированном повороте',
      });
      continue;
    }
    let best = null;
    for (const sheet of runSheets) {
      for (const rect of sheet.freeRects) {
        const cand = bestInRect(rect, floors, axis);
        if (!cand) continue;
        const scored = { ...cand, sheet, rect };
        if (!best
          || scored.primary < best.primary - EPS
          || (Math.abs(scored.primary - best.primary) <= EPS && scored.shortLeftover < best.shortLeftover - EPS)
          || (Math.abs(scored.primary - best.primary) <= EPS && Math.abs(scored.shortLeftover - best.shortLeftover) <= EPS && scored.areaLeftover < best.areaLeftover - EPS)) {
          best = scored;
        }
      }
    }
    if (!best) {
      const fresh = bestInRect({ x: 0, y: 0, w: usable.w, h: usable.h }, floors, axis);
      if (!fresh) {
        unplaced.push({
          instanceId: inst.instanceId,
          part_id: inst.part_id,
          reason: `oversize: заготовка ${inst.w}x${inst.h} не помещается в формат ${format.w}x${format.h} с обрезкой ${trimMm} мм`,
        });
        continue;
      }
      best = { ...fresh, sheet: openSheet(), rect: { x: 0, y: 0, w: usable.w, h: usable.h } };
    }
    const used = { x: best.rect.x, y: best.rect.y, w: best.ow, h: best.oh };
    best.sheet.freeRects = splitFreeRects(best.sheet.freeRects, used);
    best.sheet.placements.push({
      instanceId: inst.instanceId,
      part_id: inst.part_id,
      x: r3(used.x + kerf / 2),
      y: r3(used.y + kerf / 2),
      w: best.w,
      h: best.h,
      rot: best.rot,
    });
    best.sheet.usedArea = r3(best.sheet.usedArea + inst.w * inst.h);
  }

  for (const sheet of runSheets) {
    sheet.wastePct = usableArea > 0
      ? Math.round((100 * (1 - sheet.usedArea / usableArea)) * 100) / 100
      : 100;
  }
}

/**
 * Раскрой одной группы с учётом packAxis: 'x'/'y' — укладка преимущественно
 * вдоль оси; 'optimal' — обе оси, побеждает вариант с меньшим числом листов
 * (при равенстве — меньший суммарный отход); без packAxis — прежний BSSF.
 */
function solveGroup(group, sheets, unplaced) {
  const axis = group.params && group.params.packAxis;
  if (axis === 'x' || axis === 'y') {
    solveGroupAxis(group, sheets, unplaced, axis);
    return;
  }
  if (axis !== 'optimal') {
    solveGroupAxis(group, sheets, unplaced, null);
    return;
  }
  const s1 = [], u1 = [], s2 = [], u2 = [];
  solveGroupAxis(group, s1, u1, 'x');
  solveGroupAxis(group, s2, u2, 'y');
  const score = (ss, uu) => [ss.length + uu.length * 1000, ss.reduce((a, s) => a + (s.wastePct || 100), 0)];
  const [a1, b1] = score(s1, u1);
  const [a2, b2] = score(s2, u2);
  const win = (a1 < a2 || (a1 === a2 && b1 <= b2)) ? [s1, u1] : [s2, u2];
  sheets.push(...win[0]);
  unplaced.push(...win[1]);
}

/**
 * Раскрой всех групп (groupParts) по отдельности.
 * @returns {{sheets: Array, unplaced: Array}}
 */
export function solveNesting(groups) {
  const sheets = [];
  const unplaced = [];
  for (const group of groups || []) {
    if (group && group.params && (group.instances || []).length) solveGroup(group, sheets, unplaced);
  }
  sheets.forEach((s, i) => {
    delete s.freeRects;
    s.sheetNo = i + 1;
  });
  return { sheets, unplaced };
}
