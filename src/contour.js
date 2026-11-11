// Старый путь сохраняется как фасад; новые модули ядра импортируют напрямую из src/geom.
export {
  CHAIN_TOL,
  isCcw,
  D2R,
  R2D,
  arcSweepRad,
  arcXmlAngles,
  contourArea,
  near,
  revElem,
  chainElems,
  chainArea,
} from './geom/contour.js';
