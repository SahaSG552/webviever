// tools/furn-export.mjs — выгрузка каталога параметрической фурнитуры Базиса в JSON.
//
// Вход (формат одинаковый — контейнер Базиса БЕЗ магии BZ85, см. tools/furn-lib.mjs):
//   Fasteners.config          — каталог фурнитуры: Fasteners → Group(57) → Fastener(500)
//   «Схемы крепежа *.config»  — наборы крепежа под изделие (тот же формат)
// Иерархия записей внутри позиции Fastener:
//   Name, Elements, Color, Path, Class, Type, Thick1, Thick2, HingeOffset,
//   StartIndent{Value,Fix}, EndIndent{Value}, Table{строка{Length,FurnCount}},
//   PrimStep, AdditStep, MinWidth, MinLength, Furniture{Name,File,Size{x,y,z},ObjectCache},
//   Additional furniture{Size{x,y,z}}, Plane1/Plane2{Class,Fastener[]}, Plane1Holes/Plane2Holes
//
// Выход: public/furniture.json — читается src/furn/catalog.js (браузерный модуль).
//
// Запуск:
//   node tools/furn-export.mjs [--config PATH] [--schemes P1,P2] [--out PATH] [--max-mb N]
//
//   --config PATH   каталог фурнитуры (по умолчанию #_Крепеж и фурнитура/Fasteners.config)
//   --schemes P1,P2 файлы «схем крепежа» (ключ можно повторять)
//   --out PATH      куда писать JSON (по умолчанию public/furniture.json)
//   --max-mb N      пропускать файлы схем больше N МБ (по умолчанию 64)

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseHeader, parseRecords } from './furn-lib.mjs';
import { buildInfo, mergeInfo, validateInfo } from '../src/furn/info.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const DEFAULT_INFO_OVERRIDES = path.resolve(ROOT, 'data', 'furniture-info.overrides.json');

/** Актуальный каталог Базиса: webviewer → AGENTS → Кабанизм → #_Крепеж и фурнитура. */
const BAZIS_ROOT = process.env.BAZIS_ROOT || 'E:/Работа/YandexDisk/Bazis8';
const DEFAULT_CONFIG_CANDIDATES = [
  process.env.FURN_CONFIG || '',
  path.resolve(BAZIS_ROOT, 'Кабанизм', '#_Крепеж и фурнитура', 'Fasteners.config'),
  path.resolve(ROOT, '..', 'Fasteners.config'),
].filter(Boolean);

/** Путь к каталогу по умолчанию: первый существующий кандидат. */
export function defaultConfigPath() {
  return DEFAULT_CONFIG_CANDIDATES.find((p) => fs.existsSync(p)) || DEFAULT_CONFIG_CANDIDATES[0];
}

/** Сдвиг «индекс записи → имя поля»: в словаре на одно ведущее имя больше. */
const NAME_OFFSET = -1;

/** Габариты позиции (как в Базисе): A/D/H/Y — основные, остальные — дополнительные. */
export const DIM_FIELDS = [
  'A', 'D', 'H', 'Y',
  'A1', 'A2', 'D1', 'D2', 'D3', 'H1', 'H2', 'H3',
  'X1', 'X2', 'X3', 'Y1', 'd1', 'd2', 'h1', 'h2', 'x2',
];

/** Поля параметров позиции (в порядке показа в модальном окне). */
export const PARAM_FIELDS = [
  'Thick1', 'Thick2', 'HingeOffset', 'PrimStep', 'AdditStep',
  'StartIndent', 'EndIndent', 'MinWidth', 'MinLength',
  'Plane1', 'Plane2', 'Plane1Holes', 'Plane2Holes',
];

// ─────────────────────────── разбор дерева записей ───────────────────────────

/** Имя поля записи по её индексу (индекс 0xFFFFFFFF — служебный, без имени). */
function nameOf(idx, fileFields) {
  if (idx === 0xffffffff) return '#FFFFFFFF';
  const i = idx + NAME_OFFSET;
  return i >= 0 && i < fileFields.length ? fileFields[i] : '#' + idx;
}

/** Первая запись с данным именем среди детей (как в furn-catalog.mjs). */
function nodeMap(node) {
  const o = Object.create(null);
  for (const k of node.kids) if (!(k.name in o)) o[k.name] = k;
  return o;
}

/** Скалярное значение записи: значение листа либо первого потомка-контейнера. */
function leaf(rec) {
  if (!rec) return null;
  const node = rec.kids.length ? rec.kids[0] : rec;
  if (!node) return null;
  if (node.type === 7) return null;          // блоб — в JSON не вставляем
  const v = node.v;
  if (typeof v === 'bigint') return Number(v);
  return v === undefined ? null : v;
}

/** Число из записи (null, если записи нет или значение не число). */
function num(rec) {
  const v = leaf(rec);
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Строка из записи (null, если записи нет или значение не строка). */
function str(rec) {
  const v = leaf(rec);
  return typeof v === 'string' ? v : null;
}

/** Нормализация части стабильного ключа: служебные CR/LF/VT → разделители. */
function keyName(value) {
  return String(value == null ? '' : value)
    .replace(/\v/g, ' ')
    .replace(/\r/g, '|')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Стабильный ключ позиции/схемы. Не зависит от порядка в каталоге
 * (`id = gX-fY` меняется при пересборке).
 */
export function stableKey(name, cls, type, sourcePath) {
  const raw = [keyName(name), cls == null ? '' : cls, type == null ? '' : type,
    keyName(sourcePath)].join('|');
  return createHash('sha1').update(raw).digest('hex').slice(0, 16);
}

/**
 * Алиасы для поиска/агента: первая строка имени + `Elements` (через \v).
 * `Elements` в Базисе — дополнительные/альтернативные имена, не состав.
 */
export function aliasesOf(name, elements) {
  const out = [];
  const seen = new Set();
  const add = (v) => {
    const text = String(v == null ? '' : v).replace(/\v/g, ' ').replace(/\s+/g, ' ').trim();
    if (!text) return;
    const k = text.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push(text);
  };
  add(String(name == null ? '' : name).split('\r')[0]);
  for (const part of String(elements == null ? '' : elements).split('\v')) {
    add(part);
    add(part.split('\r')[0]);
  }
  return out;
}

/** Источник записи: файл, путь/группа, класс группы. */
export function sourceOf(m, ctx = {}) {
  return {
    file: ctx.file || null,
    path: str(m && m.Path) || ctx.groupName || null,
    group: ctx.groupName || null,
    groupClass: ctx.groupClass != null ? ctx.groupClass : null,
  };
}

/** Число строк таблицы-блоба (для ObjectCache). */
function blobLen(rec) {
  if (!rec) return null;
  const node = rec.kids.length ? rec.kids[0] : rec;
  return node && node.type === 7 && node.raw ? node.raw.length : null;
}

/**
 * Обобщённый JSON узла-контейнера (Plane1/Plane2 и подобные).
 * Пустой узел → null; блоб → null; скаляр → значение.
 */
function nodeJson(rec, depth = 0) {
  if (!rec) return null;
  if (!rec.kids.length) {
    if (rec.type === 7) return null;
    const v = rec.v;
    if (typeof v === 'bigint') return Number(v);
    return v === undefined ? null : v;
  }
  if (depth > 5) return null;
  const o = {};
  for (const k of rec.kids) {
    const key = k.name && !k.name.startsWith('#') ? k.name : 'row';
    const v = nodeJson(k, depth + 1);
    if (key in o) {
      // одноимённые дети (бывает в строках таблицы) — не теряем: добавляем индекс
      let n = 2;
      while (key + '#' + n in o) n++;
      o[key + '#' + n] = v;
    } else o[key] = v;
  }
  return o;
}

/** Плоскость Plane1/Plane2 → {Class, fasteners:[{...}]} (порядок отверстий сохраняется). */
function planeJson(rec) {
  if (!rec) return null;
  const pm = nodeMap(rec);
  const fastNodes = (rec.kids || []).filter((k) => k.name === 'Fastener');
  return {
    Class: num(pm.Class),
    fasteners: fastNodes.map((f) => nodeJson(f) || {}),
  };
}

/** Габарит Size{x,y,z} → {x,y,z} (null, если узла нет). */
function sizeJson(rec) {
  if (!rec) return null;
  const m = nodeMap(rec);
  return { x: num(m.x), y: num(m.y), z: num(m.z) };
}

// ─────────────────────────── извлечение данных позиции ───────────────────────────

/** Булево из записи (true/1/'1'); false/0/'' → false, отсутствие → null. */
function boolOf(rec) {
  if (!rec) return null;
  // В XBS true/false — отдельные ТИПЫ записи без payload (v=null).
  if (rec.type === 2) return true;
  if (rec.type === 1) return false;
  const v = leaf(rec);
  if (v === true || v === 1 || v === '1') return true;
  if (v === false || v === 0 || v === '0') return false;
  return null;
}

/** Отступ-контейнер {Value, Fix} → {value, fix}; отсутствие → null-поля. */
function indentOf(rec) {
  if (!rec) return { value: null, fix: null };
  const m = nodeMap(rec);
  return {
    value: m.Value ? num(m.Value) : num(rec),
    fix: m.Fix ? boolOf(m.Fix) : null,
  };
}

/** Параметры позиции: только те поля, что реально есть в файле (иначе null). */
export function extractParams(node) {
  const m = nodeMap(node);
  const p = {};
  for (const f of PARAM_FIELDS) {
    if (f === 'StartIndent' || f === 'EndIndent') {
      const ind = indentOf(m[f]);
      p[f] = ind.value;
      p[f + 'Fix'] = ind.fix;
    } else if (f === 'Plane1' || f === 'Plane2') {
      p[f] = planeJson(m[f]);
    } else if (f === 'Plane1Holes' || f === 'Plane2Holes') {
      p[f] = nodeJson(m[f]);
    } else {
      p[f] = num(m[f]);
    }
  }
  return p;
}

/** Габариты позиции. */
export function extractDims(node) {
  const m = nodeMap(node);
  const d = {};
  for (const f of DIM_FIELDS) d[f] = num(m[f]);
  return d;
}

/** Таблица «длина → количество фурнитуры». Строки без FurnCount дают furnCount = null. */
export function extractTable(node) {
  const m = nodeMap(node);
  const t = m.Table;
  if (!t) return [];
  const rows = [];
  for (const row of t.kids) {
    const rm = nodeMap(row);
    const length = num(rm.Length);
    if (length === null) continue;
    rows.push({ length, furnCount: num(rm.FurnCount) });
  }
  return rows;
}

/** Компонент фурнитуры (Furniture/Additional furniture) с формой `Param`. */
function componentOf(rec, role) {
  const cm = nodeMap(rec);
  const param = cm.Param ? nodeJson(cm.Param) : null;
  return {
    role,
    name: str(cm.Name),
    class: param && param.Class != null ? param.Class : null,
    path: param && param.Path != null ? param.Path : null,
    file: str(cm.File),
    size: sizeJson(cm.Size),
    cacheBytes: blobLen(cm.ObjectCache),
    param,
  };
}

/** Список фурнитуры позиции: основная + дополнительная, с формами Param. */
export function extractFurniture(node) {
  const m = nodeMap(node);
  const out = [];
  if (m.Furniture) out.push(componentOf(m.Furniture, 'main'));
  if (m['Additional furniture']) out.push(componentOf(m['Additional furniture'], 'additional'));
  return out;
}

/** Плоскости стыка Plane1/Plane2: класс и формы Fastener. */
export function extractPlanes(node) {
  const m = nodeMap(node);
  const out = [];
  for (const key of ['Plane1', 'Plane2']) {
    const rec = m[key];
    if (!rec) continue;
    const pm = nodeMap(rec);
    const fastNodes = (rec.kids || []).filter(k => k.name === 'Fastener');
    out.push({
      plane: key,
      class: num(pm.Class),
      fasteners: fastNodes.map(f => nodeJson(f) || {}),
    });
  }
  return out;
}

/** Одна позиция Fastener → объект каталога. */
export function extractFastener(node, id, ctx = {}) {
  const m = nodeMap(node);
  const name = str(m.Name);
  const cls = num(m.Class);
  const type = num(m.Type);
  const source = sourceOf(m, ctx);
  return {
    id,
    key: stableKey(name, cls, type, source.path),
    name,
    class: cls,
    type,
    aliases: aliasesOf(name, str(m.Elements)),
    elements: str(m.Elements),
    source,
    params: extractParams(node),
    // Форма сверления простой позиции лежит прямо в Fastener (d1/d2/h/h1).
    drill: {
      d1: num(m.d1), d2: num(m.d2), h: num(m.h), h1: num(m.h1), h2: num(m.h2),
      x: num(m.x), y: num(m.y),
    },
    dims: extractDims(node),
    table: extractTable(node),
    furniture: extractFurniture(node),
    planes: extractPlanes(node),
    checkIntersection: boolOf(m.CheckIntersection),
    checkIntersectionInside: boolOf(m.CheckIntersectionInsideFurn),
  };
}

// ─────────────────────────── сборка каталога ───────────────────────────

/**
 * Разобрать один .config (каталог или схемы) и вернуть список позиций.
 * @returns {{header: object, recordCount: number, groups: Array}}
 */
export function parseConfigBuffer(buf, sourceFile = null) {
  const h = parseHeader(buf, false);
  const r = parseRecords(buf, h.fileFieldsEnd, h.fileFields, buf.length);
  for (const { rec } of r.flat) rec.name = nameOf(rec.idx, h.fileFields);
  const root = r.roots[0];
  if (!root) return { header: h, recordCount: r.count, groups: [] };

  let groupNodes = root.kids.filter((k) => k.name === 'Group');
  if (!groupNodes.length) groupNodes = root.kids;   // запасной вариант: корень = группы

  const groups = [];
  groupNodes.forEach((g, gi) => {
    const gm = nodeMap(g);
    const groupName = str(gm.Name);
    const groupClass = num(gm.Class);
    const fastNodes = g.kids.filter((k) => k.name === 'Fastener');
    const fasteners = fastNodes.map((f, fi) => extractFastener(f, `g${gi}-f${fi}`, {
      file: sourceFile, groupName, groupClass,
    }));
    groups.push({
      id: `g${gi}`,
      name: groupName,
      class: groupClass,
      source: { file: sourceFile, group: groupName, class: groupClass },
      fasteners,
      nodes: fastNodes,          // исходные узлы — нужны для схем (Furniture/File)
    });
  });
  return { header: h, recordCount: r.count, groups };
}

/** Путь к файлу фурнитуры позиции (Furniture/File) — в каталоге Базиса это относительный путь. */
function furnitureFile(node) {
  const m = nodeMap(node);
  const f = m.Furniture;
  if (!f) return null;
  return str(nodeMap(f).File);
}

/** Позиции файла-схемы → плоский список схем. */
export function parseSchemeFile(buf, sourceFile) {
  const { header, recordCount, groups } = parseConfigBuffer(buf, sourceFile);
  const schemes = [];
  for (const g of groups) {
    g.fasteners.forEach((f, i) => {
      schemes.push({
        id: `${sourceFile}#${f.id}`,
        key: stableKey(f.name, f.class, f.type, sourceFile + '#' + f.id),
        name: f.name,
        aliases: f.aliases || aliasesOf(f.name, null),
        file: furnitureFile(g.nodes[i]),
        class: f.class,
        type: f.type,
        params: f.params,
        table: f.table,
        // Состав схемы и её габариты (пробел G1, docs/agents/furniture-rules.md §5):
        // раньше эти поля терялись, и по схеме нельзя было узнать, что в неё входит.
        furniture: f.furniture,
        planes: f.planes,
        checkIntersection: f.checkIntersection,
        checkIntersectionInside: f.checkIntersectionInside,
        elements: f.elements,
        info: buildInfo(f, { groupName: g.name }),
        dims: f.dims,
        groupName: g.name,
        sourceFile,
        source: { file: sourceFile, group: g.name, groupClass: g.class },
      });
    });
  }
  return { header, recordCount, schemes };
}

/** Ключ сопоставления имён позиций: без хвостовых \r, служебный \v → пробел. */
export function normName(s) {
  if (typeof s !== 'string') return '';
  return s.replace(/\v/g, ' ').split('\r')[0].trim().toLowerCase();
}

/**
 * Ключи, по которым ищем позицию для имени «железа» схемы.
 * Имя в Базисе — «описание\rартикул», иногда с припиской «, Zn»:
 * «Конфирмат 7х50 мм, Zn» и «Конфирмат 7х50 мм» — одна и та же позиция.
 */
export function nameKeys(s) {
  const full = normName(s);
  if (!full) return [];
  const keys = [full];
  const comma = full.indexOf(',');
  if (comma > 0) {
    const head = full.slice(0, comma).trim();
    if (head) keys.push(head);
  }
  return keys;
}

/**
 * Индекс позиций каталога по имени: и по имени самой позиции, и по именам
 * её «железа» (Furniture) — схема ссылается на фурнитуру по имени.
 */
export function buildNameIndex(groups) {
  const idx = new Map();
  for (const g of groups || []) {
    for (const f of g.fasteners || []) {
      const names = [f.name, ...(f.furniture || []).map(x => x && x.name)];
      for (const n of names) {
        for (const key of nameKeys(n)) {
          if (!idx.has(key)) idx.set(key, f);
        }
      }
    }
  }
  return idx;
}

/**
 * Состав схемы: её «железо» → позиции каталога (по имени).
 * Ненайденные позиции остаются с position = null — их видно, а не теряем.
 */
export function resolveSchemePositions(scheme, index) {
  const out = [];
  for (const fu of (scheme && scheme.furniture) || []) {
    if (!fu || !fu.name) continue;          // «Additional furniture» без имени — не позиция
    let p = null;
    for (const key of nameKeys(fu.name)) {
      p = index.get(key);
      if (p) break;
    }
    out.push({
      name: fu.name,
      file: fu.file != null ? fu.file : null,
      position: p ? String(p.id) : null,
      class: p ? p.class : null,
      type: p ? p.type : null,
      dims: p && p.dims ? p.dims : null,
    });
  }
  return out;
}

/** Ручные уточнения info (необязательны): {fasteners:{key:{...}}}. */
export function loadInfoOverrides(file = DEFAULT_INFO_OVERRIDES) {
  const byKey = new Map();
  if (!file || !fs.existsSync(file)) return { path: null, count: 0, byKey };
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const map = raw && raw.fasteners && typeof raw.fasteners === 'object' ? raw.fasteners : raw;
  for (const [key, value] of Object.entries(map || {})) {
    if (key.startsWith('_') || !value || typeof value !== 'object') continue;
    byKey.set(key, value);
  }
  return { path: file, count: byKey.size, byKey };
}

/**
 * Собрать полный каталог: группы из основного .config + схемы из файлов схем.
 * @param {object} opts {configPath, schemePaths:[], maxBytes}
 */
export function buildCatalog(opts = {}) {
  const configPath = opts.configPath;
  if (!configPath) throw new Error('не указан путь к каталогу фурнитуры (--config)');
  const sourceFile = path.basename(configPath);
  const buf = fs.readFileSync(configPath);
  const parsed = parseConfigBuffer(buf, sourceFile);

  const groups = parsed.groups.map(g => ({
    id: g.id,
    name: g.name,
    class: g.class,
    source: g.source,
    fasteners: g.fasteners,
  }));

  // F2: паспорт для агента — генерируем из данных, поверх кладём overrides.
  const overrides = loadInfoOverrides(opts.infoOverridesPath);
  const infoFor = (f, groupName) => mergeInfo(buildInfo(f, { groupName }), overrides.byKey.get(f.key));
  for (const g of groups) {
    for (const f of g.fasteners) f.info = infoFor(f, g.name);
  }

  // Индекс имён позиций — для разрешения состава схем (пробел G1).
  const index = buildNameIndex(groups);

  // Схемы внутри основного каталога (class 13): состав уже есть,
  // позиции-компоненты разрешаем в каталоге и отдаём их в `schemes[]`.
  const groupSchemes = new Map();     // имя → id (для склейки двух источников схем, G8)
  const schemes = [];
  for (const g of groups) {
    for (const f of g.fasteners) {
      if (f.class !== 13) continue;
      f.positions = resolveSchemePositions(f, index);
      const key = normName(f.name);
      if (key && !groupSchemes.has(key)) groupSchemes.set(key, String(f.id));
      schemes.push({
        id: String(f.id),
        key: f.key,
        name: f.name,
        aliases: f.aliases || [],
        file: (f.furniture || []).find(x => x && x.file)?.file || null,
        class: f.class,
        type: f.type,
        params: f.params,
        dims: f.dims,
        table: f.table,
        furniture: f.furniture,
        planes: f.planes,
        checkIntersection: f.checkIntersection,
        checkIntersectionInside: f.checkIntersectionInside,
        elements: f.elements,
        info: f.info,
        positions: f.positions,
        groupName: g.name,
        sourceFile,
        source: f.source,
        duplicateOf: null,
      });
    }
  }
  const skipped = [];
  const schemeFiles = [];
  const maxBytes = opts.maxBytes ?? (64 * 1024 * 1024);

  for (const p of opts.schemePaths || []) {
    if (!p) continue;
    let st;
    try {
      st = fs.statSync(p);
    } catch {
      skipped.push({ file: p, reason: 'файл не найден' });
      continue;
    }
    if (st.size > maxBytes) {
      skipped.push({ file: p, reason: `файл больше лимита ${Math.round(maxBytes / 1048576)} МБ` });
      continue;
    }
    try {
      const sbuf = fs.readFileSync(p);
      const s = parseSchemeFile(sbuf, path.basename(p));
      for (const sc of s.schemes) {
        sc.info = infoFor(sc, sc.groupName);
        sc.positions = resolveSchemePositions(sc, index);
        // тот же схема в основном каталоге (G8: два источника схем)
        const key = normName(sc.name);
        const dup = key ? groupSchemes.get(key) : null;
        sc.duplicateOf = dup || null;
      }
      schemes.push(...s.schemes);
      schemeFiles.push({ file: p, size: st.size, schemes: s.schemes.length, records: s.recordCount });
    } catch (e) {
      skipped.push({ file: p, reason: 'ошибка разбора: ' + e.message });
    }
  }

  return {
    generated: new Date().toISOString(),
    source: {
      config: path.basename(configPath),
      configSize: buf.length,
      records: parsed.recordCount,
      schemes: schemeFiles.map(s => s.file),
      infoOverrides: overrides.path ? path.basename(overrides.path) : null,
    },
    groups,
    schemes,
    stats: {
      groups: groups.length,
      fasteners: groups.reduce((n, g) => n + g.fasteners.length, 0),
      withTable: groups.reduce((n, g) => n + g.fasteners.filter(f => f.table.length).length, 0),
      tableRows: groups.reduce((n, g) => n + g.fasteners.reduce((m, f) => m + f.table.length, 0), 0),
      schemes: schemes.length,
      schemesWithTable: schemes.filter(s => s.table.length).length,
      schemesWithFurniture: schemes.filter(s => (s.furniture || []).length).length,
      schemesResolved: schemes.filter(s => (s.positions || []).length &&
        s.positions.every(p => p.position)).length,
      schemesDuplicate: schemes.filter(s => s.duplicateOf).length,
      positionsResolved: schemes.reduce((n, s) => n + (s.positions || []).filter(p => p.position).length, 0),
      positionsTotal: schemes.reduce((n, s) => n + (s.positions || []).length, 0),
      infoOverrides: overrides.count,
      infoComplete: groups.reduce((n, g) => n + g.fasteners.filter(f => !validateInfo(f.info).length).length, 0),
      skipped,
    },
  };
}

// ─────────────────────────── CLI ───────────────────────────

function parseArgs(argv) {
  const out = { config: null, schemes: [], out: null, info: null, maxMb: 64, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--config') out.config = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--info') out.info = argv[++i];
    else if (a === '--max-mb') out.maxMb = Number(argv[++i]);
    else if (a === '--schemes') {
      const v = argv[++i] || '';
      for (const part of v.split(',')) {
        const s = part.trim();
        if (s) out.schemes.push(s);
      }
    }
  }
  return out;
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  if (a.help) {
    console.log('usage: node tools/furn-export.mjs [--config PATH] [--schemes P1,P2] [--info PATH] [--out PATH] [--max-mb N]');
    return;
  }
  const configPath = a.config || defaultConfigPath();
  if (!fs.existsSync(configPath)) {
    console.error('Каталог фурнитуры не найден: ' + configPath);
    process.exit(1);
  }
  const outPath = a.out || path.resolve(ROOT, 'public', 'furniture.json');
  const maxBytes = Number.isFinite(a.maxMb) && a.maxMb > 0 ? a.maxMb * 1048576 : 64 * 1048576;

  const cat = buildCatalog({ configPath, schemePaths: a.schemes, maxBytes, infoOverridesPath: a.info || undefined });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const json = JSON.stringify(cat);
  fs.writeFileSync(outPath, json, 'utf8');

  const st = cat.stats;
  console.log(`Каталог: ${path.basename(configPath)} (${(cat.source.configSize / 1024).toFixed(0)} КБ, записей ${cat.source.records})`);
  console.log(`Групп: ${st.groups}; позиций: ${st.fasteners}; из них с параметрической таблицей: ${st.withTable} (строк таблиц: ${st.tableRows})`);
  console.log(`Схем крепежа: ${st.schemes} (с таблицей: ${st.schemesWithTable}) из файлов: ${cat.source.schemes.length ? cat.source.schemes.join(', ') : '—'}`);
  console.log(`  состав схемы: с «железом» ${st.schemesWithFurniture}, разрешено позиций ${st.positionsResolved}/${st.positionsTotal}, схем целиком ${st.schemesResolved}`);
  console.log(`  паспорт info: ${st.infoComplete}/${st.fasteners}; ручных уточнений: ${st.infoOverrides}`);
  for (const s of st.skipped) console.log(`  пропущено: ${s.file} — ${s.reason}`);
  console.log(`Записано: ${outPath} (${(json.length / 1048576).toFixed(2)} МБ)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main();
}
