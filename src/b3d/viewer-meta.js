// viewer-meta.js — собственные данные вьюера внутри .b3d.
//
// В формате Базиса нет слотов под suppression обработок (node.features.
// suppressed) и 2D-эскиз панели (panel.sketch) — это нашу надстройку Базис
// не знает. Без них round-trip терял правки пользователя: подавленный паз
// после «сохранить → открыть» снова врезался в панель, эскиз исчезал.
//
// Носитель: анонимная запись (nameIndex 0xFFFFFFFF, как записи журнала — уже
// доказанная Базисом форма) с маркером 'Meta'="WebviewerMeta1". Пишем её в
// Front/CuttingInfo (если ветка есть) либо последним ребёнком корня payload'а.
// Базис такие записи не читает; наш адаптер восстанавливает данные по uid.
//
// Запись ЗАМЕНЯЕТСЯ при каждом сохранении (patchViewerMeta сначала стирает
// прежнюю): дублей и противоречивых версий в файле не остаётся, «не меняли —
// отдаём исходные байты» в template-save сохраняется.

import { sketchToJson, sketchFromJson } from '../sketch/persist.js';

const MARKER = 'WebviewerMeta1';

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/**
 * Собрать метаданные модели: [{ uid, suppressed?: string, sketch?: string }].
 * Несущие узлы (без подавлений и эскиза) пропускаются — файла без меты
 * не касается запись вовсе.
 */
export function collectViewerMeta(model) {
  const out = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.type !== 'model') {
      const uid = Number(n.uid);
      const sup = n.features && Array.isArray(n.features.suppressed) ? n.features.suppressed : [];
      const sk = n.panel && n.panel.sketch;
      if (Number.isFinite(uid) && (sup.length || sk)) {
        const e = { uid };
        if (sup.length) e.suppressed = sup.map(String).join(',');
        if (sk) {
          const json = sketchToJson(sk);
          if (json) e.sketch = json;
        }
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

/** Записать мету модели в корень payload'а (вызывается из template-save.js). */
export function patchViewerMeta(rootRec, model) {
  if (!rootRec) return;
  stripViewerMeta(rootRec);
  const entries = collectViewerMeta(model);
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
      for (const k of node.kids || []) {
        if (k.type !== 4 && k.type !== 6) continue;
        if (k.name === 'Uid') uid = num(k.v, null);
        else if (k.name === 'Suppressed') suppressed = String(k.v || '');
        else if (k.name === 'Sketch') sketch = String(k.v || '');
      }
      if (uid === null) continue;
      const e = { uid };
      if (suppressed) e.suppressed = suppressed;
      if (sketch) e.sketch = sketch;
      out.push(e);
    }
  }
  return out;
}

/**
 * Восстановить мету в построенное дерево модели (adapter.js → toViewerModel):
 * suppressed — в node.features.suppressed, эскиз — в node.panel.sketch.
 */
export function applyViewerMeta(rootRec, children) {
  const entries = scanViewerMeta(rootRec);
  if (!entries.length) return;
  const byUid = new Map();
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    const u = Number(n.uid);
    if (Number.isFinite(u) && !byUid.has(u)) byUid.set(u, n);
    for (const c of n.children || []) walk(c);
  };
  for (const c of children || []) walk(c);
  for (const e of entries) {
    const node = byUid.get(Number(e.uid));
    if (!node) continue;
    if (e.suppressed) {
      node.features = { ...(node.features || {}), suppressed: e.suppressed.split(',').map((s) => s.trim()).filter(Boolean) };
    }
    if (e.sketch && node.panel) {
      node.panel.sketch = sketchFromJson(e.sketch) || node.panel.sketch;
    }
  }
}
