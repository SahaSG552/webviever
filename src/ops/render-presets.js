// render-presets.js — натуральные свойства материалов в 3D (задача «Материалы», M4).
//
// В БД Базиса рендер-свойства есть (Прозрачность/Зеркальность/блики), но в
// выгрузке public/db/materials.json их нет — классифицируем по имени материала
// (как их называет база: «Стекло…», «Зеркало…», «Металл…», ЛДСП/МДФ/шпон…).
// Пресеты — физически осмысленные значения MeshStandardMaterial:
//   roughness — шероховатость (0 зеркало, 1 матовый),
//   metalness — металличность (диэлектрики 0),
//   opacity + transparent — прозрачность.

const PRESETS = {
  glass: { roughness: 0.05, metalness: 0.0, opacity: 0.28, transparent: true },
  mirror: { roughness: 0.02, metalness: 1.0, opacity: 1, transparent: false },
  metal: { roughness: 0.35, metalness: 0.9, opacity: 1, transparent: false },
  plastic: { roughness: 0.45, metalness: 0.0, opacity: 1, transparent: false },
  wood: { roughness: 0.85, metalness: 0.0, opacity: 1, transparent: false },
};

// ⚠ \b в JS-regex не работает с кириллицей (\w = ASCII) — границы не ставим.
const RULES = [
  ['glass', /стекл|glass|закал|триплекс|оргстекл|акрил/i],
  ['mirror', /зеркал|mirror|люнс/i],
  ['metal', /металл|steel|нерж|хром|алюмин|anod|оцинк|metal|латун|бронз/i],
  ['plastic', /пластик|пвх|abs|полипропилен|акрил/],
];

/**
 * Пресет материала по имени.
 * @param {string} name имя материала из БД
 * @returns {{kind:string, roughness:number, metalness:number, opacity:number, transparent:boolean}}
 */
export function renderPreset(name) {
  const s = String(name || '');
  for (const [kind, re] of RULES) if (re.test(s)) return { kind, ...PRESETS[kind] };
  return { kind: 'wood', ...PRESETS.wood };
}

/** Применить пресет к MeshStandardMaterial-подобному объекту. */
export function applyPreset(mat, name) {
  const p = renderPreset(name);
  mat.roughness = p.roughness;
  mat.metalness = p.metalness;
  mat.opacity = p.opacity;
  mat.transparent = p.transparent;
  return p;
}
