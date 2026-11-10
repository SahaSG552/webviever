# docs/agents/references.md — внешние референсы: что перенять в БАЗИС WebViewer

> **Назначение.** Сводка изученных внешних проектов и конкретный список механик,
> которые стоит перенести в наш вьювер. Каждый пункт — с указанием источника
> (файл/модуль) и нашего места назначения.
>
> Изучено (сентябрь–ноябрь 2026): `partedit.pages.dev`, `archiwood.github.io`,
> `texttocad.dev` + `github.com/earthtojake/text-to-cad`, `arche.co`,
> `github.com/awv-informatik/smlibpy` + `smlibpy.classcad.ch`.

---

## 1. partedit.pages.dev — ближайший референс (Базис-подобный, браузерный)

Самый полезный источник: это тоже браузерный CAD для мебели, читает `.b3d`,
использует нативные Базис-структуры. Модули — по `index.html` (~150 JS-модулей).

### 1.1 ВСПОМОГАТЕЛЬНЫЕ ПОСТРОЕНИЯ — главное, что «неверно» у нас

**Проблема у нас.** `src/sketch/construct.js` считает построения в **2D-плоскости
скетча**: нет world-Z, нет нормали грани, углы всегда в плоскости XY контура.
Отсюда «неверные» параллельные/перпендикулярные/угловые линии: при работе
на наклонной или вертикальной грани построение «уезжает» из плоскости панели.

**Как у partedit.** Три модуля:

| модуль | что внутри |
|---|---|
| `auxiliary-geometry.js` | чистое геометрическое ядро **в мировых координатах**: векторная алгебра (`add/sub/mul/dot/cross/length/unit`), `line/foot/parallel/perpendicular`, `perpendicularPlaneNormal`, `planePoint/planeLine`, `angleBasis/angleDirection/angleDegrees`, `intersection/segmentIntersection/projectedIntersection`, `circleIntersections`, `bisectors`. Явные допуски: `1e-9/1e-6/1e-5` |
| `auxiliary-command.js` | 4 режима БАЗИС (`parallel/perpendicular/angle/bisector`), панель с полями «Расстояние, мм» и «Угол, °». Строит **в мире**: `cameraAxes()` (right/up/normal из камеры), `constructionPlane()` (плоскость вида + ось), `basePlaneNormal()` (нормаль плоскости базовой линии через камеру/смежные рёбра), выбор базовой прямолинейной линии по **мировым рёбрам** (`collectWorldEdges` по панелям, мебели, отверстиям, силуэтам), проекция через `G.planeLine/planePoint`, снап пересечений `guideSnap` |
| `auxiliary-objects.js` | хранение построений как **узлов структуры**: `kind:'auxiliaryLine'`, цвет `0x86bc30`, `b3dExport:false`, отдельный импорт `siteAuxiliaryLines`; выбор/превью/миграция; `commitContour()` переводит построения из редактора контура в мир детали через `mapContourEditPointToWorld` |

**Ключевое правило, которого у нас нет:** *снап только задаёт смещение — он не
поворачивает нормаль*. Углы измеряются **в плоскости грани**, знак задаёт камера.

**Что перенять:**
1. Вынести чистое геометрическое ядро в отдельный модуль мира (без DOM, без three.js).
2. Построения считать **в мире**: плоскость грани + нормаль + базовая линия.
3. Базовую линию выбирать **по мировым рёбрам модели**, а не по 2D-сущностям скетча.
4. Снап не должен менять нормаль — только смещение.
5. Вспомогательные линии — узлы структуры (`b3dExport:false`), а не только записи скетча.

**Наша точка входа:** `src/sketch/construct.js` (7.3 КБ) + `src/draft3d/geom.js`
(3D-построения, уже в мировых координатах — там ядро частично есть).

### 1.2 НАНЕСЕНИЕ И РЕДАКТИРОВАНИЕ КРОМКИ

**Модуль `edge-band-projection.js`.** Нанесение кромки по торцам в 3D:
- режимы `sample` (взять образец) / `append` (добавлять);
- размещение `contour` (по контурам панели) / `projection` (клик по торцу в 3D);
- кэш проекций граней, выбор ближайшего **видимого** торца с учётом окклюзии;
- снятие/добавление кромки по клику;
- **без полного обновления модели при каждом клике** (`renderCanvas({partAppearanceOnly:true})`);
- подсветка hover жёлтым `#ffce38`.

Смежные: `edge-band-properties.js`, `edge-side-properties.js`, `scene-edge-band-colors.js`.

**Что перенять:** нанесение кромки **кликом по торцу в 3D** (у нас — только табличное
и через 2D-редактор, `src/sketch/edgeband.js`), режимы образец/добавлять, кэш
проекций граней, частичное перерисовывание сцены.

**Наша точка входа:** `src/sketch/edgeband.js` (13.2 КБ) — уже есть корректная
логика пересчёта кромок при правке контура (`relateEdge`/`remapButts`/`assignButt`,
`TOL = 0.6`). Её и надо переиспользовать, а не дублировать.

### 1.3 БАЗА МАТЕРИАЛОВ — нативная база Базиса

**Модуль `material-database.js`.** UI «База материалов и комплектующих»:
дерево групп, таблица (артикул / наименование / толщина / ширина / длина / цена /
ед. / текстура), пагинация (`PAGE_SIZE 120`), поиск, сортировка, детали с
превью текстуры и зумом, редактор материала/группы с **optimistic-concurrency**
(`version`, `revision`), режимы контекста `selection/product/edge/material`,
«добавить в проект» (создаёт **копии** материалов в проекте; материалы проекта
остаются отдельными копиями), «Общая библиотека PartEdit · только чтение».

**Модуль `local-material-library.js`.** Мост к локальному помощнику
`http://127.0.0.1:4178/v1` (Windows EXE «PartEdit Library»):
`/status`, `/pair` (токен в `localStorage partedit.localLibrary.token.v1`),
`/config` (`databasePath/texturesPath/modelsPath/fragmentsPath`), `/catalog`,
`/catalog/edit`, `/texture?id=`, `/texture?path=`, `/browse`, `/explorer/*`,
`/documents/*`, `/autosave`; источники `auto|local|shared`
(`localStorage partedit.materialLibrary.source.v1`).
- Просмотр читает **временную копию** базы; запись меняет выбранный `.FDB`
  (Базис должен быть закрыт).
- Текстуры — blob URL, в модель **не пишутся**.
- Матчинг: артикул → имя → декор (EGGER/Kronospan/… + код + поверхность).
- Статус: `matched/ambiguous/missing`.

**Модуль `material-catalog.js`.** Матчинг и параметры:
`normalize/identity/reference/decorKey/createIndex/choose/match/textureSettings/materialSaveValues`.
Layout `PARAM_TEXTURE` по БАЗИС `PR_MATERIAL_EXPORT`:
`p[11]=sizeX, p[12]=sizeY, p[9]=offsetX, p[10]=offsetY, p[13]=angle`,
`p[2]=stretch, p[3]=mirrorRepeat, p[1]=ColorUse, p[5]=reflection,
p[6]=transparency, p[7]=shininess, p[8]=brightness`. Параметры материала — массив из 14 значений.

**Что перенять:**
1. Архитектура «БД на диске + локальный помощник + веб-фронт» — у нас уже есть
   Firebird-мост (`tools/mat-tex.mjs` → `public/materials-tex.json`), но нет
   **редактируемой** нативной базы и нет режима «общая библиотека только чтение».
2. Матчинг артикул → имя → декор со статусом `matched/ambiguous/missing`.
3. 14-параметровый layout `PR_MATERIAL_EXPORT` (у нас есть только карта текстур).
4. Optimistic-concurrency при правке материала (`version`/`revision`).
5. Копирование материалов в проект при «добавить в проект».

**Наша точка входа:** `src/materials.js` (2.8 КБ, `/db/materials.json`),
`src/mattex.js` (3.3 КБ, карта → `/tex/<encoded>`), `src/mateditor.js`,
`tools/mat-tex.mjs`, `vite.config.js → texServer()`.

### 1.4 СХЕМЫ КРЕПЕЖА — нативные, с обнаружением стыков

**Модуль `fastener-scheme-catalog.js`.** Схема =
`{name, mode: symmetric|base|variable, percent, fixed, indent, endIndent, step,
additionalOffset, additionalSymmetric, minWidth, minLength, main/additional,
quantityMode: table|fixed, fixedCount, table:[{length,count}]}`.
`FastenerSchemes.validate/defaults/layout` — раскладка **по длине стыка**;
последняя строка таблицы действует и для больших длин. Редактор с группами,
drag&drop, SVG-предпросмотр. Хранение: `localStorage partedit.fastener-schemes.v1`.

**Модуль `fastener-scheme-placement.js`.** Расстановка схем в модели:
- `discover()` находит стыки панелей **по геометрии** (bbox-пересечение + контакт по толщине);
- `contact()` считает ось стыка / ширину / смещение контакта;
- `arrange()` раскладывает main/additional по длине стыка;
- `S.layout(c, length, width)` даёт позиции, `P.pattern`/`P.transformPattern` — отверстия;
- `drillMode===1` → глубина по `P.drillingLength`;
- `P.validatePlacement` — проверка попадания в панель;
- опции: «Сменить базу», «Обратная пласть», «Проверять соединяемость», пакетная установка;
- создаётся узел структуры `sourceType:1005` с `JointData` (встроенный документ)
  + дочерние узлы крепежа `sourceType:3001`;
- `FastenerCollisions.assert` — проверка пересечений.

**Модуль `fastener-native-schemes.js`.** Нативные схемы Базиса — `JointData/Scheme`
с полями `Type` (0 base / 1 symmetric / 2 variable), `StartIndent/Value`,
`StartIndent/Fix`, `PrimStep`, `EndIndent/Value`, `Percent`, `AdditStep`,
`MinWidth`, `MinLength`, `CheckIntersection`, `Thick1/Thick2`, `Table`
(строки `Length`/`FurnCount`), `Furniture` / `Additional furniture`
(тип крепежа + `Param` с `Class`, `Color`, `Plane1/2`).
Чтение/запись нативных схем **без потери расширений**; `reverseFace` —
разворот пласти вокруг оси сверления с пересчётом отверстий.

**Смежные:** `fastener-collisions.js`, `fastener-joint-overlay.js`,
`fastener-joint-context.js`, `fastener-joint-command.js`,
`fastener-joint-dimensions.js`, `fastener-joint-groups.js`,
`fastener-workbench-ui.js`, `parametric-fasteners.js`,
`parametric-fastener-sketch.js`, `parametric-hardware.js`.

**Что перенять:**
1. **Обнаружение стыков по геометрии** (у нас схемы — только записи в каталоге,
   привязки к панелям нет).
2. Раскладку крепежа **по длине стыка** с правилом «последняя строка действует
   и для больших длин» — это ровно то, что нужно агенту.
3. `validatePlacement` + `CheckIntersection` — проверки, что крепёж попадает в панель
   и не пересекается.
4. Опции «Сменить базу» / «Обратная пласть» — разворот схемы.
5. **Overlay joint** — визуализация стыка и его схемы прямо в 3D.

**Наша точка входа:** `src/furn/catalog.js` (справочник: 33 группы, 267 позиций,
201 схема, 968 строк таблиц), `src/furn/ui.js` (25 КБ — модальное окно каталога),
`src/b3d/adapter.js → fastenerFast()` (привязка крепежа к панели),
`tools/furn-schemes.mjs`, `tools/fasteners-config.mjs`.

### 1.5 ЧЕРТЁЖНЫЕ ИНСТРУМЕНТЫ

Модули: `b3d-dimensions.js`, `b3d-drawing.js`, `drawing-command.js`,
`dimension-command.js`, `frame-objects.js`, `frame-grid.js`, `surface-layers.js`.

**Что перенять:** размерные линии по БАЗИС (у нас есть свой `src/draw/*` + `autodim.js`),
слои поверхности, рамки/сетки.

### 1.6 ФРЕЗЕРОВКА И РАСКРОЙ

**Модуль `scene-machining.js`.** Воркеры: до N воркеров, очередь, дедупликация по
`contentKey` (квантование координат до `1e-7`), кэш готовых solid'ов (до 80),
стадии (`cutters/boolean/curves/bending/snaps`), отмена/повтор,
`SceneMachiningTransfer.snapshotInput` для воркера.

**Что перенять:** паттерн «снимок входа → воркер → результат» и дедупликация по
`contentKey` — пригодится при выделении движка в отдельный процесс.

### 1.7 ПРОЧЕЕ ИЗ PARTEDIT (полезно позже)

`radial-menus.js` (радиальные меню), `keyboard-shortcuts.js`,
`interface-mode.js` (режимы интерфейса), `fragment-placement.js` (фрагменты),
`measured-wall*.js` и `room-export*.js` (обмеры и экспорт комнат),
`block-elastic.js` / `block-resize.js` / `elastic-editor.js` (эластичные блоки —
у нас эластика есть, `src/b3d/elastic-model.js` 78 КБ, стоит сверить),
`property-expressions.js` (выражения в свойствах), `scene-polygon-csg.js` /
`scene-prism-csg.js` (CSG), `scene-drilling.js` / `scene-machining-transfer.js`.

---

## 2. archiwood.github.io — параметрический конструктор шкафов (SketchUp-подобный)

Лендинг системы проектирования корпусной мебели. Полезен как **источник продуктовых
идей**, а не кода.

### 2.1 Что заявлено (и что стоит перенять)

| механика | суть | наш аналог / где пригодится |
|---|---|---|
| **Стандарты бэкенда** | толщины, стандарты сверления, типы соединений — как параметрические правила | основа для «правил фабрики» (§4) |
| **Правила материалов и направления текстуры** | декор + направление текстуры задаётся правилами | у нас `front/tex` на панели (docs/agents/front-tex.md) — нужно то же, но правилом |
| **Правила фурнитуры по продуктовым линейкам** | какая фурнитура применяется к какому изделию | **прямое попадание в задачу** про фурнитуру |
| **Параметрические шкафы** | stretch / split / re-config, вертикальные деления, ящики/фасады, задние стенки/цоколи/подвесные рейки, высокие шкафы | сценарий «построить шкаф» из задания агента |
| **Авто-пазо-пазовидная фрезеровка под крепёж по бренду и правилам** | отверстия/пазы под крепёж ставятся автоматически по правилам бренда | наш `drilling.md` + `cuts.md` — нужен слой правил поверх импорта |
| **Авто-установка ручек** | центр / смещение / вертикально / горизонтально | мелочь, но полезно для параметрических фасадов |
| **Раскладка (nesting) из модели** | раскрой листов | у нас нет — большой новый блок |
| **Метки + QR + штрихкоды** | маркировка деталей | для раскроя/производства |
| **Pre-flight проверки** | недостающие детали, невозможное сверление, неверная кромка | **прямое попадание** в валидацию агентного flow |
| **Библиотека шкафов / декоративных элементов** | готовые изделия и декор | «преднастроенные модели» из задания |
| **Вывод чертежей / раскладок / меток / CNC / отчётов** | производственные выходы | у нас есть чертежи (`src/draw/*`, docs/draw-export.md) — добавить раскладку и метки |
| **Соединения** | cam-lock / дюбель, скрытый крепёж, Lamello, шип-паз, смешанные схемы | доменная модель фурнитуры (§3) |

### 2.2 UI-идеи, которые стоит перенять

1. **Pre-flight панель** — список замечаний к модели до выпуска: «деталь без кромки»,
   «отверстие вне панели», «схема крепежа не найдена». У нас есть инфраструктура
   проверок (`tools/b3d-*.mjs`) — нужен **постоянный** рантайм-слой.
2. **Параметрический изделие + правила** — пользователь задаёт размеры и материалы,
   система достраивает конструктив по правилам.
3. **Авто-установка по правилам бренда** — не «расставить всё подряд», а «согласно
   линейке Blum / Hettich / китайская ЛАЙТ».
4. **Отчёты и раскладка** как выход проектирования.

### 2.3 Чего у archiwood нет, а нужно нам

- Нет поддержки `.b3d` (закрытый формат) — наше преимущество.
- Нет **закрытого** формата и реверса — мы уже умеем.
- У них правила — в коде SketchUp-Ruby, у нас будет **версионируемая спека
  клиента** (JSON/YAML + тесты).

---

## 3. texttocad.dev + arche.co + smlibpy — agent flow

### 3.1 texttocad.dev (репозиторий `earthtojake/text-to-cad`, MIT, Python, ~18.5k ⭐)

- Плагин/скиллы для агентов: `cad`, `dxf`, `engineering-drawing`, `sdf`, `srdf`, `urdf`.
- MCP-сервер (`claude.mcp.json`).
- Локальный движок **cadgen** (порт 3245 по умолчанию).
- Скрипт `python model.py` → документ **.xbf** (части, имена, цвета, материалы,
  соединения) + экспорт STEP/GLB/STL/3MF.
- DFM-проверки, инженерные чертежи, подключение к сервисам печати/CNC.
- Установка одной командой, работает с любым агентом, поддерживающим plugins/skills.

**Что перенять (у нас уже 70 % этого):**
- У нас есть `tools/viewer-mcp.mjs` — свой MCP-сервер (stdio JSON-RPC ↔ WebSocket ↔ вьювер)
  с инструментами `get_tree/get_stats/select/set_visibility/get_node/edit_panel/
  open_sketch/snapshot/export_step/export_stl/import_model_xml`.
- У нас есть `skills/smlib-modeling/SKILL.md` — правило «агент строит не BREP,
  а деталь со структурой модели» + формат `<node>` model.xml + 7 правил + самопроверка.
- У нас есть `@classcad/smlibwasm` в зависимостях и `src/sketch/smlib-planar.js`
  (чистый TS-мост к `_planar.js` пакета: смещения и скругления — синхронно, без wasm).

**Чего не хватает:** в `viewer-mcp` нет инструментов **построения** (сейчас только
чтение/правка). Нужен полный цикл: `plan → build → validate → report`.

### 3.2 arche.co (Arche Industries / Smith)

- AI-native платформа механической разработки: описание детали на естественном
  языке → симуляция в реальном времени → готовая геометрия.
- DFM-вердикты, библиотека деталей, «Scrapyard»/CADGenBench.
- **UI-паттерн «Describe → Simulate → Build real»** — чат + код + вердикты рядом.

**Что перенять:** именно этот паттерн для панели «Агент»: не «собрать промпт →
вставить вручную», а **живой цикл с предпросмотром и вердиктами**:
задание → план (шаги) → геометрия-превью → проверки → применение к модели.

### 3.3 smlibpy (`awv-informatik/smlibpy`, сайт smlibpy.classcad.ch)

- Библиотека на NURBS-ядре SMLib: Python + **`@classcad/smlibwasm`** (JS/WASM,
  уже в наших deps) + smlibpy-three.
- MCP-сервер `smlibpy-mcp`: сессия на разговор, живой просмотр в Buerligons,
  снапшоты, поиск по CAD-синонимам, проверенные гиды по каждой функции,
  изоляция процесса и перезапуск при падении.
- STEP/brep/DXF/IGES на входе-выходе; точность ~7 знаков.
- Отличие от ClassCAD: ClassCAD — система с историей фичур, ограниченными
  скетчами, сборками, PDM.

**Что перенять:** паттерн MCP-сервера «сессия на разговор + живой просмотр +
перезапуск при падении» и **проверенные гиды по каждой функции** (у нас пока
есть только `skills/smlib-modeling/SKILL.md` на 3.8 КБ — это скелет).

---

## 4. Сводка: что переносим (приоритет)

| # | что | источник | наше место | приоритет |
|---|---|---|---|---|
| 1 | Мировое геометрическое ядро построений | partedit `auxiliary-geometry/command/objects` | `src/sketch/construct.js` → новый `src/geom/` | **P0** (жалоба «неверно») |
| 2 | Нанесение кромки кликом по торцу в 3D | partedit `edge-band-projection` | `src/sketch/edgeband.js` + `src/edgeeditor.js` | **P0** |
| 3 | Обнаружение стыков + раскладка схем по длине | partedit `fastener-scheme-placement`, `fastener-native-schemes` | `src/furn/*` | **P0** |
| 4 | Доменная модель крепежа + правила применения | archiwood (правила по линейкам) + partedit (нативные схемы) | новый `src/furn/rules` | **P0** |
| 5 | Нативная база материалов: редактирование + матчинг + `PR_MATERIAL_EXPORT` | partedit `material-database`, `local-material-library`, `material-catalog` | `src/materials.js`, `src/mattex.js` | **P1** |
| 6 | Pre-flight проверки модели | archiwood | новый рантайм-слой + MCP-инструмент | **P1** |
| 7 | Живой agent flow «Describe → Simulate → Build real» | arche.co + texttocad | `src/agentpanel.js` + `tools/viewer-mcp.mjs` | **P1** |
| 8 | Параметрические шкафы по правилам | archiwood | новый модуль конструктива | **P2** |
| 9 | Раскладка (nesting) + метки/QR | archiwood | новый большой блок | **P2** |
| 10 | Фрезеровка/раскрой в воркерах | partedit `scene-machining` | `src/brep-worker.js` + новый | **P2** |
| 11 | Радиальные меню, режимы интерфейса, обмеры комнат | partedit | UI-слой | **P3** |
