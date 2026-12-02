// geomarea.js — ФАСАД «геометрические операции» для редактора скетча.
//
// Вынесено из god-файла src/sketch/ui.js (П4 «Фасады»): булевы, фаски,
// смещения, разрывы, вспомогательные построения и ручки (grips) — в один вход
// вместо шести списков имён.

export {
  loopsOf, applyBoolean, applyFillet, applyFilletBetween, applyOffset, applyCutout,
  rectPrims, deleteLoop, setOuterLoop, primsOf, filletPair, joinEntities, explodeLoop,
  applyChamferBetween, applyConnect,
} from '../shapeops.js';
export {
  filletCorner, filletBetweenLines, filletBetweenPrims, offsetLoop,
  translatePrims, pointInPrims, primPolyline, primEnds,
} from '../geom2d.js';
export {
  splitBetween, pointOn, paramOf, segmentPoly, circleArcs, circleToArc, arcDist,
} from '../split.js';
export {
  addXLine, parallelLines, normalLine, bisectors, angleLineXY, angleLineTo,
  deleteAux, xLinePoints,
} from '../construct.js';
export {
  gripsForSelection, pickGrip, gripTarget, gripId, gripsInBox, splitEntityAt,
  removeGrip, GRIP_PX,
} from '../grips.js';
// Модификации и семейства дуг — как namespace (используются как MOD./FAM.).
export * as MOD from '../modify.js';
export * as FAM from '../families.js';
