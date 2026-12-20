// scripts/adopt-drill.js — движок сверления для созданных скриптом объектов.
//
// При загрузке .b3d/model.xml сверления панелей считает адаптер
// (src/b3d/adapter.js → drillHoles) по мировым рамкам панелей и деталям
// форм фурнитуры (каталог форм). Объекты, созданные скриптом Базиса
// (objects3d.NewFastener / панели), попадают в дерево вьюера МИМО адаптера:
// у такой фурнитуры вместо каталога — собственные записи `fast.drill`
// (r / depth / mode / axis / sign), которые скрипт задал через API отверстий.
//
// Этот модуль переносит ТУ ЖЕ геометрию сверления на скриптовое поддерево:
//   * собирает панели (мировая рамка: pos/quat по цепочке вложенности);
//   * превращает записи fast.drill в детали форм (обратное отображение
//     fastenerFast: axis/sign → flags[i]);
//   * зовёт adapter.drillHoles — правила, допуски и формат записей <h>
//     те же, что у загруженной из b3d модели (см. §drilling).
//
// Записи fast.drill и «part» формы обратимы (adapter.js:fastenerFast):
//   flags[i] = sign (i = axis), у детали берутся r, depth, mode.

import { drillHoles } from '../b3d/adapter.js';
import { quatMul, quatRot } from '../b3d/xform.js';

/** Кватернион узла {x,y,z,w} → массив [x,y,z,w] (единичный — по умолчанию). */
const quatOfNode = (n) => {
  const q = n.quat || {};
  return [q.x || 0, q.y || 0, q.z || 0, q.w === undefined ? 1 : q.w];
};

/**
 * Собрать из поддерева панели и детали сверления (мировые рамки).
 * Возвращает { panels: [{node, q, p}], parts: [{uid, part, p, q, p0}] } —
 * входные данные drillHoles (§drilling).
 */
function collectDrillInput(node, parentQ, parentP, out, onlyUid) {
  const q = quatMul(parentQ, quatOfNode(node));
  const pos = node.pos || {};
  const p = quatRot(parentQ, [pos.x || 0, pos.y || 0, pos.z || 0]).map((v, i) => v + parentP[i]);
  if (node.type === 'panel' && node.panel) {
    out.panels.push({ node, q, p });
  }
  if (node.type === 'fastener' && node.fast && Array.isArray(node.fast.drill)
      && (!onlyUid || String(node.uid) === String(onlyUid))) {
    node.fast.drill.forEach((d, partIndex) => {
      if (!d || !(d.r > 0) || !(Math.abs(d.depth || 0) > 0)) return;
      const flags = [0, 0, 0];
      if (d.axis === 0 || d.axis === 1 || d.axis === 2) flags[d.axis] = d.sign >= 0 ? 1 : -1;
      out.parts.push({
        uid: node.uid,
        name: node.name,
        part: { r: d.r, depth: d.depth, mode: d.mode || 0, flags },
        partIndex,
        p: quatRot(q, [d.x || 0, d.y || 0, d.z || 0]).map((v, i) => v + p[i]),
        q,
        p0: p.slice(),
      });
    });
  }
  for (const c of node.children || []) collectDrillInput(c, q, p, out, onlyUid);
  return out;
}

/**
 * Вычислить отверстия панелей для созданного скриптом: панели и фурнитура
 * передаются ВМЕСТЕ (они соседи в created-списке, а не вложены друг в друга).
 * @param {Array|Object} nodes — список созданных узлов либо один узел.
 * Опасностей нет: drillHoles пишет только panel.node.panel.holes.
 * Возвращает число панелей, получивших записи отверстий.
 */
/**
 * Пересчитать отверстия ОДНОГО крепежа после его переноса/поворота.
 *
 * Отверстия — не самостоятельные сущности: они принадлежат фурнитуре
 * (`h.fast === node.uid`) и должны ехать вместе с ней. Снимаем прежние
 * записи этого uid со всех панелей и заново прогоняем ту же геометрию
 * сверления из `fast.drill` по новой мировой рамке узла.
 *
 * @returns {number} число панелей, у которых изменился набор отверстий
 */
export function redrillFastener(root, uid) {
  if (!root || uid === undefined || uid === null) return 0;
  const id = String(uid);
  const out = { panels: [], parts: [] };
  collectDrillInput(root, [0, 0, 0, 1], [0, 0, 0], out, id);
  if (!out.parts.length || !out.panels.length) return 0;
  const beforeParts = new Set();
  let changed = 0;
  for (const pl of out.panels) {
    const holes = pl.node.panel.holes || [];
    for (const h of holes) if (h.fast != null && String(h.fast) === id) beforeParts.add(h._part);
    const before = holes.length;
    pl.node.panel.holes = holes.filter((h) => h.fast == null || String(h.fast) !== id);
    if (pl.node.panel.holes.length !== before) changed++;
  }
  // append: не затираем отверстия ДРУГИХ крепежей на тех же панелях
  drillHoles(out.panels, out.parts, { append: true });
  // Отверстия УСТАНОВЛЕННОЙ скриптом фурнитуры — «свои» отверстия панели:
  // в Базисе запись сверления живёт в панели, а отверстия фурнитуры из файла
  // даёт движок сверления. Без этой метки выгрузка Базиса писала каждое
  // отверстие дважды (движок + «свои»).
  for (const pl of out.panels) {
    for (const h of pl.node.panel.holes || []) {
      if (h.src === 'engine' && h.fast != null && String(h.fast) === id) delete h.src;
    }
  }
  const afterParts = new Set();
  for (const pl of out.panels) {
    for (const h of pl.node.panel.holes || []) if (h.fast != null && String(h.fast) === id) afterParts.add(h._part);
  }
  const lost = [...beforeParts].filter((p) => !afterParts.has(p));
  let fnode = null;
  const find = (n) => {
    if (fnode) return;
    if (String(n.uid) === id) { fnode = n; return; }
    for (const c of n.children || []) find(c);
  };
  find(root);
  if (fnode) fnode._lostParts = lost;
  return changed;
}

export function drillCreated(nodes) {
  const list = Array.isArray(nodes) ? nodes : [nodes];
  if (!list.length) return 0;
  const out = { panels: [], parts: [] };
  for (const rootNode of list) {
    if (rootNode) collectDrillInput(rootNode, [0, 0, 0, 1], [0, 0, 0], out);
  }
  if (!out.panels.length || !out.parts.length) return 0;
  const before = out.panels.map((pl) => (pl.node.panel.holes || []).length);
  drillHoles(out.panels, out.parts);
  // Отверстия фурнитуры, созданной скриптом, — «свои» отверстия панели
  // (как в Базисе: запись сверления живёт в панели).
  const ownUids = new Set(out.parts.map((p) => String(p.uid)));
  for (const pl of out.panels) {
    for (const h of pl.node.panel.holes || []) {
      if (h.src === 'engine' && h.fast != null && ownUids.has(String(h.fast))) delete h.src;
    }
  }
  let count = 0;
  out.panels.forEach((pl, i) => {
    const n = (pl.node.panel.holes || []).length;
    if (n > (before[i] || 0)) count++;
  });
  return count;
}
