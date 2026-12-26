import * as THREE from 'three';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';

let patched = false;

/**
 * Подключает ускоренный raycast через three-mesh-bvh к BufferGeometry и Mesh.
 * Идемпотентно; безопасно вызывать многократно и в тестах.
 */
export function initMeshBvh() {
  if (patched) return;
  patched = true;
  if (!THREE.BufferGeometry.prototype.computeBoundsTree) {
    THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
  }
  if (!THREE.BufferGeometry.prototype.disposeBoundsTree) {
    THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
  }
  THREE.Mesh.prototype.raycast = acceleratedRaycast;
}

/**
 * Строит BVH-дерево для геометрии, если в ней достаточно треугольников
 * (мелкие боксы < minTriangles быстрее проверяются линейно без накладных расходов).
 */
export function ensureGeometryBvh(geo, minTriangles = 48) {
  initMeshBvh();
  if (!geo || !geo.isBufferGeometry || geo.boundsTree) return false;
  const pos = geo.attributes && geo.attributes.position;
  if (!pos || pos.count < 3) return false;
  const tris = geo.index ? (geo.index.count / 3) : (pos.count / 3);
  if (tris < minTriangles) return false;
  try {
    geo.computeBoundsTree();
    return true;
  } catch {
    return false;
  }
}

/**
 * Прогревает BVH для всех сложных мешей в поддереве (BREP-панели, importmesh, фурнитура).
 */
export function ensureObjectBvh(root, minTriangles = 48) {
  initMeshBvh();
  if (!root || !root.traverse) return 0;
  let built = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    if (o.userData && o.userData.holeBody) return;
    if (ensureGeometryBvh(o.geometry, minTriangles)) built++;
  });
  return built;
}
