// src/furn/mount.js — установка фурнитуры в модель (F4).
//
// Разделение ответственности:
//   * здесь — ЧИСТЫЙ план: имя, форма сверления, ось/направление, параметры;
//   * запись узла и отверстий — в src/scripts/api/writing.js (там есть
//     `objects3d`/`created`/`drillCreated`, т.е. живая модель вьювера).
//
// Числа берутся из паспорта info (Param/Plane из Fasteners.config), а не
// придумываются. `MountParams` — как в bazis-api.d.ts: panel1/panel2/position/
// basePlane/basePoint/boxSize/rotationAngle/... (L10908).

/** Привести значение свойства/каталога к паспорту info. */
export function normalizeMountInfo(value) {
  if (!value || typeof value !== 'object') return null;
  if (value.info && typeof value.info === 'object') return value.info;
  if (value.drilling && typeof value.drilling === 'object') return value;
  // `CreateFurnitureInfo()` из Базиса: FileName/Params/FindDatumMode.
  return {
    key: value.Key || value.key || null,
    name: value.Name || value.name || value.fastenerName || value.FileName || '',
    article: value.Article || value.article || '',
    role: value.role || 'unknown',
    meaning: { summary: 'Фурнитура без паспорта info: формы сверления не заданы.' },
    mount: {
      api: 'fastenerOperations.MountFurniture',
      fastType: value.FastType || value.fastType || 'scheme',
      panels: value.panels || 1,
      datumModes: value.datumModes || [],
      basePlanes: value.basePlanes || [],
      params: value.Params || value.params || {},
    },
    drilling: { source: 'unknown', units: 'mm', panel1: [], panel2: [], components: [] },
    install: [],
    checks: [],
    confidence: 'assumption',
  };
}

/** Имя фурнитуры для узла модели. */
export function mountName(info) {
  const i = normalizeMountInfo(info);
  if (!i) return 'Фурнитура';
  return String(i.name || i.Name || 'Фурнитура');
}

function num(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

/**
 * Формы сверления из info → записи `fast.drill` (r/depth/axis/sign/mode).
 * Ось по умолчанию — Z (нормаль пласти), направление — в материал (+1).
 * Это допущение о постановке; геометрию панелей уточняет drillHoles.
 */
export function mountDrills(info, params = {}) {
  const i = normalizeMountInfo(info);
  if (!i) return [];
  const d = i.drilling || {};
  // Не дублируем формы: panel1 — основная, panel2 — ответная; если у схемы
  // разложение по плоскостям не задано, берём компоненты.
  const forms = [];
  for (const f of d.panel1 || []) forms.push({ panel: 1, form: f });
  for (const f of d.panel2 || []) forms.push({ panel: 2, form: f });
  if (!forms.length) {
    for (const c of d.components || []) if (c && c.form) forms.push({ panel: 1, form: c.form });
  }
  const axis = [0, 1, 2].includes(Number(params.axis)) ? Number(params.axis) : 2;
  const sign = Number(params.sign) < 0 ? -1 : 1;
  const mode = params.mode === undefined ? 2 : num(params.mode, 2);
  const out = [];
  for (const { form } of forms) {
    const dia = num(form.d, num(form.d1, 0));
    const depth = Math.max(1, num(form.depth, Math.max(dia, 1)));
    if (!(dia > 0)) continue;
    out.push({
      x: 0, y: 0, z: 0,
      r: dia / 2,
      depth,
      axis,
      sign,
      mode,
    });
  }
  return out;
}

/** Плоскость монтажа из `MountParams` (d.ts basePlaneMount). */
export function mountBasePlane(params = {}) {
  const v = params.basePlane;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return v;
  return 'inside';
}

/** Угол поворота фурнитуры (градусы) — в кватернион вокруг Z. */
export function mountQuat(angleDeg) {
  const a = (num(angleDeg, 0) * Math.PI) / 360;
  return { x: 0, y: 0, z: Math.sin(a), w: Math.cos(a) };
}
