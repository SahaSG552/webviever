/**
 * E2E: GPU-id picking (§render3d-plan R7).
 *
 *   node tools/b3d-pickgpu.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-pickgpu.e2e.mjs
 *
 * Проверяет (семпл LMZHF673D1):
 *   • id-проход согласован с рейкастом: на сетке экранных точек uid из
 *     GPU-пика совпадает с uid рейкаста (где оба определены);
 *   • клик по точке с известным uid выбирает этот узел;
 *   • pickPointAt возвращает узел/точку (интеграция с фолбэком).
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE = process.env.SAMPLE || 'LMZHF673D1.b3d';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ/LMZHF673D1.b3d';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE, headless: !process.env.SKETCH_HEADFUL,
  // BW_WEBGPU=1: настоящий GPU (async-путь WebGPURenderer); иначе SwiftShader→WebGL2 (sync).
  args: process.env.BW_WEBGPU
    ? ['--enable-unsafe-webgpu', '--disable-gpu-sandbox', '--no-sandbox', '--ignore-gpu-blocklist']
    : ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = msg => console.log('✓ ' + msg);

await page.goto(URL0, { waitUntil: 'load' });
// обработчик #file вешается в конце загрузки модуля: без ожидания setInputFiles
// может опередить приложение — файл молча не загрузится
await page.waitForFunction(() => window.__viewer && window.__viewer.renderer, null, { timeout: 60000 });
await page.setInputFiles('#file', SAMPLE_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
// modelGroup появляется после (пере)сборки сцены; без него рейкаст падает на null
await page.waitForFunction(() => window.__viewer.modelGroup, null, { timeout: 120000 });
await page.waitForTimeout(1200);
console.log('· модель загружена:', SAMPLE);

await page.evaluate(() => {
  document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; });
});

// ── 1. согласованность GPU-пика с рейкастом на сетке точек ──
{
  const res = await page.evaluate(async () => {
    const V = window.__gpuPicker._THREE.Vector3;
    const cam = window.__viewer.activeCam;
    const ray = new (window.__gpuPicker._THREE.Raycaster)();
    const rayUid = (x, y) => {
      const ndc = new V((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
      const root = window.__viewer.modelGroup || window.__gpuPicker.opts.getRoot();
      if (!root) return null;
      ray.setFromCamera(ndc, cam);
      const hit = ray.intersectObject(root, true)
        .find(h => h.object.userData.node);
      return hit ? String(hit.object.userData.node.uid) : null;
    };
    const out = { both: 0, agree: 0, gpuOnly: 0, rayOnly: 0, samples: [] };
    for (let gx = 200; gx < innerWidth - 100; gx += 130) {
      for (let gy = 150; gy < innerHeight - 100; gy += 130) {
        const g = await window.__gpuPickUid(gx, gy);   // WebGPU — Promise, WebGL2 — значение; await покрывает оба
        const r = rayUid(gx, gy);
        if (g && r) { out.both++; if (String(g) === String(r)) out.agree++; }
        else if (g && !r) out.gpuOnly++;
        else if (!g && r) out.rayOnly++;
        if (out.samples.length < 5 && (g || r)) out.samples.push({ gx, gy, g, r });
      }
    }
    return out;
  });
  console.log('· сетка:', JSON.stringify(res.samples));
  if (res.both < 5) fail('слишком мало совпадённых точек: ' + res.both);
  else if (res.agree !== res.both) fail(`GPU vs рейкаст: ${res.agree}/${res.both} совпадений (gpuOnly=${res.gpuOnly}, rayOnly=${res.rayOnly})`);
  else ok(`id-проход согласован с рейкастом: ${res.agree}/${res.both} точек (gpuOnly=${res.gpuOnly}, rayOnly=${res.rayOnly})`);
  if (res.both + res.gpuOnly < 5) fail('GPU-пик почти ничего не находит');
}

// ── 2. клик по точке с известным uid выбирает узел ──
{
  const target = await page.evaluate(async () => {
    for (let gx = 250; gx < innerWidth - 100; gx += 90) {
      for (let gy = 160; gy < innerHeight - 100; gy += 90) {
        const g = await window.__gpuPickUid(gx, gy);
        if (g) return { x: gx, y: gy, uid: String(g) };
      }
    }
    return null;
  });
  if (!target) fail('не нашлось точки с узлом для клика');
  else {
    await page.mouse.click(target.x, target.y);
    await page.waitForTimeout(500);
    const sel = await page.evaluate(() => {
      const uids = new Set();
      for (const m of (window.__picked || [])) {
        const n = m.userData && m.userData.node;
        if (n && n.uid !== undefined) uids.add(String(n.uid));
      }
      return [...uids];
    });
    if (!sel.includes(target.uid)) fail('клик выбрал [' + sel.slice(0, 8).join(',') + '...], ожидался uid ' + target.uid);
    else ok('клик выбрал uid ' + target.uid + ' (GPU-пик)');
  }
}

// ── 3. pickPointAt: узел + точка (интеграция) ──
{
  const hit = await page.evaluate(async () => {
    for (let gx = 250; gx < innerWidth - 100; gx += 60) {
      for (let gy = 160; gy < innerHeight - 100; gy += 60) {
        if (!await window.__gpuPickUid(gx, gy)) continue;
        return window.__viewer.pickPoint(gx, gy)
          ? { hasNode: !!window.__viewer.pickPoint(gx, gy).node, hasPoint: !!window.__viewer.pickPoint(gx, gy).point }
          : null;
      }
    }
    return null;
  });
  if (!hit) fail('pickPointAt не нашёл узел под курсором');
  else if (!hit.hasNode || !hit.hasPoint) fail('pickPointAt вернул неполный результат: ' + JSON.stringify(hit));
  else ok('pickPointAt: узел + точка через id-проход');
}

if (errors.length) fail('ошибки страницы: ' + errors.slice(0, 3).join(' | '));
console.log(process.exitCode ? 'E2E: FAIL' : 'E2E: OK');
await browser.close();
process.exit(process.exitCode || 0);
