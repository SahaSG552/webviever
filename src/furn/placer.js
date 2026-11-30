// furn/placer.js — интерактивная установка фурнитуры (задача «Фурнитура», F1).
//
// Флоу как в БАЗИС (§research/bazis-refs/furniture-install.md): фантом за
// курсором → клик по грани панели 1 → (для парной) клик по грани панели 2 →
// установка. Недопустимая позиция не блокируется (проверка — на стороне
// install: checkPlacement/validateFurniture), Esc/ПКМ — отмена.
//
// Контроллер не знает про модель: пик и установку получает колбэками —
// тесты подменяют их. Чистая часть (placementFromFaces) — отдельно.

import * as THREE from 'three';

/**
 * Позиция и ориентация крепежа по выбранным граням.
 * @param {Array<{point:{x,y,z}, normal:{x,y,z}}>} picks грани в порядке кликов
 * @returns {{pos:{x,y,z}, quat:[x,y,z,w]}} pos — точка клика по грани 1;
 *   локальная +Z крепежа — вдоль нормали грани 1.
 */
export function placementFromFaces(picks) {
  const p0 = picks && picks[0];
  if (!p0 || !p0.point) return null;
  const pos = { x: +p0.point.x, y: +p0.point.y, z: +p0.point.z };
  const n = p0.normal ? new THREE.Vector3(+p0.normal.x, +p0.normal.y, +p0.normal.z).normalize() : new THREE.Vector3(0, 0, 1);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
  return { pos, quat: [q.x, q.y, q.z, q.w] };
}

/**
 * @param {object} opts
 * @param {Function} opts.pick (clientX, clientY) → {point:{x,y,z}, node, face}|null
 * @param {Function} opts.install (picks, placement) → Promise|object — запись в модель
 * @param {Function} [opts.setStats] строка статуса
 * @param {Function} [opts.size] () → примерный габарит фантома, мм (умолч. 12)
 */
export function createFurnPlacer(opts = {}) {
  const pick = opts.pick || (() => null);
  const install = opts.install || (() => {});
  const setStats = opts.setStats || (() => {});
  const sizeOf = opts.size || (() => 12);

  let state = null;       // {info, params, paired, picks:[], ghost, label}
  let controlsSaved = null;
  const hasDom = typeof document !== 'undefined';
  const onKey = (e) => {
    if (!state) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
  };

  const PROMPTS = [
    'Установка фурнитуры: укажите грань панели 1 (торец или пласть)',
    'Установка фурнитуры: укажите ответную грань панели 2',
  ];

  function disposeGhost() {
    if (state && state.ghost) {
      state.ghost.parent && state.ghost.parent.remove(state.ghost);
      state.ghost.geometry && state.ghost.geometry.dispose();
      state.ghost.material && state.ghost.material.dispose();
      state.ghost = null;
    }
  }

  function begin(info, params = {}, paired = false) {
    if (state) cancel();
    const size = sizeOf(info) || 12;
    const ghost = new THREE.Mesh(
      new THREE.BoxGeometry(size, size, Math.max(2, size / 3)),
      new THREE.MeshStandardMaterial({ color: 0x3399ff, transparent: true, opacity: 0.45, depthTest: false }));
    ghost.visible = false;
    ghost.renderOrder = 9999;
    if (typeof opts.addToScene === 'function') opts.addToScene(ghost);
    // F2 множественная установка: парная фурнитура после монтажа НЕ закрывает
    // режим — панель 1 фиксирована, каждый клик по новой ответной грани ставит
    // следующий экземпляр (как в БАЗИС «На несколько панелей»).
    state = { info, params, paired, multi: !!paired, picks: [], ghost, step: 0 };
    if (typeof opts.saveControls === 'function' && controlsSaved === null) {
      controlsSaved = opts.saveControls(false);   // OrbitControls off на время установки
    }
    if (hasDom) document.addEventListener('keydown', onKey, true);
    setStats(PROMPTS[0]);
    return state;
  }

  function applyGhost(hit) {
    if (!state) return;
    const g = state.ghost;
    if (!hit || !hit.point) { g.visible = false; return; }
    g.visible = true;
    const pl = placementFromFaces([hit]);
    if (!pl) { g.visible = false; return; }
    g.position.set(pl.pos.x, pl.pos.y, pl.pos.z);
    g.quaternion.set(pl.quat[0], pl.quat[1], pl.quat[2], pl.quat[3]);
  }

  function hover(x, y) {
    if (!state) return null;
    const hit = pick(x, y);
    applyGhost(hit);
    return hit;
  }

  function click(x, y) {
    if (!state) return null;
    const hit = pick(x, y);
    if (!hit || !hit.point) { setStats('Установка фурнитуры: мимо модели — укажите грань панели'); return null; }
    const nrm = hit.face && hit.face.normal
      ? { x: hit.face.normal.x, y: hit.face.normal.y, z: hit.face.normal.z }
      : null;
    // нормаль грани — ЛСК меша; переводим в мир (учёт pos/quat узла)
    let normal = nrm;
    if (nrm && hit.object && typeof opts.worldNormal === 'function') {
      normal = opts.worldNormal(hit.object, nrm);
    }
    state.picks.push({ point: { x: hit.point.x, y: hit.point.y, z: hit.point.z }, normal, node: hit.node });
    if (state.paired && state.picks.length < 2) {
      state.step = 1;
      setStats(PROMPTS[1]);
      return null;
    }
    const placement = placementFromFaces(state.picks);
    const picks = state.picks.slice();
    if (state.multi && state.picks.length) {
      state.picks = [state.picks[0]];   // панель 1 остаётся
      state.step = 1;
      setStats(PROMPTS[1] + ' (Esc/ПКМ — закончить)');
    } else {
      cancel(true);
    }
    setStats('Установка фурнитуры…');
    return install(picks, placement);
  }

  function cancel(silent = false) {
    if (!state) return null;
    disposeGhost();
    if (hasDom) document.removeEventListener('keydown', onKey, true);
    state = null;
    if (controlsSaved !== null && typeof opts.saveControls === 'function') {
      opts.saveControls(true);   // вернуть OrbitControls
      controlsSaved = null;
    }
    if (!silent) setStats('Установка фурнитуры отменена');
    return null;
  }

  return {
    active: () => !!state,
    begin, hover, click, cancel,
    get step() { return state ? state.step : -1; },
    get picks() { return state ? state.picks.length : 0; },
  };
}
