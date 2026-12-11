// src/furn/info.js — «паспорт» фурнитуры для агента и UI.
//
// Источник фактов — Fasteners.config: class/type, Param, Plane1/Plane2,
// толщины, шаги, таблица количества, CheckIntersection. Здесь мы не выдумываем
// числа: генерируем роль, способ монтажа и формы сверления, а человеческие
// пояснения/правила добавляются overrides (`data/furniture-info.overrides.json`).
//
// Модуль чистый ESM: используется и в браузере, и в tools/furn-export.mjs.

import { roleOf, fastenerTitle, fastenerArticle } from './catalog.js';
import { isHinge, hingeSpec, hingeDrilling } from './hinge.js';

export const INFO_VERSION = 1;

const ROLE_MEANING = {
  hinge: {
    summary: 'Петля навешивает фасад на боковину/корпус.',
    purpose: 'навеска фасада',
    connects: ['facade', 'panel'],
    joint: 'face',
    loadBearing: true,
    reversible: true,
  },
  screw: {
    summary: 'Винт/конфирмат стягивает две детали: сквозь пласть в торец или в тело.',
    purpose: 'силовое соединение',
    connects: ['panel', 'panel'],
    joint: 'perpendicular',
    loadBearing: true,
    reversible: true,
  },
  dowel: {
    summary: 'Шкант центрирует и удерживает две детали по общей оси.',
    purpose: 'центрирование и соединение',
    connects: ['panel', 'panel'],
    joint: 'parallel',
    loadBearing: true,
    reversible: false,
  },
  minifix: {
    summary: 'Эксцентриковая стяжка притягивает деталь к пласти/торцу.',
    purpose: 'разъёмное силовое соединение',
    connects: ['panel', 'panel'],
    joint: 'perpendicular',
    loadBearing: true,
    reversible: true,
  },
  shelfSupport: {
    summary: 'Полкодержатель/навеска удерживает полку или элемент на панели.',
    purpose: 'опора полки',
    connects: ['shelf', 'panel'],
    joint: 'face',
    loadBearing: true,
    reversible: true,
  },
  wallHanger: {
    summary: 'Навеска крепит изделие/панель к стене или корпусу.',
    purpose: 'навеска',
    connects: ['panel', 'wall'],
    joint: 'face',
    loadBearing: true,
    reversible: true,
  },
  handle: {
    summary: 'Ручка — функциональный элемент фасада/двери.',
    purpose: 'открывание',
    connects: ['facade'],
    joint: 'face',
    loadBearing: false,
    reversible: true,
  },
  leg: {
    summary: 'Опора/ножка задаёт высоту и передаёт нагрузку на пол.',
    purpose: 'опора',
    connects: ['panel', 'floor'],
    joint: 'face',
    loadBearing: true,
    reversible: true,
  },
  drawerSlide: {
    summary: 'Направляющая обеспечивает ход ящика.',
    purpose: 'движение ящика',
    connects: ['drawer', 'panel'],
    joint: 'face',
    loadBearing: true,
    reversible: true,
  },
  tipOn: {
    summary: 'Tip-On — толкатель/фиксатор для открывания без ручки.',
    purpose: 'открывание без ручки',
    connects: ['facade', 'panel'],
    joint: 'face',
    loadBearing: false,
    reversible: true,
  },
  bracket: {
    summary: 'Кронштейн/держатель соединяет или поддерживает элемент.',
    purpose: 'поддержка/соединение',
    connects: ['panel', 'element'],
    joint: 'face',
    loadBearing: true,
    reversible: true,
  },
  hole: {
    summary: 'Отверстие задаёт точку сверления; самостоятельного крепежа нет.',
    purpose: 'сверление',
    connects: ['panel'],
    joint: 'face',
    loadBearing: false,
    reversible: true,
  },
  scheme: {
    summary: 'Схема крепежа — правило раскладки нескольких позиций по стыку.',
    purpose: 'соединение двух деталей набором крепежа',
    connects: ['panel', 'panel'],
    joint: 'perp/parallel',
    loadBearing: true,
    reversible: true,
  },
  unknown: {
    summary: 'Назначение не определено по данным каталога.',
    purpose: 'неизвестно',
    connects: [],
    joint: 'unknown',
    loadBearing: null,
    reversible: null,
  },
};

const FAST_TYPE_BY_ROLE = {
  hinge: 'hinge',
  screw: 'screw',
  dowel: 'pin',
  minifix: 'miniFix',
  shelfSupport: 'shelfPin',
  wallHanger: 'screw',
  handle: 'handleKnob',
  leg: 'screw',
  drawerSlide: 'screw',
  tipOn: 'blindHole',
  bracket: 'screw',
  hole: 'blindHole',
  scheme: 'scheme',
  unknown: 'scheme',
};

const PANELS_BY_ROLE = {
  hinge: 2,
  screw: 2,
  dowel: 2,
  minifix: 2,
  scheme: 2,
  shelfSupport: 1,
  wallHanger: 1,
  handle: 1,
  leg: 1,
  drawerSlide: 1,
  tipOn: 1,
  bracket: 2,
  hole: 1,
  unknown: 1,
};

const DATUM_BY_ROLE = {
  hinge: ['faceFace', 'face'],
  screw: ['joint', 'faceFace'],
  dowel: ['faceFace', 'joint'],
  minifix: ['faceFace', 'joint'],
  scheme: ['joint'],
  shelfSupport: ['face'],
  wallHanger: ['face'],
  handle: ['face'],
  leg: ['face'],
  drawerSlide: ['face'],
  tipOn: ['face'],
  bracket: ['faceFace'],
  hole: ['face'],
  unknown: ['face'],
};

const BASE_PLANES_BY_ROLE = {
  hinge: ['inside', 'outside'],
  screw: ['inside', 'outside'],
  dowel: ['inside'],
  minifix: ['inside', 'outside'],
  scheme: ['inside', 'outside'],
  shelfSupport: ['inside', 'outside'],
  wallHanger: ['outside'],
  handle: ['outside'],
  leg: ['outside'],
  drawerSlide: ['inside'],
  tipOn: ['inside'],
  bracket: ['inside', 'outside'],
  hole: ['inside', 'outside'],
  unknown: ['inside'],
};

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Форма сверления из Param/Plane: ключи Базиса (d/h/d1/d2/h1/h2). */
export function formOf(param) {
  if (!param || typeof param !== 'object') return null;
  const d = num(param.d ?? param.d1 ?? param.D ?? param.D1);
  const depth = num(param.h ?? param.h1 ?? param.H ?? param.H1);
  const out = {
    d,
    depth,
    d1: num(param.d1 ?? param.D1),
    d2: num(param.d2 ?? param.D2),
    h: num(param.h),
    h1: num(param.h1 ?? param.H1),
    h2: num(param.h2 ?? param.H2),
    x: num(param.x),
    y: num(param.y),
    // Межцентровое расстояние (у петли — X2 планки, у стяжек — x2). Не теряем:
    // координат отверстий в паспорте может не быть, а межцентровое есть.
    x2: num(param.x2 ?? param.X2),
  };
  if (Object.values(out).every((v) => v == null)) return null;
  return out;
}

function componentsOf(fastener) {
  return (fastener && fastener.furniture || []).filter(Boolean);
}

function planesOf(fastener) {
  return (fastener && fastener.planes || []).filter(Boolean);
}

function paramsOf(fastener) {
  const p = (fastener && fastener.params) || {};
  const keys = [
    'Thick1', 'Thick2', 'HingeOffset', 'PrimStep', 'AdditStep',
    'StartIndent', 'StartIndentFix', 'EndIndent', 'EndIndentFix',
    'MinWidth', 'MinLength',
  ];
  const out = {};
  for (const k of keys) {
    if (p[k] !== undefined) out[k] = p[k];
  }
  return out;
}

function installFor(role, fastener) {
  const steps = [];
  if (role === 'scheme') {
    steps.push('Выбрать две панели/стык и применить схему.');
    steps.push('Количество и шаг — по Table/StartIndent/PrimStep/AdditStep.');
    steps.push('Проверить MinLength/MinWidth, толщины и CheckIntersection.');
    return steps;
  }
  if (role === 'dowel') {
    steps.push('Совместить оси отверстий в обеих деталях.');
    steps.push('Глубины — по Param (h1/h2); проверить, что шкант не выходит насквозь.');
    return steps;
  }
  if (role === 'hinge') {
    steps.push('Выбрать фасад и боковину; базирование — по плоскости/стыку.');
    steps.push('Проверить чашку, ответную планку и глубину по Param/Plane.');
    return steps;
  }
  if (role === 'screw' || role === 'minifix') {
    steps.push('Выбрать две панели: пласть первой и торец/тело второй.');
    steps.push('Просверлить по Param: d/d1 — диаметр, h/h1 — глубина.');
    steps.push('Проверить толщины и отсутствие выхода сверла наружу.');
    return steps;
  }
  if (role === 'handle' || role === 'leg' || role === 'shelfSupport') {
    steps.push('Выбрать панель/фасад и точку установки.');
    steps.push('Просверлить по Param/Plane; проверить межцентровое расстояние.');
    return steps;
  }
  if (role === 'hole' || role === 'tipOn') {
    steps.push('Выбрать панель и поверхность/торец.');
    steps.push('Просверлить по Param; проверить глубину и диаметр.');
    return steps;
  }
  steps.push('Выбрать панели и базирование; проверить формы Param/Plane.');
  return steps;
}

function checksFor(role, fastener) {
  const out = [
    { id: 'thickness', level: 'error', text: 'Thick1/Thick2 должны соответствовать толщинам деталей' },
    { id: 'minSize', level: 'error', text: 'Длина/ширина стыка не меньше MinLength/MinWidth' },
    { id: 'holeDepth', level: 'error', text: 'Глубина отверстия не больше толщины детали' },
  ];
  if (role === 'hinge' || role === 'drawerSlide') {
    out.push({ id: 'collision', level: 'error', text: 'Проверить пересечение с полкой/ящиком/соседним крепежом' });
  }
  if (fastener && fastener.checkIntersection === true) {
    out.push({ id: 'checkIntersection', level: 'error', text: 'Включён CheckIntersection из схемы' });
  }
  return out;
}

/**
 * Сгенерировать info по данным каталога. Никаких «правил фабрики»:
 * количества/блокировки — только из схемы или overrides.
 */
export function buildInfo(fastener, opts = {}) {
  if (!fastener) return null;
  const role = fastenersRole(fastener, opts.groupName);
  const base = ROLE_MEANING[role] || ROLE_MEANING.unknown;
  const name = fastenerTitle(fastener) || fastener.name || '';
  const article = fastenerArticle(fastener) || '';
  const comps = componentsOf(fastener);
  const planes = planesOf(fastener);
  const plane1 = (planes.find(p => p.plane === 'Plane1')?.fasteners || []).map(formOf).filter(Boolean);
  const plane2 = (planes.find(p => p.plane === 'Plane2')?.fasteners || []).map(formOf).filter(Boolean);
  const compForms = comps.map(c => ({ role: c.role, class: c.class, name: c.name, form: formOf(c.param) }))
    .filter(c => c.form || c.name);
  // У простой позиции (не схемы) форма лежит прямо в записи Fastener: d1/d2/h/h1.
  if (!compForms.length) {
    const own = formOf(fastener.drill) || formOf(fastener);
    if (own) compForms.push({ role: 'main', class: fastener.class ?? null, name, form: own });
  }
  let drillingSource = plane1.length || plane2.length ? 'Plane1/Plane2' : 'Furniture.Param';
  let panel1 = plane1.length ? plane1 : compForms.map(c => c.form).filter(Boolean);
  let panel2 = plane2.length ? plane2 : [];
  // Петли: у них нет Plane1/Plane2 и часто пустой Furniture.Param. Формы
  // лежат в dims (D/H/Y — чашка, D2/H2/X2/Y1 — планка). Подставляем их
  // только если из Param/Plane не получилось ни одного реального отверстия.
  const hinge = isHinge(fastener) ? hingeSpec(fastener) : null;
  const real = (list) => (list || []).some(f => f && num(f.d ?? f.d1) > 0 && num(f.depth ?? f.h) > 0);
  if (hinge && !real(panel1) && !real(panel2)) {
    const hd = hingeDrilling(hinge);
    if (hd.panel1.length || hd.panel2.length) {
      panel1 = hd.panel1;
      panel2 = hd.panel2;
      drillingSource = 'dims (hinge)';
    }
  }
  const params = paramsOf(fastener);
  const info = {
    version: INFO_VERSION,
    key: fastener.key || null,
    name,
    article,
    aliases: Array.isArray(fastener.aliases) ? fastener.aliases.slice() : [],
    role,
    class: fastener.class != null ? fastener.class : null,
    type: fastener.type != null ? fastener.type : null,
    source: fastener.source || null,
    // Для петли — разобранные чашка/планка (UI и предпросмотр используют их
    // напрямую, не пытаясь угадать по Plane1/Plane2).
    hinge,
    meaning: {
      summary: base.summary,
      purpose: base.purpose,
      connects: base.connects.slice(),
      joint: base.joint,
      loadBearing: base.loadBearing,
      reversible: base.reversible,
      blocks: [],
    },
    mount: {
      api: 'fastenerOperations.MountFurniture',
      fastType: FAST_TYPE_BY_ROLE[role] || 'scheme',
      panels: PANELS_BY_ROLE[role] || 1,
      datumModes: (DATUM_BY_ROLE[role] || ['face']).slice(),
      basePlanes: (BASE_PLANES_BY_ROLE[role] || ['inside']).slice(),
      rotation: role === 'handle' || role === 'leg',
      symmetric: fastener.type === 1,
      params,
    },
    drilling: {
      source: drillingSource,
      units: 'mm',
      panel1,
      panel2,
      components: compForms,
    },
    install: installFor(role, fastener),
    checks: checksFor(role, fastener),
    // G5: признак из схемы нужен планировщику, а не только текстом проверки.
    checkIntersection: fastener.checkIntersection === true,
    checkIntersectionInside: fastener.checkIntersectionInside === true,
    confidence: 'derived',
  };
  return info;
}

/**
 * Свежий паспорт позиции — ЕДИНЫЙ путь для установки и MCP.
 *
 * `buildInfo` пересчитывает числа (формы сверления, петля из `dims`), а ручные
 * уточнения из `--info` (tools/furn-export.mjs) уже слиты в замороженный
 * `fastener.info` и правят только тексты: `meaning`/`install`/`checks`.
 * Их и переносим поверх свежего паспорта — иначе установка и агент видели бы
 * устаревшие формы, а тексты потеряли бы ручные правки.
 */
export function freshInfo(fastener, opts = {}) {
  let base = null;
  try { base = buildInfo(fastener, opts); } catch { base = null; }
  const frozen = fastener && fastener.info;
  if (!base) return frozen || null;
  if (!frozen) return base;
  const manual = {};
  for (const k of ['meaning', 'install', 'checks']) {
    if (frozen[k] != null) manual[k] = frozen[k];
  }
  return mergeInfo(base, manual);
}

function fastenersRole(fastener, groupName) {
  try { return roleOf(fastener, groupName); }
  catch { return 'unknown'; }
}

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Глубокое слияние overrides поверх generated; массивы заменяются. */
export function mergeInfo(base, override) {
  if (!override) return base;
  if (!base) return override;
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const [k, v] of Object.entries(override)) {
    if (isPlainObject(v) && isPlainObject(out[k])) out[k] = mergeInfo(out[k], v);
    else if (Array.isArray(v)) out[k] = v.slice();
    else out[k] = v;
  }
  return out;
}

/** Проверка полноты info для агента. Возвращает список ошибок. */
export function validateInfo(info) {
  const errors = [];
  if (!info || typeof info !== 'object') return ['info отсутствует'];
  if (!info.key) errors.push('нет key');
  if (!info.role) errors.push('нет role');
  if (!info.meaning || !info.meaning.summary) errors.push('нет meaning.summary');
  if (!info.mount || !info.mount.api) errors.push('нет mount.api');
  if (!Number.isFinite(Number(info.mount && info.mount.panels))) errors.push('нет mount.panels');
  if (!info.drilling || !Array.isArray(info.drilling.panel1)) errors.push('нет drilling.panel1');
  if (!Array.isArray(info.install) || !info.install.length) errors.push('нет install');
  if (!Array.isArray(info.checks)) errors.push('нет checks');
  if (!['measured', 'derived', 'assumption'].includes(info.confidence)) errors.push('неверный confidence');
  return errors;
}
