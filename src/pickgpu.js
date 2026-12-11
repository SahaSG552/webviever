/**
 * pickgpu.js — GPU-id picking (§render3d-plan R7).
 *
 * Идея: вместо рейкаста по всем треугольникам (O(геометрия) на каждый
 * запрос) — id-проход: сцена рендерится в offscreen-таргет, где каждому
 * узлу соответствует свой 24-битный цвет; readPixels 1×1 под курсором
 * даёт uid за O(N) отрисовок независимо от насыщенности геометрии.
 *
 * Контракт objByUid не ломается: пикер возвращает uid, точка/грань
 * добираются узким рейкастом по мешам найденного узла (в main.js).
 * Любая ошибка прохода → null → вызывающий код падает назад на рейкаст.
 *
 * Чистая логика (кодек id) отделена от WebGL-части для node-тестов.
 */

/** 24-битный id → байты цвета [r,g,b] (id 0 зарезервирован под фон). */
export function idToColor(id) {
  const v = Math.max(1, Math.min(0xffffff, id | 0));
  return [v & 255, (v >> 8) & 255, (v >> 16) & 255];
}

/** Байты цвета → id (0 — фон/неизвестно). */
export function colorToId(r, g, b) {
  return (r | (g << 8) | (b << 16)) >>> 0;
}

export class GpuPicker {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {object} opts { getRoot: () => Object3D|null, filter: (obj) => bool }
   *   filter — тот же предикат, что у рейкаста (userData.node && isShown).
   */
  constructor(renderer, opts = {}) {
    this.renderer = renderer;
    this.opts = opts;
    this.target = null;
    this.uidToId = new Map();   // uid(string) → 24-битный id (с 1)
    this.idToUid = [null];      // id → uid
    this._idMats = new Map();   // uid(string) → MeshBasicMaterial
    this._buf = null;
    this.lastOk = false;        // проход завершился (даже по фону) — отличать от ошибки
  }

  /** Стабильный id узла на сессию (0 — исчерпан пул: фолбэк на рейкаст). */
  idFor(uid) {
    const key = String(uid);
    let id = this.uidToId.get(key);
    if (id === undefined) {
      if (this.idToUid.length > 0xffffff) return 0;
      id = this.idToUid.length;
      this.idToUid.push(key);
      this.uidToId.set(key, id);
    }
    return id;
  }

  uidFor(id) {
    const u = this.idToUid[id];
    return u === undefined ? null : u;
  }

  _materialFor(uid) {
    let m = this._idMats.get(String(uid));
    if (!m) {
      const [r, g, b] = idToColor(this.idFor(uid));
      m = new this._matCtor();
      // Сырые байты id без цветовых преобразований: setRGB с явным
      // LinearSRGBColorSpace (= рабочее пространство) сохраняет значения
      // как есть, таргет без colorSpace не конвертирует на выходе.
      m.color.setRGB(r / 255, g / 255, b / 255, this._THREE.LinearSRGBColorSpace);
      m.toneMapped = false;
      m.dithering = false;
      m.fog = false;
      this._idMats.set(String(uid), m);
    }
    return m;
  }

  /** Внедрить THREE (один раз из main.js — модуль не импортирует его сам). */
  setTHREE(THREE) {
    this._THREE = THREE;
    this._matCtor = THREE.MeshBasicMaterial;
  }

  _ensureTarget(w, h) {
    if (!this.target || this.target.width !== w || this.target.height !== h) {
      if (this.target) this.target.dispose();
      this.target = new this._THREE.WebGLRenderTarget(w, h, {
        depthBuffer: true,
        stencilBuffer: false,
        minFilter: this._THREE.NearestFilter,
        magFilter: this._THREE.NearestFilter,
        generateMipmaps: false,
      });
      this.target.texture.colorSpace = this._THREE.NoColorSpace;
    }
    return this.target;
  }

  /**
   * uid узла под курсором | null (ошибка/фон — фолбэк на рейкаст).
   * clientX/clientY — viewport-координаты, dom — канвас.
   */
  pickAt(clientX, clientY, camera, dom) {
    this.lastOk = false;
    const root = this.opts.getRoot ? this.opts.getRoot() : null;
    if (!root || !this._THREE) return null;
    try {
      const size = new this._THREE.Vector2();
      this.renderer.getDrawingBufferSize(size);
      if (size.x < 1 || size.y < 1) return null;
      const rect = dom.getBoundingClientRect();
      const px = Math.min(size.x - 1, Math.max(0, Math.floor((clientX - rect.left) / rect.width * size.x)));
      const pyTop = Math.min(size.y - 1, Math.max(0, Math.floor((clientY - rect.top) / rect.height * size.y)));
      const py = size.y - 1 - pyTop; // GL: начало снизу

      // сбор: пикаемые меши получают id-материал, прочее прячется
      const swapped = this._swapped = [];
      const hidden = this._hidden = [];
      root.updateMatrixWorld(true);
      root.traverse(o => {
        if (o.isMesh && this.opts.filter && this.opts.filter(o) && o.material) {
          const node = o.userData.node;
          const uid = node && node.uid !== undefined && node.uid !== null ? String(node.uid) : null;
          if (!uid) { hidden.push([o, o.visible]); o.visible = false; return; }
          swapped.push([o, o.material]);
          o.material = this._materialFor(uid);
        } else if (o !== root && (o.isMesh || o.isLine || o.isPoints || o.isSprite)) {
          hidden.push([o, o.visible]);
          o.visible = false;
        }
      });

      const target = this._ensureTarget(size.x, size.y);
      const prevTarget = this.renderer.getRenderTarget();
      const prevClear = new this._THREE.Color();
      this.renderer.getClearColor(prevClear);
      const prevAlpha = this.renderer.getClearAlpha();
      const prevAutoClear = this.renderer.autoClear;
      try {
        this.renderer.setClearColor(0x000000, 0);
        this.renderer.autoClear = true;
        this.renderer.setRenderTarget(target);
        this.renderer.clear();
        this.renderer.render(root, camera);
        if (!this._buf || this._buf.length < 4) this._buf = new Uint8Array(4);
        this.renderer.readRenderTargetPixels(target, px, py, 1, 1, this._buf);
        this.lastOk = true;
      } finally {
        this.renderer.setRenderTarget(prevTarget);
        this.renderer.setClearColor(prevClear, prevAlpha);
        this.renderer.autoClear = prevAutoClear;
        for (const [o, mat] of swapped) o.material = mat;
        for (const [o, vis] of hidden) o.visible = vis;
        this._swapped = null;
        this._hidden = null;
      }
      const id = colorToId(this._buf[0], this._buf[1], this._buf[2]);
      return this.uidFor(id);
    } catch (e) {
      // восстановить состояние любой ценой — фолбэк на рейкаст
      try { for (const [o, mat] of (this._swapped || [])) o.material = mat; } catch (e2) {}
      try { for (const [o, vis] of (this._hidden || [])) o.visible = vis; } catch (e2) {}
      this._swapped = null;
      this._hidden = null;
      return null;
    }
  }
}
