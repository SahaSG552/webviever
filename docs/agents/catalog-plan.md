# AGENTS · Каталог материалов и фурнитуры — аудит и план реализации

> Документ отвечает на вопрос «насколько у нас уже реализованы каталоги
> материалов и фурнитуры и что делать дальше». Это **план**, а не отчёт о
> сделанном: базовый слой свойств (`Action.Properties`) и выбор значений уже
> работают (`docs/agents/script-engine-plan.md`, этапы 3–4).
>
> Смежные документы: `materials.md` (текстуры), `furniture-rules.md`
> (доменная модель и пробелы G1–G8), `references.md` §1.3–1.4 (partedit),
> `drilling.md` (формы отверстий), `uid.md` (`fast`), `script-engine.md`
> (API скриптов).

Дата аудита: 2026-11-20. Источники измерений: `public/db/materials.json`,
`public/materials-tex.json`, `public/furniture.json`, `bazis-api.d.ts`,
`src/materials.js`, `src/mattex.js`, `src/mateditor.js`, `src/furn/*`,
`tools/furn-*.mjs`, `tools/mat-tex.mjs`.

---

## 1. Короткий вывод

| область | что уже есть | чего не хватает для боевого каталога |
|---|---|---|
| **Материалы** | выгрузка БД 3 772 строк; 1 673 листовых, у всех толщина/артикул/цвет; 1 670 с текстурой; карта текстур 4 307 записей (2 623 с файлом); выбор листа/кромки в свойствах; применение к выделенным панелям | нет полноценного браузера базы (только «заменить материал»), нет редактирования/создания, нет 14 параметров `PARAM_TEXTURE`, нет цены/ед./свеса/ленты в выборе, нет живого Firebird, нет цвета/текстуры у панели, созданной скриптом |
| **Фурнитура** | `furniture.json`: 33 группы / 267 позиций / 201 схема / 968 строк таблиц; роли `class → role`; состав схем у 200/201; стыки `findJoints`; `planScheme`; MCP `list/validate/plan/find_joints`; `.f3d/.fr3d` читаются существующим `readB3dSync` | нет реестра файлов фурнитуры и резолвера путей; нет браузерного монтирования `Mount/Mount1`; `NewFurniture.Value.Mount` пока только журнал; нет `MountFurniture`/`MountParams`; у 201 схемы поставщика состав известен, но позиции не разрешены (G1b); у 12 из 267 позиций есть файл; нет `apply_scheme`/`check_conflicts` |

**Порядок работ по значению:** сначала реестр файлов и монтирование фурнитуры
(без него каталог — справочник, а не инструмент), параллельно — единый picker
материалов с фильтрами и превью; затем свойства скриптов, проверки схем и
поставщики.

---

## 2. Материалы: что реально реализовано

### 2.1 Данные (измерено)

`public/db/materials.json` — выгрузка DBConvert (`{fields, rows, stamp, total}`):

| показатель | значение |
|---|---:|
| всего строк | **3 772** |
| листовые (`GROUP_TYPE=2`) | **1 673** |
| кромка (`GROUP_TYPE=3`) | **1 442** |
| фурнитура (`GROUP_TYPE=4`) | **578** |
| комплекты (`GROUP_TYPE=1`) | **78** |
| листовые с толщиной / артикулом / цветом | **1 673 / 1 673 / 1 673** |
| листовые с полем `TEXTURE` | **1 670** |

Поля: `ID_M, ARTICLE, NAME, PRICE, ALT_PRICE, COEF_EXC, COEF_CUT, WEIGHT,
NOAVAIL, ROUND_MODE, MEASURE, ID_GRM, GROUP_NAME, GROUP_TYPE, THICKNESS,
LENGTH, WIDTH, EDGE_LABEL, OVERHANG, ISTAPE, TEXTURE, COLOR, COMMENT, SYNC`.

`public/materials-tex.json` (мост имя → текстура/цвет): **4 307** записей,
**2 623** с найденным файлом. Цвет — `TColor` (`0x00BBGGRR`), не ARGB.

### 2.2 Код

| файл | что умеет | чего не умеет |
|---|---|---|
| `src/materials.js` | `loadMaterials`, `sheetRows`, `searchSheets`, `thickList`, `groupTree`, `rowGet`, `tcolorCss`, `tcolorHexStr` | нет поиска по всем типам, нет `materialById`, нет превью, нет кромки/фурнитуры как отдельных справочников |
| `src/mattex.js` | `loadMaterialMap`, `resolveMaterial`, `lookupKeys` (ё/е, пробелы), `decorCodes`, `texUrl` | нет параметров текстуры (`offset/angle/stretch/mirror`), нет записи |
| `src/mateditor.js` | модальное «Заменить материал» для выделенных панелей; поиск/толщина/дерево; предупреждение о толщине/кромках; `openMaterialPicker` для свойств | нет режима «просто выбрать и вернуть», нет редактирования базы, нет превью текстуры, нет кромки/фурнитуры в одном окне |
| `src/build.js` | `applyMaterialTextures` подставляет текстуру, цвет — фолбэк | нет физического размера текстуры (масштаб ≈ 1 м) |
| `vite.config.js → texServer()` | раздача текстур с диска через `/tex/...` | зависит от корней текстур |
| `tools/mat-tex.mjs` | JSON/Firebird → карта текстур, `--copy`, `--roots` | нет 14 параметров `PARAM_TEXTURE`, нет редактирования |

### 2.3 Что уже получает скрипт

- `Action.Properties.NewMaterial/NewButt` — значение с `Name/Article/Thickness/
  Width`, `SetActive()`;
- `materialData.CreateMaterialData`, `CreateButtMaterialData`,
  `SetupActiveMaterial`, `SetupActiveButtMaterial`, `SetupObjectMaterial`,
  `GetActive*`, `FormatMaterialName`, `ExtractMaterialName/Code`;
- глобал `ActiveMaterial` (`Name/Article/Thickness/Width/Make`);
- новые панели наследуют активный материал: **толщина/имя/артикул**;
- `panel.MaterialName` = «Имя\rАртикул», `panel.Material` = `{Name, Article,
  Thickness, MaterialName}`.

### 2.4 Главные пробелы материалов

| # | пробел | следствие |
|---|---|---|
| M-A | нет **единого browser-каталога** с типами «лист/кромка/фурнитура», ценами, ед., шириной, свесом, лентой | пользователь видит только «заменить материал» на панели; скриптовый picker неполный |
| M-B | нет **редактирования/создания/удаления** материалов и групп | база только read-only снимок |
| M-C | нет **живого Firebird** в браузере | снимок стареет; правки в Базисе не видны без пересборки JSON |
| M-D | нет **14 параметров `PARAM_TEXTURE`** (`sizeX/sizeY/offsetX/offsetY/angle/stretch/mirrorRepeat/ColorUse/reflection/transparency/shininess/brightness/...`) | текстура рисуется как заливка, без правильного масштаба/поворота |
| M-E | нет **optimistic-concurrency** и копий материалов в проект | нельзя безопасно править базу (partedit-опыт) |
| M-F | нет **цвета/текстуры у панели, созданной скриптом** | `ActiveMaterial` задаёт имя/толщину, но `matColor`/`tex` не заполняются |
| M-G | нет **превью текстуры** в свойствах скрипта | выбор материала — только текст и толщина |
| M-H | нет **матчинга** «артикул → имя → декор» со статусом `matched/ambiguous/missing` | возможны неоднозначные материалы при импорте |

---

## 3. Фурнитура: что реально реализовано

### 3.1 Данные (измерено)

`public/furniture.json`:

| показатель | значение |
|---|---:|
| группы | **33** |
| позиции | **267** |
| схемы | **201** |
| строки таблиц | **968** |
| схемы с таблицей | **200 / 201** |
| схемы с составом `furniture` | **200 / 201** |
| позиции схем разрешены в каталоге | **200** (массив `positions`), но у Hettich-схем `class/type/dims` остаются `null` |
| позиции фурнитуры с файлом `.f3d/.fr3d` | **12 / 267** |
| файлы в `positions` схем | **200** |

Источники: `Fasteners.config` + три файла «Схемы крепежа» Hettich
(`source.schemes` в JSON). `stats.schemesResolved/positionsResolved` в JSON
сейчас **0**, хотя массивы разрешены — это устаревшие счётчики экспорта, их
надо пересчитать (F0).

### 3.2 Код

| файл | что умеет |
|---|---|
| `src/furn/catalog.js` | загрузка/кэш, `groupTree`, `searchFasteners`, `fastenerById`, `fastenerTitle/Article`, `tableFor` (первая строка `Length ≥ L`, `saturate` — последняя), `planCount`, `schemesFor`, `schemeByName`, `schemePositions`, `schemeApplies` (MinLength/MinWidth/Thick1/Thick2), `schemeQuantity`, `roleOf/roleTitle`, `catalogStats` |
| `src/furn/plan.js` | `schemeMode` (base/symmetric/variable), `planScheme` → применимость, количество, состав, параметры раскладки, notes |
| `src/furn/joints.js` | `findJoints` — «ребро к ребру» и «ребро в плоскость»; `panelsOfModel` |
| `src/furn/ui.js` | модальный каталог: группы, поиск, параметры, таблица «длина → количество», схемы; возвращает `{fastenerId, fastenerName, schemeName, params, length, furnCount}` |
| `src/mcp/tools.js` + `tools/viewer-mcp.mjs` | `list_fasteners`, `list_schemes`, `validate_scheme`, `plan_scheme`, `find_joints` |
| `src/b3d/readb3d.js` | **уже читает `.fr3d/.f3d`** (тот же BZ85): проверено на `Навеска CAMAR 807 лев врезная.fr3d` — 1 748 записей, 1 крепёж, 4 корневых узла; на `TIP-ON серый.f3d` — профиль-экструзия |

### 3.3 Чего не хватает фурнитуре

| # | пробел | следствие |
|---|---|---|
| F-A | **нет реестра файлов** `.f3d/.fr3d` и резолвера `File` → URL | браузер не знает, где лежит файл из каталога; сканировать диск нельзя |
| F-B | **`Mount/Mount1` — заглушка** (журнал), нет `fastenerOperations.MountFurniture` | скрипт не создаёт фурнитуру/отверстия из каталога |
| F-C | **`TFurnitureInfo`/`TParamFastener` не связаны с `furniture.json`** | нет моста `fastenerId → FileName/Params/FindDatumMode` |
| F-D | **12 из 267 позиций имеют файл**, а у 200 схем состав — «имена поставщика», не позиции с формами (G1b) | по большинству схем нельзя получить геометрию/сверление |
| F-E | **нет `apply_scheme` / `check_conflicts`** | `plan_scheme` считает, но не расставляет и не проверяет пересечения |
| F-F | **`stats` каталога устарели** | агент видит 0 resolved при фактических 200 |
| F-G | **G8: два источника схем** (121 в группах + 201 в `schemes`) | неясно, какую схему предлагать по умолчанию |
| F-H | **Нет параметров поставщика** (Hettich `.config` 71 МБ, 3 084 201 запись) | петли Sensys/WingLine известны по имени, но без габаритов/форм |

---

## 4. Контракт API Базиса (что обязан уметь наш слой)

Из `AGENTS/bazis-api.d.ts`:

| сущность | строки | что важно |
|---|---:|---|
| `FurnMaterialData` | ~10880 | `name`, `thickness`, `width` — материал детали |
| `ButtMaterialData` | ~10812 | `name`, `thickness`, `width`, `isTape`, `sign`, `overhung`, `doClipPanel`, `allowance`, `cutName`, `edging` |
| `TMaterial` | ~8475 | `MaterialName`, `DiffuseColor`, `Path`, `PathAbsolute()` |
| `TFurnitureInfo` | ~7373 | `FileName`, `Params: TParamFastener`, `FindDatumMode()` |
| `TParamFastener` | ~9159 | `DatumMode`, `FastType`, `Name` |
| `MountParams` | ~10908 | `basePlane`, `basePoint`, `boxSize`, `furnOwner`, `panel1/2`, `position`, `rotationAngle` |
| `basePlaneMount` | ~11035 | `down/inside/invisible/outside/up/visible` |
| `datumMode` | ~11037 | `box/face/faceButt/faceEdge/faceFace/joint/parallelFaces` |
| `paramFastType` | ~11041 | `blindHole/corner/doubleMiniFix/handleCab/handleKnob/hinge/hinge180/miniFix/pin/scheme/screw/shelfPin/throughHole` |
| `materialData` | ~11493 | `Choose*`, `Create*`, `Setup*`, `GetActive*`, `Format/Extract` |
| `fastenerOperations` | ~11286 | `ChooseFurniture(Info)`, `CreateFurnitureInfo`, `MountFurniture`, `FindConnectedFasteners`, `NewHoleDrilling`, фильтры `DATUM_MODE_FILTER_ALL`/`PARAM_FASTENER_FILTER_ALL` |
| `panelOperations.AddButt/AddPlastic` | ~11699/11703 | кромка/пластина с `ButtMaterialData`/`FurnMaterialData` |

**Вывод:** API Базиса не даёт «каталог материалов» отдельным namespace — он
работает через `materialData` и значения свойств. Фурнитура — наоборот, имеет
явный `MountFurniture(info, params)`; это правильная точка интеграции, а
`OpenFurniture`/`Mount1` — legacy-обёртки скриптов.

---

## 5. Целевая архитектура

```
данные (JSON, без node)
  public/db/materials.json          — сырая база материалов
  public/materials-tex.json         — имя → текстура/цвет
  public/furniture.json             — каталог + схемы
  public/furniture-files.json       — НОВЫЙ: File → {rel, ua, size, hash?}
        │
сервисы (src/, чистый ESM)
  src/materials.js                  — индексы/поиск всех типов, id, поля
  src/mattex.js                     — текстура/цвет, параметры (M-D)
  src/furn/catalog.js               — каталог/роли/схемы/таблицы
  src/furn/library.js               — НОВЫЙ: резолв File → URL/байты, кэш
  src/furn/mount.js                 — НОВЫЙ: Mount/Mount1/MountFurniture
  src/furn/placement.js             — НОВЫЙ: apply_scheme/конфликты (F-E)
        │
API скриптов
  src/scripts/api/properties.js     — picker-значения Material/Butt/Furniture
  src/scripts/api/writing.js        — активный материал, создание узлов
  src/scripts/runtime.js            — глобалы ActiveMaterial/fto*, MountFurniture
        │
UI
  src/material-picker.js            — НОВЫЙ: единое окно материалов (из mateditor)
  src/furn/ui.js                    — каталог фурнитуры/схем
  src/scripts/ui/property-panel.js  — строки свойств и кнопки выбора
        │
MCP
  src/mcp/tools.js                  — list/validate/plan/find + apply/mount/check
```

Правила: данные — только JSON/манифесты; `src/` без `node:*`; большие файлы
не бандлить, грузить лениво; цвета/метрики — только `--bv-*`; `#info` не
ломать (панель операции уже встроена).

---

## 6. План по этапам

### Материалы

| этап | содержание | файлы | приёмка |
|---|---|---|---|
| **M0** | зафиксировать контракт полей и типов; тесты на текущую выгрузку | `src/materials.js`, `tools/materials.*.test.mjs` | 1 673 листа, 1 442 кромки, 578 фурнитуры; поиск по типу/группе/толщине |
| **M1** | индекс всех типов: `materialById`, `materialGroups`, `materialFields`, `searchMaterials({type,group,q,thick})`; не ломать `sheetRows/searchSheets` | `src/materials.js` | UI и скрипты получают лист/кромку/фурнитуру без дублирования |
| **M2** | единый `openMaterialPicker({type, initial, title})`: дерево типов/групп, поиск, толщина, ширина, цвет, превью текстуры, возврат объекта значения | новый `src/material-picker.js`; `src/mateditor.js` использует его | «Заменить материал» и свойства скрипта работают одним окном; нет литералов цветов |
| **M3** | свойства: `NewMaterial/NewButt` получают полный набор полей; `SetActive` пишет цвет/текстуру в новую панель; превью в строке | `properties.js`, `writing.js`, `property-panel.js` | новая панель после `SetActive` имеет толщину/имя/артикул/цвет/текстуру; XML round-trip |
| **M4** | API-скрипты: `materialData.Choose*` открывают picker (асинхронный мост), `Create*` отдаёт полный объект, `SetupObjectMaterial` меняет толщину при флаге; `panel.Material`/`MaterialName` | `writing.js`, `runtime.js` | `Изменение параметров материала.js`, `Excel_to_Bazis.js`, `Текущая кромка…` без заглушек |
| **M5** | текстуры: `PARAM_TEXTURE` (14 полей), масштаб/поворот/смещение, кэш, fallback цвет; превью | `tools/mat-tex.mjs`, `mattex.js`, `build.js`, `store/tex-cache.js` | текстура на панели совпадает с Базисом по масштабу/углу; нет файла → цвет |
| **M6** | (решение) живой Firebird/редактирование/копии в проект/optimistic-concurrency | `tools/`, `src/mateditor.js` | отдельный этап после ответа пользователя (§8) |

### Фурнитура

| этап | содержание | файлы | приёмка |
|---|---|---|---|
| **F0** | пересчитать `stats`; собрать `public/furniture-files.json`: `File → {rel, size, hash, source}` из библиотек фурнитуры; инструмент `tools/furn-files.mjs`; проверка 12 позиций + 200 scheme-файлов | `tools/furn-files.mjs`, `public/furniture-files.json` | 0 «неизвестных» файлов у 12 позиций; отчёт missing по 200 схемам |
| **F1** | браузерный загрузчик `.f3d/.fr3d` через `readB3dSync`/`readB3dSmart`; нормализация шаблона, кэш, лимит размера | новый `src/furn/library.js` | `loadFurnitureFile(file)` отдаёт узлы/габарит; повторный вызов из кэша |
| **F2** | мост `TFurnitureInfo`: `fastenerId/file → info`; `fastenerOperations.MountFurniture(info, params)`; `Mount/Mount1` создают узел и отверстия; `FindDatumMode` | `src/furn/mount.js`, `writing.js`, `runtime.js` | `Установка ножек.js`, `Кухонные шкафчики.js`, `Шкаф Даната4.js` создают крепёж; `fast`/`holes` в дереве; E2E скриншот |
| **F3** | свойства: picker возвращает `{fastenerId, FileName, params,...}`; `NewFurniture.Value` — реальный info; параметры схемы в панели | `property-panel.js`, `furn/ui.js`, `properties.js` | `Aventos HF`/`Труба` с выбранной фурнитурой не падают; XML Load/Save сохраняет info |
| **F4** | `apply_scheme`: `findJoints` → `planScheme` → placement по `PrimStep/AdditStep/Start/EndIndent/table`; `check_conflicts` (G5), `CheckIntersection` | `src/furn/placement.js`, `src/mcp/tools.js` | на контрольном шкафу число/позиции крепежа совпадают с эталоном; конфликт петля↔ящик даёт ошибку |
| **F5** | G1b: разбор поставщицких `.config` (Hettich Sensys/WingLine) → позиции с dims/формами; связать с 201 схемами | `tools/furn-export.mjs`, `tools/furn-link.mjs`, новый парсер | у 201 схемы есть resolved-позиции или явный `unresolved`; отчёт покрытия |
| **F6** | MCP: `list_furniture_files`, `mount_furniture`, `apply_scheme`, `check_conflicts`; документация и тесты | `src/mcp/tools.js`, `tools/viewer-mcp.mjs` | агент может выбрать → смонтировать → проверить по uid |

### Порядок и зависимости

1. **F0 + M1 + M2** — можно параллельно; это снимает «слепой» выбор.
2. **F1** зависит от F0; **F2** — от F1.
3. **M3/F3** — после M2/F2; это точка входа пользователя.
4. **F4** — после F2; **M5** — параллельно F4.
5. **F5** — отдельная ветка данных, не блокирует F2–F4.
6. **M6** — только после решения по живому Firebird.

---

## 7. Тесты и измерения

| проверка | чем |
|---|---|
| материалы: типы/поля/поиск/толщины | новый `tools/materials.catalog.test.mjs` на `public/db/materials.json` |
| picker: фильтр типа, возврат полного объекта | DOM-тест `linkedom` или Playwright |
| текстуры: имя/ё/дефис/путь/цвет | `mattex` unit + `tools/mat-tex.mjs --no-copy` |
| фурнитура: stats, роли, схемы, таблицы | `tools/furn.catalog.test.mjs` (или текущие тесты) |
| файлы: `furniture-files.json` покрывает 12 позиций | `tools/furn-files.mjs --check` |
| `.f3d/.fr3d`: чтение и шаблон | unit на `Навеска CAMAR 807…fr3d`, `TIP-ON…f3d` |
| Mount: трансформация/панели/отверстия | unit + E2E `Кухонные шкафчики.js`, `Шкаф Даната4.js` |
| базовая регрессия скриптов | `node tools/scripts.battle-all.mjs` — не хуже **209/52** |
| E2E UI | панель свойств, picker, `#info` restore, нет console errors |

---

## 8. Риски и решения

| риск | решение |
|---|---|
| `.f3d/.fr3d` большие/битые | ленивая загрузка, лимит, fallback: fastener без геометрии + журнал |
| нет файла у 255 позиций | каталог показывает «файл не подключён», Mount создаёт только запись/отверстия по dims, не падает |
| 201 схема поставщика не разрешена | F5 отдельно; до неё `unresolved` в отчёте, не выдумывать dims |
| снимок материалов стареет | M6 (Firebird/редактор) или явная кнопка «обновить выгрузку» |
| права на папки фурнитуры | File System Access / манифест, запрос до запуска (как `fsNeeds`) |
| текстуры с другими корнями | каталог корней + `resolveTexture` по имени, отчёт missing |
| правила «сколько петель на дверь» отсутствуют | не выдумывать: F4 использует только данные схемы; правила — отдельный документ от пользователя |
| две системы схем (G8) | показывать `sourceFile`/`duplicateOf`, не склеивать молча |

---

## 9. Что нужно от пользователя

1. **Корни библиотек** `.f3d/.fr3d` и текстур (для манифеста и `texServer`).
2. **Живой Firebird** или подтверждение, что достаточно JSON-снимка.
3. **Правила фабрики**: петли на дверь по высоте, блокировки ящиков/полок,
   допустимые зазоры, приоритет схем (G8).
4. **Поставщицкие каталоги** (Hettich `.config` и др.) — можно ли их разбирать
   и хранить выгрузку.
5. Нужны ли **редактирование базы** и **копии материалов в проект** (M6) или
   достаточно выбора/применения.

---

## 10. Ближайший коммит (рекомендация)

1. `M1` — индекс материалов всех типов + тесты.
2. `F0` — `furniture-files.json` + пересчёт stats.
3. `F1` — `src/furn/library.js` и чтение `.fr3d`.
4. `F2` — `Mount/Mount1`/`MountFurniture` на одном реальном файле.
5. `M2/F3` — единый picker и свойства.
6. `F4` — `apply_scheme` + `check_conflicts`.
7. `M5` — параметры текстур.
8. `F5`/`M6` — по ответам пользователя.
