/**
 * Целевая проверка пикинга после ui3d-правки каркаса фурнитуры (build.js).
 * Лёгкий вариант b3d-pickgpu.e2e.mjs: мало точек, лог на каждый пик,
 * hard timeout на GPU-пик (SwiftShader/WebGPU может виснуть).
 *
 *   node tools/ui3d-pick-check.mjs
 *   SKETCH_URL=... SAMPLE_PATH=... node tools/ui3d-pick-check.mjs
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
let fail = 0;
const ok = (m) => console.error('✓ ' + m);
const bad = (m) => { console.error('✗ ' + m); fail = 1; };

step('goto');
await page.goto(URL0, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.renderer, null, { timeout: 60000 });
step('setInputFiles ' + SAMPLE_PATH.split('/').pop());
await page.setInputFiles('#file', SAMPLE_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, null, { timeout: 180000 });
await page.waitForFunction(() => window.__viewer.modelGroup, null, { timeout: 180000 });
step('settle');
await page.waitForTimeout(2000);
// убрать DOM-панели поверх канваса, иначе клик попадает в панель, а не в сцену
await page.evaluate(() => { document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; }); });

// структура каркаса после компакта: holeBody меши с material.visible=false,
// рёбра слиты в один LineSegments на крепёж
const struct = await page.evaluate(() => {
  const V = window.__viewer;
  let frames = 0, holeMeshes = 0, holeMatHidden = 0, edgeLines = 0, multiDrillFrames = 0, partGroups = 0;
  V.modelGroup.traverse(o => {
    const ud = o.userData || {};
    if (ud.furnitureFrame && o.isGroup && o.name === 'furniture-body') {
      frames++;
      const edges = (o.children || []).filter(c => c.isLine && c.userData.furnitureEdge);
      if (edges.length > 1) multiDrillFrames++;
      edgeLines += edges.length;
      for (const c of o.children || []) {
        if (c.isGroup) partGroups++;
        if (c.isMesh && c.userData.holeBody) {
          holeMeshes++;
          if (c.material && c.material.visible === false) holeMatHidden++;
        }
      }
    }
  });
  return { frames, holeMeshes, holeMatHidden, edgeLines, multiDrillFrames, partGroups };
});
step('struct ' + JSON.stringify(struct));
if (struct.partGroups > 0) bad('остались part-группы в каркасах: ' + struct.partGroups);
else ok('part-групп нет, каркасы компактны');
if (struct.holeMeshes !== struct.holeMatHidden) bad('не у всех тел сверлений material.visible=false');
else ok('у всех ' + struct.holeMeshes + ' тел сверлений material.visible=false (draw call снят)');
if (struct.multiDrillFrames > 0) bad('у крепежей со сверлениями осталось >1 объекта рёбер');
else ok('рёбра каждого крепежа слиты в один LineSegments (' + struct.edgeLines + ' линий на ' + struct.frames + ' каркасов)');

// согласованность GPU-пика с рейкастом на handful точек + клик
const pick = await page.evaluate(async () => {
  const V = window.__viewer;
  const THREE = window.__gpuPicker._THREE;
  const cam = V.activeCam;
  const ray = new THREE.Raycaster();
  const rayUid = (x, y) => {
    const ndc = new THREE.Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, cam);
    const hit = ray.intersectObject(V.modelGroup, true).find(h => h.object.userData.node);
    return hit ? String(hit.object.userData.node.uid) : null;
  };
  const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r('TIMEOUT'), ms))]);
  const out = { points: [] };
  const pts = [[400, 300], [700, 400], [1000, 500], [500, 700], [900, 650], [1200, 350]];
  for (const [x, y] of pts) {
    const g = await withTimeout(window.__gpuPickUid(x, y), 45000);
    const r = rayUid(x, y);
    out.points.push({ x, y, gpu: g === 'TIMEOUT' ? 'TIMEOUT' : g, ray: r });
  }
  return out;
});
step('picks ' + JSON.stringify(pick.points));
let both = 0, agree = 0;
for (const p of pick.points) {
  if (p.gpu === 'TIMEOUT') { bad('GPU-пик таймаут в (' + p.x + ',' + p.y + ')'); continue; }
  if (p.gpu && p.ray) { both++; if (String(p.gpu) === String(p.ray)) agree++; }
}
if (both === 0) bad('ни одной точки, где оба пика определены');
else if (agree !== both) bad(`GPU vs рейкаст: ${agree}/${both}`);
else ok(`GPU-пик согласован с рейкастом: ${agree}/${both} точек`);

// клик по точке с uid выбирает этот узел
const target = pick.points.find(p => p.gpu && p.gpu !== 'TIMEOUT');
if (target) {
  await page.mouse.click(target.x, target.y);
  await page.waitForTimeout(800);
  const sel = await page.evaluate(() => {
    const uids = new Set();
    for (const m of (window.__picked || [])) {
      const n = m.userData && m.userData.node;
      if (n && n.uid !== undefined) uids.add(String(n.uid));
    }
    return [...uids];
  });
  if (!sel.includes(String(target.gpu))) bad('клик выбрал [' + sel.slice(0, 6).join(',') + '], ожидался ' + target.gpu);
  else ok('клик по (' + target.x + ',' + target.y + ') выбрал uid ' + target.gpu);
}

if (errors.length) bad('ошибки страницы: ' + errors.slice(0, 3).join(' | '));
console.error(fail ? 'PICK-CHECK: FAIL' : 'PICK-CHECK: OK');
await browser.close();
process.exit(fail);
