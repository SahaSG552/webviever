// tree.js — ФАСАД «дерево и модели 3D» для композиционного корня.
//
// Вынесено из god-файла src/main.js (П4 «Фасады»): всё, что относится к
// дереву модели и его правкам, собирается в один вход вместо трёх списков имён
// (tree.js, treeops.js, ops/features.js).

export {
  renderTree, treeHighlight, refreshRow, refreshFeatureRows, expandedUids, getSelected, isHidden,
  visState, revealUid, tcolorHex, paintVisBulk, setSelectedFeature,
} from '../tree.js';
export {
  sortChildren, unparentNode, reparentNode, moveNode, createBlock, explodeBlock,
} from '../treeops.js';
export {
  setSuppressed, featuresOfNode, panelForBuild, carrySuppressed,
} from '../ops/features.js';
