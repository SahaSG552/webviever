// viewer-meta.js — собственные данные вьюера внутри .b3d.
//
// В формате Базиса нет слотов под нашу надстройку: suppression обработок
// (node.features.suppressed), 2D-эскиз панели (panel.sketch), эластичные
// плоскости (block.elastic), параметры схем крепежа (block.scheme),
// видимость узла (visible=0) и локальный цвет (panel/body.matColor).
// Без канала round-trip терял правки пользователя: подавленный паз после
// «сохранить → открыть» снова врезался в панель, эскиз исчезал, правки
// схем (step/stepMode/offset) сбрасывались, эластичный ресайз забывал
// плоскости в нативном файле.
//
// Носители:
//  • template-путь (.b3d с model.xml) — анонимная запись (nameIndex
//    0xFFFFFFFF, как записи журнала — уже доказанная Базисом форма) с
//    маркером 'Meta'="WebviewerMeta1" в Front/CuttingInfo либо последним
//    ребёнком корня payload'а. Базис такие записи не читает.
//  • нативный путь (поток BZ85) — группа ViewerMeta последним ребёнком
//    Document; ключ в словаре только при наличии меты. Ключи записей —
//    НОВЫЕ ID writer'а (writer перенумеровывает ID Obj). Толерантность
//    Базиса к неизвестной группе — диаг-файл diag-native3-meta.b3d.
//  • elastic в template-путь НЕ пишется: плоскости сериализуются в записи
//    Базиса (patchElasticPlanes), дубль в мете ломал «без правок — те же
//    байты».
//
// Запись ЗАМЕНЯЕТСЯ при каждом сохранении (patchViewerMeta сначала стирает
// прежнюю): дублей и противоречивых версий в файле не остаётся, «не меняли —
// отдаём исходные байты» в template-save сохраняется.

import { sketchToJson, sketchFromJson } from '../sketch/persist.js';

const MARKER = 'WebviewerMeta1';

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/**
 * Собрать метаданные модели: [{ uid, suppressed?, sketch?, elastic?, scheme?,
 * visible?, matColor? }].
 * uidOf(node) — источник ключа: нативный writer перенумеровывает ID, поэтому
 * для него передаётся карта node→новый ID (по умолчанию — uid узла).
 * opts.elastic=false — не включать elastic (template-путь: плоскости и так
 * пишутся в записи Базиса; дублирование в мете ломало «без правок — те же
 * байты», у нативного пути своего канала нет).
 * Несущие узлы (без нашей надстройки) пропускаются — файла без меты
 * не касается запись вовсе.
 */
export function collectViewerMeta(model, uidOf = null, opts = {}) {
  const uid = uidOf || ((n) => Number(n.uid));
  const wantElastic = opts.elastic !== false;
  const out = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.type !== 'model') {
      const u = uid(n);
      const sup = n.features && Array.isArray(n.features.suppressed) ? n.features.suppressed : [];
      const sk = n.panel && n.panel.sketch;
      // эластичные плоскости: только явные (auto — производные, как в template)
      const el = wantElastic && n.elastic && Array.isArray(n.elastic.planes)
        ? n.elastic.planes.filter((p) => p && !p.auto && Number.isFinite(Number(p.pos)))
        : null;
      const scheme = n.scheme && n.scheme.kind ? n.scheme : null;
      const matColor = (n.panel && n.panel.matColor) || (n.body && n.body.matColor) || null;
      if (Number.isFinite(u) && (sup.length || sk || (el && el.length) || scheme || n.visible === 0 || matColor)) {
        const e = { uid: u };
        if (sup.length) e.suppressed = sup.map(String).join(',');
        if (sk) {
          const json = sketchToJson(sk);
          if (json) e.sketch = json;
        }
        if (el && el.length) e.elastic = JSON.stringify(el);
        if (scheme) e.scheme = JSON.stringify(scheme);
        if (n.visible === 0) e.visible = 0;
        if (matColor) e.matColor = String(matColor);
        out.push(e);
      }
    }
    for (const c of n.children || []) walk(c);
  };
  walk(model && model.root);
  return out;
}

/** Запись меты — анонимная (как журнал), с маркерной строкой. */
function metaRecord(entries) {
  const kids = [{ name: 'Meta', type: 6, v: MARKER }];
  for (const e of entries) {
    const node = [{ name: 'Uid', type: 4, v: num(e.uid) }];
    if (e.suppressed) node.push({ name: 'Suppressed', type: 6, v: String(e.suppressed) });
    if (e.sketch) node.push({ name: 'Sketch', type: 6, v: String(e.sketch) });
    if (e.elastic) node.push({ name: 'Elastic', type: 6, v: String(e.elastic) });
    if (e.scheme) node.push({ name: 'Scheme', type: 6, v: String(e.scheme) });
    if (e.visible === 0) node.push({ name: 'Visible', type: 4, v: 0 });
    if (e.matColor) node.push({ name: 'MatColor', type: 6, v: String(e.matColor) });
    kids.push({ name: null, nameIndex: 0xffffffff, type: 0, kids: node });
  }
  return { name: null, nameIndex: 0xffffffff, type: 0, kids };
}

function isMetaRecord(rec) {
  return !!rec && rec.type === 0
    && (rec.kids || []).some((k) => k && k.type === 6 && k.name === 'Meta' && k.v === MARKER);
}

/** Носитель меты: Front/CuttingInfo, если есть, иначе корень payload'а. */
export function metaHost(rootRec) {
  const front = (rootRec.kids || []).find((k) => k && k.name === 'Front');
  const ci = front && (front.kids || []).find((k) => k && k.name === 'CuttingInfo');
  return ci || rootRec;
}

/** Стереть прежнюю запись меты (замена, а не накопление). Мета могла лечь и в
 *  корень, и в CuttingInfo (менялось между сохранениями) — чистим оба места. */
function stripViewerMeta(rootRec) {
  const strips = [rootRec, (rootRec.kids || []).find((k) => k && k.name === 'Front')];
  for (const h of strips) {
    if (h && h.kids && h.kids.some(isMetaRecord)) h.kids = h.kids.filter((k) => !isMetaRecord(k));
  }
}

/** Записать мету модели в корень payload'а (вызывается из template-save.js).
 *  elastic здесь НЕ пишется: template-путь сериализует плоскости в записи
 *  Базиса (patchElasticPlanes), дубль в мете ломал «без правок — те же байты». */
export function patchViewerMeta(rootRec, model) {
  if (!rootRec) return;
  stripViewerMeta(rootRec);
  const entries = collectViewerMeta(model, null, { elastic: false });
  if (!entries.length) return;
  metaHost(rootRec).kids.push(metaRecord(entries));
}

/** Прочитать мету из корня payload'а. */
export function scanViewerMeta(rootRec) {
  if (!rootRec) return [];
  const out = [];
  const host = metaHost(rootRec);
  for (const rec of host.kids || []) {
    if (!isMetaRecord(rec)) continue;
    for (const node of rec.kids || []) {
      if (node.type !== 0) continue;
      let uid = null;
      let suppressed = null;
      let sketch = null;
      let elastic = null;
      let scheme = null;
      let visible = null;
      let matColor = null;
      for (const k of node.kids || []) {
        if (k.type !== 4 && k.type !== 6) continue;
        if (k.name === 'Uid') uid = num(k.v, null);
        else if (k.name === 'Suppressed') suppressed = String(k.v || '');
        else if (k.name === 'Sketch') sketch = String(k.v || '');
        else if (k.name === 'Elastic') elastic = String(k.v || '');
        else if (k.name === 'Scheme') scheme = String(k.v || '');
        else if (k.name === 'Visible') visible = num(k.v, 1);
        else if (k.name === 'MatColor') matColor = String(k.v || '');
      }
      if (uid === null) continue;
      const e = { uid };
      if (suppressed) e.suppressed = suppressed;
      if (sketch) e.sketch = sketch;
      if (elastic) e.elastic = elastic;
      if (scheme) e.scheme = scheme;
      if (visible === 0) e.visible = 0;
      if (matColor) e.matColor = matColor;
      out.push(e);
    }
  }
  return out;
}

/**
 * Восстановить записи меты в дерево (общий путь template- и нативного чтения):
 * suppressed → node.features.suppressed, sketch → node.panel.sketch,
 * elastic → node.elastic.planes, scheme → node.scheme,
 * visible=0 → node.visible, matColor → panel/body.matColor.
 */
export function applyMetaEntries(entries, root) {
  if (!entries || !entries.length) return;
  const byUid = new Map();
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    const u = Number(n.uid);
    if (Number.isFinite(u) && !byUid.has(u)) byUid.set(u, n);
    for (const c of n.children || []) walk(c);
  };
  for (const c of root && root.children ? [root, ...root.children] : []) {
    if (c && typeof c === 'object') walk(c);
  }
  const jsonArr = (s) => {
    try {
      const v = JSON.parse(s);
      return Array.isArray(v) ? v : null;
    } catch (e) { return null; }
  };
  for (const e of entries) {
    const node = byUid.get(Number(e.uid));
    if (!node) continue;
    if (e.suppressed) {
      node.features = { ...(node.features || {}), suppressed: e.suppressed.split(',').map((s) => s.trim()).filter(Boolean) };
    }
    if (e.sketch && node.panel) {
      node.panel.sketch = sketchFromJson(e.sketch) || node.panel.sketch;
    }
    if (e.elastic && (node.type === 'block' || node.type === 'asm' || node.type === 'asmkit' || node.type === 'layer')) {
      const planes = jsonArr(e.elastic);
      if (planes && planes.length) node.elastic = { ...(node.elastic || {}), planes };
    }
    if (e.scheme && (node.type === 'block' || node.type === 'asm' || node.type === 'asmkit' || node.type === 'layer')) {
      try {
        const sc = JSON.parse(e.scheme);
        if (sc && typeof sc === 'object' && sc.kind) node.scheme = sc;
      } catch (err) { /* битая мета — не восстанавливаем */ }
    }
    if (e.visible === 0) node.visible = 0;
    if (e.matColor) {
      if (node.panel) node.panel.matColor = e.matColor;
      else if (node.body) node.body.matColor = e.matColor;
    }
  }
}

/**
 * Восстановить мету в построенное дерево модели (adapter.js → toViewerModel):
 * suppressed — в node.features.suppressed, эскиз — в node.panel.sketch.
 */
export function applyViewerMeta(rootRec, children) {
  applyMetaEntries(scanViewerMeta(rootRec), { children });
}
