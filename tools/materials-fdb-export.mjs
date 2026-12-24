// tools/materials-fdb-export.mjs — M0: актуальная база материалов Базиса → JSON.
//
// Источник: LITE_MAIN.FDB (Firebird 2.5 из поставки Базиса, порт 14357).
// Выход: public/db/materials.json в формате, который уже читает src/materials.js:
//   { format: 2, fields: [...], rows: [[...]], total, stamp, source }
//
// Поля — как в прежнем DBConvert-снимке. Числа остаются строками (так их читает UI),
// boolean — '1'/'0'. Текстура/цвет — из PARAM_TEXTURE, кромочные — из MATERIAL_ADVANCE.
// TEXTURE нормализуется: в FDB префикс «ЛАЙТ\», в публикации — «Текстура\»
// (правило владельца: БД «Текстура\<путь>» → диск «…\Кабанизм\#_Текстуры Материалов\ЛАЙТ\<путь>»;
// см. docs/HANDOVER.md §4 п.5, коммит f830aed).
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
const SEP = String.fromCharCode(31);

export const MATERIAL_FIELDS = [
  'ID_M', 'ARTICLE', 'NAME', 'PRICE', 'ALT_PRICE', 'COEF_EXC', 'COEF_CUT',
  'WEIGHT', 'NOAVAIL', 'ROUND_MODE', 'MEASURE', 'ID_GRM', 'GROUP_NAME',
  'GROUP_TYPE', 'THICKNESS', 'LENGTH', 'WIDTH', 'EDGE_LABEL', 'OVERHANG',
  'ISTAPE', 'TEXTURE', 'COLOR', 'COMMENT', 'SYNC',
  // Поля, которые были в FDB, но терялись в старом снимке DBConvert.
  'TYPE_NAME', 'HAS_TEXTURE', 'TEXTURE_ORIENTATION', 'COEF_MEASURE', 'PREVIEW',
  'PROFILE_EDGE', 'GROOVE_EDGE', 'MIN_LENGTH', 'MIN_WIDTH', 'COLOR_USE',
];

/** Формат чисел как в прежней выгрузке UI (а не 16 знаков после точки). */
const NUM_DECIMALS = {
  PRICE: 2, COEF_EXC: 4, COEF_CUT: 4, WEIGHT: 3, ROUND_MODE: 4,
  THICKNESS: 2, LENGTH: 2, WIDTH: 2, OVERHANG: 2, COLOR: 0,
  COLOR_USE: 0, COEF_MEASURE: 4, MIN_LENGTH: 2, MIN_WIDTH: 2,
};

function fmtRow(cols) {
  return cols.map((v, i) => {
    const name = MATERIAL_FIELDS[i];
    const dec = NUM_DECIMALS[name];
    if (dec === undefined) return String(v).trim();
    if (String(v).trim() === '') return '';
    const n = Number(v);
    return Number.isFinite(n) ? n.toFixed(dec) : String(v).trim();
  });
}

/** SQL-выражение поля: trim + coalesce, чтобы NULL не съел весь ряд. */
function f(expr, cast = 'varchar(64)') {
  return `trim(trailing from coalesce(cast(${expr} as ${cast}),''))`;
}
function b(expr) {
  // Firebird 2.5: boolean-domain → '1'/'0' строкой; NULL (нет строки ADVANCE) = 0.
  return `trim(trailing from coalesce(cast(${expr} as varchar(1)),'0'))`;
}

const SQL = `
SET LIST OFF;
SET NAMES utf8;
SELECT
  ${f('m.ID_M', 'varchar(32)')} || '${SEP}' ||
  ${f('m.ARTICLE')} || '${SEP}' ||
  ${f('m.NAME_MAT', 'varchar(256)')} || '${SEP}' ||
  ${f('m.PRICE', 'varchar(32)')} || '${SEP}' ||
  '' || '${SEP}' ||
  ${f('m.COEF_EXC', 'varchar(32)')} || '${SEP}' ||
  ${f('m.COEF_EXC_CUTTING', 'varchar(32)')} || '${SEP}' ||
  ${f('m.WEIGHT', 'varchar(32)')} || '${SEP}' ||
  ${b('m.NOAVAILABLE')} || '${SEP}' ||
  ${f('m.ROUND_MODE', 'varchar(32)')} || '${SEP}' ||
  ${f('ms.NAME_MEAS', 'varchar(64)')} || '${SEP}' ||
  ${f('m.ID_GRM', 'varchar(32)')} || '${SEP}' ||
  ${f('g.NAME_GROUP', 'varchar(128)')} || '${SEP}' ||
  ${f('g.ID_TM', 'varchar(16)')} || '${SEP}' ||
  ${f('a.THICKNESS', 'varchar(32)')} || '${SEP}' ||
  ${f('a.LENGTH', 'varchar(32)')} || '${SEP}' ||
  ${f('a.WIDTH', 'varchar(32)')} || '${SEP}' ||
  ${f('a.LABEL_EDGE', 'varchar(128)')} || '${SEP}' ||
  ${f('a.OVERHANG', 'varchar(32)')} || '${SEP}' ||
  ${b('a.ISTAPE')} || '${SEP}' ||
  ${f('t.NAME_TEXTURE', 'varchar(512)')} || '${SEP}' ||
  '' || '${SEP}' ||
  ${f('m.COMMENT', 'varchar(512)')} || '${SEP}' ||
  ${f('m.SYNC_EXTERNAL', 'varchar(64)')} || '${SEP}' ||
  ${f('t2.NAME_TYPE', 'varchar(128)')} || '${SEP}' ||
  ${b('m.HAS_TEXTURE')} || '${SEP}' ||
  ${f('m.TEXTURE_ORIENTATION', 'varchar(32)')} || '${SEP}' ||
  ${f('m.COEF_MEASURE', 'varchar(32)')} || '${SEP}' ||
  ${f('m.PREVIEW', 'varchar(2500)')} || '${SEP}' ||
  ${f('a.PROFILE_EDGE', 'varchar(250)')} || '${SEP}' ||
  ${f('a.GROOVE_EDGE', 'varchar(32)')} || '${SEP}' ||
  ${f('a.MIN_LENGTH', 'varchar(32)')} || '${SEP}' ||
  ${f('a.MIN_WIDTH', 'varchar(32)')} || '${SEP}' ||
  ${f('t.PARAM_1', 'varchar(32)')}
FROM MATERIAL m
LEFT JOIN GROUP_MATERIAL g ON g.ID_GRM = m.ID_GRM
LEFT JOIN TYPE_MATERIAL t2 ON t2.ID_TM = g.ID_TM
LEFT JOIN MATERIAL_ADVANCE a ON a.ID_M = m.ID_M
LEFT JOIN MEASURE ms ON ms.ID_MS = m.ID_MS
LEFT JOIN PARAM_TEXTURE t ON t.ID_M = m.ID_M
ORDER BY m.ID_M;
SELECT 'G' || '${SEP}' || g.ID_GRM || '${SEP}' || g.NAME_GROUP || '${SEP}' || coalesce(cast(g.ENTRY as varchar(10)),'0') || '${SEP}' || g.ID_TM
  FROM GROUP_MATERIAL g ORDER BY g.ID_GRM;
EXIT;
`;

export const TYPE_NAMES = {
  1: 'Прочие материалы',
  2: 'Листовой и погонный материалы',
  3: 'Кромочный материал',
  4: 'Фурнитура',
};

/**
 * Группы материалов — дерево. ID_TM у группы может быть «своим» (лист/кромка/
 * фурнитура), а у вложенной группы — дефолтным 1. Поэтому тип материала берём
 * по ближайшему предку (включая саму группу) с содержательным типом 2/3/4;
 * иначе — «прочие» 1. Именно так Базис показывает ветки «Кромочные материалы»
 * с вложенными «10. Кромки Брамек» и т.п.
 */
export function effectiveGroupType(id, groups) {
  const seen = new Set();
  let cur = id;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const g = groups.get(cur);
    if (!g) break;
    if (g.type === 2 || g.type === 3 || g.type === 4) return g.type;
    cur = g.entry;
  }
  return 1;
}

/** Нормализация TEXTURE-пути: префикс «ЛАЙТ\» (как в FDB) → «Текстура\» (как в публикации).
 *  Остальные пути не трогаем. */
export function normalizeTexturePath(p) {
  return p.startsWith('ЛАЙТ\\') ? 'Текстура\\' + p.slice('ЛАЙТ\\'.length) : p;
}

/** Построить полный путь группы через '/' (как в LM.xml). */
export function groupPath(id, groups) {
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
}

/** Собрать массив групп с полными путями. */
export function buildGroupsList(groups) {
  const list = [];
  for (const [id, g] of groups) {
    list.push({
      id: String(g.id),
      name: g.name,
      entry: g.entry ? String(g.entry) : '',
      type: String(g.type),
      path: groupPath(id, groups),
    });
  }
  return list.sort((a, b) => Number(a.id) - Number(b.id));
}

/** Прочитать FDB через isql → { rows, groups }. */
export function readMaterialsFdb(dbFile = DB, opts = {}) {
  const fb = opts.fb || FB;
  const port = opts.port || PORT;
  const isql = path.join(fb, 'bin', 'isql.exe');
  if (!fs.existsSync(isql)) throw new Error('нет isql.exe: ' + isql);
  if (!fs.existsSync(dbFile)) throw new Error('нет файла базы: ' + dbFile);
  const sqlFile = path.join(os.tmpdir(), 'materials-export-' + process.pid + '.sql');
  const outFile = path.join(os.tmpdir(), 'materials-export-' + process.pid + '.out');
  fs.writeFileSync(sqlFile, SQL, 'utf8');
  try { fs.rmSync(outFile, { force: true }); } catch { /* нет файла */ }
  const env = { ...process.env, FIREBIRD: fb, ISC_PATH: path.join(fb, 'intl') };
  try {
    // isql.exe на Windows использует codepage консоли для чтения SQL-файла
    // и вывода. Устанавливаем UTF-8 (chcp 65001), иначе кириллица в данных
    // искажается при чтении SQL-файла (который мы пишем в UTF-8).
    const cmd = `chcp 65001 >nul && "${isql}" -user SYSDBA -password masterkey -i "${sqlFile}" -o "${outFile}" "localhost/${port}:${dbFile}"`;
    execFileSync('cmd', ['/c', cmd], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  } finally {
    try { fs.rmSync(sqlFile, { force: true }); } catch { /* нет файла */ }
  }
  const raw = fs.readFileSync(outFile, 'utf8');
  try { fs.rmSync(outFile, { force: true }); } catch { /* нет файла */ }
  const rows = [];
  const groups = new Map();
  for (const rawLine of raw.split(String.fromCharCode(10))) {
    const line = rawLine.endsWith(String.fromCharCode(13)) ? rawLine.slice(0, -1) : rawLine;
    if (!line.includes(SEP)) continue;
    const cols = line.split(SEP);
    if (cols[0] === 'G') {
      if (cols.length < 5) continue;
      groups.set(Number(cols[1]), {
        id: Number(cols[1]),
        name: String(cols[2] || '').trim(),
        entry: Number(cols[3]) || 0,
        type: Number(cols[4]) || 1,
      });
      continue;
    }
    if (cols.length < MATERIAL_FIELDS.length) continue;
    if (!cols[0]) continue;
    rows.push(fmtRow(cols.slice(0, MATERIAL_FIELDS.length)));
  }
  const iType = MATERIAL_FIELDS.indexOf('GROUP_TYPE');
  const iTypeName = MATERIAL_FIELDS.indexOf('TYPE_NAME');
  const iTape = MATERIAL_FIELDS.indexOf('ISTAPE');
  const iGroup = MATERIAL_FIELDS.indexOf('ID_GRM');
  const iTexture = MATERIAL_FIELDS.indexOf('TEXTURE');
  for (const row of rows) {
    const type = effectiveGroupType(Number(row[iGroup]), groups);
    row[iType] = String(type);
    row[iTypeName] = TYPE_NAMES[type] || TYPE_NAMES[1];
    row[iTape] = type === 3 && row[iTape] === '1' ? '1' : '0';
    row[iTexture] = normalizeTexturePath(row[iTexture]);
  }
  return { rows, groups: buildGroupsList(groups) };
}

/** Собрать JSON базы (формат публикации). */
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
    const expected = { 1: 78, 2: 2182, 3: 2120, 4: 578 };
    const bad = Object.entries(expected).filter(([k, v]) => byType[k] !== v);
    if (bad.length) {
      console.error('Расхождение по типам: ' + bad.map(([k, v]) => `${k}: ${byType[k]} != ${v}`).join(', '));
      process.exit(1);
    }
    console.log('OK: 4958 материалов, ' + groups.length + ' групп');
    return;
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const json = JSON.stringify(db);
  fs.writeFileSync(OUT, json, 'utf8');
  console.log(`Записано: ${OUT} (${(json.length / 1048576).toFixed(2)} МБ, строк ${db.total}, групп ${groups.length})`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) main();
