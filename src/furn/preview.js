// preview.js — живой предпросмотр параметрической фурнитуры (2D и 3D).
//
// 3D: реальный меш из public/furniture-meshes.json, если он есть; иначе
// процедурная схема «две панели + отверстия по Param/Plane». 2D: разрез/план
// с формой сверления и размерами. Оба вида перерисовываются при каждом
// изменении параметров, не трогая каталог и модель.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildInfo } from './info.js';
import { buildFurnitureMesh } from './view.js';

function css(name, fallback) {
  try {
    if (typeof document === 'undefined') return fallback;
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  } catch { return fallback; }
}

function num(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
}

function clone(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

/** Рабочая копия позиции с текущими параметрами/таблицей/сверлением. */
export function previewSource(src, params, table, drilling) {
  const out = clone(src) || {};
  out.params = { ...(out.params || {}), ...(params || {}) };
  if (table) out.table = clone(table);
  if (drilling) {
    const conv = (f) => ({ ...f, d: f.d ?? f.d1, h: f.h ?? f.depth, depth: f.depth ?? f.h });
    out.planes = [
      { plane: 'Plane1', class: out.class, fasteners: (drilling.panel1 || []).map(conv) },
      { plane: 'Plane2', class: out.class, fasteners: (drilling.panel2 || []).map(conv) },
    ];
    out.furniture = [];
  }
  return out;
}

/**
 * Геометрия для предпросмотра: панели, отверстия, габарит.
 * Все размеры — мм; если в данных нет длины, берётся 300 мм.
 */
export function previewModel(src, opts = {}) {
  let info = src && src.info;
  try { info = buildInfo(src, { groupName: src && src.groupName }) || info; } catch { /* старый info */ }
  const p = (src && src.params) || {};
  const t1 = Math.max(1, num(p.Thick1, 18));
  const t2 = Math.max(1, num(p.Thick2, 18));
  const len = Math.max(80, Math.min(1200, opts.length == null ? 300 : num(opts.length, 300)));
  const forms1 = (info && info.drilling && info.drilling.panel1) || [];
  const forms2 = (info && info.drilling && info.drilling.panel2) || [];
  const mk = (f, i, panel) => ({
    panel,
    d: Math.max(0.5, num(f.d, num(f.d1, 5))),
    depth: Math.max(0.5, num(f.depth, num(f.h, 10))),
    x: num(f.x, 20 + i * 32),
    y: num(f.y, 0),
  });
  return {
    length: len,
    t1,
    t2,
    panel1: forms1.map((f, i) => mk(f, i, 1)),
    panel2: forms2.map((f, i) => mk(f, i, 2)),
    name: (info && info.name) || (src && src.name) || 'Фурнитура',
    role: (info && info.role) || (src && src.role) || 'unknown',
    hasMesh: !!opts.mesh,
  };
}

/** Нарисовать 2D-разрез: две панели и формы сверления (мм → экран). */
export function drawPreview2D(canvas, model) {
  if (!canvas) return;
  const dpr = Math.min(2, (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1));
  const w = Math.max(40, canvas.clientWidth || 320);
  const h = Math.max(40, canvas.clientHeight || 180);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d');
  if (!g) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const ink = css('--bv-ink-2', '#9aa3b0');
  const ink3 = css('--bv-ink-4', '#7c8594');
  const line = css('--bv-line-strong', '#3a4150');
  const accent = css('--bv-accent', '#4a90d9');
  const bg = css('--bv-bg-sunken', '#101216');
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  const pad = 24;
  const worldW = Math.max(1, model.length);
  const sc = Math.min((w - pad * 2) / worldW, 2.4);
  const panelTop = 34;
  const gap = 22;
  const t1s = Math.max(3, model.t1 * sc * 0.55);
  const t2s = Math.max(3, model.t2 * sc * 0.55);
  const panelW = worldW * sc;
  const x0 = (w - panelW) / 2;
  const drawPanel = (x, y, pw, ph, label) => {
    g.fillStyle = css('--bv-bg-control', '#23262d');
    g.strokeStyle = line;
    g.lineWidth = 1;
    g.beginPath(); g.rect(x, y, pw, ph); g.fill(); g.stroke();
    g.fillStyle = ink3;
    g.font = '10px ' + css('--bv-font-ui', 'system-ui');
    g.textAlign = 'left'; g.textBaseline = 'bottom';
    g.fillText(label, x + 2, y - 3);
  };
  drawPanel(x0, panelTop, panelW, t1s, 'панель 1 · ' + model.t1 + ' мм');
  drawPanel(x0, panelTop + t1s + gap, panelW, t2s, 'панель 2 · ' + model.t2 + ' мм');
  const drawHoles = (forms, py, ph, dir) => {
    for (const f of forms) {
      const cx = x0 + Math.min(panelW - 2, Math.max(2, f.x * sc));
      g.strokeStyle = accent;
      g.fillStyle = accent;
      g.globalAlpha = 0.18;
      g.lineWidth = 1.2;
      g.beginPath(); g.ellipse(cx, py + (dir > 0 ? 0 : ph), Math.max(2, f.d * sc / 2), Math.max(2, f.d * sc / 2), 0, 0, Math.PI, dir > 0);
      g.fill(); g.globalAlpha = 1; g.stroke();
      g.beginPath();
      g.moveTo(cx - f.d * sc / 2, py + (dir > 0 ? 0 : ph));
      g.lineTo(cx - f.d * sc / 2, py + (dir > 0 ? Math.min(ph, f.depth * sc * 0.55) : ph - Math.min(ph, f.depth * sc * 0.55)));
      g.moveTo(cx + f.d * sc / 2, py + (dir > 0 ? 0 : ph));
      g.lineTo(cx + f.d * sc / 2, py + (dir > 0 ? Math.min(ph, f.depth * sc * 0.55) : ph - Math.min(ph, f.depth * sc * 0.55)));
      g.stroke();
    }
  };
  drawHoles(model.panel1, panelTop, t1s, 1);
  drawHoles(model.panel2, panelTop + t1s + gap, t2s, -1);
  g.fillStyle = ink;
  g.font = '11px ' + css('--bv-font-ui', 'system-ui');
  g.textAlign = 'left'; g.textBaseline = 'top';
  const forms = model.panel1.concat(model.panel2);
  const dim = forms.length
    ? forms.map(f => 'Ø' + f.d + '×' + f.depth).slice(0, 4).join('  ')
    : 'форма сверления не задана';
  g.fillText(dim, pad, h - 18);
  g.fillStyle = ink3;
  g.textAlign = 'right';
  g.fillText(model.length + ' мм', w - pad, h - 18);
}

/** Живой предпросмотр в модалке фурнитуры. */
export class FurniturePreview {
  constructor() {
    this.mode = '3d';
    this.model = null;
    this.mesh = null;
    this.root = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.controls = null;
    this.raf = 0;
    this.ready = false;
  }

  /** Создать DOM и, при возможности, WebGL-сцену. */
  mount(host) {
    this.host = host;
    host.classList.add('bv-prev');
    const tabs = document.createElement('div');
    tabs.className = 'bv-prev-tabs';
    this.t3 = document.createElement('button'); this.t3.type = 'button'; this.t3.textContent = '3D';
    this.t2 = document.createElement('button'); this.t2.type = 'button'; this.t2.textContent = '2D';
    tabs.append(this.t3, this.t2);
    const hint = document.createElement('span');
    hint.className = 'bv-prev-hint';
    hint.textContent = 'параметры → вид';
    tabs.appendChild(hint);
    host.appendChild(tabs);
    const stage = document.createElement('div');
    stage.className = 'bv-prev-stage';
    this.canvas2d = document.createElement('canvas');
    this.canvas2d.className = 'bv-prev-2d';
    stage.appendChild(this.canvas2d);
    this.stage3d = document.createElement('div');
    this.stage3d.className = 'bv-prev-3d';
    stage.appendChild(this.stage3d);
    host.appendChild(stage);
    this.t3.addEventListener('click', () => this.setMode('3d'));
    this.t2.addEventListener('click', () => this.setMode('2d'));
    this.resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.render()) : null;
    this.resizeObserver?.observe(stage);
    this.init3d();
    this.setMode(this.mode);
  }

  setMode(mode) {
    this.mode = mode === '2d' ? '2d' : '3d';
    if (this.canvas2d) this.canvas2d.style.display = this.mode === '2d' ? 'block' : 'none';
    if (this.stage3d) this.stage3d.style.display = this.mode === '3d' ? 'block' : 'none';
    if (this.t3) this.t3.classList.toggle('on', this.mode === '3d');
    if (this.t2) this.t2.classList.toggle('on', this.mode === '2d');
    this.render();
  }

  /** Обновить данные; mesh — запись из public/furniture-meshes.json или null. */
  update(model, mesh) {
    this.model = model;
    this.mesh = mesh || null;
    this.rebuild3d();
    this.render();
  }

  render() {
    if (!this.model) return;
    if (this.mode === '2d') drawPreview2D(this.canvas2d, this.model);
    else if (this.renderer) this.frame();
  }

  frame() {
    if (!this.renderer || !this.scene || !this.camera) return;
    if (this.controls) this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  init3d() {
    if (!this.stage3d) return;
    try {
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
      renderer.setSize(Math.max(80, this.stage3d.clientWidth), Math.max(80, this.stage3d.clientHeight), false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.domElement.className = 'bv-prev-webgl';
      this.stage3d.appendChild(renderer.domElement);
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100000);
      camera.position.set(260, 220, 380);
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.target.set(0, 0, 0);
      const hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 1.6);
      scene.add(hemi);
      const dir = new THREE.DirectionalLight(0xffffff, 1.7);
      dir.position.set(300, 500, 400);
      scene.add(dir);
      const grid = new THREE.GridHelper(800, 16, css('--bv-line-strong', '#3a4150'), css('--bv-line', '#2a2e36'));
      grid.position.y = -40;
      scene.add(grid);
      this.renderer = renderer; this.scene = scene; this.camera = camera; this.controls = controls;
      this.root = new THREE.Group(); scene.add(this.root);
      this.ready = true;
      const loop = () => {
        if (!this.renderer) return;
        this.raf = requestAnimationFrame(loop);
        if (this.mode === '3d') this.frame();
      };
      loop();
    } catch {
      this.ready = false;
      this.setMode('2d');
    }
  }

  rebuild3d() {
    if (!this.root) return;
    this.clearGroup(this.root);
    const model = this.model;
    if (!model) return;
    if (this.mesh) {
      const g = buildFurnitureMesh(this.mesh, null);
      if (g) this.root.add(g);
    } else {
      this.buildPanels(model);
    }
    this.fitCamera();
  }

  clearGroup(g) {
    while (g.children.length) {
      const c = g.children.pop();
      c.traverse?.(o => { if (o.geometry) o.geometry.dispose(); });
    }
  }

  buildPanels(model) {
    const steel = new THREE.MeshStandardMaterial({
      color: new THREE.Color(css('--bv-ink-2', '#9aa3b0')),
      metalness: 0.25, roughness: 0.62, transparent: true, opacity: 0.28,
    });
    const accent = new THREE.MeshStandardMaterial({
      color: new THREE.Color(css('--bv-accent', '#4a90d9')),
      metalness: 0.35, roughness: 0.35,
    });
    const len = model.length || 300;
    const t1 = model.t1, t2 = model.t2;
    const gap = Math.max(0, 24);
    const p1 = new THREE.Mesh(new THREE.BoxGeometry(len, t1, 150), steel);
    p1.position.set(len / 2, 0, 0);
    this.root.add(p1);
    const p2 = new THREE.Mesh(new THREE.BoxGeometry(len, t2, 150), steel);
    p2.position.set(len / 2, -(t1 / 2 + gap + t2 / 2), 0);
    this.root.add(p2);
    const addHoles = (forms, centerY, thickness) => {
      for (const f of forms) {
        const depth = Math.max(1, Math.min(f.depth, thickness));
        const geo = new THREE.CylinderGeometry(f.d / 2, f.d / 2, depth, 16, 1, false);
        const m = new THREE.Mesh(geo, accent);
        const x = Math.min(len - f.d / 2, Math.max(f.d / 2, f.x || 0));
        m.position.set(x, centerY + thickness / 2 - depth / 2, 0);
        this.root.add(m);
      }
    };
    addHoles(model.panel1, 0, t1);
    addHoles(model.panel2, -(t1 / 2 + gap + t2 / 2), t2);
  }

  fitCamera() {
    if (!this.camera || !this.root) return;
    const box = new THREE.Box3().setFromObject(this.root);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const max = Math.max(size.x, size.y, size.z, 40);
    const dist = max * 1.85;
    this.camera.position.set(center.x + dist * 0.8, center.y + dist * 0.45, center.z + dist);
    this.camera.near = Math.max(0.1, dist / 1000);
    this.camera.far = dist * 20;
    this.camera.updateProjectionMatrix();
    if (this.controls) { this.controls.target.copy(center); this.controls.update(); }
    this.resize3d();
  }

  resize3d() {
    if (!this.renderer || !this.stage3d || !this.camera) return;
    const w = Math.max(80, this.stage3d.clientWidth);
    const h = Math.max(80, this.stage3d.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObserver?.disconnect();
    if (this.controls) this.controls.dispose();
    if (this.root) this.clearGroup(this.root);
    if (this.renderer) { this.renderer.dispose(); this.renderer.domElement.remove(); }
    this.renderer = null; this.scene = null; this.camera = null; this.controls = null;
  }
}
