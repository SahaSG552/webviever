// dimsarea.js — ФАСАД «размеры и выражения» для редактора скетча.
//
// Вынесено из god-файла src/sketch/ui.js (П4 «Фасады»): размеры (линейные,
// радиальные, угловые), цепочки, авторазмеры, константы и выражения — в один
// вход вместо пяти списков имён.

export {
  makeLinearDim, makeRadiusDim, makeAngleDim, dimChain, setDimValue, rebuildDims,
  dimConstraintIds, DIM_TYPES, captureDimRefs, rebindDims, dimText,
  dimGripsOf, dimGripsAll, dimGripTarget, pickDimGrip, pickDim, moveDimLineTo,
} from '../dims.js';
export { autoDims, AUTO_DIM_DEFAULTS } from '../autodim.js';
export { resolveExpressions, constList } from '../consts.js';
export { looksLikeExpr, evaluate } from '../expr.js';
export { openInlineEditor } from './dimedit.js';
