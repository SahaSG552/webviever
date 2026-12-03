import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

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

export const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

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
