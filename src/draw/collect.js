// collect.js — сбор данных для выгрузки из модели вьювера.
// Модель одна и та же и для model.xml, и для .b3d (адаптер строит ту же схему):
//   node.panel — панель (контур, отверстия, пазы, кромки)
//   node.body  — тело (экструзия/профиль)
//   node.fast  — фурнитура
//
// На выходе — позиции деталей (одинаковые панели сворачиваются в одну позицию
// с количеством), профили и фурнитура.

import { contourBBox } from '../ops/edit.js';

function walk(node, fn) {
  if (!node) return;
  fn(node);
  for (const c of node.children || []) walk(c, fn);
}

const round1 = (v) => Math.round((Number(v) || 0) * 10) / 10;

/**
 * Подпись обработки детали для ключа группировки: кромки (элемент/грань,
 * материал, толщина, ширина) и отверстия (позиция, Ø, глубина, ось, знак).
 * Без неё зеркальные боковины одного габарита сворачивались в одну позицию,
 * и в спецификацию попадали кромки и присадка только первой из них.
 */
function featuresSig(panel) {
  const butts = (Array.isArray(panel.butts) ? panel.butts : [])
    .map((b) => [b.elem, b.cutIndex ?? -1, b.mat || '', b.thick ?? '', b.width ?? ''].join(','))
    .sort().join(';');
  const holes = (Array.isArray(panel.holes) ? panel.holes : [])
    .map((h) => [round1(h.x), round1(h.y), round1(h.r ?? (h.d != null ? Number(h.d) / 2 : 0)), round1(h.depth), h.axis ?? '', h.sign ?? ''].join(','))
    .sort().join(';');
  return butts + '#' + holes;
}

/** Ключ одинаковой детали: обозначение + габарит + толщина + материал + обработка. */
function partKey(node, panel, size) {
  const desig = node.desig || node.artPos || node.name || '';
  const mat = panel.mat || '';
  return [desig, size.w.toFixed(1), size.h.toFixed(1), panel.thickness, mat, featuresSig(panel)].join('|');
}

/**
 * Габарит контура панели ДЛЯ ПОКАЗА (спецификация/штамп): первый размер —
 * вдоль текстуры. Вертикаль (tex=2, зерно вдоль Y локальной СК) ⇒
 * w = протяжённость по Y, h = по X; иначе (tex=1/0) w = по X, h = по Y.
 * Геометрический габарит (X/Y) при необходимости — из `box`.
 */
export function panelSize(panel) {
  const b = contourBBox(panel && panel.contour);
  const x = Math.round((b.x1 - b.x0) * 10) / 10;
  const y = Math.round((b.y1 - b.y0) * 10) / 10;
  return Number(panel && panel.tex) === 2 ? { w: y, h: x, box: b } : { w: x, h: y, box: b };
}

/**
 * Сбор блоков (сборочных узлов) изделия.
 *
 * Блок — узел дерева, в котором есть панели. Уровень вложенности настраивается:
 *   depth 1 — верхний уровень (у .b3d это слои «Шкаф лев/прав/центр»,
 *             у model.xml — блоки «мойка/тумба/пенал»);
 *   depth 2 — подблоки внутри слоя («Ящики в левый шкаф», «Карнизы»…);
 *   'auto' — спускаемся глубже, пока в блоке не останется больше maxParts позиций.
 *
 * @param {object} model модель вьювера
 * @param {object} doc результат collectDrawing
 * @param {object} [opts] {depth: 1|2|3|'auto', maxParts}
 * @returns {Array} [{pos, name, node, positions:[Поз…]}]
 */
export function collectBlocks(model, doc, opts = {}) {
  const root = model && model.root;
  if (!root) return [];
  const posByUid = new Map();
  for (const p of doc.parts) for (const uid of p.uids) posByUid.set(String(uid), p.pos);

  const positionsOf = node => {
    const out = [];
    const seen = new Set();
    const counts = new Map();
    const profUids = new Set();
    const fastUids = new Set();
    const collect = n => {
      if (n.panel) {
        const pos = posByUid.get(String(n.uid));
        if (pos != null) {
          counts.set(pos, (counts.get(pos) || 0) + 1);
          if (!seen.has(pos)) { seen.add(pos); out.push(pos); }
        }
      }
      if (n.body && (n.body.prof || n.body.contour)) profUids.add(String(n.uid));
      if (n.type === 'fastener' || n.fast) fastUids.add(String(n.uid));
      for (const c of n.children || []) collect(c);
    };
    collect(node);
    out.sort((a, b) => a - b);
    return { positions: out, counts, profUids, fastUids };
  };

  const blocksAt = depth => {
    const out = [];
    const find = (node, level) => {
      if (level >= depth) {
        const { positions, counts, profUids, fastUids } = positionsOf(node);
        if (positions.length) {
          out.push({
            node, positions, counts, profUids, fastUids,
            name: node.name || '', artPos: node.artPos || ''
          });
        }
        return;
      }
      for (const c of node.children || []) find(c, level + 1);
    };
    for (const c of root.children || []) find(c, 1);
    return out;
  };

  let blocks;
  const depth = opts.depth != null ? opts.depth : 'auto';
  // «Настоящий» блок — узел, объединяющий НЕСКОЛЬКО деталей. Узел с одной
  // позицией — это просто деталь: отдельный перспективный (сборочный) чертёж
  // для неё не делается (детали вне блока идут только листами чертежа).
  const meaningful = list => list.filter(b => b.positions.length > 1);
  if (depth === 'auto') {
    const maxParts = opts.maxParts || 40;
    blocks = meaningful(blocksAt(1));
    for (let d = 2; d <= 3; d++) {
      const worst = Math.max(0, ...blocks.map(b => b.positions.length));
      if (worst <= maxParts) break;
      const deeper = meaningful(blocksAt(d));
      if (!deeper.length) break;
      blocks = deeper;
    }
  } else {
    blocks = blocksAt(Math.max(1, depth));
  }
  blocks.forEach((b, i) => { b.pos = i + 1; });
  return blocks;
}

/**
 * Сбор документа из модели.
 * @param {object} model модель вьювера ({article, root})
 */
export function collectDrawing(model) {
  const article = (model && model.article) || {};
  const parts = [];
  const byKey = new Map();
  const profiles = [];
  const profByKey = new Map();
  const hardware = new Map();

  walk(model && model.root, node => {
    if (node.panel) {
      const panel = node.panel;
      const size = panelSize(panel);
      const key = partKey(node, panel, size);
      const found = byKey.get(key);
      if (found) {
        found.qty += 1;
        found.nodes.push(node);
        if (!found.uids.includes(node.uid)) found.uids.push(node.uid);
        return;
      }
      const item = {
        key,
        pos: parts.length + 1,               // Поз
        node,
        nodes: [node],
        panel,
        uids: [node.uid],
        qty: 1,
        desig: node.desig || node.artPos || '',
        artPos: node.artPos || '',
        name: node.name || '',
        size,
        thickness: Math.abs(panel.thickness || 16),
        material: panel.mat || '',
        matArt: panel.matArt || '',
        matColor: panel.matColor || ''
      };
      byKey.set(key, item);
      parts.push(item);
    } else if (node.body && (node.body.prof || node.body.contour)) {
      const b = node.body;
      // сечение профиля — контур в локальных XY; длина — протяжка вдоль Z
      // (у экструзии body.thick — это длина, знак задаёт направление)
      const contour = b.contour || b.prof || null;
      const sec = contour ? contourBBox(contour) : null;
      const length = Math.abs(b.thick || b.d || b.len || 0);
      const width = sec ? Math.round((sec.x1 - sec.x0) * 10) / 10 : Math.abs(b.w || 0);
      const height = sec ? Math.round((sec.y1 - sec.y0) * 10) / 10 : Math.abs(b.h || 0);
      const desig = node.desig || node.artPos || node.name || '';
      const material = b.mat || '';
      const key = [desig, length, width, height, material].join('|');
      const f = profByKey.get(key);
      if (f) { f.qty++; f.uids.push(String(node.uid)); }
      else {
        const item = {
          node,
          pos: profiles.length + 1,
          desig,
          name: node.name || '',
          material,
          length: Math.round(length * 10) / 10,
          width,
          height,
          thick: b.thick || 0,
          contour,
          qty: 1,
          uids: [String(node.uid)]
        };
        profByKey.set(key, item);
        profiles.push(item);
      }
    } else if (node.type === 'fastener' || node.fast) {
      const name = node.name || (node.fast && node.fast.name) || '';
      const artPos = node.artPos || (node.fast && node.fast.artPos) || '';
      const fast = node.fast && typeof node.fast === 'object' ? node.fast : {};
      const material = fast.mat || node.mat || '';
      const article = fast.art || node.art || '';
      const key = name + '|' + artPos + '|' + material + '|' + article;
      const f = hardware.get(key);
      if (f) f.qty += 1;
      else hardware.set(key, {
        name, artPos, qty: 1, node, material, article,
        type: node.type || fast.type || '',
        drill: Array.isArray(fast.drill) ? fast.drill.length : 0
      });
    }
  });

  // нумерация позиций после сбора (Поз — сквозной по всем деталям)
  parts.forEach((p, i) => { p.pos = i + 1; });

  // имя изделия: из article (XML или header .b3d), иначе из имени файла
  const fileBase = String((model && model.file) || '').split(/[\\/]/).pop()
    .replace(/\.(model\.xml|b3d|xml)$/i, '');

  return {
    article: {
      name: article.name || fileBase,
      code: article.code || article.name || fileBase,
      order: article.order || article.name || fileBase,
      shortSign: article.shortSign || fileBase,
      file: (model && model.file) || ''
    },
    parts,
    profiles,
    hardware: [...hardware.values()]
  };
}
