// opsarea.js — ФАСАД «операции детали» для редактора скетча.
//
// Вынесено из god-файла src/sketch/ui.js (П4 «Фасады»): всё, что относится к
// операциям детали (пазы, отверстия, профили, параметры), собирается в один
// вход. Раньше ui.js тянул эти функции из шести модулей (ops.js, ops/assign.js,
// ops/edit.js, ops/holetable.js, ops/kinds.js, profilelib.js) — по одному
// списку имён на каждый.
//
// Профили: пользовательские записи лежат в localStorage (фасад L3
// src/sketch/profilelib.js), встроенные — в чистом ядре L2
// (src/ops/profile-catalog.js). Здесь оба доступны через один список.

export {
  opsToSketch, sketchToOps, visibleOn, solidOn, opEditable, endHoleRect,
  cutSide, holeSide, sideState,
} from '../ops.js';
export {
  geomKindOf, kindsFor, kindLabel, chainOf, chainContour, chainFromEntity,
  buildNewCut, buildNewHole, paramFields, applyParamEdit, applyEditsToPanel,
  applySectionEdit, applyParamTo,
} from '../../ops/assign.js';
export { resizeCut, editHole, flipHoleSide } from '../../ops/edit.js';
export { buildHoleTable, holeAxis } from '../../ops/holetable.js';
export { kindOfCut, paramsOfKind } from '../../ops/kinds.js';
export {
  profileOptions, addProfile, removeProfile, renameProfile, loadUser, profileByIdAny,
  toJson, importJson, geomOf, anchorProfile, allProfiles,
} from '../profilelib.js';
