// Сохранение документа: model.xml и .b3d (байт-в-байт либо пересборка payload
// с round-trip сверкой), PNG-превью изделия в контейнере. Вырезано из main.js.
import * as THREE from 'three';
import { serializeModel, cp1251 } from '../modelxml.js';
import { saveB3dBytes, verifyB3dRoundTrip } from '../b3d/save.js';
import { buildScene } from '../build.js';
import { st, renderer, scene } from './state.js';
import { markRenderDirty } from '../render-scheduler.js';

// Зависимости main.js инжектируются init'ом — вместо круговых импортов:
// setStats, hist, baseName, currentName() (геттер — let в main.js), saveArticleCache.
const deps = {};
export function initSaveB3d(d) { Object.assign(deps, d); }

// Открытый документ — .b3d? (по имени файла; у XML-пути file = *.model.xml)
function isB3dDoc() {
  return !!(st.currentModel && /\.b3d$/i.test(String(st.currentModel.file || deps.currentName() || '')));
}

// записать текущую модель в файл (без применения правок 2D-режима)
function writeModelFile() {
  if (!st.currentModel) return;
  const xml = serializeModel(st.currentModel);
  const nm = (st.currentModel.file || 'model.model.xml').replace(/\.xml$/, '') + '.model.xml';
  deps.downloadBlob(cp1251(xml), 'application/xml', nm.split('\\').pop());
  deps.setStats('Сохранено в файл: ' + nm.split('\\').pop() + ', ' + (xml.length / 1024).toFixed(0) + ' KB');
}

/**
 * Записать модель в .b3d.
 *
 * Если документ открыт из .b3d и правок нет — отдаём ИСХОДНЫЙ файл
 * байт-в-байт (импорт == сохранение). Если правки есть — собираем новый
 * payload тем же writer'ом, затем читаем его нашим ридером и сверяем
 * панели/крепёж (контур, пазы, кромки, материал, front/tex, мировые рамки,
 * формы сверления). При расхождении файл не отдаём: лучше ошибка, чем
 * молчаливая потеря геометрии.
 */
function bytesB64(bytes) {
  const CH = 0x8000;
  let s = '';
  for (let i = 0; i < bytes.length; i += CH) {
    s += String.fromCharCode(...bytes.subarray(i, i + CH));
  }
  return btoa(s);
}

/** Превью изделия в контейнере .b3d — 256×256, как у боевых файлов. */
const PREVIEW_PX = 256;
// Движок скриптов сохраняет модель сам (SaveModelToFile) и рендерера не имеет:
// отдаём ему тот же кадр через мост (см. src/scripts/api/writing.js).
window.__modelPreviewPng = (m) => modelPreviewPng(m || null);

/**
 * Кадр модели для PNG-превью внутри .b3d (перспектива 3/4 на белом фоне).
 * Без него в файл попадала картинка шаблона — превью «чужой» модели.
 * @returns {Uint8Array|null}
 */
function modelPreviewPng(modelObj = null) {
  // modelObj — дерево скрипта (движок сохраняет СВОЮ модель, в сцене её ещё
  // нет): для неё собираем временную сцену тем же buildScene, что и рабочую.
  let target = modelObj && modelObj.root ? null : st.modelGroup;
  if (!modelObj && (!st.currentModel || !st.modelGroup)) return null;
  if (modelObj && modelObj.root) {
    try {
      target = buildScene(modelObj, new THREE.Scene());
    } catch (e) { return null; }
  }
  if (!target) return null;
  const renderScene = target.parent || scene;
  // Чертёжные сущности (габаритная рамка, параллельные линии) — не изделие:
  // на превью Базиса их нет, и в габарит кадра они входить не должны.
  const hidden = [];
  target.traverse((o) => {
    const t = o.userData && o.userData.node && o.userData.node.type;
    if (t && (t === 'limits' || t === 'auxline' || t === 'line3d' || t === 'contour3d')) {
      if (o.visible) { o.visible = false; hidden.push(o); }
    }
  });
  // Габарит — по ВИДИМЫМ мешам/рёбрам: Box3.setFromObject скрытые объекты не
  // пропускает, и рамка чертежа растягивала кадр, сдвигая изделие от центра.
  target.updateWorldMatrix(true, true);
  const box = new THREE.Box3();
  target.traverse((o) => {
    if (!o.visible || !(o.isMesh || o.isLine || o.isLineSegments) || !o.geometry) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
  });
  if (box.isEmpty()) {
    for (const o of hidden) o.visible = true;
    if (target !== st.modelGroup && target.parent) target.parent.remove(target);
    return null;
  }
  const w = innerWidth, h = innerHeight;
  const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 100000);
  const c = box.getCenter(new THREE.Vector3());
  // Кадр по габариту: подбираем расстояние так, чтобы ВСЕ 8 углов габарита
  // влезали в кадр (по описанной сфере широкое изделие выходило за край, а
  // изделие «в рост» — терялось в пустом поле).
  // Вытянутое изделие (ряд фасадов/шкаф в линию) с направления 3/4 видно
  // «в торец» и схлопывается в линию — тогда смотрим вдоль короткой стороны.
  const dims = box.getSize(new THREE.Vector3());
  const dir = new THREE.Vector3(1, 0.72, 1);
  const flat = Math.max(dims.x, dims.z);
  const thin = Math.min(dims.x, dims.z);
  if (thin > 0 && flat / thin > 2) {
    if (dims.x >= dims.z) dir.set(0.28, 0.5, 1); else dir.set(1, 0.5, 0.28);
  }
  dir.normalize();
  const rightAxis = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
  const upAxis = new THREE.Vector3().crossVectors(dir, rightAxis).normalize();
  const halfV = Math.tan((cam.fov * Math.PI) / 360);
  const mn = box.min, mx = box.max;
  let dist = 1;
  for (let i = 0; i < 8; i++) {
    const v = new THREE.Vector3(
      (i & 1 ? mx.x : mn.x) - c.x,
      (i & 2 ? mx.y : mn.y) - c.y,
      (i & 4 ? mx.z : mn.z) - c.z,
    );
    const dz = v.dot(dir);
    dist = Math.max(dist,
      Math.abs(v.dot(rightAxis)) / halfV + dz,
      Math.abs(v.dot(upAxis)) / halfV + dz);
  }
  dist *= 1.06;
  cam.position.copy(c).addScaledVector(dir, dist);
  cam.near = Math.max(dist / 1000, 0.05);
  cam.far = dist * 10;
  cam.lookAt(c);
  cam.updateProjectionMatrix();
  const oldBg = renderScene.background;
  const prevPixelRatio = renderer.getPixelRatio();
  let url = null;
  try {
    renderScene.background = new THREE.Color(0xffffff);
    renderer.setPixelRatio(1);
    renderer.setSize(PREVIEW_PX, PREVIEW_PX, false);
    renderer.render(renderScene, cam);
    url = renderer.domElement.toDataURL('image/png');
  } catch (e) {
    url = null;
  } finally {
    for (const o of hidden) o.visible = true;
    renderScene.background = oldBg;
    // pixelRatio возвращаем ТЕКУЩИЙ (в «быстром рендере» он 1, а не devicePixelRatio):
    // на WebGPU смена размера канваса пересоздаёт контекст и реаллоцирует
    // framebuffer-таргет — лишний раз дёргать нельзя.
    renderer.setPixelRatio(prevPixelRatio);
    renderer.setSize(w, h, false);
    renderer.render(scene, st.activeCam);
    markRenderDirty();
  }
  if (target !== st.modelGroup && target.parent) target.parent.remove(target);
  if (!url) return null;
  const b64 = url.slice(url.indexOf(',') + 1);
  let bin;
  try { bin = atob(b64); } catch (e) { return null; }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.length > 8 && out[0] === 0x89 && out[1] === 0x50 ? out : null;
}

/**
 * Собрать .b3d для сохранения БЕЗ скачивания (общий путь UI и MCP).
 * @returns {{ok:boolean, name?:string, bytes?:Uint8Array, reused?:boolean, errors?:string[], check?:object}}
 */
function buildB3dSave(opts = {}) {
  if (!st.currentModel) return { ok: false, errors: ['нет открытой модели'] };
  const name = deps.baseName() + '.b3d';
  let res;
  try {
    res = saveB3dBytes(st.currentModel, {
      template: st.b3dBuf,
      journal: deps.hist.journal(),
      name,
      dirty: deps.hist.isDirty(),
      thumb: modelPreviewPng(),
      mode: opts.mode,
    });
  } catch (e) {
    console.error('b3d save:', e);
    return { ok: false, errors: [e && e.message ? e.message : String(e)] };
  }
  let check = null;
  const warnings = [];
  // Честные предупреждения writer'а (крепёж без отверстий, паз без геометрии…)
  for (const w of res.warnings || []) warnings.push(w);
  // Потери выбранного пути записи — до записи посчитанные, не молчаливые.
  const losses = res.losses || [];
  for (const l of losses) warnings.push('не записано в .b3d: ' + l);
  if (!res.reused) {
    try {
      check = verifyB3dRoundTrip(st.currentModel, res.bytes, res.mode === 'patch' ? { posEps: 1e-3 } : {});
    } catch (e) {
      check = { ok: false, errors: [e && e.message ? e.message : String(e)], warnings: [] };
    }
    // Предупреждения round-trip (нет донора формы — крепёж без сверления)
    // не блокируют сохранение: геометрия в модели осталась, отказ честный.
    for (const w of check.warnings || []) warnings.push(w);
    if (!check.ok) return { ok: false, errors: check.errors, warnings, check, name, bytes: res.bytes };
  }
  // Плоскости, которые формат .b3d не дал записать (у блока в записи нет
  // листков-плоскостей) ⇒ предупреждаем: в model.xml они сохранятся.
  if (res.elasticLost) {
    warnings.push('плоскости эластичных блоков (' + res.elasticLost
      + ') не записаны в .b3d: в записи блока нет полей плоскостей — сохраните изделие как model.xml');
  }
  deps.saveArticleCache();
  return { ok: true, name, bytes: res.bytes, reused: res.reused, mode: res.mode || 'native', losses, check, warnings };
}

function writeB3dFile(opts = {}) {
  const built = buildB3dSave(opts);
  if (!built.ok) {
    const errs = built.errors || ['неизвестная ошибка'];
    deps.setStats('⚠ .b3d: расхождений ' + errs.length + ' — сохранение отменено');
    alert('Не удалось сохранить .b3d без потерь:\n\n' + errs.slice(0, 20).join(';\n')
      + (errs.length > 20 ? ';\n… (всего ' + errs.length + ')' : ''));
    return null;
  }
  deps.downloadBlob(built.bytes, 'application/octet-stream', built.name);
  deps.hist.checkpoint();
  // Сохранённые байты — новый шаблон документа. Без этого повторный Ctrl+S
  // («правок нет») отдавал ИСХОДНЫЙ файл — первое сохранение терялось.
  st.b3dBuf = built.bytes;
  const kb = (built.bytes.length / 1024).toFixed(0);
  const warn = (built.warnings && built.warnings.length) ? ' · ⚠ ' + built.warnings.join('; ') : '';
  deps.setStats('Сохранено в файл: ' + built.name + ', ' + kb + ' KB'
    + (built.reused ? ' (исходный .b3d без изменений)' : ' · round-trip сверен') + warn);
  return { bytes: built.bytes, reused: built.reused };
}

export { isB3dDoc, writeModelFile, bytesB64, modelPreviewPng, buildB3dSave, writeB3dFile };
