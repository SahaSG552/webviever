// src/furn/replace.js — замена фурнитуры с пересверливанием (F4 remainder).
//
// Одна операция = один снимок: старые отверстия по `fast` снимаются со ВСЕХ
// панелей, новые формы строятся по паспорту выбранной позиции, позиция и
// поворот узла сохраняются. Возвращённый снимок полностью откатывает замену
// (история вьювера/undo скрипта), без полной пересборки модели.
//
// Модуль чистый (без DOM/three), чтобы проверяться node-тестами и зваться из
// main.js и API скриптов одинаково.

import { mountDrills } from './mount.js';
import { drillCreated } from '../scripts/adopt-drill.js';

const keyOf = (v) => String(v);

function clone(v) {
  if (v == null) return v;
  try { return JSON.parse(JSON.stringify(v)); } catch { return v; }
}

/**
 * Снимок fast без обхода `params.panel1/panel2` (это API-обёртки с циклами).
 * drill/info — данные, их клонируем; params оставляем ссылкой (как в узле).
 */
function fastCopy(fast) {
  if (!fast) return null;
  const out = { ...fast };
  if ('drill' in fast) out.drill = clone(fast.drill);
  if ('info' in fast) out.info = clone(fast.info);
  return out;
}

function cloneFast(fast) { return fastCopy(fast); }

function putFast(node, fast) {
  node.fast = fastCopy(fast);
}

/** Панели, у которых есть отверстия данного крепежа. */
export function panelsWithFast(root, uid) {
  const id = keyOf(uid);
  const out = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.panel && (n.panel.holes || []).some(h => h.fast != null && keyOf(h.fast) === id)) out.push(n);
    for (const c of (n.children || [])) walk(c);
  };
  walk(root);
  return out;
}

/** Снимок узла и всех его отверстий — до замены. */
export function snapshotFurniture(root, node) {
  const panels = panelsWithFast(root, node.uid);
  return {
    node,
    name: node.name,
    artPos: node.artPos,
    furnType: node.furnType,
    fast: cloneFast(node.fast),
    panels: panels.map(p => ({ node: p, holes: clone(p.panel.holes || []) })),
  };
}

function stripHoles(panels, uid) {
  const id = keyOf(uid);
  const kept = [];
  for (const p of panels) {
    p.panel.holes = (p.panel.holes || []).filter(h => h.fast == null || keyOf(h.fast) !== id);
    kept.push({ panel: p, ref: p.panel.holes });
  }
  return kept;
}

/**
 * Применить выбранную позицию к узлу.
 * @param {object} root корень модели
 * @param {object} node узел fastener
 * @param {object} sel результат openFurnitureModal
 * @returns {object} снимок для undo (передайте в restoreFurniture)
 */
export function applyFurnitureReplacement(root, node, sel) {
  const snap = snapshotFurniture(root, node);
  const panels = snap.panels.map(p => p.node);
  node.name = sel.fastenerName || node.name;
  node.artPos = sel.fastenerName || node.artPos;
  node.fast = Object.assign({}, node.fast || {}, {
    mat: sel.fastenerName || '',
    art: sel.fastenerId == null ? '' : String(sel.fastenerId),
    scheme: sel.schemeName || '',
    params: sel.params || {},
    info: sel.info || (node.fast && node.fast.info) || null,
  });
  const drill = mountDrills(node.fast, sel.params || {});
  if (drill.length) node.fast.drill = drill;   // нет паспорта — прежняя присадка
  node.furnType = sel.groupName || node.furnType;
  const kept = stripHoles(panels, node.uid);
  try { drillCreated([node, ...panels]); } catch { /* сверление не роняет замену */ }
  // drillHoles пишет НОВЫЙ массив только когда форма дала отверстие; чужие
  // отверстия панели (другой fast) он не знает — возвращаем их на место.
  for (const k of kept) {
    if (k.panel.panel.holes !== k.ref) k.panel.panel.holes = [...(k.panel.panel.holes || []), ...k.ref];
  }
  return snap;
}

/** Откатить замену: вернуть узел и отверстия панелей байт-в-байт. */
export function restoreFurniture(snap) {
  if (!snap || !snap.node) return false;
  const node = snap.node;
  node.name = snap.name;
  node.artPos = snap.artPos;
  node.furnType = snap.furnType;
  putFast(node, snap.fast);
  for (const h of snap.panels) h.node.panel.holes = clone(h.holes);
  return true;
}
