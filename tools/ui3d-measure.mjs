/**
 * Измерение числа объектов сцены и объекта «в кадре» на боевом файле (ui3d).
 *
 *   node tools/ui3d-measure.mjs
 *   SKETCH_URL=http://localhost:5173/ SAMPLE_PATH=... node tools/ui3d-measure.mjs
 *
 * Печатает JSON: объекты по типам (group/mesh/line/sprite/points), разбор по
 * владельцам (fastener frame / edge layer / panel mesh / draft), и число
 * renderable-объектов, проходящих фрустум камеры, сфитированной по модели
 * (своя камера — приложение не перерисовывается, софтверный рендер не грузит
 * главный поток).
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ/MEBCOM1169.b3d';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));

const step = (m) => console.error('· ' + m);

step('goto');
await page.goto(URL0, { waitUntil: 'load' });
step('wait renderer');
await page.waitForFunction(() => window.__viewer && window.__viewer.renderer, null, { timeout: 60000 });
step('setInputFiles');
await page.setInputFiles('#file', SAMPLE_PATH);
step('wait model');
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, null, { timeout: 180000 });
step('wait modelGroup');
await page.waitForFunction(() => window.__viewer.modelGroup, null, { timeout: 180000 });
step('settle');
await page.waitForTimeout(1500);

step('evaluate');
const res = await page.evaluate(() => {
  const V = window.__viewer;
  const root = V.modelGroup;
  const THREE = window.__gpuPicker._THREE;
  const isShown = (o) => { let x = o; while (x) { if (!x.visible) return false; x = x.parent; } return true; };
  const census = { group: 0, mesh: 0, line: 0, sprite: 0, points: 0, other: 0 };
  const byOwner = {};
  const bump = (m, o) => { const k = o.isGroup ? 'group' : o.isMesh ? 'mesh' : o.isLine ? 'line' : o.isSprite ? 'sprite' : o.isPoints ? 'points' : 'other'; m[k]++; };
  const ownerOf = (o) => {
    const ud = o.userData || {};
    if (ud.holeBody) return 'fastener:holeBody';
    if (ud.furnitureFrame) return 'fastener:frame';
    if (ud.furnitureEdge) return 'fastener:edges';
    if (ud.furnitureMesh) return 'fastener:mesh';
    if (ud.fastenerAnchor) return 'fastener:anchor';
    if (ud.edge) return 'panel:edgeBand';
    if (ud.edgeLayer) return 'panel:edgeLayerGroup';
    if (ud.issue) return 'panel:holeIssue';
    if (ud.draft) return 'draft';
    if (ud.op) return 'op';
    const n = ud.node;
    if (n && n.type === 'panel') return 'panel:body';
    if (n && n.type === 'fastener') return 'fastener:other';
    if (n) return 'node:' + n.type;
    return 'noNode';
  };
  root.traverse(o => {
    if (o === root) return;
    bump(census, o);
    byOwner[ownerOf(o)] = (byOwner[ownerOf(o)] || 0) + 1;
  });

  // своя камера, сфитированная по габариту модели (без fitAll приложения)
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(size.length() / 2, 1);
  const cam = new THREE.PerspectiveCamera(50, 1600 / 1000, 1, radius * 100);
  const dir = new THREE.Vector3(1, 0.7, 1).normalize();
  cam.position.copy(center).addScaledVector(dir, radius / Math.tan((50 * Math.PI / 180) / 2) * 1.05);
  cam.lookAt(center);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));

  const inFrame = { mesh: 0, line: 0, total: 0 };
  const inFrameByOwner = {};
  root.traverse(o => {
    if (!(o.isMesh || o.isLine || o.isPoints || o.isSprite)) return;
    if (!isShown(o)) return;
    if (!o.geometry) return;
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const bs = o.geometry.boundingSphere.clone().applyMatrix4(o.matrixWorld);
    if (!frustum.intersectsSphere(bs)) return;
    inFrame.total++;
    if (o.isMesh) inFrame.mesh++; else inFrame.line++;
    const k = ownerOf(o);
    inFrameByOwner[k] = (inFrameByOwner[k] || 0) + 1;
  });

  let panels = 0, fasteners = 0, drills = 0;
  (function walk(n) {
    if (n.type === 'panel') panels++;
    if (n.type === 'fastener') { fasteners++; drills += (n.fast && Array.isArray(n.fast.drill) ? n.fast.drill.length : 0); }
    for (const c of n.children || []) walk(c);
  })(V.model.root);

  return {
    census, byOwner, inFrame, inFrameByOwner, panels, fasteners, drills,
    isWebGPU: V.renderer.isWebGPURenderer === true,
    renderInfo: window.__renderInfo || null,
  };
});

console.log(JSON.stringify(res, null, 2));
if (errors.length) console.log('PAGE ERRORS:', errors.slice(0, 5));
await browser.close();
