# Глубокая оптимизация: графика и OPFS

Замеры — `tools/_diag-perf.mjs` (временный) на `LERCOM1055.b3d` (621 панель,
555 крепежей, 1345 сверлений), Chrome headless/WebGL2 (SwiftShader), после
полной загрузки и устоявшегося BREP. Цифры heap — `Runtime.getHeapUsage` после
`gc()`.

## 1. 3D: что сделано

### 1.1 Текстуры: причина «памяти гигабайтами» и долгой загрузки

`applyMaterialTextures`/`applyEdgeTextures` хранили список ожидающих
`{mesh, material, tex}` в `tex.userData.waiters`. `THREE.Texture.clone()`
копирует `userData` через `JSON.parse(JSON.stringify(source.userData))`, а
`Mesh.toJSON()` сериализует всю геометрию/материал/сцену. Каждый клон
текстуры (на панель/кромку) превращался в мегабайты JSON, а результат
`JSON.parse` оставался висеть в userData клона.

Результат на `LERCOM1055`:

| | до | после |
|---|---|---|
| JS heap после загрузки | **1220 МБ** | **~50 МБ** |
| загрузка (модель на экране) | ~1.6–6 с (пик 2.3 ГБ) | ~1.5–3 с |
| повторное открытие/перезагрузка | росло в разы | стабильно |

Фикс (`src/build.js`, `src/edge-view.js`): waiters вынесены в `WeakMap` вне
`tex.userData`; на текстуре остаётся только скалярный `userData.failed`.
`tex.clone()` больше не таскает сцену.

### 1.2 Прокси одинаковых сверлений

`src/build.js → compactFastenerFrame`: вместо N невидимых мешей тел сверления
и N `LineSegments` на крепёж строится один proxy-меш (слияние цилиндров, только
позиции) + одна линия рёбер. Пары геометрий кэшируются по сигнатуре
«геометрия + локальная матрица каждого сверления», поэтому одинаковые
крепёжи делят один `BufferGeometry` (hit и edges). `userData.node` на proxy
сохранён — pick GPU/raycast работают как раньше. `buildFastenerFrame`
(контракт юнит-тестов `furn.holebody`) не менялся.

`LERCOM1055`: мешей 2018 → 1228, уникальных геометрий 1440 → 955; 1345
сверлений дают 555 proxy-мешей и 555 линий (vs 1345+555). На `perf3d-bench`
(1000 панелей, 200 крепежей × 2 сверления) — 1 уникальная геометрия
proxy-мешей на все 200 крепежей (было 200 из `EdgesGeometry`).

### 1.3 Скрытые рёбра без размножения геометрии

`src/viewstate.js → refreshMeshEdges`: вместо `dashedSegsFromEdges`
(каждое ребро разбивалось на отрезки dash/gap, в xray это миллионы вершин)
используется `LineDashedMaterial` + `lineDistance` (считается один раз на
`EdgesGeometry` в кэше). Пунктир рисует шейдер с `depthFunc = GreaterDepth`,
`depthWrite = false` — как раньше, но:
- solid и dash делят одну геометрию рёбер (нет копии dash);
- материал пунктира общий из кэша `hiddenEdgeMats` (раньше новый
  `LineBasicMaterial` на каждый меш и каждое переключение режима);
- `EdgesGeometry` по-прежнему кэшируется по uuid исходной геометрии.

Видимость НЕ скрывается: видимые рёбра — solid-линия, скрытые — пунктир
`GreaterDepth`. `LERCOM1055` в xray/tech: 621 dash-слой с общим `lineDistance`,
ошибок нет.

### 1.4 Препроход рентгена: слои вместо обхода сцены каждый кадр

Раньше `renderFrame` в рентгене/ч-б на КАЖДЫЙ кадр обходил `modelGroup`,
скрывал `isLine`/`holeBody`/оверлеи и всех детей сцены кроме модели, затем
возвращал видимость. Теперь:
- `src/render-layers.js` (`PREPASS_LAYER = 2`) — меши-тела помечаются при
  сборке (`build.js → markDepthMeshes`, `buildFurnitureMesh`, `buildEdgeLayer`,
  CSG-результат);
- препроход рендерит сцену с `camera.layers.set(PREPASS_LAYER)` и
  `scene.overrideMaterial = depthPrepassMat` — в z-буфер попадают только
  тела; линии, `holeBody`, `fastenerAnchor`, `op`, `issue`, ручки и оверлеи
  не пишут глубину без `visible`-трюков и без traverse;
- технический (ч/б) режим: заливка непрозрачная и сама пишет глубину ⇒
  второй `render` не нужен, один проход вместо двух;
- рёбра/пунктир получили `matrixAutoUpdate = false` (единичный локальный
  трансформ) — `scene.updateMatrixWorld` не пересобирает матрицы сотен линий
  на каждом кадре.

## 2. OPFS: что изменено и где слабые места

Изменено (`src/store/opfs.js`, `src/scripts/folder-snapshot.js`,
`src/scripts/mount.js`):
- **кэш дескрипторов OPFS** (`nativeDir`, `nativeHandle`): чтения/записи не
  делают `getDirectoryHandle+getFileHandle` каждый раз; инвалидация — на
  write/remove/move;
- **батч `readSlices`**: снапшот папки читает все куски окна-контейнера из
  ОДНОГО `File` (один handle на пачку) через `store.readSlices`; fallback для
  IDB/mem сохранён;
- **нативные `size`/`remove`** без RPC воркера opfs-tools (нативный
  `removeEntry`, `getFile().size`);
- `store.move` читает метаданные точечно (`idbGet`), а не полным сканом
  `records()` всех записей IDB;
- `mounts.unmount` снимает файлы папки с виртуальной ФС и из `dirty` —
  раньше 700+ МБ байтов оставались в heap после «Забыть»/смены папки
  скриптов.

Оставшиеся слабые места (профессиональный ориентир — chunked object store с
манифестом, как в OPFS-кэшах/PWA-хранилищах):
1. **Один append-only контейнер**: `appendStream` использует
   `createWritable({ keepExistingData: true })` — при открытии Chromium
   копирует весь существующий файл в swap; на контейнере 740 МБ любая дописка
   ⇒ копия 740 МБ. Апгрейд: сегментированный контейнер (сегменты 32–64 МБ,
   в индексе `segment` + `off/len`; дописка трогает последний сегмент) или
   dedicate-worker с `FileSystemSyncAccessHandle` (там без swap, но писать
   надо осознанно: на >700 МБ есть риск QuotaExceeded, см. §store-cache).
2. **VFS полностью в памяти**: синхронный движок скриптов требует байты в
   RAM (`src/scripts/fs.js` entries Map), поэтому папка на 740 МБ = ~740 МБ
   heap при первом запуске после reload (OPFS ускоряет чтение, но не
   устраняет материализацию). Варианты: общий арена-буфер для чанков (без
   копий), сжатие крупных бинарников с синхронным decode на `readFileSync`,
   либо предзагрузка только файлов под `scriptParams/access` (риск для
   динамических путей).
3. **Индекс папки одним JSON-документом в IDB**: 12k записей переписываются
   целиком при любом изменении. Профессиональнее — по одной записи/чанку
   манифеста (incremental put/delete в одной транзакции), плюс `enforceLimit`
   после ВСЕХ записей (сейчас только после снапшота папки), а бюджет LRU
   считать из `navigator.storage.estimate()` (сейчас дефолт 900 МБ фикс.).
4. **Обход метаданных перед каждым запуском** (`maxAge: 0`) — `getFile()` на
   каждый файл (12k файлов ≈ 0.7 с). FileSystemObserver уже есть для фоновых
   событий; можно доверять ему на Chromium (сверка по таймеру), оставляя
   полный обход как fallback.
5. **Нет контент-дедупликации**: одинаковые файлы в разных папках хранятся
   дважды; content-addressed chunks (sha-256/fnv блока) дали бы дедуп и
   безопасное переиспользование между версиями.
6. `write` использует tmp + `opfs-tools.moveTo` (воркер/чтение-запись). При
   наличии нативного `FileSystemFileHandle.move()` стоит перейти на него.

## 3. MEBCOM1169.b3d: «завис BREP на 10/281» и 100 % CPU (2026-12-25)

Воспроизведено в браузере (headless WebGL2/SwiftShader, файл 78.9 МБ, 281 панель,
2048 крепежей, 84 `importmesh`):

1. **Главная причина зависания — не BREP-воркер, а рендер текстур.**
   `applyMaterialTextures`/`applyEdgeTextures` делали `tex.clone()` на КАЖДЫЙ
   меш: 1204 кромочные полосы + 240 панелей = **1444 Texture-объекта на 3
   источника** (1204 копии полотна 2070×2800). На первом кадре главный поток
   застревал в `generateMipmaps` (`WebGPURenderer` → WebGL-бэкенд):
   `Debugger.pause` показал стек `renderFrame → render → _renderScene →
   _renderObjectDirect → updateTexture → generateMipmaps` — десятки секунд
   CPU и десятки ГБ данных. Пока главный поток заблокирован, `await brepMesh`
   не может обработать ответ воркера — прогресс замирает на 10/281.
   **Фикс:** общие клоны текстур по ключу `(url, tileW/H, rotation)` в
   `build.js` и `(url, texW/H)` в `edge-view.js`; `disposeSubtreeMaterials` не
   disposing общие карты (`userData.shared`). Замер: текстур-объектов
   1444 → 4 (3 источника); рендер не блокирует UI; BREP идёт до конца.
2. **Пик CPU при загрузке — `nodeSignature`.** 84 узла `importmesh` содержат
   `body.tris/norms/edgesSeg` (~590 МБ чисел в JSON). `nodeSignature` делал
   `JSON.stringify(own)` и при загрузке съедал **10.3 с CPU** (из 11 с сборки
   сцены), причём `stampSceneSignatures` считал одну и ту же подпись несколько
   раз на один узел (группа + меш + кромки). **Фикс:** большие числовые
   массивы (TypedArray / >1000 чисел) сворачиваются в короткий хеш
   (длина + 128 сэмплов + концы), подписи кэшируются на узел в рамках
   `stampSceneSignatures`. Замер: сборка сцены 10.9 с → 0.8 с, загрузка файла
   18 с → 4.5 с.
3. **Сам BREP** без блокировки рендера проходит 281 панель за ~19 с
   (без рендера) / ~33 с (с программным рендером), ~70–120 мс/панель,
   24–26 ошибок на панелях — воркер не зависает; упор именно в блокировку
   главного потока текстурами.

## 4. Дальше по графике (после текущего шага)

- Текстуры: на `LERCOM1055` 638 материалов/клонов `Texture` на 45 источников
  (кромочные полосы создают материал+клон на каждую полосу). Кэш
  `tex2`/материала по `(url, tileW, tileH, rot)` и общий материал для
  кромочных полос с одинаковым материалом — меньше объектов/состояний
  (нужно учесть per-mesh `techMap`/wire-перекраску в `viewstate` —
  copy-on-write).
- Батчинг (`BatchedMesh`/`InstancedMesh`) панелей — не делали: рёбра
  фурнитуры сняты постоянным батчингом (§3.3), но остаются 1049 вызовов
  базового слоя чертежа, 235 якорей, ~1194 меша; для панелей понадобится
  реестр uid→instance и id-цвета в `pickgpu`.
- KTX2/Basis для текстур — меньше VRAM на больших моделях.
- `xrayFacets` периодически собирает все узлы сцены (`collectSceneNodes`) для
  подписи состава; можно инкрементально обновлять подпись по событиям
  видимости/пересборки.
- `nodeSignature`/`stampSceneSignatures` сериализуют `JSON.stringify` каждого
  узла при загрузке (≈16 МБ аллокаций на LERCOM) — заменить на лёгкую
  подпись по полям/версии.

## Проверка

`npx vite build`; `node --test tools/viewstate.test.mjs
tools/furn.holebody.test.mjs tools/furn.mesh.test.mjs
tools/store.snapshot.test.mjs`; `node tools/perf3d-bench.mjs`.

## 3.1 Кромки: покрытие торцов вместо полос (2026-12-25)

Отдельные меши-полосы кромок удалены: торцы панели красятся/текстурируются
группами материалов на самой геометрии панели (`edge-view.js`: классификация
треугольников по контуру, UV торцов, общие материалы/текстуры, группы
`material[]`, `triEdge` для пикинга). Кисть, ПКМ-меню и `edgeAt` работают
через `faceIndex` панельного меша; данные `panel.butts` и сохранение
XML/.b3d не тронуты.

`perf3d-bench` (1000 панелей): meshes 5400 → 1200, uniqueGeometries
5201 → 1002, raycast 10.8 → 0.5 мс. MEBCOM1169: 281 панель / 1222 торца,
0 полос-объектов, 0 ошибок; текстуры кромок 3 источника на 281 панель.

## 3.2 BREP MEBCOM1169: кэш, микроразрывы, ошибки (2026-12-25)

Причина высокой загрузки CPU/долгого открытия — smlibwasm на 254 панелях с
отверстиями/пазами (3115 отверстий, 88 пазов), не three.js. Сделано:

- панели без отверстий/пазов (27 из 281) не гоняются через BREP: черновой
  `ExtrudeGeometry` по контуру уже точен, панель запоминается `rememberPanel`;
- персистентный кэш тесселляции `brep-panel-v1:*` (IndexedDB/OPFS kv, LRU 80 МБ):
  повторное открытие MEBCOM1169 24 с → 2 с;
- обход фоновой сборки при действиях пользователя (`pointerdown`/`wheel`/`keydown`,
  350 мс);
- микроразрывы контуров B3D (~5e-5 мм) сшиваются в `wireOfChain` (замыкание
  последний→первый); заодно исправлен `holes.map(wireOfChain)` — индекс массива
  попадал в параметр `close` и первая дырка оставалась незамкнутой;
- пазы проверяются `saneCut` (молчаливый `volume=0` от ядра → следующая попытка
  `CUT_TRIES`, последняя — без выхода профиля за пласть).

Итог на MEBCOM1169: 281/281 панель, 0 ошибок BREP; `appErrors` сбрасывается на
новой модели (раньше статус копил 60 ошибок за сессию).

## 3.3 Интерактив MEBCOM1169: батчинг рёбер фурнитуры, WebGPU-настройки, пустой canvas (2026-12-25)

Железо: Intel Arc 140T (WebGL2 — ANGLE D3D11, WebGPU — Intel xe-lpg), 1600×950,
`bv.fast=0`, 281 панель / 2048 крепежей. Замеры должны идти с реальной орбитой:
drag стартует по панели и проверяется смена `camera.position`. Ранние цифры
«60 fps» были недействительны — drag в тесте попадал в окно «Скрипты» или на
пустое место (рамка выбора), камера не вращалась.

Атрибуция (WebGL2, fast off): 3242 Mesh + 3181 LineSegments; shade **4466**
вызовов, xray **6523**. 1813 `furnitureEdge` + 235 якорей, базовый слой чертежа
`draftBase` 1049 (`limits`/`line3d`, виден всегда by design), панели 281,
extrusion 637, csg 76, importmesh 84+84, остальное ~116. Упор — CPU draw calls;
на HiDPI добавляется fill-rate (DPR1.5 заметно утяжеляет кадр у обоих
бэкендов; прежнее «DPR не важен» неверно).

LOD-скрытие линий на время жеста проверено, но **отклонено**: требование
владельца — не скрывать объекты/линии при орбите; код LOD удалён (`f750372`),
`setGestureDetail` не возвращать.

Сделано — постоянный батчинг **без скрытия**:
- **`src/furn/line-batch.js`**: все видимые `LineSegments` с
  `userData.furnitureEdge` сливаются в один `LineSegments` на материал под
  `modelGroup` (`furniture-lines-batch`, 3 материала на MEBCOM1169). Исходники
  остаются в дереве и сцене (их `visible`/материалы/трансформы — источник
  истины), но не рисуются: переведены на служебный слой 5 (камера и raycast
  работают по слою 0), батч — на слой 0 с `raycast=()=>{}`. Позиции батча — в
  координатах `modelGroup`; при сдвиге узла (`syncNodeTransform`) обновляются
  только изменившиеся диапазоны (`markFurnitureLinesMoved`), при структурных
  правках/видимости батч пересобирается лениво в начале кадра
  (`updateFurnitureLineBatches`). Хуки: `buildNode`, `rebuildNodeInPlace`,
  `dropSubtree`, `syncNodeTransform`, `renderFrame`. Видимость источников и
  `panel.butts`/XML/`.b3d` не затронуты. Итог MEBCOM1169 (fast off):
  1813 источников → 3 вызова; WebGL2 shade **4466→2656**, xray **6523→4713**.
  `renderer.info.render.calls` у WebGPURenderer считает иначе (~800–1200) — с
  WebGL-цифрами напрямую не сравним.
- **Убран пиксельный жест WebGL2** (`controls start/end → setPixelRatio(1)/
  обратно`). На HiDPI (DPR>1) смена pixelRatio на старте/конце орбиты оставляла
  пустой холст после орбиты (воспроизведено deviceScaleFactor=1.5, fast off;
  до удаления — пусто, после — canvas виден до/во время/после жеста и на
  WebGL2, и на WebGPU). On-demand рендер и `markRenderDirty` сохранены.
- **WebGPU-настройки** (`src/app/state.js`): у `WebGPURenderer` по умолчанию
  `alpha=true` (прозрачный premultiplied-канвас) и `outputBufferType=
  HalfFloatType` (output-конверсия sRGB идёт отдельным проходом через
  RGBA16F-таргет). Переданы `alpha:false` и `outputBufferType:
  UnsignedByteType` (RGBA8-таргет; для плоского рендера
  `toneMapping=NoToneMapping` разницы по картинке нет). Дало заметное ускорение
  WebGPU (в первых замерах p50 CPU кадра shade ~38→22 мс, xray ~74→48 мс; но
  разброс между прогонами большой). Проверка реального адаптера и
  `r.backend.isWebGPUBackend === true` оставлена; `adapter` в конструкторе
  WebGPUBackend игнорирует (сам запрашивает adapter с `featureLevel:
  compatibility` и всеми features — на этом GPU compat=false, samples=4), наш
  adapter нужен для проверки «не софтовый». WebGPU по умолчанию оставлен (как
  было в проекте), WebGL2 — `?backend=webgl`/`bv.backend=webgl` или кнопкой в
  «Диагностике». По контрольному циклу (камера вращается каждый rAF, fast off)
  WebGL2 DPR1 shade ~15–25 мс CPU/кадр, xray ~38–60 мс; WebGPU после настройки
  ~22–39 мс shade, ~48–79 мс xray; DPR1.5 — WebGL2 ~24/51 мс, WebGPU ~34/80 мс.
  То есть **WebGPU в этом three@0.186/INTEL-сценарии не быстрее WebGL2**
  (NodeMaterial/TSL-путь и дополнительный output-проход платные; WebGLRenderer
  пишет sRGB инлайном), но после настройки сопоставим; до 60 fps в xray/large
  shade не доведено — остаются 1049 draftBase, 235 якорей и ~1194 меша.
- **Даблклик панели в 2D-скетч**: `syncPickThresholds()` раздувает
  `Line.threshold` (~6px), и габаритные рамки перехватывали луч раньше меша
  панели; обработчик `dblclick` берёт только `isMesh && face &&
  userData.node.panel && isShown`. Проверено: двойной клик по панели 48828
  открывает скетч.

Гипотезы другого агента (статус):
- *TSL depth/dash, native dashed lines*: в xray скрытые рёбра — один
  `LineDashedMaterial` с `lineDistance` на геометрию (уже сделано §1.3);
  основной расход — не шейдер пунктира, а число вызовов линий и мешей.
- *KTX2/Basis*: в MEBCOM1169 всего 4 уникальных материала-текстуры (общие
  клоны `texCloneCache`/`edgeTexCloneCache` уже сделаны в §3.2) — VRAM не узкое
  место; для больших каталогов остаётся кандидатом.
- *`compileAsync`*: может убрать первый хитч при появлении новых материалов,
  на стабильный FPS орбиты не влияет (но на WebGPU первый показ материалов —
  реальные хитчи).
- *Shared texture/material variants*: текстуры уже общие (4 источника);
  варианты материалов по состояниям (shade/edges/xray/selection) — переключение
  режима, не покадровый расход.
- *Батчинг остальных линий*: якоря без сверлений (235) не трогали — они не
  `furnitureEdge` и участвуют в ghost переноса; базовый слой чертежа (1049) —
  отдельная сущность с собственной видимостью/выбором (raycast/выделение
  чертёжных узлов). Это следующий шаг к 60 fps, если нужен.

SMLIB / Rust-ядро: `solidcore` (tangency-labs, crates.io 1.0.1, Apache-2.0) —
чистый Rust-порт SMLib с `wasm32-unknown-unknown`, но без npm/JS-бинда и
публичного бенчмарка против `@classcad/smlibwasm`; next.BREP.io (Nov 2026) на
211 историях BREPcode: SMlib wasm 24.6 с vs Rust wasm 37.5 с (Rust ~52%
медленнее в wasm; native Rust бывает быстрее, но не в браузере). Вывод: миграция
не обоснована; `@classcad/smlibwasm` оставляем.

Проверка: hardware Playwright (скриншоты до/во время/после орбиты на DPR1.5
WebGL2 и WebGPU, drag по панели с проверкой camera.position, контрольный цикл
рендера; dblclick → sketch=true), `node --test tools/furn.line-batch.test.mjs`,
`node tools/b3d-elastic-roundtrip.mjs`, `node --test tools/b3d.save.test.mjs`,
`node --test 'tools/*.test.mjs'`, `npx vite build`.
