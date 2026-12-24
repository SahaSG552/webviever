// tools/materials-fdb-export.mjs — M0: актуальная база материалов Базиса → JSON.
//
// Источник: LITE_MAIN.FDB (Firebird 2.5 из поставки Базиса, порт 14357).
// Выход: public/db/materials.json
//
// ВАЖНО: isql.exe на Windows при записи в ФАЙЛ (-o) искажает кириллицу,
// а при выводе в STDOUT обрезает длинные строки. Решение: SET LIST ON
// (каждое поле на отдельной строке «ИМЯ_ПОЛЯ   значение») + чтение stdout.
// Это даёт корректный UTF-8 без обрезки.
//
// Запуск:
//   node tools/materials-fdb-export.mjs [--db PATH] [--out PATH] [--port 14357]
//                                       [--fb PATH] [--check]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const has = (k) => argv.includes(k);

const FB = arg('--fb', 'C:/Program Files (x86)/BazisSoft/BazisFirebird 2.5');
const DB = arg('--db', 'E:/Работа/YandexDisk/Bazis8/Кабанизм/#_База Материалов/LITE_MAIN.FDB');
const PORT = arg('--port', '14357');
const OUT = arg('--out', path.join(ROOT, 'public', 'db', 'materials.json'));
const ISQL = path.join(FB, 'bin', 'isql.exe');

export const MATERIAL_FIELDS = [
  'ID_M', 'ARTICLE', 'NAME', 'PRICE', 'ALT_PRICE', 'COEF_EXC', 'COEF_CUT',
  'WEIGHT', 'NOAVAIL', 'ROUND_MODE', 'MEASURE', 'ID_GRM', 'GROUP_NAME',
  'GROUP_TYPE', 'THICKNESS', 'LENGTH', 'WIDTH', 'EDGE_LABEL', 'OVERHANG',
  'ISTAPE', 'TEXTURE', 'COLOR', 'COMMENT', 'SYNC',
  'TYPE_NAME', 'HAS_TEXTURE', 'TEXTURE_ORIENTATION', 'COEF_MEASURE', 'PREVIEW',
  'PROFILE_EDGE', 'GROOVE_EDGE', 'MIN_LENGTH', 'MIN_WIDTH', 'COLOR_USE',
];

const NUM_DECIMALS = {
  PRICE: 2, COEF_EXC: 4, COEF_CUT: 4, WEIGHT: 3, ROUND_MODE: 4,
  THICKNESS: 2, LENGTH: 2, WIDTH: 2, OVERHANG: 2, COLOR: 0,
  COLOR_USE: 0, COEF_MEASURE: 4, MIN_LENGTH: 2, MIN_WIDTH: 2,
};

export const TYPE_NAMES = {
  1: 'Прочие материалы',
  2: 'Листовой и погонный материалы',
  3: 'Кромочный материал',
  4: 'Фурнитура',
};

/** SQL: SET LIST ON — каждое поле на отдельной строке «ИМЯ   значение». */
const SQL = `
SET NAMES utf8;
SET LIST ON;
SET HEADING OFF;
SELECT
  m.ID_M,
  m.ARTICLE,
  m.NAME_MAT,
  m.PRICE,
  m.COEF_EXC,
  m.COEF_EXC_CUTTING,
  m.WEIGHT,
  m.NOAVAILABLE,
  m.ROUND_MODE,
  ms.NAME_MEAS,
  m.ID_GRM,
  g.NAME_GROUP,
  g.ID_TM,
  a.THICKNESS,
  a.LENGTH,
  a.WIDTH,
  a.LABEL_EDGE,
  a.OVERHANG,
  a.ISTAPE,
  t.NAME_TEXTURE,
  m.COMMENT,
  m.SYNC_EXTERNAL,
  t2.NAME_TYPE,
  m.HAS_TEXTURE,
  m.TEXTURE_ORIENTATION,
  m.COEF_MEASURE,
  m.PREVIEW,
  a.PROFILE_EDGE,
  a.GROOVE_EDGE,
  a.MIN_LENGTH,
  a.MIN_WIDTH,
  t.PARAM_1
FROM MATERIAL m
LEFT JOIN GROUP_MATERIAL g ON g.ID_GRM = m.ID_GRM
LEFT JOIN TYPE_MATERIAL t2 ON t2.ID_TM = g.ID_TM
LEFT JOIN MATERIAL_ADVANCE a ON a.ID_M = m.ID_M
LEFT JOIN MEASURE ms ON ms.ID_MS = m.ID_MS
LEFT JOIN PARAM_TEXTURE t ON t.ID_M = m.ID_M
ORDER BY m.ID_M;
SELECT 'G' AS RECORD_TYPE, g.ID_GRM, g.NAME_GROUP, g.ENTRY, g.ID_TM
  FROM GROUP_MATERIAL g ORDER BY g.ID_GRM;
EXIT;
`;

/** Прочитать FDB через isql (SET LIST ON + stdout) → { rows, groups }. */
export function readMaterialsFdb(dbFile = DB, opts = {}) {
  const fb = opts.fb || FB;
  const port = opts.port || PORT;
  const isql = path.join(fb, 'bin', 'isql.exe');
  if (!fs.existsSync(isql)) throw new Error('нет isql.exe: ' + isql);
  if (!fs.existsSync(dbFile)) throw new Error('нет файла базы: ' + dbFile);
  const sqlFile = path.join(os.tmpdir(), 'materials-export-' + process.pid + '.sql');
  fs.writeFileSync(sqlFile, SQL, 'utf8');
  const env = { ...process.env, FIREBIRD: fb, ISC_PATH: path.join(fb, 'intl') };
  let raw;
  try {
    const result = execFileSync(isql, ['-user', 'SYSDBA', '-password', 'masterkey', '-i', sqlFile,
      `localhost/${port}:${dbFile}`], {
      env, encoding: 'buffer', stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024, // 64 МБ — полный вывод может быть большим
    });
    raw = result.toString('utf8');
  } catch (e) {
    if (e.stdout) raw = e.stdout.toString('utf8');
    else throw e;
  } finally {
    try { fs.rmSync(sqlFile, { force: true }); } catch { /* нет файла */ }
  }

  // Парсинг SET LIST ON формата:
  //   FIELD_NAME                значение
  // Пустая строка — конец записи. RECORD_TYPE='G' — группа.
  const rows = [];
  const groups = new Map();
  let current = null;
  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim()) {
      if (current) {
        if (current.RECORD_TYPE === 'G') {
          groups.set(Number(current.ID_GRM), {
            id: Number(current.ID_GRM),
            name: String(current.NAME_GROUP || '').trim(),
            entry: Number(current.ENTRY) || 0,
            type: Number(current.ID_TM) || 1,
          });
        } else {
          rows.push(current);
        }
        current = null;
      }
      continue;
    }
    // Формат: «FIELD_NAME                значение»
    const m = line.match(/^([A-Z_]+)\s{2,}(.*)$/);
    if (!m) continue;
    const [, field, value] = m;
    if (!current) current = {};
    current[field] = value.trim();
  }
  // Последняя запись
  if (current) {
    if (current.RECORD_TYPE === 'G') {
      groups.set(Number(current.ID_GRM), {
        id: Number(current.ID_GRM),
        name: String(current.NAME_GROUP || '').trim(),
        entry: Number(current.ENTRY) || 0,
        type: Number(current.ID_TM) || 1,
      });
    } else {
      rows.push(current);
    }
  }

  // Преобразуем в формат materials.json
  const iType = MATERIAL_FIELDS.indexOf('GROUP_TYPE');
  const iTypeName = MATERIAL_FIELDS.indexOf('TYPE_NAME');
  const iTape = MATERIAL_FIELDS.indexOf('ISTAPE');
  const iGroup = MATERIAL_FIELDS.indexOf('ID_GRM');
  const iTexture = MATERIAL_FIELDS.indexOf('TEXTURE');
  const iColor = MATERIAL_FIELDS.indexOf('COLOR');
  const iColorUse = MATERIAL_FIELDS.indexOf('COLOR_USE');

  const outRows = [];
  for (const r of rows) {
    if (!r.ID_M) continue;
    const row = new Array(MATERIAL_FIELDS.length).fill('');
    const set = (name, val) => {
      const i = MATERIAL_FIELDS.indexOf(name);
      if (i >= 0) row[i] = val != null ? String(val).trim() : '';
    };
    set('ID_M', r.ID_M);
    set('ARTICLE', r.ARTICLE);
    set('NAME', r.NAME_MAT);
    set('PRICE', fmtNum(r.PRICE, 2));
    set('ALT_PRICE', '');
    set('COEF_EXC', fmtNum(r.COEF_EXC, 4));
    set('COEF_CUT', fmtNum(r.COEF_EXC_CUTTING, 4));
    set('WEIGHT', fmtNum(r.WEIGHT, 3));
    set('NOAVAIL', r.NOAVAILABLE === '1' || r.NOAVAILABLE === 'true' ? '1' : '0');
    set('ROUND_MODE', fmtNum(r.ROUND_MODE, 4));
    set('MEASURE', r.NAME_MEAS);
    set('ID_GRM', r.ID_GRM);
    set('GROUP_NAME', r.NAME_GROUP);
    set('THICKNESS', fmtNum(r.THICKNESS, 2));
    set('LENGTH', fmtNum(r.LENGTH, 2));
    set('WIDTH', fmtNum(r.WIDTH, 2));
    set('EDGE_LABEL', r.LABEL_EDGE);
    set('OVERHANG', fmtNum(r.OVERHANG, 2));
    set('ISTAPE', r.ISTAPE === '1' ? '1' : '0');
    let tex = r.NAME_TEXTURE || '';
    if (tex.startsWith('ЛАЙТ\\')) tex = 'Текстура\\' + tex.slice('ЛАЙТ\\'.length);
    set('TEXTURE', tex);
    set('COLOR', fmtNum(r.PARAM_1, 0));
    set('COMMENT', r.COMMENT);
    set('SYNC', r.SYNC_EXTERNAL);
    set('TYPE_NAME', r.NAME_TYPE);
    set('HAS_TEXTURE', r.HAS_TEXTURE === '1' ? '1' : '0');
    set('TEXTURE_ORIENTATION', r.TEXTURE_ORIENTATION);
    set('COEF_MEASURE', fmtNum(r.COEF_MEASURE, 4));
    set('PREVIEW', r.PREVIEW);
    set('PROFILE_EDGE', r.PROFILE_EDGE);
    set('GROOVE_EDGE', r.GROOVE_EDGE);
    set('MIN_LENGTH', fmtNum(r.MIN_LENGTH, 2));
    set('MIN_WIDTH', fmtNum(r.MIN_WIDTH, 2));
    set('COLOR_USE', r.PARAM_1);
    outRows.push(row);
  }

  // Effective GROUP_TYPE через иерархию групп
  const effectiveGroupType = (gid) => {
    const seen = new Set();
    let cur = gid;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const g = groups.get(cur);
      if (!g) break;
      if (g.type === 2 || g.type === 3 || g.type === 4) return g.type;
      cur = g.entry;
    }
    return 1;
  };
  for (const row of outRows) {
    const gid = Number(row[iGroup]) || 0;
    const type = effectiveGroupType(gid);
    row[iType] = String(type);
    row[iTypeName] = TYPE_NAMES[type] || TYPE_NAMES[1];
    if (type !== 3) row[iTape] = '0';
  }

  // Полный путь группы через '/' (как в LM.xml)
  const groupPath = (id) => {
    const parts = [];
    const seen = new Set();
    let cur = id;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const g = groups.get(cur);
      if (!g) break;
      parts.unshift(g.name);
      cur = g.entry;
    }
    return parts.join('/');
  };
  // Группы с полными путями. Тип группы — EFFECTIVE (через иерархию),
  // а не прямой ID_TM: иначе группы вроде «06. ALVIC» с ID_TM=1, но
  // содержащие кромочные материалы, получают тип «1» вместо «3».
  const groupsList = [...groups.values()].map(g => ({
    id: String(g.id),
    name: g.name,
    entry: g.entry ? String(g.entry) : '',
    type: String(effectiveGroupType(g.id)),
    path: groupPath(g.id),
  })).sort((a, b) => Number(a.id) - Number(b.id));

  return { rows: outRows, groups: groupsList };
}

function fmtNum(v, dec) {
  if (v == null || v === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(dec) : String(v).trim();
}

/** Собрать JSON базы. */
export function buildMaterialsDb(rows, groups, meta = {}) {
  const total = rows.length;
  const price = rows.reduce((s, r) => s + (Number(r[3]) || 0), 0);
  return {
    format: 2,
    generated: new Date().toISOString(),
    source: meta.source || DB,
    stamp: `${total};${total};${price.toFixed(2)}`,
    fields: MATERIAL_FIELDS.slice(),
    rows,
    groups: groups || [],
    total,
  };
}

function main() {
  if (has('--help') || has('-h')) {
    console.log('usage: node tools/materials-fdb-export.mjs [--db PATH] [--out PATH] [--port 14357] [--fb PATH] [--check]');
    return;
  }
  const { rows, groups } = readMaterialsFdb(DB, { fb: FB, port: PORT });
  const db = buildMaterialsDb(rows, groups, { source: DB });
  if (has('--check')) {
    const byType = {};
    for (const r of rows) byType[r[13]] = (byType[r[13]] || 0) + 1;
    console.log(`Строк: ${db.total}; групп: ${groups.length}; типы: ${JSON.stringify(byType)}`);
    return;
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const json = JSON.stringify(db);
  fs.writeFileSync(OUT, json, 'utf8');
  console.log(`Записано: ${OUT} (${(json.length / 1048576).toFixed(2)} МБ, строк ${db.total}, групп ${groups.length})`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) main();
