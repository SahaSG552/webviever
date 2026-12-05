// snaparea.js — ФАСАД «привязки и выделение» для редактора скетча.
//
// Вынесено из god-файла src/sketch/ui.js (П4 «Фасады»): привязки (обычные,
// ортогональные, полярные), выделение рамкой, «резиновая нить» и единицы
// выделения — в один вход вместо пяти списков имён.

export {
  snapCandidates, pickSnap, orthoPoint, polarPoint, nearestOnEntity,
  perpCandidates, tangentCandidates, parallelPoint,
  DEFAULT_SNAPS, SNAP_MODES, SNAP_LABEL, POLAR_STEP, ORTHO_ZONE_DEG, snapHotkeyKinds,
} from '../snap.js';
export { selectInBox, applyBoxSelection, inRect, entityHitsBox } from '../select.js';
export {
  unitOf, unitElements, selectUnit, selectElements, toggleElement,
  boxSelectUnits, unitKeyOf, makeUnitsCache,
} from '../selection.js';
export { rubberLinear, rubberAngular } from '../rubber.js';
export { findAlign } from '../../solidcraft/snap.js';
export { snapModel } from '../../solidcraft/sketch-adapter.js';
