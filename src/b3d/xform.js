// B3D-путь сохраняется как фасад для существующих импортёров.
// Реализация — в L1 (src/geom/xform.js, src/geom/poly.js).
export {
  quatMul, quatRot, quatConj, quatArr,
  contourPolygon, distToPolygon, linePolygon,
} from '../geom/xform.js';
export { pointInPolygon } from '../geom/poly.js';
