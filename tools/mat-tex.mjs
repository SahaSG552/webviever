#!/usr/bin/env node
// tools/mat-tex.mjs — МОСТ «МАТЕРИАЛ ПАНЕЛИ → ТЕКСТУРА/ЦВЕТ».
//
// Собирает компактную карту для браузера: нормализованное имя материала →
// {tex, color, hasTexture, source}. Источники:
//
//   --db  <file.json>  выгрузка БД материалов в формате DBConvert
//                      ({fields:[…], rows:[[…]]}) — рабочая база Базиса;
//                      поддерживается и формат {materials:{…}} (public/materials.json).
//   --fdb <file.FDB>  чтение базы напрямую через isql (Firebird 2.5 из поставки Базиса):
//                      MATERIAL ⋈ PARAM_TEXTURE по ID_M; NAME_TEXTURE — путь к файлу,
//                      PARAM_1 — ColorUse, не цвет материала.
//
// Путь к текстуре в базе относителен папки текстур, а на диске файлы лежат в других
// местах ⇒ резолвер по ИМЕНИ ФАЙЛА: сначала точное совпадение относительного пути
// в корнях, затем поиск по имени файла (регистронезависимо, по всей глубине).
// Отсутствующий файл — НОРМА: материал помечается hasTexture:false и рисуется нейтральным фолбэком.
//
// Цвет: в legacy DBConvert-снимке COLOR мог быть числом; в FDB PARAM_1 —
// ColorUse, поэтому для FDB цвет не выдумываем (null → фолбэк рендера).
//   tcolor — Delphi TColor 0x00BBGGRR (так же, как в src/materials.js и src/build.js),
//   argb   — упакованный ARGB 0xAARRGGBB (альфа-байт отбрасывается).
// Формат выбирается ключом --color-format; при величине > 0xFFFFFF определяется как argb.
//
// Запуск:
//   node tools/mat-tex.mjs [--db <json>] [--fdb <fdb>]… [--roots <p1,p2>]
//                           [--out public/materials-tex.json] [--copy public/tex]
//                           [--no-copy] [--max-copy-mb 20] [--color-format tcolor|argb|auto]
//                           [--fb <каталог Firebird>] [--port 14357]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DEFAULT_DB = 'C:/Users/User/Documents/Bazis/Scripts/bz_data/bz_materials.json';
const DEFAULT_ROOTS = [
  'E:/Работа/YandexDisk/Bazis8/Текстура',
  'E:/Работа/YandexDisk/Bazis8/Кабанизм/#_Текстуры Материалов',
];
const DEFAULT_FB = 'C:/Program Files (x86)/BazisSoft/BazisFirebird 2.5';
const DEFAULT_PORT = '14357';
const DEFAULT_OUT = 'public/materials-tex.json';
const DEFAULT_COPY = 'public/tex';
const DEFAULT_MAX_COPY_MB = 20;

const SEP = String.fromCharCode(31);
const IMG_EXT = /\.(jpe?g|png|bmp|gif|tiff?|webp)$/i;

// ─────────────────────────────────────────────────────────── общие утилиты

/** Нормализация ключа материала: trim + схлопывание пробелов + lower. */
export function normalizeName(s) {
  if (s === null || s === undefined) return '';
  return String(s)
    .replace(/\u00a0/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/** Число → #rrggbb. format: 'tcolor' (0x00BBGGRR) | 'argb' (0xAARRGGBB). */
export function colorToHex(value, format) {
  if (value === null || value === undefined || value === '') return null;
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 0) return null;
  const v = n >>> 0;
  let r, g, b;
  if (format === 'argb') {
    r = (v >> 16) & 255; g = (v >> 8) & 255; b = v & 255;
  } else {
    r = v & 255; g = (v >> 8) & 255; b = (v >> 16) & 255;
  }
  return '#' + [r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Авто-определение формата по величине: есть альфа-байт (> 0xFFFFFF) ⇒ ARGB, иначе TColor. */
export function detectColorFormat(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 0) return null;
  return n > 0xffffff ? 'argb' : 'tcolor';
}

/** Путь из базы → относительный путь (без диска, без ведущего «Текстура/»). */
export function normalizeTexPath(p) {
  if (!p) return '';
  let s = String(p).replace(/\\/g, '/').trim();
  if (!s) return '';
  s = s.replace(/^[a-zA-Z]:\//, '');
  s = s.replace(/^\/+/, '');
  s = s.replace(/^\.\//, '');
  s = s.replace(/^(Текстура|Текстуры)\//i, '');
  return s;
}

// ─────────────────────────────────────────────────────── индекс файлов текстур

/**
 * Рекурсивный обход корней: поRel — относительный путь внутри корня,
 * поBase — имя файла (для поиска по имени, когда путь в базе не совпадает).
 */
export function buildTextureIndex(roots) {
  const byRel = new Map();   // rootIdx → Map(lower(rel) → запись)
  const byBase = new Map();  // lower(имя) → [запись…]
  const rootsInfo = [];
  for (let ri = 0; ri < roots.length; ri++) {
    const root = roots[ri];
    const relMap = new Map();
    const stat = fs.existsSync(root) ? fs.statSync(root) : null;
    if (!stat || !stat.isDirectory()) {
      rootsInfo.push({ root, exists: false, files: 0 });
      byRel.set(ri, relMap);
      continue;
    }
    let count = 0;
    const walk = (dir, rel) => {
      let items = [];
      try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const it of items) {
        const abs = path.join(dir, it.name);
        const r = rel ? rel + '/' + it.name : it.name;
        if (it.isDirectory()) { walk(abs, r); continue; }
        if (!IMG_EXT.test(it.name)) continue;
        let size = 0;
        try { size = fs.statSync(abs).size; } catch { /* файл мог исчезнуть */ }
        const rec = { abs: abs.replace(/\\/g, '/'), rootIdx: ri, root, rel: r, size };
        relMap.set(r.toLowerCase(), rec);
        const k = it.name.toLowerCase();
        if (!byBase.has(k)) byBase.set(k, []);
        byBase.get(k).push(rec);
        count++;
      }
    };
    walk(root, '');
    rootsInfo.push({ root, exists: true, files: count });
    byRel.set(ri, relMap);
  }
  return { byRel, byBase, roots: rootsInfo };
}

/**
 * Резолв пути базы → файл на диске.
 * 1) точное совпадение относительного пути в корне (регистронезависимо);
 * 2) поиск по имени файла по всей глубине корней (первое совпадение).
 * Возвращает {rec, via:'path'|'name', conflicts} либо null.
 */
export function resolveTexture(texPath, index) {
  const rel = normalizeTexPath(texPath);
  if (!rel) return null;
  const lower = rel.toLowerCase();
  for (const [ri, relMap] of index.byRel) {
    const rec = relMap.get(lower);
    if (rec) return { rec, via: 'path', conflicts: 0 };
  }
  const base = path.posix.basename(lower);
  const list = index.byBase.get(base);
  if (!list || !list.length) return null;
  return { rec: list[0], via: 'name', conflicts: list.length };
}

// ──────────────────────────────────────────────────────────────── чтение БД

/**
 * Чтение JSON с авто-определением кодировки: выгрузка DBConvert может быть
 * записана в CP1251 (кириллица тогда читается как «кракозябры»).
 * Пробуем UTF-8, при негодных байтах — windows-1251.
 */
export function readJsonFile(file) {
  const buf = fs.readFileSync(file);
  const variants = [new TextDecoder('utf-8').decode(buf)];
  try { variants.push(new TextDecoder('windows-1251').decode(buf)); } catch { /* нет кодовой страницы */ }
  for (const text of variants) {
    if (text.includes('\uFFFD')) continue;
    try { return JSON.parse(text); } catch { /* не JSON — пробуем следующий вариант */ }
  }
  return JSON.parse(variants[0]);
}

/** DBConvert-выгрузка {fields, rows} → [{name, tex, color}] */
export function readDbConvert(file) {
  const j = readJsonFile(file);
  if (!Array.isArray(j.fields) || !Array.isArray(j.rows)) {
    throw new Error('не DBConvert-формат: нет fields/rows в ' + file);
  }
  const F = {};
  j.fields.forEach((f, i) => { F[String(f).toUpperCase()] = i; });
  const pick = (...names) => {
    for (const n of names) if (F[n] !== undefined) return F[n];
    return -1;
  };
  const iName = pick('NAME', 'NAME_MAT');
  const iTex = pick('TEXTURE', 'NAME_TEXTURE');
  const iColor = pick('COLOR', 'PARAM_1', 'P1');
  if (iName < 0) throw new Error('нет поля NAME/NAME_MAT в ' + file);
  const out = [];
  for (const row of j.rows) {
    if (!row) continue;
    out.push({
      name: String(row[iName] ?? '').trim(),
      tex: iTex >= 0 ? String(row[iTex] ?? '').trim() : '',
      color: iColor >= 0 ? row[iColor] : null,
    });
  }
  return out;
}

/** Выгрузка {materials:{имя:{tex,p1}}} → [{name, tex, color}] */
export function readMaterialsDump(file) {
  const j = readJsonFile(file);
  const mats = j && j.materials;
  if (!mats || typeof mats !== 'object') {
    throw new Error('не формат {materials:{…}}: ' + file);
  }
  const out = [];
  for (const [name, e] of Object.entries(mats)) {
    if (!e || typeof e !== 'object') continue;
    out.push({
      name: String(name).trim(),
      tex: String(e.tex ?? '').trim(),
      color: e.p1 !== undefined ? e.p1 : (e.color !== undefined ? e.color : null),
    });
  }
  return out;
}

/** Чтение .FDB через isql → [{name, tex, color}] */
export function readFdb(dbFile, opts = {}) {
  const FB = opts.fb || DEFAULT_FB;
  const PORT = opts.port || DEFAULT_PORT;
  const isql = path.join(FB, 'bin', 'isql.exe');
  if (!fs.existsSync(isql)) throw new Error('нет isql.exe: ' + isql);
  if (!fs.existsSync(dbFile)) throw new Error('нет файла базы: ' + dbFile);
  const sql =
    'SET LIST OFF;\n' +
    'SET NAMES utf8;\n' +
    `SELECT trim(trailing from m.NAME_MAT) || '${SEP}' || trim(trailing from coalesce(t.NAME_TEXTURE,'')) || '${SEP}' || '' || '${SEP}' || coalesce(t.PARAM_12,'') || '${SEP}' || coalesce(t.PARAM_13,'')\n` +
    '  FROM MATERIAL m LEFT JOIN PARAM_TEXTURE t ON m.ID_M = t.ID_M\n' +
    ' ORDER BY 1;\n' +
    'EXIT;\n';
  const sqlFile = path.join(os.tmpdir(), 'mat-tex-' + process.pid + '.sql');
  const outFile = path.join(os.tmpdir(), 'mat-tex-' + process.pid + '.out');
  fs.writeFileSync(sqlFile, sql, 'utf8');
  try { fs.rmSync(outFile, { force: true }); } catch { /* нечего удалять */ }
  const env = { ...process.env, FIREBIRD: FB, ISC_PATH: path.join(FB, 'intl') };
  try {
    execFileSync(isql, ['-user', 'SYSDBA', '-password', 'masterkey', '-i', sqlFile, '-o', outFile,
      `localhost/${PORT}:${dbFile}`], { env, stdio: ['ignore', 'ignore', 'pipe'] });
  } finally {
    try { fs.rmSync(sqlFile, { force: true }); } catch { /* нечего удалять */ }
  }
  const raw = fs.readFileSync(outFile, 'utf8');
  try { fs.rmSync(outFile, { force: true }); } catch { /* нечего удалять */ }
  const out = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.includes(SEP)) continue;
    const p = line.split(SEP).map((x) => x.trim());
    if (p.length < 3) continue;
    const name = p[0];
    if (!name) continue;
    // PARAM_12/PARAM_13 — размер полотна текстуры, мм (0/пусто = не задано)
    const texW = Number(p[3]) > 0 ? Number(p[3]) : null;
    const texH = Number(p[4]) > 0 ? Number(p[4]) : null;
    out.push({ name, tex: p[1] || '', color: p[2] === '' ? null : Number(p[2]), texW, texH });
  }
  return out;
}

// ──────────────────────────────────────────────────────────────── сборка мапы

/**
 * Сборка карты: {name, tex, color, source}[] → {generated, root, entries}.
 * colorFormat: 'tcolor' | 'argb' | 'auto'.
 */
export function buildMap(records, index, opts = {}) {
  const colorFormat = opts.colorFormat || 'tcolor';
  const entries = {};
  const hitByKey = new Map();   // ключ → найденный файл (для копирования)
  const stats = {
    total: 0, withTexPath: 0, foundFile: 0, missingFile: 0,
    uniqueFiles: new Set(), missingPaths: new Set(), conflicts: 0,
    viaName: 0, withColor: 0, skipped: 0, skippedNoInfo: 0, bySource: {},
  };
  for (const rec of records) {
    const key = normalizeName(rec.name);
    if (!key) { stats.skipped++; continue; }
    stats.total++;
    const src = rec.source || 'db';
    stats.bySource[src] = (stats.bySource[src] || 0) + 1;
    let hit = null;
    if (rec.tex) {
      stats.withTexPath++;
      hit = resolveTexture(rec.tex, index);
      if (hit) {
        stats.foundFile++;
        stats.uniqueFiles.add(hit.rec.abs);
        if (hit.via === 'name') stats.viaName++;
        if (hit.conflicts > 1) stats.conflicts += hit.conflicts - 1;
      } else {
        stats.missingFile++;
        stats.missingPaths.add(normalizeTexPath(rec.tex));
      }
    }
    let color = null;
    if (rec.color !== null && rec.color !== undefined && rec.color !== '') {
      const fmt = colorFormat === 'auto' ? detectColorFormat(rec.color) : colorFormat;
      color = colorToHex(rec.color, fmt);
      if (color) stats.withColor++;
    }
    // запись без текстуры и без цвета ничего не даёт вьюверу — не тащим её в мапу
    if (!rec.tex && !color) { stats.skippedNoInfo++; continue; }
    const item = {
      tex: hit ? hit.rec.abs : null,
      color: color || null,
      hasTexture: !!hit,
      source: src,
      texW: rec.texW || null,
      texH: rec.texH || null,
    };
    const prev = entries[key];
    // приоритет: запись с текстурой; из двух с текстурой — первая (порядок источников)
    if (!prev || (!prev.hasTexture && item.hasTexture)) {
      entries[key] = item;
      if (hit) hitByKey.set(key, hit.rec);
    }
  }
  return { entries, stats, hitByKey };
}

// ─────────────────────────────────────────────────────────────────────── CLI

function parseArgs(argv) {
  const args = { fdb: [], roots: null, out: DEFAULT_OUT, copy: DEFAULT_COPY, noCopy: false };
  const get = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--fdb') args.fdb.push(argv[i + 1]);
    if (argv[i] === '--no-copy') args.noCopy = true;
  }
  // Явный --fdb = единственный источник, если --db не задан: иначе старый
  // DBConvert-снимок подмешает устаревшие цвета/имена.
  args.db = get('--db', args.fdb.length ? null : DEFAULT_DB);
  const rootsArg = get('--roots', null);
  args.roots = rootsArg
    ? rootsArg.split(/[,;]/).map((s) => s.trim()).filter(Boolean)
    : DEFAULT_ROOTS.slice();
  args.out = get('--out', DEFAULT_OUT);
  args.copy = get('--copy', DEFAULT_COPY);
  args.maxCopyMb = Number(get('--max-copy-mb', String(DEFAULT_MAX_COPY_MB)));
  args.colorFormat = String(get('--color-format', 'tcolor')).toLowerCase();
  args.fb = get('--fb', DEFAULT_FB);
  args.port = get('--port', DEFAULT_PORT);
  return args;
}

function copyFiles(records, index, copyDir, outDir, maxMb) {
  // целевые пути: относительный путь внутри корня; коллизии → суффикс _1, _2…
  const targets = new Map();     // targetLower → {abs, target}
  const wanted = new Map();      // absLower → {rec, target}
  for (const rec of records) {
    const hit = resolveTexture(rec.tex, index);
    if (!hit) continue;
    const abs = hit.rec.abs;
    if (!wanted.has(abs.toLowerCase())) wanted.set(abs.toLowerCase(), { rec: hit.rec, target: null });
  }
  let total = 0;
  for (const w of wanted.values()) total += w.rec.size;
  const limit = maxMb * 1048576;
  const copy = total <= limit;
  if (copy) {
    for (const w of wanted.values()) {
      let target = w.rec.rel;
      let tl = target.toLowerCase();
      let n = 1;
      while (targets.has(tl) && targets.get(tl).abs.toLowerCase() !== w.rec.abs.toLowerCase()) {
        const dot = target.lastIndexOf('.');
        const stem = dot > 0 ? target.slice(0, dot) : target;
        const ext = dot > 0 ? target.slice(dot) : '';
        target = `${stem}_${n}${ext}`;
        tl = target.toLowerCase();
        n++;
      }
      if (!targets.has(tl)) targets.set(tl, { abs: w.rec.abs, target, size: w.rec.size });
      w.target = targets.get(tl).target;
    }
    for (const [, t] of targets) {
      const dest = path.join(copyDir, t.target);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      try { fs.copyFileSync(t.abs, dest); } catch (e) { console.error('не скопирован: ' + t.abs + ' — ' + e.message); }
    }
  }
  const prefix = (() => {
    const rel = path.relative(path.resolve(outDir), path.resolve(copyDir)).replace(/\\/g, '/');
    return rel && !rel.startsWith('..') ? rel : path.basename(copyDir);
  })();
  return { copy, total, limit, wanted, prefix, targetOf: (abs) => {
    const w = wanted.get(abs.toLowerCase());
    return w && w.target ? w.target : null;
  } };
}

function main(argv) {
  const args = parseArgs(argv);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('usage: node tools/mat-tex.mjs [--db <json>] [--fdb <fdb>]… [--roots <p1,p2>]');
    console.log('       [--out public/materials-tex.json] [--copy public/tex] [--no-copy]');
    console.log('       [--max-copy-mb 20] [--color-format tcolor|argb|auto]');
    return 0;
  }

  // ── читаем источники
  const records = [];
  if (args.db) {
    if (!fs.existsSync(args.db)) {
      console.error('нет файла выгрузки: ' + args.db);
    } else {
      const j = readJsonFile(args.db);
      const rows = Array.isArray(j.rows) ? readDbConvert(args.db) : readMaterialsDump(args.db);
      const src = Array.isArray(j.rows) ? 'db' : 'fdb';
      for (const r of rows) records.push({ ...r, source: src });
      console.log(`источник ${args.db}: ${rows.length} записей (${src})`);
    }
  }
  for (const f of args.fdb) {
    const rows = readFdb(f, { fb: args.fb, port: args.port });
    for (const r of rows) records.push({ ...r, source: 'fdb' });
    console.log(`источник ${f}: ${rows.length} записей (fdb)`);
  }
  if (!records.length) { console.error('нет ни одного источника'); return 1; }

  // ── индекс текстур
  const index = buildTextureIndex(args.roots);
  for (const r of index.roots) {
    console.log(`корень ${r.exists ? 'OK ' : 'НЕТ'} ${r.root} — файлов: ${r.files}`);
  }

  // ── карта
  const { entries, stats, hitByKey } = buildMap(records, index, { colorFormat: args.colorFormat });

  // ── копирование (или абсолютные пути)
  const outPath = path.resolve(args.out);
  const outDir = path.dirname(outPath);
  let root = '';
  let copied = 0, copiedBytes = 0;
  if (!args.noCopy) {
    const res = copyFiles(records, index, path.resolve(args.copy), outDir, args.maxCopyMb);
    if (res.copy) {
      root = res.prefix;
      const seen = new Set();
      for (const [key, e] of Object.entries(entries)) {
        if (!e.hasTexture) continue;
        const rec = hitByKey.get(key);
        const t = rec ? res.targetOf(rec.abs) : null;
        if (!t) continue;
        e.tex = root + '/' + t;
        const k = rec.abs.toLowerCase();
        if (!seen.has(k)) { seen.add(k); copied++; copiedBytes += rec.size; }
      }
      console.log(`скопировано файлов: ${copied} (${(copiedBytes / 1048576).toFixed(1)} МБ) → ${args.copy}`);
    } else {
      console.log(`ВНИМАНИЕ: объём текстур ${(res.total / 1048576).toFixed(1)} МБ > лимита ${args.maxCopyMb} МБ — копирование пропущено, в мапе абсолютные пути`);
    }
  } else {
    console.log('копирование отключено (--no-copy): в мапе абсолютные пути');
  }

  const map = { generated: new Date().toISOString(), root, entries };
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(map), 'utf8');

  // ── сводка
  const withTex = Object.values(entries).filter((e) => e.hasTexture).length;
  console.log('──────────────── сводка ────────────────');
  console.log(`материалов в карте: ${Object.keys(entries).length} (из ${stats.total} записей, пропущено без имени: ${stats.skipped})`);
  console.log(`  с путём текстуры в базе: ${stats.withTexPath}`);
  console.log(`  файл текстуры найден: ${stats.foundFile} записей, уникальных файлов: ${stats.uniqueFiles.size}`);
  console.log(`  найдено по имени файла (путь не совпал): ${stats.viaName}`);
  console.log(`  отсутствует файла: ${stats.missingFile} записей, уникальных путей: ${stats.missingPaths.size}`);
  console.log(`  конфликтов имён файлов: ${stats.conflicts}`);
  console.log(`  с цветом: ${stats.withColor}, с текстурой в итоговой карте: ${withTex}`);
  console.log(`  отброшено без текстуры и без цвета: ${stats.skippedNoInfo}`);
  console.log(`  по источникам: ${JSON.stringify(stats.bySource)}`);
  console.log(`записано: ${args.out} (${fs.statSync(outPath).size} Б), root: ${root || '(абсолютные пути)'}`);
  return 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error('ошибка: ' + (e && e.message ? e.message : e));
    process.exitCode = 1;
  }
}
