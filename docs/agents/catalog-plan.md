# AGENTS · Материалы и параметрическая фурнитура — аудит и план

> Документ отвечает на два вопроса: **какая база считается актуальной** и
> **как реализовать параметрическую фурнитуру, схемы крепежа и их установку**.
> Кромки вынесены в отдельный план: `docs/agents/edges-plan.md`.
>
> Смежные: `materials.md` (текстуры), `furniture-rules.md` (доменная модель
> и пробелы G1–G8), `drilling.md` (форма отверстия), `references.md` §1.3–1.4
> (partedit), `script-engine.md` (`Action.Properties`, `Mount/Mount1`).

Дата аудита: 2026-11-20. Источники измерений: `LITE_MAIN.FDB`,
`Fasteners.config`, `bazis-api.d.ts`, `src/materials.js`, `src/furn/*`,
`tools/furn-export.mjs`, `tools/furn-catalog.mjs`, `tools/mat-tex.mjs`.

---

## 1. Главное: что считается актуальным

| сущность | актуальный источник | что сейчас использует код | расхождение |
|---|---|---|---|
| материалы | **`E:/Работа/YandexDisk/Bazis8/Кабанизм/#_База Материалов/LITE_MAIN.FDB`** | `public/db/materials.json` (пересобран, M0) | **4 958** материалов; эффективные типы 78/2182/2120/578; выгрузка `tools/materials-fdb-export.mjs` |
| фурнитура | **`E:/Работа/YandexDisk/Bazis8/Кабанизм/#_Крепеж и фурнитура/Fasteners.config`** | `public/furniture.json` (пересобран, F0) | данных нет: **57 групп / 500 позиций / 106 схем**; `public/furniture.json` теперь из этого конфига, с `key/source/info` |
| геометрия фурнитуры | `.f3d/.fr3d` (если есть) | не подключена | `readB3dSync` **уже читает** `.f3d/.fr3d` — проверено на Camar/TIP-ON/Sensys |
| кромка | `LITE_MAIN.FDB`, эффективный тип ветки = «Кромочный материал» | строка «Кромка 1×19» | **2 120** кромок, ширина 19–43 мм, толщина 1–2 мм |

**Следствие:** обе базы пересобраны: `public/furniture.json` — 57/500/106
(F0–F5), `public/db/materials.json` — 4 958 (M0). Старые DBConvert-снимки
больше не источник истины.

---

## 2. Материалы: фактическая структура `LITE_MAIN.FDB`

### 2.1 Схема (проверено через `isql`)

| таблица | поля, важные для каталога |
|---|---|
| `MATERIAL` | `ID_M`, `ID_GRM`, `NAME_MAT`, `ARTICLE`, `PRICE`, `WEIGHT`, `HAS_TEXTURE`, `TEXTURE_ORIENTATION`, `PREVIEW`, `COMMENT`, `SYNC_EXTERNAL` |
| `GROUP_MATERIAL` | `ID_GRM`, `NAME_GROUP`, `ID_TM` |
| `TYPE_MATERIAL` | `ID_TM`, `NAME_TYPE` |
| `MATERIAL_ADVANCE` | `ID_M`, `THICKNESS`, `LENGTH`, `WIDTH`, `OVERHANG`, `LABEL_EDGE`, `PROFILE_EDGE`, `GROOVE_EDGE`, `ISTAPE`, `MIN_LENGTH`, `MIN_WIDTH` |
| `PARAM_TEXTURE` | `ID_M`, `NAME_TEXTURE`, `PARAM_1…PARAM_14`, `VRAY`, `BLENDER`, `HASH` |
| `MEASURE` | `ID_MS`, `NAME_MEAS` |

### 2.2 Фактические counts

| эффективный тип | строк | с текстурой | с `LABEL_EDGE` |
|---|---:|---:|---:|
| Листовой и погонный материал | **2 182** | 2 181 | 2 182 |
| Кромочный материал | **2 120** | 2 120 | 2 120 |
| Прочие материалы | **78** | 0 | 0 |
| Фурнитура | **578** | 5 | 341 |
| **итого** | **4 958** | — | — |

**Тип — по ветке `GROUP_MATERIAL`:** у вложенной группы `ID_TM` часто
дефолтный `1`; берётся ближайший предок с `ID_TM` 2/3/4. Иначе 742 кромки
и часть листовых уезжали в «Прочие». См. `effectiveGroupType`.

Листовые: 1 855 с толщиной > 0, 2 182 с шириной.

Кромка: **все 2 120** — `ISTAPE=1`; `PROFILE_EDGE` пуст у всех,
`GROOVE_EDGE=0`; ширина 19 / 22 / 23 / 28 / 35 / 43 мм; толщина 1 / 2 / 1.5 мм;
`OVERHANG=0`. **Нельзя** хардкодить 1×19.

### 2.3 Текстуры

`tools/mat-tex.mjs` уже умеет читать `.FDB` через `isql` (порт 14357). Для
первых листовых фактически видно:

```
PARAM_1  = ColorUse (8 369 910 = 0x7FB6F6 у всех строк; НЕ цвет)
PARAM_2  = 0
PARAM_9/10  = offsetX/offsetY (0)
PARAM_11/12 = sizeX/sizeY (1000)
PARAM_13 = angle (0)
```

Это **подтверждает** запись `references.md` (`p[1]=ColorUse`). Прежняя
трактовка «PARAM_1 = цвет» была ошибкой: `materials-tex.json` больше не
подставляет один и тот же оранжевый цвет; нет текстуры ⇒ нейтральный фолбэк.

### 2.4 Что делать с материалами

| этап | содержание | приёмка |
|---|---|---|
| **M0** ✅ | `tools/materials-fdb-export.mjs`: `LITE_MAIN.FDB` → `public/db/materials.json` с `TYPE_MATERIAL`, `MATERIAL_ADVANCE`, `PARAM_TEXTURE`; тип — по ветке групп; `--check` сверяет типы | 4 958 строк (78/2182/2120/578); 2 120 кромок; `stamp/source` есть |
| **M1** | индекс: `materialById`, `searchMaterials({type,group,q,thick,width})`, `materialTypeName`, `edgeMaterials`, `sheetMaterials`; не ломать `sheetRows/searchSheets` | UI и скрипты видят лист/кромку/фурнитуру из одной базы |
| **M2** | единый `openMaterialPicker({type, initial})`: группы, поиск, толщина/ширина, цвет, превью текстуры, кнопка «применить» | «Заменить материал» и свойства скрипта используют одно окно |
| **M3** | кромка: `LABEL_EDGE`, `ARTICLE`, `WIDTH`, `THICKNESS`, `ISTAPE`, цвет; выбор кромки в свойствах и 2D/3D | назначение кромки берёт реальную ширину/толщину, а не 1×19 |
| **M4** | API скриптов: `ChooseActive*`, `Create*Data`, `SetupObjectMaterial`, `ButtMaterialData`, `MaterialName`/`Material`; `ActiveMaterial` + цвет/текстура новой панели | `Изменение параметров материала.js`, `Excel_to_Bazis.js`, `Текущая кромка…` без заглушек |
| **M5** ✅ | `PARAM_TEXTURE`: карта пересобрана из `LITE_MAIN.FDB` (`tools/mat-tex.mjs --fdb …`): 4 297 записей, 4 238 текстур; `PARAM_1` — не цвет | текстуры находятся по имени/пути; нет файла — нейтральный фолбэк, без ошибки; масштаб/поворот из `PARAM_11/12` — следующий шаг |
| **M6** | (опционально) живой Firebird/редактирование/копии в проект/optimistic-concurrency | только после ответа пользователя (§7) |

Материалы **не блокируют** фурнитуру, но кромки (E0/E6) зависят от M0/M1.

---

## 3. Параметрическая фурнитура: что реально лежит в `Fasteners.config`

### 3.1 Факты

`Fasteners.config` — контейнер Базиса без магии BZ85, 345 КБ, **14 929**
записей, корень `Fasteners` → `Group` (57) → `Fastener` (500). Группы в файле
плоские, поэтому UI показывает их в порядке файла и делит на две ветки:
«Фурнитура» и «Схемы крепежа» (`Class=13`).

| показатель | значение |
|---|---:|
| групп | **57** |
| позиций | **500** |
| позиций с параметрической таблицей | **106** |
| строк таблиц | **848** |
| схем (`Class=13`) | **106** |
| `Type=1` (симметричная раскладка) | 83 |
| `Type=2` (переменная) | 2 |
| `Type=null` | остальные |

Классы (фактически): 1 — 48, 2 — 30, 3 — 15, 4 — 86, 5 — 23, 6 — 82,
7 — 44, 8 — 6, 9 — 29, **10 — 11 (ручки-кнопки)**, **11 — 12 (ручки-скобы)**,
12 — 8, **13 — 106 (схемы)**. Классы 10/11 в старом `roleOf` не описаны —
их нужно добавить.

### 3.2 Что есть у позиции

Реальная запись `Fastener` содержит:

```
Name, Elements, Color, Path, Class, Type,
d1, d2, h, h1, h2, …                 — форма сверления (у простых позиций)
Thick1, Thick2, HingeOffset,
StartIndent { Value, Fix }, EndIndent { Value },
PrimStep, AdditStep, MinWidth, MinLength,
Table [{ Length, FurnCount }],
Furniture { Name, Param {…}, Size, File, ObjectCache },
Additional furniture { Name, Param {…}, Size, File, ObjectCache },
Plane1 { Class, Fastener {…} }, Plane2 {…},
Plane1Holes, Plane2Holes,
CheckIntersection, CheckIntersectionInsideFurn
```

Ключевые факты:

- **`Furniture.Param`** — это уже готовая форма сверления (d1/d2/h/h1/h2,
  `Class`, `Path`), даже если `.f3d` нет. Для монтажа не обязательно читать
  файл: отверстия можно построить по `Param`.
- **`Additional furniture.Param`** — второй компонент (например, шкант рядом с
  евровинтом).
- **`Plane1/Plane2.Fastener`** — формы для двух плоскостей стыка; у них тоже
  есть `Class`/`Path`/размеры. В JSON это `{Class, fasteners:[…]}`, а не
  `Fastener`, `Fastener#2`, … (раньше дубликаты теряли вложенность).
- **`StartIndent.Fix`** — флаг «фиксированный отступ»; текущий экспорт его
  **теряет** (`extractParams` берёт только `Value`).
- **`Elements`** — дополнительные/альтернативные имена (через `\v`), нужны для
  поиска и для агента; текущий экспорт их **игнорирует**.
- **`Path`** — путь группы/поставщика; полезен как `source.path`.
- **`Type`** — режим раскладки схемы (1 симметричная, 2 переменная), не путать
  с `Class`.
- **`Table`** — количество на длину стыка; последняя строка действует и для
  больших длин (`tableFor(..., {saturate:true})`).

### 3.3 Три сущности (не путать)

1. **Позиция** (`Class` 1–12) — конкретный крепёж/петля/ручка, имеет форму.
2. **Схема** (`Class=13`) — правило: какие позиции, шаг, отступы, количество;
   собственной формы нет — формы берутся из `Furniture.Param`/`Plane*`.
3. **Форма** — набор `d1/d2/h/h1/h2/...`, определяющий отверстие.

Монтаж — это **схема/позиция → Param/Plane → отверстия на panel1/panel2**, а не
«поставить красивый меш».

### 3.4 Что теряет текущий экспорт

`tools/furn-export.mjs` уже выгружает `furniture`, `dims`, `params`, `table`,
но **до F1–F2 не выгружал** (сейчас выгружает):

- `Furniture.Param` / `Additional furniture.Param` (только имя/файл/размер);
- `Elements` (алиасы);
- `StartIndent.Fix`;
- `CheckIntersection`/`CheckIntersectionInsideFurn`;
- `Plane1/Plane2.Fastener` в нормализованном виде (теперь `{Class, fasteners[]}`);
- `Additional furniture.Name` как отдельный компонент (иногда пустой);
- стабильный ключ позиции (id `gX-fY` меняется при пересборке);
- `source.path`, `group.class`, `Elements` для поиска.

Это и есть первый технический этап F1.

---

## 4. Как Базис монтирует фурнитуру (контракт API)

Из `bazis-api.d.ts`:

| сущность | строки | смысл |
|---|---:|---|
| `TFurnitureInfo` | ~7373 | `FileName`, `Params: TParamFastener`, `FindDatumMode()` |
| `TParamFastener` | ~9159 | `DatumMode`, `FastType`, `Name` |
| `MountParams` | ~10908 | `basePlane`, `basePoint`, `boxSize`, `furnOwner`, `panel1/2`, `position`, `rotationAngle` |
| `basePlaneMount` | ~11035 | `down/inside/invisible/outside/up/visible` |
| `datumMode` | ~11037 | `box/face/faceButt/faceEdge/faceFace/joint/parallelFaces` |
| `paramFastType` | ~11041 | `blindHole/corner/doubleMiniFix/handleCab/handleKnob/hinge/hinge180/miniFix/pin/scheme/screw/shelfPin/throughHole` |
| `fastenerOperations` | ~11289 | `ChooseFurniture(Info)`, `CreateFurnitureInfo`, `MountFurniture`, `FindConnectedFasteners`, `NewHoleDrilling` |
| `TFurnButt` / `TFurnButtList` | ~7277 | `ElemIndex`, `CutIndex`, `Material`, `Thickness`, `Width`, `Allowance`, `ClipPanel`, `Overhung` |
| `TFurnPanel.AddButt` | — | `panelOperations.AddButt(panel, elemIndex, materialData?)` |
| `materialData` | ~11493 | `CreateButtMaterialData`, `SetupActiveButtMaterial`, `GetActiveButtMaterial`, … |

**Вывод:** нативная точка входа — `fastenerOperations.MountFurniture(info,
params)`. Она принимает `TFurnitureInfo` (файл + параметры) и `MountParams`
(две панели, базовая плоскость/точка, позиция, поворот). Наш `Mount/Mount1` в
свойствах должен сводиться к ней, а не быть отдельным «создать меш».

---

## 5. Целевая архитектура

```
данные
  public/db/materials.json          — НОВЫЙ экспорт LITE_MAIN.FDB
  public/materials-tex.json         — цвет/текстура (расширить advance/params)
  public/furniture.json             — НОВЫЙ экспорт Fasteners.config
  public/furniture-info.json        — НОВЫЙ: info для агента (генерируемый + overrides)
  public/furniture-files.json       — НОВЫЙ: File → {rel,size,hash}

домен
  src/materials.js                  — типы/поиск/advance
  src/furn/catalog.js               — позиции/схемы/таблицы/роли
  src/furn/info.js                  — НОВЫЙ: info, role, meaning, mount, checks
  src/furn/joint.js                 — findJoints/schemeApply (уже есть joints.js)
  src/furn/mount.js                 — НОВЫЙ: TFurnitureInfo ↔ MountFurniture
  src/furn/library.js               — НОВЫЙ: .f3d/.fr3d → узлы, кэш

API скриптов
  src/scripts/api/model.js           — Mount/Mount1, Fasterner, holes
  src/scripts/api/writing.js         — NewFurniture/MountFurniture/AddButt
  src/scripts/runtime.js             — мост ChooseFurniture/MountFurniture

UI
  src/furn/ui.js                     — каталог: роль/схема/параметры/предпросмотр
  src/material-picker.js             — НОВЫЙ: единое окно материалов (из mateditor)
  src/scripts/ui/property-panel.js   — значения NewFurniture/NewMaterial

MCP
  src/mcp/tools.js                   — describe/recommend/mount/check
```

---

## 6. `info` фурнитуры для агента

### 6.1 Где хранить

- **Генерируемая часть** — в `public/furniture.json` у каждой позиции/схемы:
  `info` (создаётся `tools/furn-export.mjs`).
- **Ручные уточнения** — `data/furniture-info.overrides.json`, ключ — стабильный
  `key`; экспорт сливает `generated ← overrides`.
- **Агент читает** `info` через `list_fasteners`/`describe_furniture`; не
  парсит `Fasteners.config` сам.

### 6.2 Стабильный ключ

`key = sha1(normName + '|' + article + '|' + class + '|' + sourcePath)`.
`id` (`gX-fY`) остаётся для UI, но **не** для агента: при пересборке каталога
он сдвигается.

### 6.3 Схема `info`

```jsonc
{
  "key": "…",
  "name": "Конфирмат 7х50 мм, Zn",
  "article": "KON 7.0X50 MP",
  "aliases": ["Конфирмат 7х50", "KON 7x50"],
  "role": "screw",                       // hinge | screw | dowel | minifix | …
  "class": 1,
  "type": null,
  "source": { "file": "Fasteners.config", "path": "Евровинты ЛАЙТ", "groupClass": 1 },

  "meaning": {
    "summary": "Стягивает две панели перпендикулярно: сквозь пласть в торец.",
    "purpose": "силовое соединение корпуса",
    "connects": ["panel", "panel"],
    "joint": "perpendicular",           // perpendicular | parallel | face | edge | …
    "loadBearing": true,
    "reversible": false,
    "blocks": []                         // что мешает ставить (полка/ящик/…)
  },

  "mount": {
    "api": "fastenerOperations.MountFurniture",
    "fastType": "screw",
    "datumModes": ["faceFace", "joint"], // подсказка, не жёсткий выбор
    "panels": 2,
    "basePlanes": ["inside", "outside"],
    "rotation": false,
    "symmetric": false,
    "params": { "d1": 8, "d2": 5, "h": 50, "h1": 50 }
  },

  "drilling": {
    "source": "Furniture.Param",         // Param | Plane1 | dims
    "units": "mm",
    "panel1": [{ "d": 5, "depth": 13, "dir": "normal" }],
    "panel2": [{ "d": 5, "depth": 34, "dir": "end" }]
  },

  "install": [
    "Выбрать две панели: пласть первой и торец второй.",
    "Базирование — по плоскости/стыку; отверстия сверлятся по Param.",
    "Проверить MinLength, толщины Thick1/Thick2, пересечения."
  ],
  "checks": [
    { "id": "thickness", "level": "error", "text": "Thick1/Thick2 должны совпасть" },
    { "id": "intersection", "level": "error", "text": "CheckIntersection" }
  ],
  "confidence": "measured"               // measured | derived | assumption
}
```

Правило: **`meaning` и `install` не выдумываются из имени**, если нет данных.
`role`/`mount`/`drilling` — из `Class`/`Type`/`Param`/`Plane*`; `purpose`/
`blocks` — из overrides или помечены `assumption`; агент видит `confidence`.

### 6.4 Что агент получает от MCP

| инструмент | ответ |
|---|---|
| `list_fasteners(filter)` | `key`, `name`, `role`, `class`, `meaning.summary`, `mount.panels` |
| `describe_furniture(key)` | полный `info` + `source` + `drilling` |
| `recommend_furniture({joint, thick1, thick2, length})` | кандидаты с `role`, `mount`, `checks`, `reasons` |
| `mount_furniture({key, uid1, uid2, params})` | созданный узел, отверстия, `fast` UID, проверки |
| `check_furniture(uid)` | конфликты/предупреждения |

---

## 7. Этапы (приоритет — фурнитура)

### F0. Актуализация экспорта (0.5–1 день) — ✅ код готов

- `tools/furn-export.mjs` читает **`Fasteners.config`** из
  `#_Крепеж и фурнитура` (не старый `public/furniture.json`).
- Пересчитать `stats`: 57 / 500 / 106 / 848.
- Добавить `key`, `source.path`, `group.class`, `aliases`.
- Тест: экспорт из фикстуры даёт ровно те же counts; старый JSON не
  используется.

**Приёмка:** `public/furniture.json` содержит 57 групп и 500 позиций; в отчёте
нет «33/267».
✅ проверено: `node tools/furn-export.mjs` → 57 / 500 / 106 схем / 848 строк;
`public/furniture.json` пересобран из `Fasteners.config`; у позиций есть `key`,
`source`, `aliases`; `fastenerByKey` и поиск по алиасам работают.

### F1. Семантика `Param`/`Plane`/`Elements` (1–2 дня) — ✅ код готов

- Выгрузить `Param` и `Additional furniture.Param` как `components[]`:
  `{ name, class, path, dims, form }`.
- Сохранить `StartIndent.Fix`, `EndIndent`, `CheckIntersection`.
- Нормализовать `Plane1/Plane2.Fastener` в `planes[]`.
- `Elements` → `aliases[]`.
- `Table` — без изменений; `Type` — режим схемы.

**Приёмка:** у «Евровинт + Шкант -32» видны 2 компонента, формы обоих, `Fix`,
`CheckIntersection=true`; у петли — `Plane1/2`.
✅ проверено: `params.StartIndentFix=true`, `checkIntersection=true`,
`furniture[].param` содержит `d1/d2/h/h1`; `Plane1/2` нормализованы в
`planes[]`, у каждой есть `fasteners[].d/h`; тест `F1` в `tools/furn.test.mjs`.

### F2. `info` и роли (1 день) — ✅ код готов

- `src/furn/info.js`: `roleOf` (дополнить классы 10/11), `buildInfo`,
  `mergeOverrides`, `validateInfo`.
- `data/furniture-info.overrides.json` — ручные `meaning`/`install`/`checks`.
- `public/furniture-info.json` — итог.
- `tools/furn-info.mjs` — генерация/проверка покрытия (у каждой позиции есть
  `role`, `mount.panels`, `drilling` или `unknown`).

**Приёмка:** `describe_furniture` по 5 позициям (конфирмат, шкант, минификс,
петля, ручка) отдаёт осмысленный `meaning`/`mount`; `confidence` не врёт.
✅ проверено: 606/606 (500 позиций + 106 схем) с полным info; `tools/furn-info.mjs
--check` — 0 ошибок; overrides (6 позиций) накладываются `mergeInfo`;
`confidence=derived`, `key` стабилен; тесты `F2` в `tools/furn.test.mjs`.

### F3. Каталог и выбор (1–2 дня) — ✅ UI, мост выбора частично

- `src/furn/ui.js`: фильтры `role/class/type`, поиск по `aliases`, карточка
  `info`, состав схемы, `Param`, предупреждения.
- `ChooseFurnitureInfo`/`ChooseFurniture` в runtime — асинхронный мост к UI.
- `NewFurniture.Value` — объект с `Mount/Mount1`.
- `Properties` picker возвращает `key`, а не только имя.

**Приёмка:** в свойствах `NewFurniture('Петли')` выбирается позиция из
актуального каталога; схема показывает состав/количество; `Mount1` — функция.
✅ проверено: фильтр по роли, карточка `info` (смысл/монтаж/установка/проверки),
поиск по `aliases`, в результате есть `fastenerKey`/`info`; `Properties`
возвращает `Key`/`info`. `ChooseFurnitureInfo` пока остаётся заглушкой: модалка
браузера асинхронна, а realm Базиса синхронный — нужен отдельный диалоговый мост.

### F4. Монтаж одной позиции (2–3 дня) — ✅ базовый монтаж

- `src/furn/mount.js`: `fastenerInfo(fastener, params)` →
  `{ FileName, Params, FindDatumMode }`.
- `MountFurniture(info, params)`:
  - `panel1/panel2` — из `MountParams`;
  - `basePlane/basePoint/boxSize/rotationAngle` — из выбора;
  - создаёт `TFastener` (узел `fastener`) и отверстия на панелях;
  - `fast` UID на отверстиях, обратная связь `FindConnectedFasteners`;
  - если есть `.f3d` — геометрия; если нет — параметрические отверстия и
    сплошные грани с рёбрами по `fast.drill` (фурнитура видна, выбирается и двигается;
    отверстия остаются её производными, а не отдельными сущностями).
- `Mount/Mount1` в `Action.Properties` вызывает этот мост.
- `ReplaceFurniture(uid, info, params?)` — замена с сохранением позиции/поворота,
  снятие старых отверстий по `fast`, новая присадка; одна запись истории.
  Реализация: `src/furn/replace.js` (чистая), UI-кнопка «Заменить…» и
  `fastenerOperations.ReplaceFurniture` в API скриптов.
- Точечная синхронизация сцены (`buildNode`), без `buildAllBrep`.

**Приёмка:** `Установка ножек.js`, `Кухонные шкафчики.js`,
`Шкаф Даната4.js` создают крепёж и отверстия; `fast` есть; undo/redo
возвращает; `Труба.js` падает не из-за монтажа.
✅ проверено: `MountFurniture(info, params)` создаёт узел `fastener`, формы
`info.drilling` → `fast.drill`, `drillCreated` сверлит переданные панели;
`Mount/Mount1` из `NewFurniture.Value` идут в него. `ReplaceFurniture(uid, info)`
снимает старые отверстия и строит новые (`tools/furn.replace.test.mjs`,
E2E `tools/furn.replace.e2e.mjs`); схемная раскладка — F5, `.f3d` — F6.

### F5. Схемы и стыки (2–3 дня) — ✅ базовая раскладка

- `findJoints` → `contact` → `planScheme` → `apply_scheme`.
- Раскладка по `StartIndent/EndIndent/PrimStep/AdditStep/table`; `Type=1/2`.
- `CheckIntersection` (G5), проверка `MinLength/MinWidth/Thick1/Thick2`.
- `reverseFace` и «сменить базу».
- `apply_scheme` создаёт `fast`-узлы и отверстия; `fast` UID; один history.

**Приёмка:** на контрольном шкафу число/позиции крепежа совпадают с эталоном;
петля под ящиком/полкой отбрасывается. ✅ G5: `src/furn/placement.js`
(мировые AABB панелей + радиус тела) исключает конфликтующие точки раскладки;
`planScheme.intersectionRequired` и `info.checkIntersection` — из данных схемы.

### F6. `.f3d/.fr3d` и визуал ✅ (меши; без дублей сверления)

- `public/furniture-files.json` из библиотек; `src/furn/library.js` грузит
  `.f3d/.fr3d` через `readB3dSync` (проверено).
- Кэш, лимит размера, fallback: без файла — fastener без меша, но с отверстиями.
- Визуал: `fastener` узел + `fast` связи; **не рисовать дублирующие цилиндры
  сверления**. Но если `.fr3d/.f3d` содержит объёмную геометрию фурнитуры —
  её рисовать; файл может содержать и формы отверстий, и меш одновременно.
  Сверление — только данные (`fast.drill`/`panel.holes`), не цилиндры.
- Источник геометрии — `Furniture.File`/`.fr3d`; нет файла — остаётся узел
  и отверстия, визуала нет (это нормально).
- Реализация: `tools/furn-mesh-export.mjs` читает `ExtraInfo` (BZ85) и пишет
  `public/furniture-meshes.json`; `src/furn/mesh.js` разбирает 28 float на
  треугольник; `src/furn/view.js` собирает three-меш; `src/build.js` вешает
  его на узел `fastener`; `attachFurnitureMeshes()` догружает после открытия.
  Группы «Вырез»/«Отверстие» помечаются и **не рисуются**.

**Приёмка:** Camar/Sensys/TIP-ON открываются; у позиции с `.fr3d` виден меш,
у позиции без файла — нет; дублирующих цилиндров сверления нет.
Проверка: `node tools/furn-mesh-export.mjs --check` + `node --test tools/furn.mesh.test.mjs`.

### F7. Поставщики и MCP (2–4 дня) — ✅ MCP-часть, поставщики впереди

- Разбор Hettich `.config` (G1b) — отдельная ветка данных; до неё `unresolved`.
- MCP `describe/recommend/mount/check` + `apply_scheme`.
- `validate_scheme` использует `info` и `Param`, а не только имя.
✅ MCP: `describe_furniture`, `recommend_furniture`, `check_furniture`
добавлены в `src/mcp/tools.js` и мост (`mcpbridge`/`mcp-api`); тесты
`tools/mcp.furniture.test.mjs`. `mount` через MCP пока выполняется скриптом
(`run_script`), отдельный op — следующий шаг.

### F8. Тесты/корпус

- `tools/furn.catalog.test.mjs`: 57/500/106, forms, info coverage.
- unit `tests/mount`: `TFurnitureInfo`/`MountParams` → holes, `fast`.
- E2E: выбор → монтаж → замена → undo; скриншоты.
- battle corpus: не хуже 209/52; целевые скрипты зелёные.

---

## 8. Порядок и зависимости

1. **F0 → F1 → F2** — данные и смысл; без этого UI будет врать.
2. **F3** — каталог/выбор (можно параллельно F2 при готовом F1).
3. **F4** — монтаж одной позиции (главный прирост).
4. **F5** — схемы/стыки (после F4).
5. **F6** — геометрия `.f3d` (параллельно F5).
6. **F7** — поставщики/MCP.
7. **M0/M1** — параллельно F0; E0/E1 — параллельно F2; **E2/E3** — после F4,
   потому что 3D-кромки и 3D-фурнитура используют один слой выбора/сцены.

**Материалы/кромки не ждут фурнитуру**, но кромочный каталог (E0) требует
M0. Поэтому разумный спринт: **M0 + F0 + F1**, затем **F2 + F3**, затем
**F4 + E2**.

---

## 9. Тесты и измерения

| проверка | чем |
|---|---|
| FDB: 4 958/2 182/2 120/78/578 | `tools/materials.fdb.test.mjs` (isql + публикация) |
| кромка: ширина/толщина/`LABEL_EDGE` | unit на `LITE_MAIN.FDB` |
| текстуры: `PARAM_1` ColorUse, `PARAM_11/12` размер | unit на 3 материалах |
| `Fasteners.config`: 57/500/106/848 | `tools/furn-export.test.mjs` |
| `Param`/`Plane`/`Fix`/`Elements` | snapshot 5 позиций |
| `info` покрытие | `tools/furn-info.mjs --check` |
| монтаж: `fast`, holes, undo | unit + E2E |
| схема: amount/positions/conflicts | `planScheme` + E2E |
| регрессия | `node tools/scripts.battle-all.mjs` — не хуже 209/52 |

---

## 10. Риски

| риск | решение |
|---|---|
| `Fasteners.config` изменится / JSON устарел | `source.hash` + `stamp`; при старте показывать «каталог устарел» |
| `Param` есть не у всех | fallback на `dims`/`Plane*`; если нет — `info.confidence=assumption` и монтаж только по имени/файлу |
| у 12/500 есть `.f3d` | монтаж не зависит от файла: отверстия по `Param`; файл — только визуал |
| схемы поставщиков не разрешены | `positions[].position=null`, `unresolved`; не выдумывать формы |
| `StartIndent.Fix` потерян | F1: выгружать `{Value,Fix}`; тест на «Евровинт» |
| `Elements` — не алиасы, а состав | проверить на 10 записях; если состав — вынести в `components`, не `aliases` |
| agent info субъективна | `confidence`, overrides, ревью пользователя; не выдавать догадку за факт |
| материал FDB меняется | M0 с `hash`; M6 — живой Firebird |
| кромка/ширина хардкод | E0/M3: только `MATERIAL_ADVANCE` |

---

## 11. Что нужно от пользователя

1. Подтвердить **`LITE_MAIN.FDB`** как единственный источник материалов и
   разрешить пересобрать `public/db/materials.json` (4 958 строк).
2. Подтвердить **`Fasteners.config`** как основной каталог (57/500/106), а
   внешние Hettich-схемы — вторичные/позже.
3. Дать **правила применения** (сколько петель на дверь, блокировки ящиков/
   полок, зазоры) — без них `meaning.blocks`/`checks` будут `assumption`.
4. Разрешить хранить **`info` overrides** в репозитории (`data/`) или только в
   пользовательском профиле.
5. Подтвердить, нужна ли **геометрия `.f3d`** в 3D или достаточно
   параметрических отверстий и упрощённого меша.

---

## 12. Ближайший коммит

1. **F0** — пересобрать `public/furniture.json` из реального `Fasteners.config`;
   добавить `key/source/aliases`.
2. **F1** — `Param`/`Additional`/`Plane`/`Fix`/`Elements`/`CheckIntersection`.
3. **F2** — `src/furn/info.js` + `public/furniture-info.json`.
4. **F3** — каталог по ролям и схемам.
5. **F4** — `MountFurniture` на одной позиции (конфирмат) + `fast`/holes/undo.
6. **M0** ✅ — `LITE_MAIN.FDB` → `public/db/materials.json`; **E0/E1** — кромки.
7. **F5/F6** — схемы, `.f3d`, затем M5/E2–E5.

---

## 13. Редакторы каталогов (M6-UI, 2026-11-21)

Реализованы окна:

- `src/catalog/materials-ui.js` — база материалов: типы/группы, поиск, список,
  карточка, цвет/текстура, добавление/дублирование/удаление, импорт/экспорт.
- `src/furn/ui.js` (`mode:'edit'`) + `src/furn/preview.js` — параметрическая
  фурнитура: карточка позиции, параметры, таблица, формы сверления и живой
  предпросмотр 2D/3D.
- `src/catalog/local.js` — локальный слой правок (localStorage) поверх
  публикаций; `.FDB`/`Fasteners.config` не перезаписываются.

Вход: тулбар «Редактирование» → «Каталоги», либо командная строка
(«база материалов», «фурнитура редактор»). Полное описание UI/UX и моста в
Firebird — `docs/agents/catalog-editors.md`.
