// tools/b3d-materials-tex.mjs — КАРТА «МАТЕРИАЛ → ТЕКСТУРА» из базы материалов Базиса.
//
// Что установлено (замером):
//   * «База материалов — 2021.FDB» — это Firebird 2.5 (системные таблицы RDB$…),
//     а не «свой формат». Клиент isql.exe + fbclient.dll поставляются вместе с Базисом:
//       C:\Program Files (x86)\BazisSoft\BazisFirebird 2.5\bin\isql.exe
//     Сервер: служба «Firebird Server - BazisSoftBuild», порт из firebird.conf
//     (RemoteServicePort = 14357), подключение localhost/14357:<путь к .FDB>.
//   * Таблицы: MATERIAL (ID_M, NAME_MAT, ARTICLE, HAS_TEXTURE, PREVIEW, TEXTURE_ORIENTATION)
//     и PARAM_TEXTURE (ID_M, NAME_TEXTURE, PARAM_1..PARAM_14, VRAY, BLENDER, HASH).
//     Связь 1:1 по ID_M; в базе 23 128 материалов, из них 540 с текстурой.
//   * NAME_TEXTURE — путь к файлу ОТНОСИТЕЛЬНО корня текстур (папка «Текстура»),
//     напр. «Текстура\венге.jpg», «LDSP\Egger\h1348_….jpg».
//   * PARAM_1 — цвет (упакованный ARGB: 0xFFFFFF = белый без текстуры),
//     PARAM_2..14 — параметры наложения текстуры (точная семантика не разобрана).
//
// Запуск:
//   node tools/b3d-materials-tex.mjs --db "<путь .FDB>" [--out public/materials.json]
//                                      [--port 14357] [--fb "<каталог Firebird>"] [--list]
//
// Пишет JSON: { "materials": { "<имя материала>": {tex, art, color, p2..p14} }, ... }

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const has = (k) => argv.includes(k);

const FB = arg('--fb', 'C:/Program Files (x86)/BazisSoft/BazisFirebird 2.5');
const DB = arg('--db', 'E:/Работа/YandexDisk/Bazis8/Учебная база материалов/База материалов — 2021.FDB');
const PORT = arg('--port', '14357');
const OUT = arg('--out', 'public/materials.json');
const ISQL = path.join(FB, 'bin', 'isql.exe');

const SEP = String.fromCharCode(31);

const SQL = `
SET LIST OFF;
SET NAMES utf8;
SELECT trim(trailing from m.NAME_MAT) || '${SEP}' || trim(trailing from coalesce(m.ARTICLE,'')) || '${SEP}' ||
       trim(trailing from coalesce(t.NAME_TEXTURE,'')) || '${SEP}' ||
       cast(t.PARAM_1 as varchar(24)) || '${SEP}' ||
       cast(t.PARAM_2 as varchar(24)) || '${SEP}' || cast(t.PARAM_3 as varchar(24)) || '${SEP}' ||
       cast(t.PARAM_4 as varchar(24)) || '${SEP}' || cast(t.PARAM_5 as varchar(24)) || '${SEP}' ||
       cast(t.PARAM_6 as varchar(24)) || '${SEP}' || cast(t.PARAM_7 as varchar(24)) || '${SEP}' ||
       cast(t.PARAM_8 as varchar(24)) || '${SEP}' || cast(t.PARAM_9 as varchar(24)) || '${SEP}' ||
       cast(t.PARAM_10 as varchar(24)) || '${SEP}' || cast(t.PARAM_11 as varchar(24)) || '${SEP}' ||
       cast(t.PARAM_12 as varchar(24)) || '${SEP}' || cast(t.PARAM_13 as varchar(24)) || '${SEP}' ||
       cast(t.PARAM_14 as varchar(24))
  FROM MATERIAL m JOIN PARAM_TEXTURE t ON m.ID_M = t.ID_M
 WHERE m.HAS_TEXTURE = 1
 ORDER BY 1;
EXIT;
`;

if (!fs.existsSync(ISQL)) {
  console.error('нет isql.exe: ' + ISQL);
  process.exit(1);
}

const sqlFile = path.join(os.tmpdir(), 'b3d-materials-tex.sql');
const outFile = path.join(os.tmpdir(), 'b3d-materials-tex.out');
fs.writeFileSync(sqlFile, SQL, 'utf8');
try { fs.rmSync(outFile, { force: true }); } catch { /* нечего удалять */ }

const env = { ...process.env, FIREBIRD: FB, ISC_PATH: path.join(FB, 'intl') };
execFileSync(ISQL, ['-user', 'SYSDBA', '-password', 'masterkey', '-i', sqlFile, '-o', outFile,
  `localhost/${PORT}:${DB}`], { env, stdio: ['ignore', 'inherit', 'inherit'] });

const raw = fs.readFileSync(outFile, 'utf8');
const rows = [];
for (const line of raw.split(/\r?\n/)) {
  const t = line.trim();
  if (!t || t.startsWith('X') || !t.includes(SEP)) continue;
  const p = t.split(SEP).map((x) => x.trim());
  if (p.length < 4) continue;
  const [name, art, tex, p1] = p;
  if (!name) continue;
  rows.push({ name, art, tex, params: p.slice(3).map((x) => (x === '' ? null : Number(x))) });
}

const materials = {};
for (const r of rows) {
  const entry = { tex: r.tex || null, art: r.art || null };
  r.params.forEach((v, i) => { if (v !== null && !Number.isNaN(v)) entry['p' + (i + 1)] = v; });
  if (!materials[r.name]) materials[r.name] = entry;
}

// --- проверка путей: корни текстур ---
// В базе пути двух видов: «Текстура\TSS\FA68.jpg» и «TSS\B073.jpg» —
// приводим к виду относительно папки «Текстура»: убираем ведущее «Текстура\».
const ROOTS = (arg('--root', 'E:/Работа/YandexDisk/Bazis8/Текстура')).split('|');
const normTex = (t) => {
  if (!t) return null;
  let p = String(t).replace(/\\/g, '/').trim();
  p = p.replace(/^\.?\/+/, '');
  p = p.replace(/^(Текстура|Текстуры)\//i, '');
  return p;
};
let ok = 0, bad = 0;
const missing = new Map();
for (const r of rows) {
  if (!r.tex) continue;
  const rel = normTex(r.tex);
  const hit = ROOTS.find((root) => fs.existsSync(path.join(root, rel)));
  if (hit) {
    ok++;
    const e = materials[r.name];
    if (e) e.file = path.join(hit, rel).replace(/\\/g, '/');
  } else {
    bad++;
    if (!missing.has(r.tex)) missing.set(r.tex, 0);
    missing.set(r.tex, missing.get(r.tex) + 1);
  }
}

const out = {
  generated: new Date().toISOString(),
  source: path.basename(DB),
  note: 'tex — путь относительно корня текстур (папка «Текстура»); p1 — цвет ARGB; p2..p14 — параметры наложения',
  count: Object.keys(materials).length,
  materials,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out, null, 1), 'utf8');

const withTex = rows.filter((r) => r.tex).length;
console.log(`материалов с текстурой: ${rows.length}, с непустым путём: ${withTex}`);
console.log(`путь найден на диске: ${ok}, не найден: ${bad}`);
if (bad) {
  const top = [...missing.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);
  console.log('  ненайденные (топ-10):');
  for (const [p, n] of top) console.log(`    ${n}× ${p}`);
}
console.log(`записано: ${OUT} (${Object.keys(materials).length} записей)`);
if (has('--list')) {
  for (const r of rows.slice(0, 25)) console.log(`  ${r.name}  →  ${r.tex || '(без файла)'}  p1=${r.params[0]}`);
}
