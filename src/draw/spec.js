// spec.js — ЛИСТЫ СПЕЦИФИКАЦИИ: панели, профили, фурнитура.
//
// Это ТРИ самостоятельные сущности контента (layout-ячейки `spec`,
// `specProfiles`, `specHardware`), а не одна таблица с внутренними секциями:
// у каждой свой состав колонок, своя сортировка и своё место в компоновке.
//
// Правило показа колонки: выбрана пользователем И имеет хотя бы одно значение
// в строках. Пустая колонка не занимает место в таблице.

import { line, rect, text, textWidth } from './scene.js';
import { fmtNum, sheetSize } from './format.js';
import { drawFrame, frameRect } from './sheets.js';
import { applyLayoutTemplate, layoutTreeFor } from './layout.js';
import { holeSide, cutSide } from '../ops/side.js';
import { kindOfCut } from '../ops/kinds.js';

/**
 * Ширины колонок — ПО СОДЕРЖИМОМУ (как в таблице сверления): пустые колонки
 * не занимают пол-таблицы, лишнее место отдаётся самой «содержательной».
 * Если содержимое не влезает — сначала ужимается шрифт, затем масштабируются
 * колонки.
 */
function fitColumns(cols, rows, w, format) {
  let size = format.text.table;
  const pad = 1.6;
  const needAt = sz => cols.map((c, i) => {
    let mx = textWidth(c.title, sz, format.text.font);
    for (const r of rows) {
      if (!Array.isArray(r)) continue;
      const v = r[i];
      if (v == null) continue;
      mx = Math.max(mx, textWidth(String(v), sz, format.text.font));
    }
    return mx + pad;
  });
  if (!cols.length) return { widths: [], size };
  let need = needAt(size);
  while (size > 1.4 && need.reduce((a, b) => a + b, 0) > w) {
    size -= 0.1;
    need = needAt(size);
  }
  const sum = need.reduce((a, b) => a + b, 0);
  if (sum > w) {
    const k = w / sum;
    return { widths: need.map(v => v * k), size };
  }
  // Не растягиваем таблицу на весь доступный контейнер: ширины остаются
  // компактными и определяются содержимым ячеек, как в чертежах БАЗИС.
  return { widths: need, size };
}

/**
 * Фактический габарит таблицы: ширина по колонкам (drawTable не растягивает
 * её на всю запрошенную w), высота — шапка + строки. Нужен для вписывания в
 * flex-ячейку: иначе центрируется пустая рамка, а таблица стоит у её края.
 */
export function tableExtent(cols, rows, w, format) {
  if (!cols.length) return { w: 0, h: 0 };
  const fit = fitColumns(cols, rows, w, format);
  return {
    w: fit.widths.reduce((a, b) => a + b, 0),
    h: fit.size * 1.6 * (rows.length + 1)
  };
}

export function drawTable(scene, x, y, w, cols, rows, format, opts = {}) {
  if (!cols.length) return 0;
  const fit = fitColumns(cols, rows, w, format);
  const size = fit.size;
  const rowH = size * 1.6;
  const cw = fit.widths;
  const width = cw.reduce((a, b) => a + b, 0);

  // Компактная сетка: каждая строка имеет нижнее правило; объединённые
  // строки-группы проходят по всей ширине и не пересекаются вертикалями.
  let ry = y;
  scene.push(line(x, ry, x + width, ry, { w: format.line.table, s: '#111' }));
  const bands = [{ y: ry, type: 'head' }];
  ry += rowH;
  for (const row of rows) {
    bands.push({ y: ry, type: row && row.group ? 'group' : 'row', row });
    ry += rowH;
  }
  bands.forEach(b => {
    if (b.type === 'head') {
      let cx = x;
      cols.forEach((c, i) => {
        const al = c.align || 'middle';
        const tx = al === 'start' ? cx + 1.5 : (al === 'end' ? cx + cw[i] - 1.5 : cx + cw[i] / 2);
        scene.push(text(tx, b.y + rowH * 0.72, c.title, { size, anchor: al, bold: true, color: '#111' }));
        cx += cw[i];
      });
    } else if (b.type === 'group') {
      scene.push(text(x + 2, b.y + rowH * 0.72, b.row.group, { size, bold: true, color: '#111' }));
    } else {
      let vx = x;
      b.row.forEach((v, i) => {
        const al = (cols[i] && cols[i].align) || 'middle';
        const tx = al === 'start' ? vx + 1.5 : (al === 'end' ? vx + cw[i] - 1.5 : vx + cw[i] / 2);
        scene.push(text(tx, b.y + rowH * 0.72, v == null ? '' : String(v), { size, anchor: al, color: '#111' }));
        vx += cw[i];
      });
    }
    scene.push(line(x, b.y + rowH, x + width, b.y + rowH, { w: format.line.table, s: '#111' }));
    if (b.type !== 'group') {
      let lx = x;
      for (let i = 0; i < cw.length - 1; i++) {
        lx += cw[i];
        scene.push(line(lx, b.y, lx, b.y + rowH, { w: format.line.table, s: '#111' }));
      }
    }
  });
  scene.push(rect(x, y, width, ry - y, { lw: format.line.table, s: '#111' }));
  return ry - y;
}

/* ─────────────────────── колонки спецификации ─────────────────────── */

const clean = v => String(v == null ? '' : v).split(/[\r\n]/)[0].trim();
const uniq = list => [...new Set(list.filter(Boolean))];
const sum = (list, fn) => list.reduce((acc, item) => acc + (Number(fn(item)) || 0), 0);

// Домен FrontFace (замер DXF_to_CNC.js:4406): 0 — лицевая HighZ, 1 — обратная LowZ, 2 — не назначена.
const SIDE_LABEL = { 0: 'лицевая', 1: 'обратная', 2: 'по умолчанию' };
// Домен Базиса: вертикальная = 2, горизонтальная = 1 (AGENTS.md §«Ориентация текстуры»).
const TEX_LABEL = { 0: 'по умолчанию', 1: 'горизонтально', 2: 'вертикально', 3: 'произвольное' };

const CUT_LABEL = {
  groove: 'Паз',
  profileGroove: 'Паз с профилем',
  pocket: 'Выборка',
  slot: 'Паз',
  corner: 'Угловой паз',
  chamfer: 'Скос',
  mill: 'Фрезеровка',
  end: 'Торец'
};

const PANEL_DEFS = [
  { key: 'pos', title: 'Поз', value: p => p.pos },
  { key: 'desig', title: 'Обозначение', align: 'start', value: p => p.desig || p.artPos || '' },
  { key: 'name', title: 'Наименование', align: 'start', value: p => p.name || '' },
  { key: 'qty', title: 'Кол-во', value: p => p.qty },
  { key: 'w', title: 'Длина', value: p => p.size?.w, display: (v, f) => fmtNum(v, f.locale) },
  { key: 'h', title: 'Ширина', value: p => p.size?.h, display: (v, f) => fmtNum(v, f.locale) },
  { key: 'blankW', title: 'Заготовка Д', value: p => panelInfo(p).blankW, display: (v, f) => fmtNum(v, f.locale) },
  { key: 'blankH', title: 'Заготовка Ш', value: p => panelInfo(p).blankH, display: (v, f) => fmtNum(v, f.locale) },
  { key: 'area', title: 'Площадь, м²', value: p => panelArea(p), display: (v, f) => fmtNum(v, f.locale) },
  { key: 'thickness', title: 'Толщина', value: p => p.thickness, display: (v, f) => fmtNum(v, f.locale) },
  { key: 'material', title: 'Материал', align: 'start', value: p => p.material || '' },
  { key: 'matArt', title: 'Артикул материала', align: 'start', value: p => p.matArt || p.panel?.matArt || '' },
  { key: 'matColor', title: 'Цвет материала', align: 'start', value: p => p.matColor || p.panel?.matColor || '' },
  { key: 'front', title: 'Лицевая сторона', value: p => panelField(p, 'front'), display: v => SIDE_LABEL[v] || '', keepZero: true },
  { key: 'tex', title: 'Направление текстуры', value: p => panelField(p, 'tex'), display: v => TEX_LABEL[v] || '', keepZero: true },
  { key: 'grooves', title: 'Пазы', align: 'start', value: p => panelInfo(p).grooveNames.join('; ') },
  { key: 'grooveCount', title: 'Пазований', value: p => panelInfo(p).cuts.length },
  { key: 'groovesFace', title: 'Пазы лицевые', value: p => panelInfo(p).groovesFace },
  { key: 'groovesBack', title: 'Пазы нелицевые', value: p => panelInfo(p).groovesBack },
  { key: 'groovesEnd', title: 'Пазы торцевые', value: p => panelInfo(p).groovesEnd },
  { key: 'holesCount', title: 'Отверстий всего', value: p => panelInfo(p).holes.length },
  { key: 'holesPlate', title: 'Отверстия в пласть', value: p => panelInfo(p).holesPlate },
  { key: 'holesEnd', title: 'Отверстия торцевые', value: p => panelInfo(p).holesEnd },
  { key: 'edgeMaterials', title: 'Кромка (материал)', align: 'start', value: p => panelInfo(p).edgeMaterials.join('; ') },
  { key: 'edgeCount', title: 'Кромок', value: p => panelInfo(p).edgeCount },
  { key: 'edgeLength', title: 'Кромка, длина', value: p => panelInfo(p).edgeLength, display: (v, f) => fmtNum(v, f.locale) },
  { key: 'coatingFace', title: 'Покрытие лицевое', align: 'start', value: p => panelInfo(p).coatingFace.join('; ') },
  { key: 'coatingBack', title: 'Покрытие нелицевое', align: 'start', value: p => panelInfo(p).coatingBack.join('; ') },
  { key: 'plastics', title: 'Покрытие пласти', align: 'start', value: p => panelInfo(p).plastics.join('; ') },
  { key: 'plasticCount', title: 'Пластей с покрытием', value: p => panelInfo(p).plastics.length }
];

const PROFILE_DEFS = [
  { key: 'pos', title: 'Поз', value: p => p.pos },
  { key: 'desig', title: 'Обозначение', align: 'start', value: p => p.desig || '' },
  { key: 'name', title: 'Наименование', align: 'start', value: p => p.name || '' },
  { key: 'qty', title: 'Кол-во', value: p => p.qty },
  { key: 'length', title: 'Длина', value: p => p.length, display: (v, f) => fmtNum(v, f.locale) },
  { key: 'width', title: 'Ширина', value: p => p.width, display: (v, f) => fmtNum(v, f.locale) },
  { key: 'height', title: 'Высота', value: p => p.height, display: (v, f) => fmtNum(v, f.locale) },
  { key: 'thick', title: 'Толщина', value: p => p.thick, display: (v, f) => fmtNum(v, f.locale) },
  { key: 'material', title: 'Материал', align: 'start', value: p => p.material || '' },
  { key: 'matArt', title: 'Артикул материала', align: 'start', value: p => p.matArt || '' }
];

const HARDWARE_DEFS = [
  { key: 'name', title: 'Наименование', align: 'start', value: h => h.name || '' },
  { key: 'artPos', title: 'Артикул', align: 'start', value: h => h.artPos || '' },
  { key: 'qty', title: 'Кол-во', value: h => h.qty },
  { key: 'material', title: 'Материал', align: 'start', value: h => h.material || '' },
  { key: 'article', title: 'Артикул материала', align: 'start', value: h => h.article || '' },
  { key: 'type', title: 'Тип', align: 'start', value: h => h.type || '' },
  { key: 'drill', title: 'Отверстий', value: h => h.drill }
];

export const SPEC_PANEL_COLS = Object.fromEntries(PANEL_DEFS.map(def => [def.key, def.title]));
export const SPEC_PROFILE_COLS = Object.fromEntries(PROFILE_DEFS.map(def => [def.key, def.title]));
export const SPEC_HARDWARE_COLS = Object.fromEntries(HARDWARE_DEFS.map(def => [def.key, def.title]));

function panelOf(part) {
  return part?.panel || part?.node?.panel || part?.nodes?.[0]?.panel || {};
}

function panelField(part, key) {
  return panelOf(part)[key];
}

function panelArea(part) {
  const w = Number(part?.size?.w) || 0;
  const h = Number(part?.size?.h) || 0;
  return w > 0 && h > 0 ? (w * h) / 1e6 : 0;
}

/** Покрытие пласти: `front=1/0` в model.xml, `side=1/0` у синтетической пласти. */
function plasticSide(pl) {
  const f = pl && (pl.front ?? pl.side);
  if (f === 1 || f === '1') return 'face';
  if (f === 0 || f === '0') return 'back';
  return 'all';
}

const plasticName = pl => clean(pl && (pl.mat || pl.name || ''));

/**
 * Размер заготовки панели по правилу Базиса (edges-plan §«Подрезка/Припуск»):
 * по каждой оклеенной стороне габарит уменьшается на толщину кромки
 * (подрезка, `clip`) и увеличивается на припуск (`allow`; в файлах — флаг 1,
 * величина припуска тогда равна толщине кромки; число > 1 — миллиметры).
 * Сторона определяется геометрией ребра: горизонтальное — ширина (H),
 * вертикальное — длина (W); диагонали/дуги и внутренние контуры (cutIndex ≥ 0)
 * в габарит заготовки не входят.
 */
export function blankDims(panel, size) {
  const w = Number(size && size.w) || 0;
  const h = Number(size && size.h) || 0;
  const elems = (panel && panel.contour && panel.contour.elems) || [];
  let dW = 0, dH = 0;
  for (const b of (panel && panel.butts) || []) {
    if (!b) continue;
    const cutIndex = Number(b.cutIndex);
    if (Number.isFinite(cutIndex) && cutIndex >= 0) continue;
    const e = elems[Number(b.elem)];
    if (!e || !e.p1 || !e.p2) continue;
    const dx = Math.abs(e.p2.x - e.p1.x), dy = Math.abs(e.p2.y - e.p1.y);
    if (dx < 0.01 && dy < 0.01) continue;
    const thick = Math.abs(Number(b.thick) || 0);
    const clipOn = b.clip === true || b.clip === 1 || b.clip === '1' || b.clip === 'true';
    const allowNum = Number(b.allow);
    const allowVal = b.allow === true ? thick : (allowNum > 1 ? allowNum : (allowNum === 1 ? thick : 0));
    const delta = (clipOn ? -thick : 0) + allowVal;
    if (dx >= dy) dH += delta; else dW += delta;
  }
  const r2 = (v) => Math.round(v * 100) / 100;
  return { blankW: r2(w + dW), blankH: r2(h + dH) };
}

function panelInfo(part) {
  const panel = panelOf(part);
  const thk = Math.abs(Number(part?.thickness || panel.thickness || 0));
  const holes = Array.isArray(panel.holes) ? panel.holes : [];
  const cuts = Array.isArray(panel.cuts) ? panel.cuts : [];
  const butts = Array.isArray(panel.butts) ? panel.butts : [];
  const plastics = Array.isArray(panel.plastics) ? panel.plastics : [];

  let holesFace = 0, holesBack = 0, holesThrough = 0, holesEnd = 0;
  for (const h of holes) {
    const side = holeSide(h, thk);
    if (side === 'top') holesFace++;
    else if (side === 'bottom') holesBack++;
    else if (side === 'side') holesEnd++;
    else holesThrough++;
  }

  let groovesFace = 0, groovesBack = 0, groovesEnd = 0;
  const grooveNames = uniq(cuts.map((cut, i) => {
    const side = cutSide(cut, thk);
    if (side === 'top') groovesFace++;
    else if (side === 'bottom') groovesBack++;
    else if (side === 'side') groovesEnd++;
    const name = clean(cut && cut.name);
    return name || `${CUT_LABEL[kindOfCut(cut)] || 'Паз'} ${i + 1}`;
  }));

  const edgeMaterials = uniq(butts.map(b => clean(b && b.mat)));
  const qty = Math.max(1, Number(part?.qty) || 1);
  const coatingFace = uniq(plastics.filter(pl => plasticSide(pl) === 'face').map(plasticName));
  const coatingBack = uniq(plastics.filter(pl => plasticSide(pl) === 'back').map(plasticName));
  const allPlastics = uniq(plastics.map(plasticName));

  // «В пласть» — все отверстия, кроме торцевых: лицевые + нелицевые +
  // сквозные. Отдельные слагаемые в параметрах спецификации не показываем.
  const holesPlate = holesFace + holesBack + holesThrough;

  return {
    holes, cuts, butts, plastics: allPlastics,
    holesPlate, holesEnd,
    groovesFace, groovesBack, groovesEnd, grooveNames,
    // длина/число кромок — ИТОГО по всем деталям позиции (для закупки кромки)
    edgeMaterials, edgeCount: butts.length * qty, edgeLength: sum(butts, b => b.length ?? b.len ?? 0) * qty,
    // part.size — ПОКАЗНОЙ (tex=2: w вдоль Y); blankDims считает геометрически
    // (w = X), поэтому на входе/выходе разворачиваем обратно к контуру.
    ...(() => {
      const s = part?.size;
      const bd = Number(panel.tex) === 2 && s
        ? blankDims(panel, { w: s.h, h: s.w })
        : blankDims(panel, s);
      return Number(panel.tex) === 2 ? { blankW: bd.blankH, blankH: bd.blankW } : bd;
    })(),
    coatingFace, coatingBack
  };
}

function valueOf(def, item) {
  try { return def.value(item); } catch { return ''; }
}

function isEmptyValue(value, def) {
  if (Array.isArray(value)) return value.length === 0;
  if (value == null) return true;
  // Ноль — тоже «нет значения»; исключение только для полей, где 0 сам
  // является содержательным кодом (лицевая сторона, направление текстуры).
  if (!def.keepZero && typeof value === 'number' && value === 0) return true;
  return String(value).trim() === '';
}

function displayValue(def, value, format) {
  const shown = def.display ? def.display(value, format) : (value == null ? '' : String(value));
  return shown == null ? '' : shown;
}

function compareValues(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const an = Number(a), bn = Number(b);
  if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
  return String(a ?? '').localeCompare(String(b ?? ''), 'ru', { numeric: true, sensitivity: 'base' });
}

function makeRows(items, defs, cfg, format, groupBy = 'none', labels = {}) {
  const selectedKeys = Array.isArray(cfg.columns) && cfg.columns.length ? cfg.columns : defs.map(def => def.key);
  const selected = selectedKeys.map(key => defs.find(def => def.key === key)).filter(Boolean);
  const titleOf = def => String(labels[def.key] || '').trim() || def.title;
  const sortDef = defs.find(def => def.key === cfg.sort) || defs.find(def => def.key === 'pos') || defs[0];

  const enriched = items.map((item, index) => {
    const values = {};
    for (const def of selected) values[def.key] = valueOf(def, item);
    values.__sort = sortDef ? valueOf(sortDef, item) : index;
    return { item, index, values };
  });
  const dir = cfg.ascending === false ? -1 : 1;
  enriched.sort((a, b) => (dir * compareValues(a.values.__sort, b.values.__sort)) || a.index - b.index);

  // Колонка выбрана, но ни в одной строке нет значения — не показываем её.
  const columns = selected.filter(def => enriched.some(entry => !isEmptyValue(entry.values[def.key], def)));

  const rows = [];
  if (groupBy === 'material') {
    const groups = new Map();
    for (const entry of enriched) {
      const mat = clean(entry.item.material) || '—';
      if (!groups.has(mat)) groups.set(mat, []);
      groups.get(mat).push(entry);
    }
    for (const [mat, entries] of groups) {
      const groupRow = [];
      groupRow.group = mat;
      rows.push(groupRow);
      for (const entry of entries) rows.push(columns.map(def => displayValue(def, entry.values[def.key], format)));
    }
  } else {
    for (const entry of enriched) rows.push(columns.map(def => displayValue(def, entry.values[def.key], format)));
  }
  return { cols: columns.map(def => ({ title: titleOf(def), align: def.align })), rows };
}

function hasContent(tree, content) {
  if (!tree) return false;
  if (Array.isArray(tree.children)) return tree.children.some(child => hasContent(child, content));
  return tree.content === content;
}

/**
 * Раскладка секций по листам ОДНИМ потоком: панели сверху, ниже — профили,
 * ниже — фурнитура. Строки секции, не влезшие на лист, продолжаются на
 * следующем; следующая секция начинается сразу после последней строки
 * предыдущей (на том же листе, если там осталось место).
 *
 * Высота строки берётся по кеглю `text.table` (шрифт таблицы может только
 * уменьшиться, поэтому оценка — сверху, таблица гарантированно влезает).
 */
function layoutSpecPages(active, format, budget) {
  const titleH = format.text.title * 1.6;
  const rowH = format.text.table * 1.6;
  const hasTable = sec => sec.table.cols.length > 0;
  const blockH = (sec, count) => titleH + (count && hasTable(sec) ? rowH * (count + 1) + 4 : 0);
  const firstRowH = sec => blockH(sec, 1);

  const pages = [];
  let page = null;
  const newPage = () => { page = { blocks: [], used: 0 }; pages.push(page); };
  const gap = () => page && page.blocks.length ? 2 : 0;

  for (const sec of active) {
    const rows = sec.table.rows;
    if (!rows.length || !hasTable(sec)) {
      if (!page || (page.blocks.length && page.used + gap() + blockH(sec, 0) > budget + 0.01)) newPage();
      const g = gap();
      page.blocks.push({ sec, rows: [], cont: false });
      page.used += g + blockH(sec, 0);
      continue;
    }
    // Секция начинается сразу после предыдущей. Если на текущем листе не
    // хватает даже на заголовок и одну строку — переносим её на следующий,
    // а не отдаём весь заранее нарезанный блок целиком.
    let i = 0;
    while (i < rows.length) {
      if (!page) newPage();
      const last = page.blocks[page.blocks.length - 1];
      if (last && last.sec === sec) {
        // В текущем блоке уже есть шапка таблицы: добавляем строку, пока
        // она помещается в бюджет листа.
        if (page.used + rowH <= budget + 0.01) {
          last.rows.push(rows[i++]);
          page.used += rowH;
          continue;
        }
      } else if (page.used + gap() + firstRowH(sec) <= budget + 0.01) {
        const g = gap();
        page.blocks.push({ sec, rows: [rows[i++]], cont: false });
        page.used += g + firstRowH(sec);
        continue;
      }
      newPage();
      const cont = i > 0;
      page.blocks.push({ sec, rows: [rows[i++]], cont });
      page.used += firstRowH(sec);
    }
  }
  return pages;
}

/**
 * Листы спецификации (может вернуться несколько листов — по объёму таблиц).
 *
 * opts.block — блок (сборочный узел): тогда в спецификацию попадают только его
 * детали, профили и фурнитура (спецификация блока).
 */
export function buildSpecSheet(doc, format, opts = {}) {
  const sheets = [];
  const s = sheetSize(format);
  const f0 = frameRect(format);
  const headerH = format.header.enabled ? format.header.height : 0;
  const titleSize = format.text.title;

  // фильтр по блоку
  let parts = doc.parts;
  let profiles = doc.profiles;
  let hardware = doc.hardware;
  const block = opts.block || null;
  if (block) {
    const posSet = new Set(block.positions);
    parts = doc.parts.filter(p => posSet.has(p.pos));
    const pu = block.profUids || new Set();
    profiles = doc.profiles.filter(p => (p.uids || []).some(u => pu.has(u)));
    const fu = block.fastUids || new Set();
    hardware = doc.hardware.filter(h => h.node && fu.has(String(h.node.uid)));
  }

  const tableCfg = format.layout?.tables?.spec || {};
  const sections = [];
  if (format.spec.panels) {
    const cfg = {
      columns: tableCfg.panelColumns,
      sort: tableCfg.panelSort ?? 'pos',
      ascending: tableCfg.panelAscending !== false
    };
    sections.push({
      content: 'spec', title: 'Спецификация на панели',
      viewTitle: 'Спецификация изделия',
      table: makeRows(parts, PANEL_DEFS, cfg, format, format.spec.groupBy || 'none', tableCfg.panelLabels),
      always: true
    });
  }
  if (format.spec.profiles && profiles.length) {
    const cfg = {
      columns: tableCfg.profileColumns,
      sort: tableCfg.profileSort ?? 'pos',
      ascending: tableCfg.profileAscending !== false
    };
    sections.push({
      content: 'specProfiles', title: 'Спецификация на профили',
      viewTitle: 'Спецификация профилей',
      table: makeRows(profiles, PROFILE_DEFS, cfg, format, 'none', tableCfg.profileLabels),
      always: false
    });
  }
  if (format.spec.hardware && hardware.length) {
    const cfg = {
      columns: tableCfg.hardwareColumns,
      sort: tableCfg.hardwareSort ?? 'name',
      ascending: tableCfg.hardwareAscending !== false
    };
    sections.push({
      content: 'specHardware', title: 'Спецификация на фурнитуру и покупные изделия',
      viewTitle: 'Спецификация фурнитуры и покупных изделий',
      table: makeRows(hardware, HARDWARE_DEFS, cfg, format, 'none', tableCfg.hardwareLabels),
      always: false
    });
  }

  // Миграция старого шаблона выполняется в layoutTreeFor; вызываем её один раз
  // до проверки, назначены ли ячейки новым сущностям контента.
  const tree = layoutTreeFor(format, 'spec');
  const active = sections.filter(section =>
    hasContent(tree, section.content) && (section.always || section.table.rows.length));
  if (!active.length) return sheets;

  const budget = f0.h - headerH - 6;
  const pages = layoutSpecPages(active, format, budget);
  // Ячейки-заглушки нужны для настройки пустых секций на глобальном
  // листе спецификации. В спецификации блока и на листах-продолжениях они
  // создавали бы пустые полосы между реальными таблицами.
  const placeholders = [];
  if (!block) {
    if (format.spec.profiles && !profiles.length) placeholders.push('specProfiles');
    if (format.spec.hardware && !hardware.length) placeholders.push('specHardware');
  }

  pages.forEach((page, pi) => {
    const scene = [];
    const f = drawFrame(scene, format);
    const editableStart = scene.length;
    const area = { x: f.x + 2, y: f.y + 2, w: f.w - 4, h: Math.max(4, f.h - 4) };
    const ranges = [];
    let y = f.y + headerH + 2;

    for (const { sec, rows, cont } of page.blocks) {
      const contentStart = scene.length;
      const contentY = y;
      let contentRight = f.x + 2;

      scene.push(text(f.x + 2, y + titleSize, cont ? sec.title + ' (продолжение)' : sec.title, {
        size: titleSize, bold: true, color: '#111'
      }));
      y += titleSize * 1.6;
      if (sec.table.cols.length && rows.length) {
        const extent = tableExtent(sec.table.cols, rows, f.w - 4, format);
        contentRight = Math.max(contentRight, f.x + 2 + extent.w);
        y += drawTable(scene, f.x + 2, y, f.w - 4, sec.table.cols, rows, format) + 4;
      }
      ranges.push({ content: sec.content, start: contentStart, end: scene.length,
        source: { x: f.x + 2, y: contentY, w: Math.max(1, contentRight - (f.x + 2)), h: Math.max(1, y - contentY) } });
      y += 2;
    }

    // штампа на листе спецификации нет
    const boxes = { content: area };
    applyLayoutTemplate(scene, boxes, 'spec', format, ranges, area, {
      editor: !!opts.editor,
      placeholderContents: placeholders
    });
    const head = page.blocks[0].sec;
    sheets.push({
      kind: 'spec',
      name: (block ? `${head.title} блока ${block.pos}` : head.title) + (pages.length > 1 ? ' ' + (pi + 1) : ''),
      title: opts.title || (block ? `${head.viewTitle} блока «${block.name}»` : head.viewTitle),
      width: s.w,
      height: s.h,
      scene,
      block: block || null,
      layoutKey: 'spec',
      editableStart,
      boxes
    });
  });

  return sheets;
}
