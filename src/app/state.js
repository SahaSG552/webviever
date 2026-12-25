import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { diagAdd } from '../diag.js';

// Общие module-переменные вьюера — единый стейт, чтобы модули, вытесняемые
// из main.js, не тащили круговые импорты через main.js. Изменяемое живёт
// в объекте st: импортированные bindings в ESM read-only, поэтому let-поля
// (modelGroup, currentModel, activeCam, ...) читаются/пишутся как st.<имя>.

export const st = {
  modelGroup: null,
  currentModel: null,
  b3dBuf: null,          // буфер открытого .b3d — нужен для ресайза эластичного блока
  loadSeq: 0,            // отмена фонового BREP при новой загрузке
  brepErrors: [],
  orthoCam: null,
  activeCam: null,
};

// Рендерер: WebGPU по умолчанию (3D-бэкенд three@0.186, классы — те же
// three.core, что у 'three'), фолбэк WebGL2 при недоступности/ошибке init.
// Откат без кода: ?backend=webgl или localStorage bv.backend=webgl.
// preserveDrawingBuffer:false — дешевле композит; все места снимка
// (sceneSnapshot/mcp snapshot/modelPreviewPng) рендерят синхронно перед
// toDataURL в той же задаче, поэтому буфер ещё жив.
// Проба кадра: init() может «успешно» пройти и на битом бэкенде (SwiftShader
// WebGPU в headless/RDP: pipeline creation падает в popErrorScope, кадр пуст).
// Рендерим красный треугольник в 16×16 RT и читаем пиксель — пусто ⇒ WebGL2.
async function probeWebgpuFrame(W, r) {
  if (typeof r.readRenderTargetPixelsAsync !== 'function' && typeof r.readRenderTargetPixels !== 'function') return false;
  const rt = new W.RenderTarget(16, 16);
  try {
    // Геометрия как у настоящих панелей (сотни вершин, индекс, нормали):
    // на битом бэкенде маленькие буферы могут пройти, а панели — нет.
    const geo = new W.BoxGeometry(2, 2, 2, 6, 6, 6);
    const scene = new W.Scene();
    scene.add(new W.Mesh(geo, new W.MeshBasicMaterial({ color: 0xff0000 })));
    const cam = new W.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    cam.position.set(0, 0, 5);
    const prevClear = new W.Color();
    r.getClearColor(prevClear);
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(rt);
    // Первый проход может пропустить объект: пайплайны компилируются асинхронно.
    for (let k = 0; k < 6; k++) {
      r.clear();
      r.render(scene, cam);
      await new Promise((res) => setTimeout(res, 30));
    }
    let buf;
    if (typeof r.readRenderTargetPixelsAsync === 'function') buf = await r.readRenderTargetPixelsAsync(rt, 0, 0, 16, 16);
    else { buf = new Uint8Array(16 * 16 * 4); r.readRenderTargetPixels(rt, 0, 0, 16, 16, buf); }
    r.setRenderTarget(null);
    r.setClearColor(prevClear, 1);
    // Раскладка readback на WebGPU — со страйдом, по i%4 не индексируем:
    // клир прозрачно-чёрный, красный куб даёт пачку байтов 255 (R и A).
    let bright = 0;
    for (let i = 0; i < buf.length; i++) { if (buf[i] > 200) bright++; }
    return bright >= 64;
  } finally {
    try { r.setRenderTarget(null); } catch (e) {}
    rt.dispose();
  }
}

// Модуль three/webgpu (только когда WebGPU-бэкенд активен): PMREM и прочее,
// чего нет в WebGL-сборке 'three'.
let threeWebgpu = null;

async function createRenderer() {
  const q = new URLSearchParams(location.search).get('backend');
  let stored = null;
  try { stored = localStorage.getItem('bv.backend'); } catch (e) {}
  const wantWebgl = q === 'webgl' || (!q && stored === 'webgl');
  if (!wantWebgl && typeof navigator !== 'undefined' && navigator.gpu) {
    try {
      // Софтовый WebGPU (SwiftShader в headless/RDP/VM, --disable-gpu) —
      // init проходит, а буферы/пайплайны дохнут молча: кадр пуст. Для него
      // WebGL2 и так программный и рабочий; WebGPU там не нужен.
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) throw new Error('нет WebGPU-адаптера');
      const ai = (adapter && adapter.info) || {};
      const adapterDesc = `${ai.device || ''} ${ai.description || ''} ${ai.architecture || ''}`;
      if (/swiftshader|software/i.test(adapterDesc)) throw new Error('софтовый WebGPU-адаптер: ' + adapterDesc.trim());
      const W = await import('three/webgpu');
      threeWebgpu = W;
      // alpha:false и UnsignedByteType — как у WebGLRenderer: по умолчанию
      // WebGPURenderer рисует в прозрачный premultiplied-канвас (alpha:true)
      // и выполняет output-конверсию sRGB отдельным проходом через
      // промежуточный RGBA16F-таргет (HalfFloatType). RGBA8-таргета достаточно
      // для плоского рендера (toneMapping=NoToneMapping) и он дешевле.
      const r = new W.WebGPURenderer({ antialias: true, alpha: false, outputBufferType: THREE.UnsignedByteType, powerPreference: 'high-performance', adapter });
      await r.init();
      // WebGPURenderer молча уходит на WebGLBackend без адаптера; тогда это
      // обычный WebGL2, и выгоднее честный WebGLRenderer (сечение, on-demand).
      if (!r.backend || r.backend.isWebGPUBackend !== true) throw new Error('WebGPURenderer на WebGL2-бэкенде');
      if (!(await probeWebgpuFrame(W, r))) throw new Error('probe: пустой кадр (битый/SwiftShader бэкенд)');
      r.setSize(innerWidth, innerHeight);
      r.setPixelRatio(Math.min(devicePixelRatio, 2));
      console.info('[renderer] WebGPU');
      return r;
    } catch (e) {
      console.warn('[renderer] WebGPU недоступен, фолбэк WebGL2:', e && e.message);
    }
  }
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  r.setSize(innerWidth, innerHeight);
  r.setPixelRatio(Math.min(devicePixelRatio, 2));
  return r;
}

export const renderer = await createRenderer();
export const isWebGPU = renderer.isWebGPURenderer === true;
export const threeWebgpuModule = threeWebgpu;

// ── ЗДОРОВЬЕ GPU-БЭКЕНДА ──────────────────────────────────────────────────
// WebGPU роняет кадр МОЛЧА: невалидный command buffer отбрасывается на
// submit, исключения нет, render() возвращается, а канвас показывает последний
// презентованный кадр (куб видов при этом крутится — камера-то живая). Поэтому
// ошибки валидации и потерю устройства ловим сами: в журнал диагностики и
// авто-откат на WebGL2 (рендерер в модулях уже захвачен по ссылке).
export const gpuHealth = { errors: 0, last: '', lost: false, fallback: '' };
export const gpuDevice = (renderer.backend && renderer.backend.device) || null;

export function gpuNote(msg) {
  gpuHealth.errors++;
  gpuHealth.last = String(msg || '').slice(0, 300);
  console.error('[WebGPU]', gpuHealth.last);
  try { diagAdd('other', 'error', 'WebGPU', gpuHealth.last); } catch (e) { /* журнал не должен ронять рендер */ }
}

/** Переключиться на WebGL2: перезагрузка (на лету рендерер не заменить). */
export function fallbackToWebgl(reason) {
  if (window.__bvRendererReload) return;
  window.__bvRendererReload = true;
  gpuHealth.fallback = String(reason || '').slice(0, 200);
  try { localStorage.setItem('bv.backend', 'webgl'); } catch (e) {}
  try { sessionStorage.setItem('bv.gpuFallback', gpuHealth.fallback); } catch (e) {}
  console.warn('[renderer] WebGPU → WebGL2:', gpuHealth.fallback);
  location.reload();
}

if (gpuDevice) {
  gpuDevice.addEventListener('uncapturederror', (e) => gpuNote(e.error && e.error.message));
  gpuDevice.lost.then((info) => {
    gpuHealth.lost = true;
    if (info && info.reason === 'destroyed') return; // штатное закрытие
    fallbackToWebgl('потеря устройства: ' + (info && info.reason));
  });
}

export const scene = new THREE.Scene();

export const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1, 100000);
camera.position.set(3000, 2000, 3000);

export const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 400, 0);
// зум к курсору (solidcraft: навигация — точка под курсором остаётся на месте)
controls.zoomToCursor = true;
// Навигация как в Rhino: ПКМ — орбита, Shift+ПКМ — панорама. OrbitControls
// сам обрабатывает модификатор: действие ROTATE с Shift/Ctrl → панорама
// (и наоборот), поэтому достаточно RIGHT: ROTATE — без слушателей.
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };

export const objByUid = new Map();  // uid -> THREE.Object3D (группа или меш)
export const brepByUid = new Map(); // uid -> smlibwasm Part (ЛСК панели) — ядро модели для редактирования

st.activeCam = camera;
