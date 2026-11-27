// tools/forms-harvest.mjs — сборка библиотеки форм сверления из боевых .b3d.
//
// Зачем: ключ формы (Weight крепежа) — хеш СОДЕРЖИМОГО записи формы (доказано
// диагностикой: verbatim-форма донора с родным ключом живёт в Базисе, та же
// запись с изменённым ключом/строками — мертва; синтез невозможен). Поэтому
// формы нельзя генерировать — можно только переиспользовать реальные записи
// целиком. Этот инструмент извлекает их из доноров и пишет
// src/b3d/forms-library.js (GENERATED, не править руками).
//
// Запуск:  node tools/forms-harvest.mjs [папка-или-файл ...]
// По умолчанию — папка боевых проектов (ТОЛЬКО чтение). Дубли сигнатур
// (имя + квантованные детали) схлопываются — остаётся минимальная запись;
// формы крупнее FORM_MAX_BYTES пропускаются (гигантские блобы направляющих).
// Коллизии ключей между донорами: остаётся первая (ключи — хеш содержимого,
// у разных содержимого ключи практически не сталкиваются).
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const W = 'file:///' + ROOT.replaceAll('\\', '/') + '/src/b3d/';
const { parseContainer, inflatePayload } = await import(W + 'container.js');
const { parseRecords, parsePool } = await import(W + 'records.js');
const { findFormCatalog, formInfo } = await import(W + 'forms.js');
const { catalogParts } = await import(W + 'roles.js');

const DEFAULT_DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const FORM_MAX_BYTES = 20000; // отсечка гигантских форм (блобы тел направляющих и пр.)

const args = process.argv.slice(2);
const inputs = args.length ? args : [DEFAULT_DIR];

const files = [];
for (const p of inputs) {
  const st = statSync(p);
  if (st.isDirectory()) {
    for (const f of readdirSync(p)) {
      const fp = join(p, f);
      if (statSync(fp).isFile() && f.toLowerCase().endsWith('.b3d')) files.push(fp);
    }
  } else files.push(p);
}

const q = (v) => Math.round(v * 1e6) / 1e6;

/** Верbatim-сериализация записи формы в JSON-дерево (типы b3d сохраняются). */
function encNode(rec) {
  const o = { t: rec.type };
  if (typeof rec.name === 'string' && rec.name) o.n = rec.name;
  if (rec.type === 7) o.b = Buffer.from(rec.raw).toString('base64');
  else if (rec.type === 9) o.v = String(rec.v);
  else if (rec.v !== undefined && rec.v !== null) o.v = rec.v;
  if ((rec.kids || []).length) o.k = rec.kids.map(encNode);
  return o;
}

function recSize(rec) {
  let s = 9;
  if (rec.type === 7) s += 4 + rec.raw.length;
  else if (rec.type === 6) s += 4 + (rec.v || '').length * 2;
  else if (rec.type === 4 || rec.type === 3) s += rec.type === 3 ? 1 : 4;
  else if (rec.type === 5 || rec.type === 10 || rec.type === 9) s += 8;
  for (const k of rec.kids || []) s += recSize(k);
  return s;
}

const bySig = new Map();
let donors = 0, skippedBig = 0, skippedOld = 0;
for (const path of files) {
  let forms = 0;
  try {
    const buf = new Uint8Array(readFileSync(path));
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    const { roots } = parseRecords(payload, 40000000);
    const pool = parsePool(payload);
    const cat = findFormCatalog(roots);
    if (!cat) { console.log(path.split(/[\\/]/).pop(), ': каталога форм нет'); continue; }
    for (const f of cat.kids || []) {
      const info = formInfo(f);
      if (!info || !info.key) continue;
      const parts = catalogParts(f);
      if (!parts.length) continue;
      // Layout 2026.9: у каждой детали 9 чисел — 9-е (t3) режим сверления.
      // Формы старого layout (8 чисел, без режима) Базис 2026.9 отбрасывает
      // (крепёж без габаритов) — в библиотеку не брать (диагностика 2026-11:
      // LMRF-«5x13» мертва, LERCOM-«5x13» с теми же деталями жива).
      if (!parts.every((p) => p.hasMode)) { skippedOld++; continue; }
      const size = recSize(f);
      if (size > FORM_MAX_BYTES) { skippedBig++; continue; }
      const sig = JSON.stringify([
        (info.name || '').split('\r')[0],
        parts.map((p) => [q(p.x), q(p.y), q(p.z), p.flags.map(q), q(p.r), q(p.depth), p.mode, p.hasMode ? 1 : 0]),
      ]);
      const prev = bySig.get(sig);
      if (prev) {
        // Одинаковая сигнатура ≠ одинаковое содержимое: у старого и нового
        // layout ключи разные (оба — хеш своего содержимого). Дедуп — только
        // внутри одного ключа (идентичное содержимое); ключ другой — отдельная
        // запись (диагностика 2026-11: LERCOM-«5x13» 1498796987 была схлопнута
        // с LMRF-«5x13» 1349034114, осталась мёртвая старая).
        if (prev.key === (info.key >>> 0) && prev.size <= size) continue;
      }
      bySig.set(sig, {
        key: info.key >>> 0,
        recName: pool.names[f.idx] || null,
        name: (info.name || '').split('\r')[0],
        size,
        parts: parts.map((p) => ({ x: q(p.x), y: q(p.y), z: q(p.z), flags: p.flags.map(q), r: q(p.r), depth: q(p.depth), mode: p.mode, hasMode: !!p.hasMode })),
        rec: encNode(f),
      });
      forms++;
    }
    donors++;
    console.log(path.split(/[\\/]/).pop(), ': уникальных форм +' + forms);
  } catch (e) {
    console.log(path.split(/[\\/]/).pop(), ': ОШИБКА —', e.message);
  }
}

const lib = [...bySig.values()];
const seenKeys = new Map();
const dropped = [];
for (const d of lib) {
  if (seenKeys.has(d.key)) { dropped.push(d); continue; }
  seenKeys.set(d.key, d);
}
const uniq = [...seenKeys.values()];
for (const d of dropped) console.log('коллизия ключа', d.key, ':', d.name, '— дубль отброшен');
console.log('итого: доноров', donors, '| сигнатур', lib.length, '| ключей', uniq.length,
  '| пропущено крупных форм:', skippedBig, '| старый layout (мертвы в 2026.9):', skippedOld,
  '| суммарный размер записей:', (uniq.reduce((s, x) => s + x.size, 0) / 1e6).toFixed(2), 'МБ');

const header = `// GENERATED by tools/forms-harvest.mjs — НЕ ПРАВИТЬ РУКАМИ.
// Библиотека форм сверления крепежа: verbatim-записи из боевых .b3d
// (${uniq.length} форм, доноров ${donors}). Ключ формы — хеш содержимого
// (доказано диагностикой 2026-11: verbatim-форма с родным ключом живёт,
// правка ключа/строк убивает крепёж), поэтому форма не синтезируется —
// только переиспользуется целиком. Детали сигнатуры — в src/b3d/forms-lib.js.
// Пересборка: node tools/forms-harvest.mjs
export const FORMS_LIBRARY = `;

writeFileSync(join(ROOT, 'src/b3d/forms-library.js'), header + JSON.stringify(uniq) + ';\n');
console.log('записан src/b3d/forms-library.js,', (statSync(join(ROOT, 'src/b3d/forms-library.js')).size / 1024 / 1024).toFixed(2), 'МБ');
