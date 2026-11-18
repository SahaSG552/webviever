# Локальный кэш браузера (IndexedDB + OPFS)

Постоянный кэш в браузере против двух болей модуля «Скрипты»: долгого
подключения папки и долгого перечитывания перед запуском скрипта. Тот же слой
обслуживает «Недавние» и текстуры материалов.

---

## Слой store — `src/store/opfs.js`

Один интерфейс, три движка (выбор по флагам, автоматический фолбэк):

| движок | когда | байты | метаданные |
|---|---|---|---|
| `opfs` | есть OPFS (Chrome/Edge) | OPFS `/bv-cache/<имя>` | IDB `bazis-viewer-cache` |
| `idb` | приватный режим, старый браузер | блобы в IndexedDB | там же |
| `mem` | тесты/нет ни того ни другого | Map сессии | Map сессии |

API: `write/read/readSlice/remove/list/has/size/append/move/appendStream` +
`stats()` (navigator.storage.estimate) + `ensurePersisted()` +
`evict/enforceLimit` (LRU из `./lru.js`) + `kv` (общий kv той же базы) +
`clearAll()`. Записи — под Web Locks (`bv-store-w`, exclusive); чтения без
блокировки: запись атомарна (tmp + переименование), гонное чтение даёт miss, а
не порчу. Имена объектов — `saneName` (`/[^A-Za-z0-9._-]/ → '_'`), ключи
объектов — хеши путей (fnv1a-32, `src/store/hash.js`), коллизий не разруливает.

**КРИТИЧЕСКОЕ (закопано кровью):** воркер opfs-tools пишет через
`FileSystemSyncAccessHandle` — на больших файлах (~700 МБ+) `write` падает с
`QuotaExceededError: No space available`, хотя квоты хватает (10+ ГБ). Запись в
браузере идёт через РОДНОЙ `createWritable` (`nativeWrite`, чанки 8 МБ),
rename/read — через opfs-tools (`moveTo`/`createReader` с recorded «No space»
проблем нет). В тестах (нет OPFS) — путь через fake opfs-tools.

**appendStream** — один writable на серию: каждый `append` открывает/закрывает
поток и копирует контейнер (`keepExistingData`) — на 12 тыс. файлов это минуты.
`folder-snapshot` строит контейнер одним стримом. Вызывающий ОБЯЗАН вызвать
`end()` (в т.ч. по ошибке); блокировка держится до `end()`.

**Квота:** перед крупной записью — `navigator.storage.estimate()` с запасом
25 % (`QUOTA_HEADROOM`, § folder-snapshot); не хватает — папка работает без
обновления кэша (`mode: 'no-quota'`, причина в журнале, данные не тронуты).
`ensurePersisted()` вызывается перед записью — непостоянный кэш браузер может
выкинуть при давлении на диск.

## Снапшот папки скриптов — `src/scripts/folder-snapshot.js`

Боль: `runAsync` вызывает `mounts.refresh()` перед КАЖДЫМ запуском — на боевой
папке (12 033 файла / 740 МБ) это 17.1 с. Движок синхронен — файлы должны
лежать в VFS до run(), ленивой подгрузки не бывает.

Как работает: метаданные (size+mtime) обходятся без чтения содержимого
(параллельно); индекс снапшота — в IDB kv (`fsnap-<hash>`), байты — одним
контейнером в OPFS (`fscont-<hash>.bin`); неизменённые файлы — `readSlice` из
контейнера (соседние куски сливаются до 8 МБ), новые/изменённые — с диска и
дописываются в конец контейнера; дыры > 50 % — перекомпакция tmp+move.
Выкладка в VFS — строго в порядке обхода (порядок дерева скриптов!).

Замер (реальная папка 12 094 файла): первое монтирование 5.4–13 с (кэш
строится), повторное перечитывание **1.3 с — 13× против 17.1 с**. Приёмка:
`SKETCH_URL=… node tools/store.snapshot.e2e.mjs`
(mode `cache`, hits == count, < 2 c или ≥ 5×).

Инварианты: **refresh сериализуется** (мьютекс внутри folder-snapshot) —
монтирование и первый запуск могут позвать его одновременно, два параллельных
построения пользуются одним .tmp; force (`⟳` в панели, `refreshMounts(null, {force:true})`)
игнорирует индекс и перечитывает с диска (~17 с на боевой папке — это не баг).

## «Недавние» — `src/store/source-cache.js`

Байты загруженных файлов (.b3d/.model.xml) оседают в store при открытии
(`cacheSource`, hm key `src-<hash>`); переоткрытие из «Недавних» (main.js
`showRecent` → `openUploaded`) берёт байты из кэша — раньше был alert «открой
файл снова». Вытеснен LRU/очищен — alert остаётся как фолбэк. `dropSource`
вызывается при удалении записи из «Недавних».

## Текстуры материалов — `src/store/tex-cache.js` + vite texServer

`textureUrl(url)` → blob: URL: miss → `fetch` → store (`tex-<hash>`), повтор
(и после перезагрузки страницы) — из store. `applyMaterialTextures`
(src/build.js) сначала собирает уникальные URL, затем грузит blob: — сеть один
раз за сессию (замер: 1 fetch /tex/ на повторную загрузку модели, раньше — на
каждую). texServer (vite.config.js) отдаёт Last-Modified и 304 по
If-Modified-Since (сравнение по секундам — HTTP-дата без миллисекунд).

## Панель — `src/scripts/panel.js`, блок `bv-scr-cache`

Статус store (движок, занято/квота, persist), флажок «кэш папки (OPFS)»
(settings `cacheFolder`, проверяется на КАЖДОМ refresh — переключение на лету),
«Очистить кэш» (store.clearAll — только снапшот/«Недавние»/текстуры;
directory-store, modeldb и настройки не трогаются).

## Инвариант движка скриптов

НЕ трогается: все операции кэша — асинхронные и выполняются ДО `run()`
(mounts.refresh). Синхронные `readFileSync` реалма читаю виртуальную ФС, а не
OPFS. Виртуальная ФС, выкладка, порядок дерева — контракты прежние.

## Проверка

```
node --test 'tools/*.test.mjs'                       # юнит-тесты слоя
SKETCH_URL=… node tools/store.snapshot.e2e.mjs       # приёмка снапшота (боевая папка)
SKETCH_URL=… node tools/store.opfs.e2e.mjs           # реальный OPFS: переживает reload
```
