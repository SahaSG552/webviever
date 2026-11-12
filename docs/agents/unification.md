# Аудит кодовой базы webviewer: карта модулей, дубли, целевое ядро

> Документ — **факты и предложения**, не план реализации.
> План реализации живёт в `docs/superpowers/specs/` (спека) и `docs/superpowers/plans/`.
> Смежные документы: `docs/agents/architecture.md` (слои), `docs/agents/graphify.md` (навигация),
> `docs/agents/references.md` (внешние референсы), `docs/agents/furniture-rules.md` (фурнитура).

Дата аудита: 2026-11-08. Метод: статический разбор графа импортов `src/` (159 JS-файлов),
выгрузка экспортов, сверка с графом `graphify-out/graph.json`.

---

## 1. Карта подсистем

Каталог `src/` — 159 JS-модулей, ~1 307 КБ.

| Подсистема | Файлов | КБ | Импортируют снаружи (файлов) | Роль |
|---|---:|---:|---:|---|
| `src/sketch/` | 56 | 1150,1 | 2 | 2D-редактор панели: геометрия, операции, черчение, редактор сечения |
| `src/` (корень) | 33 | 686,3 | 6 | композиционный корень + разрозненные общие модули |
| `src/b3d/` | 15 | 352,5 | 4 | импорт/экспорт `.b3d`, роли полей, дерево, эластичные блоки |
| `src/scripts/` | 27 | 305,2 | 1 | движок скриптов Базиса (realm, API, GUI-контракт) |
| `src/draw/` | 16 | 292,5 | 1 | чертежи, раскладки, выгрузка |
| `src/draft3d/` | 4 | 93,3 | 1 | построение в 3D (линии, размеры, вспомогательные) |
| `src/ui/` | 2 | 61,4 | 1 | иконки |
| `src/furn/` | 2 | 34,4 | 1 | каталог фурнитуры + UI |
| `src/solidcraft/` | 3 | 19,0 | 2 | порты: снаппер + адаптер модели к solidcraft |
| `src/features/` | 1 | 11,5 | 1 | 3D-слой над сущностями детали |

**Наблюдение 1.** `src/furn/` (34,4 КБ) и `src/features/` (11,5 КБ) **никем не импортируются изнутри
подсистемы** — `furn` → 0 внешних импортов, `features` → только `entities.js` + `profiles.js`.
`features/model.js` — единственный модуль, который *должен* быть общим для 2D и 3D, но жив
в отдельной подсистеме и импортируется только из корня. Фурнитура подключена к дереву
поверхностно: её каталог читается, но операции дерева о ней не знают.

**Наблюдение 2.** `src/solidcraft/` — не «мёртвый» код и не отдельная подсистема: это **порт-слой**
из внешнего проекта (снаппер + адаптер модели). `src/sketch/ui.js` импортирует его напрямую,
минуя собственный `src/sketch/snap.js`.

---

## 2. Матрица межподсистемных зависимостей

Число рёбер (файл → файл), только внутренние импорты:

```
from\to           root   b3d  draft3d  draw  features  furn  scripts  sketch  solidcraft  ui
root                0     11      1      1      2        2       2      6       1        0
b3d                 2      0      0      0      0        0       0      0       0        0
draw                7      2      0      0      0        0       0      8       0        0
features            2      0      0      0      0        0       0      0       0        0
scripts             4      4      0      0      0        0       0      0       0        0
sketch             19      0      0      0      0        0       0      0       2        1
draft3d             2      2      0      0      0        0       0      0       0        0
solidcraft          0      0      0      0      0        0       0      0       0        0
furn                0      0      0      0      0        0       0      0       0        0
ui                  0      0      0      0      0        0       0      0       0        0
```

Читается так:

- **`root → b3d` (11)** и **`root → sketch` (6)** — корень композиционный, это ожидаемо.
- **`sketch → root` (19)** — 2D-редактор тянет корневые модули: `contour.js` (6), `panelops.js` (5),
  `entities.js` (4), `profiles.js` (3), `panels.js` (1), `ui/icons.js` (1). То есть **общие вещи
  лежат в корне**, и оба редактора зависят от «кучи» безымянных модулей.
- **`draw → root` (7) + `draw → sketch` (8)** — чертежи зависят и от корня, и от 2D-редактора:
  дублируют геометрию панели вместо использования общего ядра.
- **`scripts → root` (4) + `scripts → b3d` (4)** — движок скриптов зависит от корневых модулей
  (`contour.js`, `treeops.js`, `panels.js`) напрямую.
- **`draft3d → root` (2) + `draft3d → b3d` (2)** — 3D-построение зависит от корневой геометрии.

**Вывод:** зависимости текут **в обе стороны** между слоями (root ⇄ sketch, root ⇄ draw, root ⇄ scripts).
Строгой слоистости нет; «общий код» определён фактом лежания в корне.

---

## 3. Хабы (fan-in / fan-out)

**Fan-in — кто импортирует модуль:**

| Модуль | Импортеров | Роль |
|---|---:|---|
| `src/sketch/model.js` | 24 | модель скетча (id-индексированные точки/сущности, `meta`) |
| `src/contour.js` | 18 | геометрия 2D-контура: чейнинг, площадь, углы дуг |
| `src/panelops.js` | 12 | правки операций панели (метрики паза, resize профиля, отверстия) |
| `src/b3d/xform.js` | 11 | кватернионы, трансформы, полигон |
| `src/draw/scene.js` | 10 | сцена чертежа |
| `src/sketch/arc3.js` | 8 | дуги в 3D |
| `src/draw/format.js` | 7 | форматирование чертежа |
| `src/scripts/paths.js` | 6 | пути ФС для скриптов |
| `src/entities.js` | 5 | **словарь операций 2D ↔ 3D** |
| `src/profiles.js` | 5 | профили и тела по траектории |
| `src/sketch/side.js` | 5 | **стороны граней** (SIDE_TOP/BOTTOM/BOTH/EDGE) |

**Fan-out — сколько модулей импортирует файл:**

| Файл | Импортов | Роль |
|---|---:|---|
| `src/sketch/ui.js` (397 КБ) | 51 | God-файл 2D-редактора |
| `src/main.js` (223 КБ) | 45 | God-файл приложения / композиционный корень |
| `src/scripts/runtime.js` | 19 | исполнение скриптов (realm) |
| `src/draw/detail.js` (78 КБ) | 10 | детализация чертежа |
| `src/draw/index.js` | 10 | публичный API чертежей |
| `src/sketch/ops.js` | 9 | конвертация операций 2D ↔ панель |

**Циклы импорта: ровно один** — `src/sketch/model.js → src/sketch/worlds.js → src/sketch/model.js`.
Остальная структура — дерево, что хорошо: чинить почти ничего не нужно, нужно **расставить слои**.

---

## 4. Подтверждённые дубли

### 4.1 Функции

| Что | Копии | Риск |
|---|---|---|
| `pointInPolygon` / `pointInPoly` | **4**: `src/b3d/xform.js` (экспорт), `src/draw/groove.js` (экспорт), `src/sketch/contours.js` (экспорт `pointInPoly`), `src/draw/wire.js` (внутренняя) | 3 публичных API с одинаковым смыслом; расхождение на границе/вырожденном полигоне |
| `distToSeg` / `distToSegment` | **3** (все внутренние): `src/sketch/bazis.js`, `src/solidcraft/sketch-adapter.js`, `src/scripts/api/contour.js` | разные допуски/деление на ноль |
| `contourBBox` | **2** (оба экспорт): `src/panelops.js`, `src/draft3d/geom.js` | разные системы координат (панель vs мир) — переименовать, не слить наивно |

### 4.2 Геометрические ядра

| Модуль | Экспортов | Что внутри | Статус |
|---|---:|---|---|
| `src/sketch/geom2d.js` | 23 | `primsIntersect`, `booleanPrims`, `filletBetweenPrims`, `offsetLoop`, `pointInPrims`, `ringOrientation` | 2D-примитивы скетча |
| `src/draft3d/geom.js` | 50 | `v3/vadd/vsub/vdot/vcross/vnorm`, `planeNormal`, `projectOnPlane`, `worldFrame`, `localToWorld`, `faceParallelSegment`, `facePerpSegment`, `faceAngleSegments`, `faceBisectorSegment`, `normalTowardView`, `cameraSidePerp` | **мировое ядро построений — уже есть** |
| `src/b3d/xform.js` | 8 | `quatMul/quatRot/quatConj/quatArr`, `contourPolygon`, `pointInPolygon`, `distToPolygon`, `linePolygon` | векторная алгебра + трансформы |
| `src/solidcraft/sketch-adapter.js` | 3 | `snapModel`, `movingPoints`, `entityPoints` | адаптер + своя геометрия |

**Ключевой вывод (важнее всего остального в этом документе).**
Правильное «мировое» геометрическое ядро для вспомогательных построений **у нас уже есть** —
это `src/draft3d/geom.js` (мировые координаты, нормаль грани, плоскость построения, выбор
видимого торца, камера). А «неверные» вспомогательные построения — это `src/sketch/construct.js`
(11 экспортов: `parallelLines`, `angleLineXY`, `angleLineTo`, `bisectors`, `normalLine`,
`intersectLines`) — они считаются **в плоскости скетча**, без world-Z и без нормали грани.

То есть починка вспомогательных построений — это **не перенос кода из partedit**, а
**перенос правил partedit в уже существующее у нас мировое ядро** и подключение 2D-редактора
к нему через тонкий адаптер. Подход partedit (`auxiliary-geometry.js` + `auxiliary-command.js`)
полезен как **эталон семантики** (плоскость построения, углы в плоскости грани, «снап только
смещает, не поворачивает нормаль», выбор базовой линии по мировым рёбрам), а не как источник кода.

### 4.3 Снапперы

| Модуль | КБ | Экспортов | Уровень |
|---|---:|---:|---|
| `src/sketch/snap.js` | 13,4 | 12 | высокий: `snapCandidates`, `pickSnap`, `orthoPoint`, `polarPoint`, `nearestOnEntity` |
| `src/solidcraft/snap.js` | 7,8 | 5 | низкий: `findSnap`, `findAlign`, `releaseConstraint`, пиксельные пороги `SNAP_PX` |

**Оба импортируются из `src/sketch/ui.js`** — два уровня одного механизма живут рядом, граница
между ними нигде не зафиксирована, а имена (`snapCandidates`/`findSnap`) пересекаются по смыслу.
Это не дублирование кода, а **неразделённый слой**.

### 4.4 Слой операций детали

| Модуль | Экспортов | Роль |
|---|---:|---|
| `src/entities.js` | 25+ | **словарь**: `ENTITY_GROUPS`, `ENTITY_KINDS`, `DRILL_TYPES`, `DRILL_TYPE_SIDE`, `BASIS_PTYPE_KIND` — 2D ↔ 3D |
| `src/sketch/side.js` | 8 | стороны: `sideState`, `holeSide`, `cutSide`, `opSide` — единый источник истины |
| `src/panelops.js` | 12 | правки: `cutMetrics`, `resizeCut`, `holeMetrics`, `editHole`, `addHole`, `addCut`, `flipHoleSide`, `groupCuts/Holes` |
| `src/sketch/opassign.js` | 24 | **построение новых** операций: `buildNewCut`, `buildNewHole`, `applyParamTo`, `applySectionEdit`, `placeProfileToFace`, `moveSectionToSide` |
| `src/sketch/ops.js` | 7 | конвертация 2D ↔ панель: `opsToSketch`, `sketchToOps`, `visibleOn`, `solidOn` |
| `src/features/model.js` | 15 | 3D-слой: `featuresOfNode`, `activeHoles`, `activeCuts`, `panelForBuild`; реэкспортирует `FEATURE_KINDS = ENTITY_KINDS` |
| `src/opseditor.js` | 4 | 3D-редактор: `applyCutSize`, `applyHoleEdit` |

Проблема: **три независимых «редактора операций»** — общий (`panelops.js`), 2D (`opassign.js`),
3D (`opseditor.js`). Имена разошлись: `resizeCut` (общий) ↔ `applyCutSize` (3D);
`editHole` (общий) ↔ `applyHoleEdit` (3D). Реэкспорт `FEATURE_KINDS = ENTITY_KINDS` — вторая
точка истины для имён операций.

**Прецедент успеха:** `src/entities.js` создан 3D-стороной именно затем, чтобы словарь не дублировали
оба редактора. Это ровно тот приём, который надо масштабировать на остальные слои.

---

## 5. Инфраструктурные факты (влияют на «микросервисы»)

- Проект — **чистый браузерный SPA** (Vite 7). Бэкенда нет; `docker-compose.yml` = один сервис
  `webviewer` на порту 5173 (`npm run dev`).
- Постоянно живущего серверного процесса **нет**. Единственный Node-процесс — `tools/viewer-mcp.mjs`
  (stdio JSON-RPC ↔ WebSocket ↔ вьювер на `ws://localhost:8765`), 12 инструментов, и то
  только на чтение/правку — **инструментов построения нет**.
- `src/scripts/runtime.js` — **синхронный** по контракту: скрипты пишут `x = Model.GetParam(...)`
  и ждут значение, а не Promise. Комментарий в коде прямо запрещает асинхронный RPC-мост.
- `src/sketch/smlib-planar.js` — 2D-операции SMLib выполняются синхронно в главном потоке
  (модуль `_planar.js` — чистый TS без wasm); wasm-ядро живёт только в worker'е BREP 3D.
- `vite.config.js`: `worker.format='es'` обязателен из-за top-level await в `smlibwasm/kernel.js`;
  `optimizeDeps.exclude` для `smlibwasm` и `replicad-opencascadejs`.
- `src/brep-worker.js`, `src/b3d/b3d-worker.js`, `src/b3d/readb3d-async.js` — **прецедент воркеров**
  с дедупликацией и кэшем; `src/history.js` — единственный undo-слой (привязан к DOM-контейнеру панели).

---

## 6. Целевое ядро (предложение)

### 6.1 Правило зависимостей

Зависимости текут **только вниз**:

```
L5  оболочка        main.js → panels.js, toolbar.js, tree.js, commands.js, history.js
L4  сервисы         scripts/ (движок), furn/, materials/, agent/
L3  приложения      sketch/ (2D), draw/ (чертежи), draft3d/ (3D), build.js (сборка 3D)
L2  домен           entities.js (словарь), side.js (стороны), ops/ (операции), profiles.js, treeops.js
L1  ядро геометрии  geom/ — векторы, контур, дуги, bbox, примитивы, трансформы  (чистый JS)
L0  формат          b3d/ (чтение/запись), modelxml.js, parse.js
```

Правила, которые это вводит:

1. **`L1` — чистый**: ни DOM, ни `three`, ни `wasm`, ни `fetch`. Всё, что можно, живёт здесь.
2. **`L4 → L5` запрещён**: сейчас `src/scripts/api/panel.js` → `src/panels.js` (DOM + localStorage) —
   нарушение. GUI-контракт скриптов (VCL) должен ходить через абстракцию, а не через DOM-док.
3. **`main.js` — единственный композиционный корень**: он и только он знает про все слои.
4. **`L3` не импортирует `L3`**: `draw → sketch` (8 рёбер) и `sketch → root` (19) — убрать,
   заменив на общий слой `L1/L2`.

### 6.2 Что куда переезжает

| Сейчас | Куда | Почему |
|---|---|---|
| `src/contour.js` (18) | `src/geom/contour.js` | геометрия контура — ядро |
| `src/b3d/xform.js` (11) | `src/geom/vec3.js` + `src/geom/xform.js` | векторы/кватернионы отдельно от полигона |
| копии `pointInPolygon` (4) | `src/geom/poly.js` — **одна** реализация | устранить расхождение |
| копии `distToSeg` (3) | `src/geom/segment.js` | то же |
| `src/sketch/geom2d.js` (23) | `src/geom/prims2d.js` | примитивы скетча — чистая геометрия |
| `src/draft3d/geom.js` (50) | `src/geom/world.js` (мировое) + `src/geom/plane.js` | мировое ядро построений |
| `src/entities.js` | `src/ops/kinds.js` | словарь операций — домен |
| `src/sketch/side.js` | `src/ops/side.js` | стороны — домен (переносим как есть, он эталон) |
| `src/panelops.js` | `src/ops/edit.js` | правки операций — домен |
| `src/sketch/opassign.js` | `src/ops/assign.js` | построение новых операций — домен |
| `src/features/model.js` | `src/ops/features.js` | 3D-слой над операциями — домен |

### 6.3 Порядок работ (этапы)

Каждый этап — самодостаточный, с проверяемым результатом.

| Этап | Содержание | Критерий приёмки |
|---|---|---|
| **Э0** страховочная сетка | characterisation-тесты на дублируемые функции (`pointInPolygon`, `distToSeg`, `cutMetrics`, `resizeCut`, `formPartsOf`) | тесты фиксируют текущее поведение, включая граничные случаи |
| **Э1** `src/geom/` | чистое геометрическое ядро: векторы, контур, примитивы, трансформы, мировое ядро построений | ни одного импорта DOM/three/wasm; дубли схлопнуты в одну реализацию |
| **Э2** мировые построения | `src/sketch/construct.js` переводится на world-space ядро: плоскость построения, нормаль грани, выбор базовой линии по мировым рёбрам | вспомогательные построения совпадают с эталоном partedit на контрольных примерах |
| **Э3** `src/ops/` | домен операций: словарь + стороны + правки + построение | 2D и 3D редакторы используют один набор; `resizeCut`/`applyCutSize` и `editHole`/`applyHoleEdit` слиты |
| **Э4** развязка скриптов | `scripts/api/panel.js` перестаёт тянуть `panels.js` напрямую | движок скриптов собирается и работает без DOM-слоя |
| **Э5** дробление god-файлов | `src/sketch/ui.js` → `src/sketch/ui/*` (11 файлов уже есть — продолжить); `src/main.js` → `src/app/*` | fan-out `sketch/ui.js` ≤ 20, `main.js` ≤ 20 |
| **Э6** движок скриптов в отдельный контекст | воркер + снимок/коммит (прецедент — `scene-machining` у partedit, `snapshotInput`) | скрипты по-прежнему **синхронны** для пользователя; состояние модели не расходится |
| **Э7** история | `src/history.js` отвязать от DOM-контейнера панели | undo/redo работает через общий слой, панель — лишь вид |

Этапы Э1–Э3 — **рефактор без изменения поведения** (кроме Э2, который чинит построения).
Этапы Э4–Э7 — архитектурные, с сохранением контрактов.

### 6.3.1 Состояние Э5 «дробление god-файлов» (замер 2026-11-12)

`node tools/fanout.mjs src/sketch/ui.js src/main.js` — измеритель fan-out:

| файл | модулей | имён | строк | одноразовых импортов |
|---|---|---|---|---|
| `src/sketch/ui.js` | 53 | 208 | 7842 | 62 |
| `src/main.js` | 48 | 162 | 4395 | 92 |

Цель этапа — ≤ 20 модулей на файл. Что уже сделано: 12 модулей в `src/sketch/ui/`
(`panels.js`, `overlays.js`, `palette.js`, `cmdbar.js`, `entitiespanel.js`,
`panelbuild.js`, …) и первый модуль в `src/app/` — `mcp-api.js` (сборка API для
MCP-моста вынесена из `main.js`, композиционный корень только передаёт зависимости).

**Как продолжать дёшево.** 62 одноразовых импорта в `ui.js` и 92 в `main.js` — это
готовая очередь на вынос: символ, который используется ровно один раз, переезжает
вместе со своим потребителем (`node tools/fanout.mjs --clusters src/sketch/ui.js`
печатает кластеры по строкам, `--ranges` — диапазон строк по каждому модулю).
Проверенный приём: вынести из `ui.js` блок отрисовки в модуль-владелец и вызвать
его одной функцией (как сделано с `drawSketchOverlays()` в `ui/overlays.js`).

**Чего нельзя сделать механически.** `ui.js` и `main.js` — замыкания над состоянием
редактора и сцены; вынос крупных кластеров требует явной передачи зависимостей.
Порядок работ, который проверен на практике (каждый шаг — отдельная функция одного
модуля, порядок отрисовки сохраняется):

| область | что выносить | куда |
|---|---|---|
| оверлеи | ✅ сделано: `drawSketchOverlays()` | `src/sketch/ui/overlays.js` |
| панели | ✅ сделано: карта «id панели → конструктор» | `src/sketch/ui/panelbuild.js` |
| операции (opassign/ops/kinds/edit/holetable/profilelib — 40 имён) | назначение операции и панель параметров | `src/sketch/ui/opsarea.js` |
| размеры (dims/autodim/consts/expr/dimedit — 16 имён) | создание и правка размеров, авторазмеры | `src/sketch/ui/dimsarea.js` |
| привязки и выделение (snap/select/selection/rubber — 25 имён) | привязки, рамка выделения, выбор единиц | `src/sketch/ui/snaparea.js` |
| модификации (shapeops/geom2d/construct/grips/modify/split — 45 имён) | построения и модификации | `src/sketch/ui/geomarea.js` |
| MCP-API | ✅ сделано: `createMcpApi()` | `src/app/mcp-api.js` |
| дерево и выделение 3D (tree/treeops/ops/features — 21 имя) | дерево модели, выбор, признаки | `src/app/tree.js` |
| BREP и экспорт (brep/elastic-model/part-drawing-mode — 36 имён) | построение BREP, режимы рисования | `src/app/brep.js` |

Проверка каждого шага: `node --test 'tools/sketch*.test.mjs'` (юниты редактора),
`node tools/sketch.ui.e2e.mjs` (браузер: 24 ok, 2 предсуществующих падения —
биссектрисы и Shift-выделение), `npm run build`.

### 6.4 Чего не делать (YAGNI)

- **Не вводить сетевые микросервисы.** Синхронный контракт движка скриптов и отсутствие
  бэкенда делают сетевое разделение дороже, чем оно окупается. Если нужен отдельный процесс —
  это Web Worker (Э6), а не Node-сервис.
- **Не переписывать `src/b3d/`.** Импорт `.b3d` работает на боевых файлах (30 файлов корпуса),
  роли полей выверены по корпусу — риск регрессий выше выгоды.
- **Не трогать `src/sketch/side.js` по смыслу** — это эталон стороны; переносить, не переписывать.
- **Не переносить код partedit дословно** — брать семантику (см. §4.2).
- **Не вводить общий `ops`-слой раньше Э0** — без страховочных тестов рефакторинг операций
  опасен: инварианты пазов/отверстий проверяются на корпусе.

### 6.5 Что сделано в П0 «Ядро» (план `docs/superpowers/plans/2026-11-10-webviewer-core-p0.md`)

Слои L1/L2 разложены, поведение не менялось. Фасады старых путей оставлены реэкспортами —
существующие импортёры не тронуты.

| было | стало | примечание |
|---|---|---|
| `src/contour.js` | `src/geom/contour.js` + фасад `src/contour.js` | 20 импортёров работают как раньше |
| `src/b3d/xform.js` | `src/geom/xform.js` (кватернионы) + `src/geom/poly.js` (`pointInPolygon`) | фасад `src/b3d/xform.js` реэкспортирует |
| векторы из `src/draft3d/geom.js` | `src/geom/vec3.js` | 11 функций векторной алгебры |
| `src/draft3d/geom.js` | `src/geom/world.js` + фасад `src/draft3d/geom.js` | мировое ядро построений |
| `src/sketch/arc3.js`, `src/sketch/curves.js` | `src/geom/arc3.js`, `src/geom/curves.js` | дуги/кривые — геометрия |
| `src/entities.js` | `src/ops/kinds.js` | словарь операций |
| `src/sketch/side.js` | `src/ops/side.js` | эталон стороны перенесён как есть |
| `src/panelops.js` | `src/ops/edit.js` | правки операций |
| `src/sketch/holetable.js` | `src/ops/holetable.js` | таблица отверстий |
| `src/features/model.js` | `src/ops/features.js` | 3D-слой над операциями |
| ядро `src/sketch/profilelib.js` | `src/ops/profile-catalog.js` | `localStorage` остался в фасаде L3 |
| `src/sketch/worlds.js` | `src/ops/world-rules.js`, `world-mutate.js`, `entity-tree.js` + `src/ops/entity-geom.js` | цикл `model ⇄ worlds` разорван транспортным слоем |

Дубли функций (`pointInPolygon`, `distToSeg`, `contourBBox`) пока **не слиты**: их поведение
зафиксировано characterisation-тестами (`tools/geom-core-characterization.test.mjs`) — слияние
вынесено за рамки П0.

---

## 7. Как проверить

```powershell
node tools/b3d-corpus.mjs          # роли полей, дерево, отверстия по корпусу
node tools/b3d-corpus-tree.mjs     # структура дерева
node tools/b3d-cuts-diff.mjs       # пазы против model.xml
node tools/b3d-fast-holes.mjs      # атрибут fast
node --test 'tools/core-layers.test.mjs' # границы L1/L2 и отсутствие циклов
node --test 'tools/*.test.mjs'     # тесты
```

Плюс: `graphify update .` и `graphify check-update .` после каждого этапа, менявшего код
(см. `docs/agents/graphify.md`).

---

## 8. Связь с остальными направлениями

| Направление | Где отражено |
|---|---|
| вспомогательные построения (partedit) | §4.2, этап Э2; семантика — `docs/agents/references.md` §1.1 |
| кромка | `src/sketch/edgeband.js` — корректная логика уже есть; нужен клик по торцу в 3D |
| материалы | §1 (furn/features изолированы) + `docs/agents/references.md` §1.3 |
| фурнитура и схемы | `docs/agents/furniture-rules.md`; здесь — только связность |
| agent flow | §5 (MCP без инструментов построения, синхронность движка) |
| микросервисы | §5, §6.4 — обоснование отказа от сетевого варианта |
