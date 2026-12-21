// tools/corpus-files.mjs — индекс .b3d-файлов корпуса с invalidate.
//
// Корпус — не статичная папка: файлы в «----- В РАБОТУ» динамичны (появляются
// и перемещаются в другие папки), а после перемещения в другие папки
// (2024/, 2025/, PRZ, «Отдельные проекты», АРХИВ…) статичны. Поэтому
// рекурсивный скан всего дерева CNC/- Projects выполняется НЕ при каждом
// запуске, а только когда меняется содержимое «----- В РАБОТУ»:
//
//   • индекс = отсортированный список путей всех .b3d под CORPUS_ROOT,
//     кэшируется в OS tmp (файл webviewer-corpus-index-<hash>.json,
//     вне репо — git status не pollutes, .gitignore не трогаем);
//   • при каждом вызове проверяется ТОЛЬКО fingerprint каталога
//     «----- В РАБОТУ» (mtime каталога + имена/размеры/mtime его записей —
//     дёшево, без рекурсии);
//   • fingerprint совпал с закэшированным → индекс берётся из кэша,
//     рекурсивный скан не выполняется;
//   • fingerprint изменился (файл появился/исчез/перемещён туда или из
//     «----- В РАБОТУ») ИЛИ кэша нет → рекурсивный скан дерева
//     CNC/- Projects, индекс обновляется и сохраняется в кэш.
//
// Правила детерминизма:
//   • списки всегда сортируются по полному пути;
//   • поиск по имени возвращает ВСЕ совпадения по basename (без учёта
//     регистра) — per-file тесты проверяют КАЖДУЮ найденную копию;
//   • совпадений нет → skip с причиной, а не падение;
//   • файлы «*.rebuilt.*» исключаются (пересобранные артефакты).
//
// Отладка: env CORPUS_DEBUG=1 печатает источник индекса (cached/rebuilt).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const CORPUS_ROOT = 'E:/Работа/YandexDisk/CNC/- Projects';

/** Динамичная зона корпуса — invalidate индекса считается по ней. */
export const WATCH_DIR = path.join(CORPUS_ROOT, '----- В РАБОТУ');

const CACHE_FILE = path.join(
  os.tmpdir(),
  'webviewer-corpus-index-' + createHash('sha1').update(CORPUS_ROOT).digest('hex').slice(0, 10) + '.json',
);

let memIndex = null; // кэш индекса в пределах процесса

/**
 * Fingerprint содержимого каталога watchDir: mtime каталога + отсортированный
 * список «имя:type:size:mtime» его записей (ТОЛЬКО топ-уровень, без рекурсии).
 * Изменение → файл появился/исчез/перемещён/изменён в динамичной зоне.
 */
export function watchFingerprint(watchDir = WATCH_DIR) {
  try {
    const st = fs.statSync(watchDir);
    const entries = fs.readdirSync(watchDir, { withFileTypes: true })
      .map((e) => {
        let size = 0; let mtime = 0;
        try {
          const s = fs.statSync(path.join(watchDir, e.name));
          size = s.size; mtime = Math.round(s.mtimeMs);
        } catch { /* запись исчезла между readdir и stat — игнорируем */ }
        return `${e.name}:${e.isDirectory() ? 'd' : size}:${mtime}`;
      })
      .sort();
    return `${Math.round(st.mtimeMs)}|${entries.join(';')}`;
  } catch {
    return 'MISSING';
  }
}

/** Рекурсивный скан дерева root: отсортированный список .b3d (без .rebuilt.). */
function scanTree(root) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && e.name.toLowerCase().endsWith('.b3d') && !e.name.includes('.rebuilt.')) out.push(p);
    }
  };
  walk(root);
  out.sort();
  return out;
}

function debug(msg) {
  if (process.env.CORPUS_DEBUG === '1') console.error('[corpus-files] ' + msg);
}

/**
 * Индекс .b3d корпуса (все файлы под CORPUS_ROOT, отсортированные).
 * Рекурсивный перескан — только при первом запуске без кэша или при изменении
 * fingerprint «----- В РАБОТУ»; иначе — из кэша.
 */
export function listCorpusB3d() {
  if (memIndex) return memIndex;
  const fp = watchFingerprint();
  let files = null;
  try {
    const cached = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    if (cached && cached.watch === fp && Array.isArray(cached.files)) files = cached.files;
  } catch { /* кэша нет или битый → пересобираем */ }
  if (!files) {
    debug('rebuilt: рекурсивный скан ' + CORPUS_ROOT + ' (fingerprint «----- В РАБОТУ» изменился или кэша нет)');
    files = fs.existsSync(CORPUS_ROOT) ? scanTree(CORPUS_ROOT) : [];
    try {
      fs.writeFileSync(CACHE_FILE, JSON.stringify({ watch: fp, builtAt: new Date().toISOString(), files }));
    } catch { /* кэш только оптимизация — молча пропускаем */ }
  } else {
    debug('cached: индекс из кэша (' + files.length + ' файлов), рекурсивный скан не выполнен');
  }
  memIndex = files;
  return files;
}

/** Все пути .b3d с данным именем (basename), отсортированные по полному пути. */
export function findCorpusByName(name) {
  const lower = name.toLowerCase();
  return listCorpusB3d().filter((p) => path.basename(p).toLowerCase() === lower);
}

/**
 * Полный строгий скан всего дерева корпуса — OPT-IN (env CORPUS_FULL=1).
 * В default unit suite aggregate real-corpus тесты НЕ читают всё дерево
 * (~5 мин на скан и известные parser gaps в src): они skip'ятся с причиной;
 * synthetic unit-тесты от этого не зависят. Full scan читает ВСЕ файлы из
 * индекса и НЕ скрывает parser gaps — нарушения собираются в отчёт.
 */
export function corpusFullScanEnabled() {
  return process.env.CORPUS_FULL === '1';
}
