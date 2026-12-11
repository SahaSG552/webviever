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

/** Число из паспорта; null/undefined — «поля нет», а не ноль. */
function numOr(v, d) {
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
}

/**
 * Отверстия одной формы паспорта.
 *
 * Форма может описывать несколько отверстий: основное (d/depth), d1/h1 и
 * d2/h2 (по тексту `--info`: «d1 в первой панели и d2/h во второй»). У простой
 * позиции `d` — это и есть `d1` (formOf: d ← d1), поэтому дубли не размножаем.
 */
function holesOf(form) {
  const out = [];
  const dia = numOr(form.d, numOr(form.d1, 0));
  const depth = Math.max(1, numOr(form.depth, Math.max(dia, 1)));
  if (dia > 0) out.push({ r: dia / 2, depth, panel: 1 });
  const d1 = numOr(form.d1, 0);
  if (d1 > 0 && d1 !== dia) out.push({ r: d1 / 2, depth: Math.max(1, numOr(form.h1, depth)), panel: 1 });
  const d2 = numOr(form.d2, 0);
  if (d2 > 0) out.push({ r: d2 / 2, depth: Math.max(1, numOr(form.h2, numOr(form.h, depth))), panel: 2 });
  return out;
}

/**
 * Формы сверления из info → записи `fast.drill` (r/depth/axis/sign/mode).
 *
 * Координаты — СВОИ у каждой формы (x/y паспорта: плоскости Plane1/Plane2, чашка
 * и планка петли, собственный Param позиции). Ось по умолчанию — Z (нормаль
 * грани панели 1, на которую ставится фурнитура), направление — в материал (+1).
 * Оси ответной детали (панель 2) в паспорте нет — не выдумываем: запись остаётся
 * без направления (axis = -1, движок определит его геометрически) и помечается
 * `unplaced`. Тем же признаком помечаются формы без координат: они ставятся в
 * точку установки. Явный `params.axis` вызывающего важнее этих правил.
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
  const given = [0, 1, 2].includes(Number(params.axis)) ? Number(params.axis) : null;
  const sign = Number(params.sign) < 0 ? -1 : 1;
  const mode = params.mode === undefined ? 2 : numOr(params.mode, 2);
  const out = [];
  for (const { panel, form } of forms) {
    const hasXY = Number.isFinite(form.x) || Number.isFinite(form.y);
    for (const h of holesOf(form)) {
      // отверстие детали, на которую ставится фурнитура (панель 1)
      const own = panel === 1 && h.panel === 1;
      const rec = {
        x: num(form.x), y: num(form.y), z: 0,
        r: h.r,
        depth: h.depth,
        axis: given != null ? given : (own ? 2 : -1),
        sign,
        mode,
      };
      const why = !hasXY ? 'в паспорте нет координат'
        : (!own && given == null ? 'в паспорте нет оси ответной детали' : null);
      if (why) rec.unplaced = why;
      out.push(rec);
    }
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
