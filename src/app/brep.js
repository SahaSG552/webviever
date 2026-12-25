// brep.js — ФАСАД «BREP-конструкции» для композиционного корня.
//
// Вынесено из god-файла src/main.js (П4 «Фасады»): построение тел, экспорт в
// world-координатах, упругая деформация и режим чертежа — в один вход вместо
// трёх списков имён (brep.js, b3d/elastic-model.js, part-drawing-mode.js).

export {
  buildPanelPart, partGeometry, worldMatrixArray, exportStepWorld, exportMeshWorld,
  brepDispose, brepClear, brepClearCache, brepCacheBytes, brepAbortBusy, buildPanelPartCached, warmWorker, warmKernel, brepSlots, brepPoolSize, cutDebug, panelDebug, rememberPanel,
} from '../brep.js';
export {
  planElasticResizeModel, planElasticMinResizeModel, applyElasticPlanModel,
  modelElasticPlanes, modelWorldBBox, modelWorldFrame, planDrivingDimensionResize,
  drivingDimensionOwner, planNodeRotate, axisIndex, planeWeight, AUTO_PLANE_GAP,
  subtreeBBoxLocal,
} from '../b3d/elastic-model.js';
export {
  partBasis, localBounds, drawingView, captureCamera, restoreCamera, applyCamera,
  partVisibleFace, faceCamera, flipCamera, alignCameraToArea, fitCameraToBox,
  zoomCameraAt, cameraState,
} from '../part-drawing-mode.js';
