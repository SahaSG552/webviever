// tools/furn-export.mjs — выгрузка каталога параметрической фурнитуры Базиса в JSON.
//
// Вход (формат одинаковый — контейнер Базиса БЕЗ магии BZ85, см. tools/furn-lib.mjs):
//   Fasteners.config          — каталог фурнитуры: Fasteners → Group(33) → Fastener(316)
//   «Схемы крепежа *.config»  — наборы крепежа под изделие (тот же формат)
// Иерархия записей внутри позиции Fastener:
//   Name, Elements, Color, Path, Class, Type, Thick1, Thick2, HingeOffset,
//   StartIndent{Value,Fix}, EndIndent{Value}, Table{строка{Length,FurnCount}},
//   PrimStep, AdditStep, MinWidth, MinLength, Furniture{Name,File,Size{x,y,z},ObjectCache},
//   Additional furniture{Size{x,y,z}}, Plane1/Plane2{Class,Fastener}, Plane1Holes/Plane2Holes
//
// Выход: public/furniture.json — читается src/furn/catalog.js (браузерный модуль).
//
// Запуск:
//   node tools/furn-export.mjs [--config PATH] [--schemes P1,P2] [--out PATH] [--max-mb N]
//
//   --config PATH   каталог фурнитуры (по умолчанию ../Fasteners.config от корня проекта)
//   --schemes P1,P2 файлы «схем крепежа» (ключ можно повторять)
//   --out PATH      куда писать JSON (по умолчанию public/furniture.json)
//   --max-mb N      пропускать файлы схем больше N МБ (по умолчанию 64)

import fs from 'node:fs';
import path from 'node:path';
import { parseHeader, parseRecords } from './furn-lib.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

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

/** Габарит Size{x,y,z} → {x,y,z} (null, если узла нет). */
function sizeJson(rec) {
  if (!rec) return null;
  const m = nodeMap(rec);
  return { x: num(m.x), y: num(m.y), z: num(m.z) };
}

// ─────────────────────────── извлечение данных позиции ───────────────────────────

/** Параметры позиции: только те поля, что реально есть в файле (иначе null). */
export function extractParams(node) {
  const m = nodeMap(node);
  const p = {};
  for (const f of PARAM_FIELDS) {
    if (f === 'StartIndent' || f === 'EndIndent') {
      // узел-контейнер {Value, Fix} → само значение
      p[f] = num(m[f]);
    } else if (f === 'Plane1' || f === 'Plane2' || f === 'Plane1Holes' || f === 'Plane2Holes') {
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

/** Список фурнитуры позиции: основная + дополнительная. */
export function extractFurniture(node) {
  const m = nodeMap(node);
  const out = [];
  const f = m.Furniture;
  if (f) {
    const fm = nodeMap(f);
    out.push({
      name: str(fm.Name),
      file: str(fm.File),
      size: sizeJson(fm.Size),
      cacheBytes: blobLen(fm.ObjectCache),
    });
  }
  const add = m['Additional furniture'];
  if (add) {
    const am = nodeMap(add);
    out.push({
      name: str(am.Name),
      file: str(am.File),
      size: sizeJson(am.Size),
      cacheBytes: blobLen(am.ObjectCache),
    });
  }
  return out;
}

/** Одна позиция Fastener → объект каталога. */
export function extractFastener(node, id) {
  const m = nodeMap(node);
  return {
    id,
    name: str(m.Name),
    class: num(m.Class),
    type: num(m.Type),
    params: extractParams(node),
    dims: extractDims(node),
    table: extractTable(node),
    furniture: extractFurniture(node),
  };
}

// ─────────────────────────── сборка каталога ───────────────────────────

/**
 * Разобрать один .config (каталог или схемы) и вернуть список позиций.
 * @returns {{header: object, recordCount: number, groups: Array}}
 */
export function parseConfigBuffer(buf) {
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
    const fastNodes = g.kids.filter((k) => k.name === 'Fastener');
    const fasteners = fastNodes.map((f, fi) => extractFastener(f, `g${gi}-f${fi}`));
    groups.push({
      id: `g${gi}`,
      name: str(gm.Name),
      class: num(gm.Class),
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
  const { header, recordCount, groups } = parseConfigBuffer(buf);
  const schemes = [];
  for (const g of groups) {
    g.fasteners.forEach((f, i) => {
      schemes.push({
        id: `${sourceFile}#${f.id}`,
        name: f.name,
        file: furnitureFile(g.nodes[i]),
        class: f.class,
        type: f.type,
        params: f.params,
        table: f.table,
        groupName: g.name,
        sourceFile,
      });
    });
  }
  return { header, recordCount, schemes };
}

/**
 * Собрать полный каталог: группы из основного .config + схемы из файлов схем.
 * @param {object} opts {configPath, schemePaths:[], maxBytes}
 */
export function buildCatalog(opts = {}) {
  const configPath = opts.configPath;
  if (!configPath) throw new Error('не указан путь к каталогу фурнитуры (--config)');
  const buf = fs.readFileSync(configPath);
  const parsed = parseConfigBuffer(buf);

  const groups = parsed.groups.map(g => ({
    id: g.id,
    name: g.name,
    class: g.class,
    fasteners: g.fasteners,
  }));

  const schemes = [];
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
      skipped,
    },
  };
}

// ─────────────────────────── CLI ───────────────────────────

function parseArgs(argv) {
  const out = { config: null, schemes: [], out: null, maxMb: 64, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') out.help = true;
    else if (a === '--config') out.config = argv[++i];
    else if (a === '--out') out.out = argv[++i];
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
    console.log('usage: node tools/furn-export.mjs [--config PATH] [--schemes P1,P2] [--out PATH] [--max-mb N]');
    return;
  }
  const configPath = a.config || path.resolve(ROOT, '..', 'Fasteners.config');
  if (!fs.existsSync(configPath)) {
    console.error('Каталог фурнитуры не найден: ' + configPath);
    process.exit(1);
  }
  const outPath = a.out || path.resolve(ROOT, 'public', 'furniture.json');
  const maxBytes = Number.isFinite(a.maxMb) && a.maxMb > 0 ? a.maxMb * 1048576 : 64 * 1048576;

  const cat = buildCatalog({ configPath, schemePaths: a.schemes, maxBytes });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const json = JSON.stringify(cat);
  fs.writeFileSync(outPath, json, 'utf8');

  const st = cat.stats;
  console.log(`Каталог: ${path.basename(configPath)} (${(cat.source.configSize / 1024).toFixed(0)} КБ, записей ${cat.source.records})`);
  console.log(`Групп: ${st.groups}; позиций: ${st.fasteners}; из них с параметрической таблицей: ${st.withTable} (строк таблиц: ${st.tableRows})`);
  console.log(`Схем крепежа: ${st.schemes} (с таблицей: ${st.schemesWithTable}) из файлов: ${cat.source.schemes.length ? cat.source.schemes.join(', ') : '—'}`);
  for (const s of st.skipped) console.log(`  пропущено: ${s.file} — ${s.reason}`);
  console.log(`Записано: ${outPath} (${(json.length / 1048576).toFixed(2)} МБ)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main();
}
