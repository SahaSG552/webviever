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
    this._cacheRoot = null;
    this._cachePick = null;     // кэш [[obj, uid]] для быстрого _collectPass без traverse
    this._cacheHide = null;     // кэш объектов для скрытия на id-проходе
  }

  /** Сбросить кэш пикаемых объектов при пересборке/смене видимости сцены. */
  invalidateCache() {
    this._cacheRoot = null;
    this._cachePick = null;
    this._cacheHide = null;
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
  /** Подготовка id-прохода: пикаемые меши получают id-материал, прочее прячется. */
  _collectPass(root) {
    if (this._cacheRoot !== root || !this._cachePick) {
      const pick = [];
      const hide = [];
      root.traverse(o => {
        if (o.isMesh && this.opts.filter && this.opts.filter(o) && o.material) {
          const node = o.userData.node;
          const uid = node && node.uid !== undefined && node.uid !== null ? String(node.uid) : null;
          if (!uid) hide.push(o);
          else pick.push([o, uid]);
        } else if (o !== root && (o.isMesh || o.isLine || o.isPoints || o.isSprite)) {
          hide.push(o);
        }
      });
      this._cacheRoot = root;
      this._cachePick = pick;
      this._cacheHide = hide;
    }
    const swapped = this._swapped = [];
    const hidden = this._hidden = [];
    if (root.matrixWorldNeedsUpdate) root.updateMatrixWorld();
    for (const [o, uid] of this._cachePick) {
      swapped.push([o, o.material]);
      o.material = this._materialFor(uid);
    }
    for (const o of this._cacheHide) {
      hidden.push([o, o.visible]);
      o.visible = false;
    }
    return { swapped, hidden };
  }

  _restorePass(swapped, hidden) {
    for (const [o, mat] of swapped) o.material = mat;
    for (const [o, vis] of hidden) o.visible = vis;
    this._swapped = null;
    this._hidden = null;
  }

  _pickPixel(clientX, clientY, dom) {
    const size = new this._THREE.Vector2();
    this.renderer.getDrawingBufferSize(size);
    if (size.x < 1 || size.y < 1) return null;
    const rect = dom.getBoundingClientRect();
    const px = Math.min(size.x - 1, Math.max(0, Math.floor((clientX - rect.left) / rect.width * size.x)));
    const pyTop = Math.min(size.y - 1, Math.max(0, Math.floor((clientY - rect.top) / rect.height * size.y)));
    return { size, px, pyTop, py: size.y - 1 - pyTop };
  }

  _ensurePxTarget() {
    if (!this._pxTarget) {
      this._pxTarget = new this._THREE.WebGLRenderTarget(1, 1, {
        depthBuffer: true, stencilBuffer: false,
        minFilter: this._THREE.NearestFilter, magFilter: this._THREE.NearestFilter,
        generateMipmaps: false,
      });
      this._pxTarget.texture.colorSpace = this._THREE.NoColorSpace;
    }
    return this._pxTarget;
  }

  pickAt(clientX, clientY, camera, dom) {
    this.lastOk = false;
    const root = this.opts.getRoot ? this.opts.getRoot() : null;
    if (!root || !this._THREE) return null;
    // WebGPURenderer: синхронного readRenderTargetPixels нет — синхронный пик
    // недоступен, вызывающий код должен звать pickAtAsync (см. hover в main.js).
    if (!this.renderer || typeof this.renderer.readRenderTargetPixels !== 'function') return null;
    try {
      const pp = this._pickPixel(clientX, clientY, dom);
      if (!pp) return null;
      const { size, px, py } = pp;
      const { swapped, hidden } = this._collectPass(root);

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
        this._restorePass(swapped, hidden);
      }
      const id = colorToId(this._buf[0], this._buf[1], this._buf[2]);
      return this.uidFor(id);
    } catch (e) {
      // восстановить состояние любой ценой — фолбэк на рейкаст
      try { this._restorePass(this._swapped || [], this._hidden || []); } catch (e2) {}
      return null;
    }
  }

  /**
   * Async-вариант для WebGPURenderer (паттерн three.js manual GPUPickHelper /
   * webgpu_multiple_rendertargets_readback): сцена рендерится в 1×1 RT через
   * camera.setViewOffset на пиксель под курсором, пиксель читается
   * readRenderTargetPixelsAsync (~1 кадр латентности, без stall главного цикла).
   * На WebGL2 делегирует синхронному pickAt.
   * Параллельный вызов во время выполняющегося прохода → null (фолбэк на рейкаст).
   */
  async pickAtAsync(clientX, clientY, camera, dom) {
    this.lastOk = false;
    const root = this.opts.getRoot ? this.opts.getRoot() : null;
    if (!root || !this._THREE || !this.renderer) return null;
    if (typeof this.renderer.readRenderTargetPixelsAsync !== 'function') return this.pickAt(clientX, clientY, camera, dom);
    if (this._pickBusy) return null;
    this._pickBusy = true;
    let swapped = null, hidden = null;
    try {
      const pp = this._pickPixel(clientX, clientY, dom);
      if (!pp) return null;
      const { size, px, pyTop } = pp;
      ({ swapped, hidden } = this._collectPass(root));
      const target = this._ensurePxTarget();
      const prevTarget = this.renderer.getRenderTarget();
      const prevClear = new this._THREE.Color();
      this.renderer.getClearColor(prevClear);
      const prevAlpha = this.renderer.getClearAlpha();
      const prevAutoClear = this.renderer.autoClear;
      try {
        this.renderer.setClearColor(0x000000, 0);
        this.renderer.autoClear = true;
        camera.setViewOffset(size.x, size.y, px, pyTop, 1, 1);
        this.renderer.setRenderTarget(target);
        this.renderer.clear();
        this.renderer.render(root, camera);
      } finally {
        try { camera.clearViewOffset(); } catch (e) { /* камера без viewOffset — ок */ }
        this.renderer.setRenderTarget(prevTarget);
        this.renderer.setClearColor(prevClear, prevAlpha);
        this.renderer.autoClear = prevAutoClear;
        this._restorePass(swapped, hidden);
        swapped = hidden = null;
      }
      const buf = await this.renderer.readRenderTargetPixelsAsync(target, 0, 0, 1, 1);
      this.lastOk = true;
      // Формат RT на WebGPU может быть BGRA — пробуем прямую раскладку, затем
      // зеркальную (неверная даст id вне пула → uidFor вернёт null).
      const uid = this.uidFor(colorToId(buf[0], buf[1], buf[2]));
      return uid != null ? uid : this.uidFor(colorToId(buf[2], buf[1], buf[0]));
    } catch (e) {
      try { if (swapped) this._restorePass(swapped, hidden); } catch (e2) {}
      return null;
    } finally {
      this._pickBusy = false;
    }
  }
}
