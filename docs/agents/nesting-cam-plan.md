# AGENTS · Раскрой и CAM: интеграция wm-nesting и wm-cam в WebViewer — аудит и план

> Документ — **факты и план** (исследование 2026-12-11, ветка `feat/nesting-cam-plan`).
> Оба сайд-проекта изучены чтением кода и тестов, без запуска.
> Прототип фазы N0 уже в дереве: `src/nesting/parts-json.js` + `tools/nesting.parts-json.test.mjs`.
>
> **Обновление 2026-12-11 (ветка `feat/nesting-strategies`):** серверный путь
> снят с этапа 3 UI — раскрой считается гонкой браузерных стратегий
> (`src/nesting/strategies.js`, §7 «Браузерные стратегии»). Текст §0/§4 ниже —
> исходный аудит варианта C; актуальное состояние — этот блок и §7.
>
> Смежные: `docs/agents/draw-export.md` (наш DXF-генератор), `docs/agents/front-tex.md`
> (домен `tex`), `docs/agents/edges-plan.md` (`blankDims`: clip/allow),
> `docs/agents/cuts.md` (гейт стороны операции), `docs/agents/panels-layout.md`
> (конвенция панелей), `docs/agents/ui-design.md` (токены).

## 0. Ответ на главный вопрос владельца — коротко

«Раскрой считывает детали из WV; UI адаптирован полностью; вход — BREP-детали с
декомпозицией в слои DXF или как лучше»:

1. **Детали из WV — да, структурированным JSON, не DXF и не BREP.**
   Источник истины детали в WV — `panel.contour` + семантические операции
   (`holes`/`cuts`/`butts` со стороной и глубиной). BREP в `brep-worker.js` —
   производная для показа; декомпозиция BREP→признаки→слои заведомо теряет
   операцию и инструмент (этот вывод зафиксирован в самом wm-cam, развилка D7
   в `domain/brep/features_to_layers.py`). DXF-транспорт теряет глубину/сторону
   отверстий, зерно, кромки и qty. JSON из `collectDrawing` ничего не теряет.
2. **UI — новый, на токенах WV, по конвенции панелей.** Ни Jinja/Bootstrap
   (wm-nesting), ни React/Konva (wm-cam) не переносятся; результат раскроя —
   SVG-сцена в стиле `src/draw/*`, панель — `addPanel()` (§7, фаза N2).
3. **Интеграция — вариант C (гибрид), пофазно:** сначала sidecar-контракт (A),
   затем браузерный прямоугольный быстрый путь на том же контракте.
   Порт в WASM (B) отклонён для контурной нестинги (§4).

**Порты сервисов — независимые проекты, не занимать чужие.** wm-nesting
задеплоен отдельным контейнером `wm-nesting-wv` на хост-порту **8091**
(`docker-compose.nesting.yml` в wm-nesting, ветка `feat/nesting-deploy`):
порт **8090 принадлежит отдельному проекту work-manager** — его контейнер
не останавливать и порт не занимать. Дефолт клиента WV — `http://127.0.0.1:8091`
(`src/nesting/server.js`).

## 1. wm-nesting — что это (FastAPI, `app/nesting/`)

Сольверный цех раскроя, вырос из под-приложения work_manager в самостоятельный
сервис. Тонкие `routes.py` → фасад `service.py` (тот же код зовётся in-process) →
чистые солверы без I/O. БД — SQLite (aiosqlite), страницы — Jinja + `editor.js`.

**Инжест (только DXF):** `POST /api/parts/upload` → `service.upload_part_bytes`
(ezdxf `recover`, кап 10 МБ / 200k сущностей, spool `.dxf` на деталь) → выбор слоёв
`cut|attach|labels|skip` (исключающе, запоминается по имени слоя) → `geometry.build_part`:
flatten (distance=0.1), сшивка открытых цепочек LINE в петли, классификация
outer/holes/islands по дереву вложенности, разбивка в строки-детали, attach по
bbox/30 мм, именование по TEXT. **JSON-инжеста деталей нет** — единственная дыра
для фазы N1.

**Геометрия:** pyclipper, SCALE=1000 (мм→мкм, int-ядро), `apply_kerf`:
outer +kerf/2, holes −kerf/2. Модель солвера (`solvers/base.py`):
`Part{contours:[{outer,holes}], qty, rotation_allow (0|90|180|-1 free на деталь), mirror, priority}`,
`Sheet{id,width,height,contour}`, `Placement{part_id,x,y,rotation,sheet_n,buffered,mirror}`,
`Layout{placements, sheets_used, utilization, sheets?, cut_tree?}`; `normalize_part`
сдвигает bbox-min в (0,0).

**Стратегии** (`params.py` — единый источник схемы `GET /api/nesting/settings`,
UI рисуется из неё): `sparrow` (spyrrow/jagua-rs strip-packing, per-sheet greedy
мульти-лист, живой ProgressQueue), `extreme`, `blf` (NFP через pyclipper-offset),
`guillotine` (2-stage под пилу), `linear` (1D), `bazis` (post-only: полосы по
критериям БАЗИС + CutTree). Поверх: `race.py` — гонка стратегий с ранжированием
`score.py` (уложено всё → площадь → листы → плотность → остатки); `cascade.py` —
каскад размеров листов (крупнейший, но если остаток влезает в один меньший —
берётся меньший; не влезло ни во что — buffer-полоса); `jobs.py` — async-раннер
(executor, live/stop/skip-phase, восстановление после рестарта).

**Экспорт:** DXF/SVG/JSON из placements (DXF клонирует ОРИГИНАЛЬНЫЕ сущности по
handles, fallback — плоские полилинии); остатки → переиспользуемые листы
(`offcuts.py`); карта резов `cuttree.py` → станковые постпроцессоры
`exporters/{filato,selco}` (Jinja-шаблоны: Filato CSV, Selco XML).
`bazis_config.py` импортирует `.cutconfig` БАЗИС **только внутрь**:
общие числа пилы (kerf/edge/критерии) + профили постов
(`filatonp→filato_csv`, `biesseselcoxml→selco_xml`). Интеграции с моделью БАЗИС/WV
нет — есть интеграция с конфигурацией пилы БАЗИС.

**Редактор:** `static/editor.js` — drag размещений на SVG, сервер `PUT placements`
валидирует и «спасает» нарушителей (`edit.py`), клиент только превизит магнитом.

Тесты: 529 функций в `tests/nesting/` (замер). Дизайн-план: `.sisyphus/plans/nesting-module-plan.md`
(там же зафиксирован лицензионный риск: spyrrow статически линкует jagua-rs 0.7.0, MPL-2.0).

## 2. wm-cam — что это (FastAPI + React, `backend/app/domain/`)

CAM-цех: DXF → токены слоёв → траектории → G-code, плюс симуляция и BREP-обратка.
Вырос вокруг камня и грамматики имён слоёв, но стратегии геометрически
нейтральны: контур с мостиками, рампа, peck, винт — та же геометрия, что
у мебельной фрезеровки (см. каталог стратегий в §7, статус по каждой).

**Геометрия** (`geometry/`): IR с сохранением дуг (`Line/Arc/Circle/Text`, bulge),
DXF-импорт/письмо, правки элементов; offset — pyclipper SCALE=10000, JT_ROUND
(`offset.py`), рефит дуг (`offset_arc.py`).

**Грамматика слоёв** (`layers/grammar.py` + `catalog.py`): имя слоя =
инструмент (`D/V/R/U…`) + глубина + операция (`SN` снаружи, `VN` внутри, `VD` по
линии, `VB` карман, `PO`, `SV/DR` сверление, `GR` гравировка, `RE` переобработка)
+ сортировка и модификаторы (PR, TAB, feed/rpm…). Операция живёт **в имени слоя** —
для WV это не нужно: операция у нас уже семантическая.

**CAM** (`cam/`): `contour` (SN/VN/VD + проходы по Z, рампа/винт), `pocket`, `drill`,
`rest`, `vcarve`; `strategies.py` — перемычки, порядок резов, врезание, climb/conventional;
`presets.py` — параметры операций; `post/engine.py` — диалекты-данные:
`grbl`, `syntec6mb` (M6), `multicut3000` (+ вариант 2000×3000), дуги G2/G3 ijk.
Сопутка: материалы/режимы резания (v_c/f_z), библиотека инструмента, проекты/задачи,
заготовки, маркировка (`marking.py`).

**Раскрой внутри wm-cam — порт wm-nesting (база d751646), без sparrow:**
`domain/nesting/solvers/{linear,guillotine,blf,extreme,nfp}` + race/score/kerf +
`ir_bridge`, `detail_nest`. Прямо сказано в коде: «движок Sparrow (jagua-rs) в wm-cam
пока не портирован». Плюс **stateless API** `POST /api/nesting/solve`:
`{parts:[{part_id, contours:[{outer,holes}], qty, mirror, rotation_allow}], sheet:{width,height}, strategies, params}`
→ layouts с мировой геометрией (`placement_contours` — одна точка зеркала).
**Форма этого payload = целевой контракт для WV** (§5).

**BREP** (`brep/`): слои → `BodyPlan` (cylinder/cone/prism/ball/vgroove…) → STEP
в отдельный OCCT-контейнер или наш AP242-писатель → `features.py` распознаёт
признаки quiddity → `features_to_layers.py` собирает слои **обратно**, с честной
оговоркой D7: по геометрии нельзя отличить сверление от круглого кармана и
нельзя восстановить инструмент; работает либо эвристика, либо сверка со слоями.

**Симуляция** (`sim/`): heightmap/voxel/CSG — верификация траекторий на заготовке
(для рельефа камня — важно; для плоского мебельного листа — нет).

**Фронтенд:** React 19 + Konva (`Canvas2D` — правка вершин/группы на полотне,
vendor `PathEditor` из facade), свои компоненты/темы (@theme). В WV не переносится.

Тесты: 759 функций в `backend/tests/` (замер).

## 3. Карта: фича сайда → где жить в WV

| фича | источник | куда в WV | фаза |
|---|---|---|---|
| Инжест детали (контур/дырки из DXF) | wm-nesting `geometry+service` | **не нужен**: `collectDrawing` + `src/nesting/parts-json.js` (уже есть) | N0 |
| Контурная нестинга sparrow (jagua) | wm-nesting `solvers/sparrow_engine` | браузерный sparrow-lite (локальный поиск в духе sparrow, не jagua) в `strategies.js`; серверный клиент `server.js` сохранён, из UI не вызывается | N3 |
| BLF/extreme/guillotine/linear | оба | браузерные стратегии `src/nesting/strategies.js` (порт механизмов на outer-полигоны) | N3 |
| Race стратегий + score-ранжирование | wm-nesting `race/score` | браузерная гонка `raceGroupStrategies`: (неразмещённые, листы, отход) | N3 |
| Каскад размеров листов + остатки | wm-nesting `cascade/offcuts` | sidecar; листы-источники — из каталога материалов WV (seed, не sync БД) | N1–N2 |
| Базис-раскрой + CutTree → Filato/Selco | wm-nesting `solvers/bazis, cuttree, exporters` | sidecar, экспорт файлами станка из браузера WV | N1–N2 |
| Единая схема params | wm-nesting `params.py` | форма панели генерируется из `GET settings` sidecar'а | N2 |
| Редактор размещений (drag) | wm-nesting `edit.py`+`editor.js` | `src/nesting/editor.js` (drag/rotate/remove/add sheet, локальная валидация `validatePlacement`) | N3/N5 |
| Контур/карман/сверление CAM | wm-cam `cam/contour,pocket,drill` | sidecar wm-cam: новый endpoint ops-JSON (§6 N4) | N4 |
| Offset с рефитом дуг | wm-cam `geometry/offset*` | только внутри sidecar'ов; в браузере не нужен (rect-путь) | N4 |
| Постпроцессоры grbl/syntec/multicut | wm-cam `post/engine` | sidecar wm-cam, диалект-данные как есть | N4 |
| IR с дугами (Line/Arc/Circle) | wm-cam `geometry/ir` | контракт хранит примитивы `elems` — дуги доезжают до CAM без DXF | N0 |
| Маркировка детали | wm-cam `marking.py` | sidecar wm-cam, опционально | N4 |

## 4. Варианты интеграции

| | A) Sidecar по HTTP | B) Порт TS/WASM | C) Гибрид (выбран) |
|---|---|---|---|
| Контурная нестинга | sparrow как есть | **нет**: spyrrow — PyO3-колесо, WASM-бидингов в репозиториях нет; jagua-rs в WASM = переписывание quadtree-коллизии и оптимизатора | sparrow — sidecar |
| Скорость/офлайн | сервер обязателен даже на прямоугольники | всё в браузере | rect-гильотина в браузере мгновенна и офлайн; контур — sidecar |
| Поддержка | один контракт JSON, солверы не форкаются | дублирование pyclipper/NFP/jagua на TS | один контракт, два движка-потребителя |
| Лицензии | jagua-rs MPL-2.0 только внутри sidecar | MPL-2.0 притащился бы в браузерный бандл | как A |
| Зависимости WV | ничего нового | `polygon-clipping` уже есть (boolean, не offset); Clipper2 WASM закрыл бы только offset (~15% ценности) | ничего нового |

**Выбран C, пофазно:** N0–N2 реализуют A-совместимый контракт и sidecar (это
90% ценности), N3 добавляет браузерный rect-путь на том же JSON. Чистый B
отклонён не вкусом, а отсутствием объекта порта: портировать нечего, кроме
jagua-rs с нуля. Оговорка: если контурная нестинга в браузере когда-нибудь
понадобится офлайн — это отдельный проект (Rust→WASM jagua), не фаза плана.

Отдельно про **BREP→слои DXF** как транспорт: отклонён (§0.1). Наш `panelToDxf`
(`src/draw/dxf.js`, слои CUT/HOLES) остаётся fallback-экспортом наружу, но не
контрактом: он не несёт глубину отверстий, сторону, `tex`, кромки clip/allow и qty-группы.

## 5. Контракт входа детали (реализован в N0)

`nestingDocument(doc, opts)` в `src/nesting/parts-json.js`:
`{version:1, units:'mm', article, params:{kerf, spacing, sheet_margin}, parts:[…], skipped:{profiles, hardware}}`.

Деталь (`nestingPart`):

| поле | источник WV | смысл для сайда |
|---|---|---|
| `part_id`, `pos`, `desig`, `name`, `uids[]` | `collectDrawing` | связь обратно в модель (wm-cam зовёт это `part_ref`) |
| `qty` | группировка `collectDrawing` | тираж позиции |
| `thickness`, `material`, `matArt` | `panel` | подбор листа/рецепта реза |
| `tex`, `grain`, `rotation_allow` | `panel.tex` (§6) | зерно → допустимые повороты |
| `size{w,h}` | `panelSize` | габарит готовой детали |
| `blank{blankW,blankH}` | `blankDims` (clip/allow кромок) | **габарит заготовки** — именно она гнездится |
| `origin{x,y}` | bbox контура | сырое начало СК детали (норм. сдвиг) |
| `contours[0].outer` | `flattenElems` (дуги tol 0.1 мм), нормализован к (0,0) | `Part.contours` обоих сайдов как есть |
| `contours[0].holes` | — (пусто в N0, см. §6) | форма-дырки для солверов |
| `contour.elems[]` | примитивы `line/arc/circle`, сдвинуты | дуги для CAM (G2/G3), без потерь DXF |
| `area` | shoelace по outer | метрики/score |
| `holes[]` | `panel.holes` + `holeSide` | **операции сверления, не форма**: `{x,y,r,d,depth,axis:'face'|'end',side,through,fast}` |
| `edges[]` | `panel.butts` | кромки: `{elem,cutIndex,mat,thick,width,clip,allow}` (для Filato edge-типов) |

Маппинг на солверы: `contours[]` совпадает с `Part` wm-nesting и с payload
`parts_from_payload` wm-cam (там же `rotation_allow`, `mirror`, `qty`).
Kerf в геометрию **не вшивается**: едет `params.kerf`, раздувает footprint
солвер (`apply_kerf`: outer +kerf/2) — иначе двойная компенсация.

Зерно → повороты (ключевой вывод N0): `rotation_allow` ограничивает поворот
относительно листа, а не абсолютное направление зерна, поэтому от ориентации
листа не зависит:
`tex=2 (вертик.) / 1 (гориз.) → 180` (0/180 — зерно не переворачивается поперёк),
`tex=3 (произв.) → -1` (свободный), `tex=0/нет → 90`.

## 6. Риски и открытые места контракта

- **Сквозные вырезы (`panel.cuts`) пока не моделируются как shape-holes**
  (`contours[0].holes=[]`). Sparrow/BLF дырки в коллизии игнорируют и так, но
  геометрия обязана их видеть для валидации/экспорта. До N4 детали со сквозными
  окнами гнездятся как сплошные — размещение оптимистично ровно на площадь окна.
  Лечение — семантическая декомпозиция cuts (сторона по §cuts, сквозность по
  глубине/профилю) в отдельную фазу, не BREP.
- **Торцевые отверстия (`axis:'end'`)** плоский CAM не умеет (нужен B-axis/боковая
  присадка): в N4 они помечаются предупреждением и пропускаются, а не молча теряются.
- **`spyrrow` = strip-packing**: мульти-лист — per-sheet greedy в самом wm-nesting;
  ждать от него глобального оптимума по всем листам не надо.
- **Лицензия jagua-rs MPL-2.0** (статическая линковка spyrrow) — юр. вопрос владельца
  при коммерческом распространении бандла sidecar; браузерный код от неё свободен.
- **Листы/материалы**: у sidecar своя БД листов, у WV — каталог материалов
  (`public/db/materials.json`). Синхронизации нет и не будет: WV в N2 сидит
  sidecar-листы из каталога WV (seed по совпадению материал+толщина), остальное — ручная правка.
- **Доступность sidecar**: локализовать как MCP-мост (`docs/VIEWER-MCP.md`) —
  адрес в настройках, офлайн-деградация в браузерный rect-путь (N3) вместо ошибок.

## 7. Фазы

| фаза | что | размер | критерий готовности |
|---|---|---|---|
| **N0** | Адаптер `src/nesting/parts-json.js` + тест на синтетике и Test.model.xml | **S** ✅ | `node --test tools/nesting.parts-json.test.mjs` зелёный |
| **N1** | JSON-инжест в wm-nesting: `POST /api/parts/json` (строки деталей из `contours`, без spool; экспорт — существующий fallback плоскими полилиниями) + jobs из этих деталей | **M** | деталь из WV гнездится sparrow без DXF на диске |
| **N2** | Панель WV: `addPanel('sk-nesting', …, {temp:true})` в 2D-режиме (+ вход из 3D тулбаром), токены `tokens.css`, форма из схемы sidecar, листы из каталога, результат — SVG-сцена (не Konva) | **M/L** | оператор запускает раскрой текущей модели, видит варианты и governed export (DXF/Filato) — ✅ браузерная часть (`src/nesting/ui.js` + `material-params.js`): вход из меню «Экспорт», параметры по материалу из базы WV; форма из схемы sidecar — после N1 |
| **N3** | Браузерные стратегии на том же контракте (`src/nesting/strategies.js` + `solver.js`): порт механизмов BLF/extreme/guillotine/linear wm-nesting на outer-полигоны, sparrow-lite локальным поиском, гонка по score; прежний MaxRects — внутренний фолбэк `maxrects` | **M** | та же модель раскраивается без сети гонкой выбранных стратегий; каждая стратегия без полигональных пересечений — ✅ (`tools/nesting.strategies.test.mjs`) |
| **N4** | CAM-маппинг в wm-cam: `contour` (SN, дуги из `elems`) + `holes` face→drill с гейтом стороны (§cuts: чужая сторона не уходит в станок), сквозные cuts→shape-holes/pocket, пост grbl/syntec/multicut, торцевые — только warning | **L** | G-code детали из WV без ручного DXF и без выбора инструмента в имени слоя — ✅ браузерное ядро (`src/cam/*`, панель `sk-cam`): операции→траектории→GRBL без сервера, стратегии с автовыбором (`src/cam/strategies.js`, включая slot по траектории); sidecar-клиент wm-cam и диалекты syntec/multicut — следующая фаза, контракт ops JSON ниже |
| **N5** | Редактор размещений в WV (drag варианта, серверная валидация через sidecar) — только по спросу, переиспользуя sketch-инфраструктуру, не порт `editor.js` | **L** | правка варианта мышью без ошибок коллизий |

UI-конвенция (N2, из `panels-layout.md`): панель только через `mountPanels/addPanel`,
префикс `sk-` + `temp:true` (живёт в 2D-режиме), меню только из registry,
цвета/метрики — только `src/ui/design/tokens.css`, иконки — `icons.js`. Скрытость по
умолчанию — только `defaultHidden:true` при первой постановке.

### Контракт параметров материала раскроя (N2/N3, реализован)

`src/nesting/material-params.js` (+ `group.js`/`solver.js`/`export.js`/`ui.js`):
детали сортируются по материалу, каждый материал кроится на своих листах со
своими параметрами. Ключ материала — `art:<артикул>|t<толщина>`, без артикула —
`name:<нормализованное имя>|t<толщина>` (один декор разной толщины — разные
материалы раскроя). Резолв в строку базы материалов — тот же, что у сметы
(`src/draw/estimate.js`, листовой тип `2`).

| поле (`resolveMaterialParams`) | дефолт | источник |
|---|---|---|
| `sheets[]` | канонически `{w: WIDTH, h: LENGTH}` строки базы (w = ширина по X, h = высота по Y; ЛДСП: высота 2800, ширина 2070); нет строки/размеров — `{w: 1220, h: 2440}` (`sheetSource: db\|fallback\|override` честно помечает). Текстура листа горизонтальная (tex=1, из базы или override) разворачивает автоматические форматы базы/fallback; форматы из override (ручные w×h) не трогаются | база / локально |
| `trimMm` | 10 | локально (`bv.nesting.materials.v1`) |
| `kerf` | 4 (ширина пропила обычной пилы — настройка материала) | локально |
| `rotation` | из зерна первой детали группы: tex 1\|2 → `grain`, иначе `free`; `free\|grain\|fixed` | локально |

Локальные переопределения — один JSON в `localStorage['bv.nesting.materials.v1']`
(`{version:1, materials:{<ключ>:{sheets?,trimMm?,kerf?,rotation?}}}`), поле
заменяет дефолт целиком; пустой список форматов недопустим (fallback на базу).
Солвер (MaxRects BSSF, по группе): usable = формат − trim со всех сторон;
деталь = заготовка `blank`, kerf раздувает прямоугольники (+kerf между деталями);
поворот 90° — пересечение `rotation` материала и зерна детали (tex 1|2 никогда
не поворачивается на 90°). Один формат на прогон: наименьший по площади из
форматов материала, куда влезает каждая деталь (нет такого — наибольший +
`unplaced` с причиной `oversize`). Экспорт: DXF листа (`panelToDxf` по
синтетической панели: контур поворотами 0/90/180/270 + placement + trim,
лицевые отверстия кругами) и JSON размещений как есть.

### Браузерные стратегии раскроя (N3, ветка feat/nesting-strategies)

Серверный путь с этапа 3 воркспейса снят (2026-12-11, решение владельца):
поля URL/бюджета и кнопка серверного расчёта удалены из UI, осталась одна
кнопка «Рассчитать раскрой» — гонка выбранных стратегий группы в браузере.
Модуль `src/nesting/server.js` НЕ удалён (может пригодиться) и его тесты
живы, но из UI он не вызывается; старый серверный результат в state
(`source:'server'`) этап 3 игнорирует и пересчитывает браузером.

`src/nesting/strategies.js` — порт МЕХАНИЗМОВ оригиналов
(`wm-nesting/app/nesting/solvers/*` + `race.py`) на наши данные
(groupParts: outer-полигон детали, повороты из общей
`allowedRotations(part, params)`, kerf+spacing — раздутие полигона на
gap/2 miter-offset'ом без pyclipper, trim — usable area, один формат на
прогон группы как у прежнего солвера). Интерфейс стратегии:
`group -> {sheets, unplaced}` в формате solver.js (placements с `rot`
0/90/180/270 из допустимых). `allowedRotations` — пересечение
`rotation_allow` детали × режима материала (`free` все / `grain` 0·180 /
`fixed` только 0) × выравнивания осей зерна детали×листа (`params.tex`);
оси перпендикулярны — деталь ложится на 90°/270° (кроме `fixed`:
честный unplaced по зерну). Используется всеми стратегиями и MaxRects.

| id | что портировано | как работает здесь |
|---|---|---|
| `blf` | bottom-left-fill оригинала (без NFP) | кандидаты: контакты вершин placed×moving + экстремумы/проекции placed + (0,0); сортировка по `packAxis` (x: (y,x), y: (x,y), optimal — обе оси, лучшая по score); коллизия — пересечение ПОЛИГОНОВ (segment intersection + point-in-polygon, экспортирован `polygonsOverlap`), дырки игнорируются как в sparrow |
| `extreme` | extreme points (`solvers/extreme.py`) | EP-список на лист (кардинальные экстремумы + reflex-вершины placed, frontier-pruning по bbox), кандидаты anchor×moving-vertex (reflex×reflex запрещён), выбор по score (ключ оси); нормали и bound-отсечки оригинала не перенесены — список мал, полный скан детерминирован |
| `guillotine` | 2-stage пила (`solvers/guillotine.py`) | полосы на всю ширину (разрез по прямой на всю полосу), полоса задаётся первой деталью, детали слева направо, best-fit по пулу полос поперёк листов; повороты только из `allowedRotations` |
| `linear` | shelf-полки (`solvers/linear.py`) | строки (packAxis x) / колонки (y), first-fit по строкам текущего листа; поворот — первый допустимый `allowedRotations` (оригинал не поворачивает — адаптация под зерно листа) |
| `sparrow` | **sparrow-lite, НЕ порт jagua-rs** | начальная укладка BLF (порядок по площади) + локальный поиск перестановок (swap/move) с детерминированным PRNG mulberry32 (seed фиксирован, `params.seed` переопределяет); бюджет — число итераций от размера задачи (`clamp(500/n, 3, 90)`), не wall-time; score = (неразмещённые, листы, суммарный отход); ранняя остановка на нижней границе листов по площади. В UI подпись — «Sparrow (локальный поиск)», не «(jagua-rs)» |
| `maxrects` | прежний `solver.js` | внутренний фолбэк пустого выбора стратегий, в UI-списке отсутствует |

Гонка (`race.py` spirit): на каждую отмеченную группу запускаются
ВЫБРАННЫЕ стратегии группы (`params.strategies` из groups-store),
побеждает лучшая по (неразмещённые asc, листы asc, суммарный отход asc),
ничья — раньше перечисленная. Этап 3 показывает по каждому материалу свою
секцию (имя, листов, средний отход), список его листов-чипсов и канвас
выбранной карты (существующий `editor.js`: drag/rotate/remove/add sheet);
переключение материала/листа — без пересчёта (`resultByMaterial` в state).

Конвенция листа везде: первый размер — высота = Y (вверх), второй —
ширина = X (вправо); `{w: WIDTH, h: LENGTH}` из базы, fallback
`{w: 1220, h: 2440}`. Горизонтальная текстура листа (tex=1) разворачивает
автоматические форматы базы/fallback (зерно вдоль X), ручные форматы
override/groups не трогает (§«Контракт параметров материала» выше).

**Редактор карт — порт последней редакции оригинала**
(`wm-nesting/app/nesting/static/editor.js`, механика владельца «работает
лучше»): магнит группы `edResolveSet` (editor.js:129 → наш
`resolveSetDrag`): кросс-продукт рёбер соседей (контакт с зазором +
выравнивания) и стен листа, SNAP REFERENCE — направляющая рисуется на
ребре соседа (`refX/refY`), стены и точка дропа референса не несут;
PUSH `edPush` (editor.js:259, W29.8) — при дропе соседи толкаются по оси
компакции (фронтир landed+pushed), порядок в `edMove` (editor.js:572):
swap при центре детали внутри ровно одного соседа (W32) → push →
магнит-додж → opportunistic push; `edPushClears` (editor.js:317) требует
полной чистоты листа. У нас серверного rescue/PUT нет: финальный судья —
локальная полигонная валидация всего листа `sheetPolygonOk` (+bbox
`pushClears`), при неудаче откат к снимку до дропа. Выделение группы —
`edCapture` (editor.js:517, Ctrl/Shift+клик тогглом) и marquee
`edMarqueeInit` (editor.js:978, Shift+drag по холсту); поворот —
`edCtx` (editor.js:865, ПКМ по детали, группа — вокруг центра группы) с
`edTurnAllowed` (editor.js:833, настройка детали) + отказом
`edFitsFrame` (editor.js:846), если повёрнутая деталь не влезает в лист;
зерно в WV дополнительно гейтит `rotationAllowed` (material mode).
Undo — `edPut`/`edUndoFn` (editor.js:448/510): у оригинала PUT placements
на сервер + стек снимков; в WV стек снимков локальный (Ctrl+Z/кнопка),
сохранение — onChange воркспейса и экспорт этапа 4. Перенос между
листами: в оригинале drag по мультилистовому холсту (`edMove`:
лист по позиции мыши); в WV холст одного листа — перенос drag'ом
детали/группы на кнопку листа (`findSpot`-скан, откат при неудаче).

**Настройки постов в оригинале**: приватные поля поста живут в
`templates/index.html` — `nzPostBody` (стр.1649) и таблица `nzPostsGrid`
(стр.1673): `name, format, enabled, file_name_template, output_dir,
material, create_order_folder, create_material_folder` (API
`/nesting/api/postprocessors*`). Общие числа пилы — там же
`NZ_COMMON_FIELDS` (стр.1514: kerf/edge/layers/max_strip_len/
max_panel_size/max_cut_len/max_turns/variants_count/min_offcut_*/
bazis_glue_* + критерии), импорт `.cutconfig` —
`bazis_config.py:_parse_root` (стр.133), `common_settings` (стр.209),
`post_profiles` (стр.229). В WV-группе (`groups-store.js
normalizePostSettings`) портированы существенные для файлов станка поля:
`postSettings{postId:{fileNameTemplate, material, enabled}}` — шаблон
имени файла и материал в файле; `output_dir`/папки приказа/материала не
перенесены (WV отдаёт файлы браузерной загрузкой). Общие числа пилы в
WV — kerf/spacing/trimMm группы; лимиты bazis-стратегии (max_*/criteria/
glue) появятся только вместе с ней (не портирована).

Не перенесено: NFP/extreme-нормали и bound-отсечки оригинала (заменены
сканированием кандидатов по score), gravity-compaction из race.py,
каскад размеров листов и остатки (offcuts), CutTree/посты станков,
непрерывный поворот sparrow/jagua, серверное редактирование (PUT) —
редактор валидирует локально. Раздутие — miter-offset: точно для
прямоугольников, приближение для прочих контуров (самопересечение
офсета откатывается в раздутый bbox).

### Контракт CAM-операций (N4, браузерное ядро реализовано)

`src/cam/operations.js` → `src/cam/toolpath.js` → `src/cam/grbl.js`, панель
`sk-cam` (`src/cam/ui.js`, вход — меню «Экспорт» рядом с раскроем). Серверного
клиента нет: это следующая фаза поверх того же JSON.

**Модель операций** (`camDocumentForNode(node, {face?, pos?})` /
`camOperationsForPanel(panel, opts)`): `{frame:'panel-local', units:'mm',
source:{uid,pos,name,desig,thickness,material,matArt}, operations:[…],
skipped:[…]}`. Координаты — ЛСК панели как в модели (без нормализации к (0,0));
позиция на листе (placement раскроя) — следующий шаг интеграции, здесь её нет.

| операция | источник | поля |
|---|---|---|
| `contour-cut` | наружный контур панели | `elems` (line/arc/circle), `depth=thickness`, `through` |
| `drill` | `panel.holes`, только face-отверстия свои стороны | `x,y,d,r,depth,mode 1\|2,through,fast`; сквозное `depth+0.5` на жертву — уже в траектории |
| `pocket` | пазы `type=2` без траектории (плоский `prof` — область в XY) | `elems` из `prof`, глубина `|thick|` иначе `|d|` |
| `slot` | пазы `type=0|1` с траекторией (`traj`) | `elems`+`traj` (траектория), `width`/`x0`/`x1` из профиля или `w` (§cuts: ptype 1\|2 — габарит сечения, прочие — `w/d`), `depth` из `|thick|` иначе `|d|` иначе габарита сечения, `cutKind`/`profKind`/`ang`/`r`, `toolKind` |

Каждая операция несёт `features` (`closed`, `hasArcs`, `minArcR`, `minInnerR`,
`maxEdgeLen`, `maxLineLen`, `perimeter`, у drill — `depthRatio`, у slot —
`width`/`profKind`), `strategy` + `strategyReason` (текст причины автовыбора
для UI), `strategyParams` и `warnings`. Контракт только расширен: старые поля
и типы на месте.

**Гейт стороны (§cuts):** `holeSide`/`cutSide` + `sideState(side, face).own`
(`src/ops/side.js`). С выбранной гранью чужая сторона в операции не попадает —
уходит в `skipped` (`foreign-side:…`); сквозные (`both`) свои с обеих граней;
без грани — авто-режим: каждая операция несёт свою сторону. Торцевые отверстия
(`end-axis`), торцевые пазы (`end-side`) и пазы с кастомным сечением
(`custom-profile`: профиль не rect/chamfer/fillet/corner — нужен профильный
инструмент, прямым пазом не заменяется) — всегда в `skipped` с причиной,
молчаливых потерь нет. Паз по траектории с обычным сечением — операция `slot`
(см. каталог стратегий ниже), а не skipped.

**Траектории** (`toolpathForOperation(s)`, параметры `{toolD,rpm,feedXY,feedZ,
stepdown,safeZ}`): офсет — существующий `offsetLoop` (SMLib): линии остаются
линиями, дуги — дугами с `r±D/2` по знаку кривизны (проверено: дуга r40 →
r43 наружу / r37 внутрь на D6). Если SMLib офсет не построил — плоский офсет
полилинией с честной меткой `report.offsetMode='flat-fallback'` (+предупреждение
в G-code и в панели), не тихо. `contour-cut`: офсет наружу на D/2 (инструмент
снаружи), старт — середина самого длинного прямого ребра, lead-in снаружи →
на контур, выход обратно, проходы stepdown. `drill`: явные G0/G1 вместо canned
G81 (одинаково читается любым приёмником, не зависит от модального состояния).
`pocket`: слои внутрь с шагом `D*0.8` до схлопывания, на каждом прохождении
глубины режется от внутренних слоёв к внешней, последняя очистка — исходный
контур минус D/2. Z: машинная СК рабочей грани (0 — рабочая грань, вглубь
минус); для bottom это зеркало `z_m=-(z_p+thk)` — оператор переворачивает
деталь и переобнуляет Z (пометка в G-code), зеркалирование XY по оси переворота —
следующий шаг. Безопасная высота — параметр (дефолт +5).

**Постпроцессор GRBL:** заголовок-комментарий (ASCII), `G21/G90/G17/G94`,
`M3 S…` + `G4 P2`, перемещения `G0/G1/G2/G3` с `F` при смене подачи, дуги —
`I/J` от старта, числа детерминированы (координаты 3 знака, подачи/обороты
целые), конец `M5`, `G0 Z<safe>`, `M30`.

**UI `sk-cam`:** деталь — выделенная в 3D панель (иначе список позиций
документа; без выбора — подсказка), грань станка (авто/верх/только низ),
параметры инструмента (Ø, обороты, подачи XY/Z, stepdown, safeZ, тип
инструмента, жертвенный лист; хранятся в `bv.cam.params.v1`), операции
чекбоксами + серый список `skipped` с причинами. У каждой операции — селектор
стратегии (Автовыбор + конкретные из каталога), строка причины автовыбора,
параметры стратегии где применимо (tabs вкл/высота, finish, overshoot %, entry
для pocket, peck и шаг q для drill, stepover для pocket, инструмент для slot),
предупреждения операции. SVG-превью (контур, карманы, пазы, отверстия,
траектории), кнопки «Скачать .gcode» и «Скачать операции JSON» (переопределения
стратегий едут в JSON).

### Каталог стратегий (src/cam/strategies.js, автовыбор из признаков)

Автовыбор (`selectStrategy(op, toolD)`) считает признаки операции и возвращает
стратегию, причину текстом и параметры. В траектории стратегия
перерезолвится по ТЕКУЩЕМУ инструменту; ручное переопределение из UI
(`strategyOverrides[id]`) сильнее авто. Диагностика геометрии автовыбором не
лечится: внутренний радиус `< r` инструмента — warning
`inner-radius<tool-r` в операции и в G-code.

| стратегия | источник | автовыбор по признакам | статус |
|---|---|---|---|
| contour lead-in line/arc/none | wm-cam `contour.py` (lead radial) + наша середина длиннейшего ребра | `maxLineLen ≥ 50` → line (подвод снаружи на Ø); `≥ 15` или дуги → arc (касательная дуга Ø); иначе none (погружение в старте) | ✅ |
| contour tabs (мостики) | wm-cam `strategies.py:plan_tabs` (шаг 200, только прямые, не ближе 2.5Ø от угла) | замкнут и периметр `≥ 400` мм; шаг 200 мм, ширина `0.4·depth` (2–10), высота-остаток 75% толщины; только последний проход, подъём Z в окнах (примитивы вне окон — дуги остаются дугами) | ✅ |
| contour finish/spring pass | наша (повтор контура на чистовой глубине) | опция UI, по умолчанию выкл | ✅ |
| contour overshoot на жертву | наша практика (жертва drill `+0.5` — была) | опция `%` периметра на последнем проходе; применяется только при `sacrificialSheet=true` в модели инструмента, иначе warning `overshoot-ignored` | ✅ |
| drill direct | wm-cam `drill.py` | `depth ≤ 3×Ø` отверстия | ✅ |
| drill peck | wm-cam `drill.py` (там `>2.5×Ø`, шаг `2×Ø`) | `depth > 3×Ø` → peck шагом `q=2×Ø`, полный retract + быстрый возврат | ✅ |
| pocket plunge | wm-cam `presets.entry` | `depth ≤ Ø` инструмента | ✅ |
| pocket ramp | wm-cam `contour._emit_ramp` | `depth > Ø`, фигурный контур: спуск ~10° вдоль пути слоя | ✅ |
| pocket helix | wm-cam `pocket._round_pocket` | круглый карман (один circle) и `depth > Ø`: винт сегментами (GRBL без helical-дуг) | ✅ |
| pocket stepover + finish по контуру | wm-cam `pocket.py` (кольца от центра, profile pass) | шаг `D×0.8` (UI — %), слои от внутренних к `D/2`, финишная очистка — последний слой (отключаемо) | ✅ |
| slot по траектории | наша модель Базиса (§cuts: след паза = полоса `x0..x1` профиля вдоль нормали траектории) | всегда для `type 0|1` с `traj` и обычным сечением; проходы инструментом от края `x0+D/2` к `x1−D/2` шагом `D×0.8`, для линий — сдвиг нормалью, для дуг — `r∓off` | ✅ |
| slot chamfer | наша (виды Базиса §kinds: ptype 5/6, угловой ptype 4/`ang≠0`) + механика V-прохода wm-cam `vcarve._v_groove` | `profKind=chamfer`/`kind=chamfer`/`corner`/`ang≠0`: один проход по средней линии профиля, `toolKind=v-bit` в операции; при пальцевой фрезе в параметрах — явная нота, а не тихая замена | ✅ |
| slot fillet | наша (ptype 7, `profKind=fillet`) | дуга сечения: один проход по средней линии, `toolKind=bit` | ✅ |
| raster-карман | wm-cam `pocket._raster_region` | — | по спросу: геометрия плоского кармана та же, что у колец; растровые строки нужны длинным карманам для равномерной нагрузки — не каменная специфика, а профиль нагрузки, пока спрос не пришёл |
| rest (зачистка остатка) | wm-cam `rest.py` | — | по спросу: нужен второй (меньший) инструмент и модель «чем прошлись до» — в браузерной модели один Ø на документ; плоская геометрия остатка переносима, не переносится пара инструментов |
| vcarve (область V-канавкой) / engrave | wm-cam `vcarve.py` | — | по спросу: V-гравюра букв/логотипов на мебельных фасадах геометрически возможна (ширина ↔ глубина конуса); полный vcarve — отдельная стратегия области, наш `chamfer`/`fillet` покрывает только проход по средней линии профиля Базиса |
| ball/cone рельеф, 3D-surface | wm-cam pocket V-ветка, sim | — | по спросу: рельефная поверхность не выражается плоскими операциями панели (нет Z-карты в контракте) — нужна модель рельефа, а не «каменный запрет» |
| zigzag-врезание, climb/conventional | wm-cam `strategies.py`, `contour._emit_zigzag` | — | по спросу: обе применимы к дереву; zigzag редко нужен мягкому материалу, направление обхода требует параметра вращения шпинделя/жёсткости станка в модели — добавим вместе с диалектами |
| порядок операций (стадии) | wm-cam `strategies.order_operations` | — | по спросу: сверление→черно→финиш→гравировка полезно при смене инструмента; в браузерной модели один инструмент и порядок документа, сортировать начнём с мульти-инструмента |
| библиотека/toolpath-оценки, cutting-data пресеты | wm-cam `presets.py`, `toolpath.py` | — | по спросу: пресеты материал×инструмент — данные станка/оператора (в WV есть каталог материалов, мост возможен позже); оценка времени — производная от moves, добавится дёшево |
| extra-tools (зачистка меньшим) | wm-cam `pocket._extra_tools_pass` | — | по спросу: как rest — нужна модель нескольких инструментов |
| wear-компенсация, allowances | wm-cam `presets` (wear/fpa) | — | по спросу: сдвиг траектории на износ/finish allowance — параметр станка, в модели инструмента пока нет |

**Что ещё из wm-cam НЕ портируется сейчас:** диалекты syntec/multicut (только
GRBL), маркировка, sim/BREP (§8). Известные потолки фазы: один Ø инструмента
на все операции (Ø отверстия ≠ Ø инструмента помечается нотой, а не
подбирается), bottom-операции требуют переворота+переобнуления.

**Контракт для будущего sidecar-клиента** (НЕ реализован): документ выше как
есть — `POST` в новый endpoint wm-cam (напр. `/api/cam/from-ops`) с маппингом
типов `contour-cut→OUTSIDE(SN)`, `pocket→POCKET(VB)`, `drill→DRILL(SV/DR)`,
`slot→ON_LINE(VD)` с `strategy`/`strategyParams` поля́ми как есть:
геометрия `elems` дугами доезжает без DXF, дальше серверный `cam/contour|pocket|
drill` + `post/engine` диалект-данные (`grbl|syntec6mb|multicut3000`) как есть.
Ответ — траектории/G-code выбранного диалекта. До этого браузерное ядро —
офлайн-путь с единственным GRBL-диалектом.

## 8. Что НЕ переносим и почему

- **BREP-мост wm-cam** (OCCT STEP, quiddity, `features_to_layers`): обратная задача
  каменного цеха. У WV операция известна семантически; BREP её не восстанавливает (D7).
- **Sim (voxel/heightmap/CSG), vcarve/rest, ball/cone-инструмент**: по спросу,
  по геометрии (каталог стратегий §7): sim и рельеф требуют Z-модели поверхности,
  которой у плоских операций панели нет; vcarve/rest геометрически переносимы
  на фасады, но требуют соответственно стратегии области и пары инструментов.
- **Грамматика имён слоёв как транспорт**: каменный диалект инструмента в имени;
  наш транспорт — ops-JSON. Грамматику не тащим даже для DXF-fallback (слои CUT/HOLES как есть).
- **wm-cam nesting-порт**: устаревший срез wm-nesting (нет sparrow/cascade/cuttree/Bazis-постов).
  Берём оригинал wm-nesting; в wm-cam оставляем только CAM и посты G-code.
- **Оба UI целиком** (Jinja+`editor.js`, React+Konva+vendor PathEditor): не соответствуют
  дизайн-системе WV; берём только контракты и алгоритмы, UI пишется заново (N2/N5).
- **Sparrow→WASM**: нет объекта порта (§4); браузерный контурный солвер — не цель.

## 9. Проверка

```powershell
node --test tools/nesting.parts-json.test.mjs   # N0, синтетика + Test.model.xml
node --test tools/nesting.materials.test.mjs tools/nesting.solver.test.mjs tools/nesting.export.test.mjs tools/nesting.strategies.test.mjs  # N2/N3 + браузерные стратегии/гонка
node --test tools/cam.operations.test.mjs tools/cam.toolpath.test.mjs tools/cam.grbl.test.mjs  # N4
node --test tools/cam.strategies.test.mjs                          # стратегии + автовыбор + slot
node --test tools/*.test.mjs                   # полный набор
node tools/b3d-corpus.mjs                      # регрессия модели не тронута
```

Сайд-проекты не запускались и не менялись: выводы — по коду, тестам сайдов
(529 / 759 функций) и дизайн-доку wm-nesting.
