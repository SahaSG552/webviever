# Рефакторинг 2д-редактора: анализ и план

Статус: план согласован с пользователем (см. §1 «Решения»). Эталон — 2д-инструменты
Rhino 8, декомпиляция в `E:/Работа/Programming/RhinoMCP/research/` (README_2D.md).

## 0. Статус фаз (обновляется по мере работы)

| Фаза | Статус | Коммит / примечание |
|---|---|---|
| Ф0 единый реестр | **готово** | `commands.js` = единственный источник (COMMANDS/CONSTRAINTS/ACTIONS/PANELS, hotkeyIndex); в ui.js удалены TOOL_KEYS/SHIFT_TOOLS/CONS_KEYS/TOOL_TITLE; конфликты хоткеев разрешены (политика в шапке commands.js); группы для тулбаров генерируются из реестра; тест `tools/sketch.registry.test.mjs` |
| Ф1 декомпозиция | в работе | вынесены ui/topbar.js, ui/theme.js, ui/history.js; **d23e6e5**: section panel → `ui/sectionpanel.js`; **b8d3abb**: `panelCtx()` → `ui/session-context.js`; **c11477d/3396ea5/000baa5**: `up`/`move`/`key` → `ui/pointer.js`; **4653db5**: drawing-tools → `ui/drawtools.js`; **b98453f**: `assign`/`select` → `ui/selecttools.js`; **684e3ad**: curve tools → `ui/curvetools.js`; **0a174c5**: optools; **fd6f76d**: geomtools; **3c95b80**: rubber/convert → `ui/misc-tools.js`; **c30ba5c/f43ab09**: все 5 dim input-типов → `ui/dimtools.js`, ui.js 8031→**6054**; далее: chain/editing после аудита требований к инструментам |
| Ф2 кадр/проекция | в работе | Ф2а готово: изоляция белым списком в `openSketchFor` (belongsToTarget, объекты без узла скрываются) + отложенный `attachFurnitureMeshes` (deferredFurnitureAttach → onDispose); код вошёл в коммит `0f4b68c` параллельной сессии render3d; далее Ф2b: живой ext, синхронизация panel.sketch↔contour |
| Ф3 тулбары/панели по конвенции | **готово** | `ad9b42c` Ф3а — бэнды `toolbar.js` (докинг/стейт/localStorage); `cabd437` Ф3b — панели мультивидимы; плавающая палитра убрана, команды и панели — из четырёх бэндов, 2D-панели — в прокручиваемую правую dock-колонку |
| Ф4 оснап v2 | **готово** | `2aa784e` — pick-box, гистерезис, компаратор по контракту Rhino; dock-панель галочек, временные Ctrl-точки, aux/xline intersections с локальным bbox-отбором (без лимита первых 60 entities) |
| Ф5 командная машина | **готово** | `2c87d56` Ф5а сессии GetPoint; `69eb5e3` Ф5б chamfer/connect/offset; `7ccd4cc` Ф5в align/distribute/setpt; `8137837` Ф5г DimensionStyle; `8470698` Ф5д командные бэнды по §3.1, легаси-ветки line/rect/circle сняты |
| Ф6 кромки | **готово** | `a9fe883` — allow/clip/over (инструмент + панель), hover-подсветка ребра, строка↔ребро, частичная кромка (деление ребра + ремап, тесты `sketch.edgeadv`) |
| Ф7 параметрика | **готово** | `e8b560d` — Ширина/Высота правят контур (`scaleEntitiesXY`, шаг undo), ошибки выражений кликабельны; driving-размеры/rebind — из Ф5 |
| Ф8 undo-стек общий | **готово** | `99ea2dd` — единый снимок sk+butts+cutEdits/holeEdits+matEdits, совместим со старыми |
| Ф9 проверка/доки | **готово** | юниты 1850 pass; corpus 100%/100%, corpus-tree 24/24, cuts-diff/fast-holes 0 расхождений; e2e-линии: ui 25/1, transform 10/0, curveops 10/0, consts 14/2 (старые FAIL до рефакторинга); graphify обновлён |

Проверочная база: e2e на Playwright (`sketch.ui/tools/consts.e2e.mjs`, dev-сервер
`npx vite --port 5181` + `SKETCH_URL=http://localhost:5181/?sample=…&sketch=…&face=top`).
БАЗОВАЯ ЛИНИЯ (коммит 1c5b09b, до рефакторинга): ui 25 ok/1 FAIL · tools 27 ok/3 FAIL ·
consts 14 ok/2 FAIL — эти падения существовали до рефакторинга; критерий регрессии —
отличие от линии. Внимание: при двух запущенных dev-серверах e2e флакает (нагрузка)
— базовую линию снимать на одном сервере.

## 1. Решения (зафиксированы)

| Вопрос | Решение |
|---|---|
| Кадр 2д | **Оставить «2D поверх 3D»** (подпроект C): камера 3D встаёт на грань, 2D-слой проектируется той же камерой. Изолированный вьюпорт — не делать. |
| Формулы | **Полная параметрика**: выражения/константы управляют и геометрией контура, и габаритом детали (`panel.w/h` — пересчёт контура и рамки). |
| Панели | **Несколько док-панелей одновременно, как в 3д**: независимые, докинг, видимость в меню ПКМ. Режим «видима одна» — убрать. |
| Тулбары | **По конвенции главного модуля**: бэнды `toolbar.js`, регистрация, докинг/перемещение, стейт в localStorage. |
| P0 функционала | Оснап-движок v2 + правка кривых + кромки + константы/формулы (все четыре). |

### Требования к инструментам (owner, 21.12)

Для **каждого** инструмента (построение, размеры, правка, операции) обязательны:
- подсказка, как пользоваться инструментом, **на каждом шаге**;
- **ghost preview** результата текущего шага до подтверждения;
- редактируемые параметры через командную строку/панель (стандартный контракт);
- созданные элементы остаются редактируемыми: узловые точки/grips можно перемещать,
  значение размера и геометрия пересчитываются, undo/redo сохраняются.

Это критерий готовности для всех текущих и будущих tool-модулей, включая dimtools,
curvetools, optools, geomtools, drawtools и selecttools.

Аудит: `docs/agents/2d-tool-audit.md`. **P0-1 выполнен (b000e28)**: мост
`session.preview* → state.preview*`. **P0-2 выполнен (3c3593f)**: TOOL_INFO покрывает
реестр 42/42. **P0-3 выполнен (e656a90)**: гард `tmpAllPoints` устранил NaN. Следующий шаг —
**P0-4**: `hist.sync()` в Delete и `placeAutoDims/clearAutoDims` — выполнен (4529e18), P0 завершён.
Следующий этап — **P1-1**: `dim linear/aligned` → сессии с ghost preview и корректными подсказками —
выполнен (63aa7af). **P1-2 выполнен (91b1fbc)**: radius/diameter/angle → сессии с variant prompts.
**P1-3 выполнен (444bf33)**: chain mode lifecycle (startDimChain/setTool/Esc) исправлен.
**P1-4 выполнен (`c49e68f`, `d6b57aa`, `9452fdd`)**: onDynamic chamfer/connect/offsetMultiple,
rubber (prompts/Dx/Dy/ghost/hist), selecttools (cmd + сброс nodeEdit). База тестов 2342/2340.
**P2 завершён** (итог и документированные исключения — `docs/agents/2d-tool-audit.md`, раздел «Итог P2»).
Далее по плану остаются Ф1 декомпозиция `ui.js` и Ф2b живой `ext`/синхронизация `panel.sketch ↔ panel.contour`.

## 2. Диагноз (факты аудита)

### 2.1 Что хорошо (не трогать, опереться)

Ядро чистое и протестированное: `src/sketch/geom2d.js`, `shapeops.js`,
`edgeband.js` (правила §33, ремап кромок при правке контура), `solver.js` +
`turns.js`, `expr.js` (парсер с кириллицей, циклы; `tools/sketch.expr.test.mjs`
16 pass), `consts.js`, `dims.js`, `autodim.js`, `model.js`, `persist.js`
(`<sketch v="1">` в model.xml, `src/parse.js:66`, `src/modelxml.js:64`).
Реестр команд есть: `src/sketch/commands.js` (30 команд, варианты с памятью).
Частичная экстракция UI уже начата: `src/sketch/ui/` — 16 файлов.

### 2.2 Шесть заявленных проблем — корневые причины

1. **Меши фурнитуры в проекции.** Изоляция в `openSketchFor`
   (`src/main.js:3494–3500`) — чёрный список: скрывается только объект с чужим
   `uid` **и** `isMesh/isLine/…`; объект без `userData.node` не скрывается
   вовсе. Меши фурнитуры добавляются асинхронно (`attachFurnitureMeshes`,
   `src/main.js:5590`, без await) — вошедший в 2д во время догрузки видит их
   поверх чертежа. Побочно: `onDispose` возвращает `visible=true` всем скрытым,
   включая скрытые пользователем до входа.
2. **Контур не совпадает с деталью.** При входе предпочитается сохранённый
   `panel.sketch`, а не актуальный `panel.contour` (`ui.js:172–175`); правки
   контура вне 2д не синхронизируются. Габарит `ext` считается один раз
   (`ui.js:203–212`), пересчитывается только в `setFace` (`ui.js:7724`).
3. **Кромки.** Интеракция — только клик по целому ребру (`ui.js:3288–3324`);
   нет частичной кромки, нет правки `allow/clip/over` (читаются в таблице,
   `src/sketch/edges.js:57–82`, не редактируются), толщина/ширина — глобально
   на сеанс, нет hover/подсветки.
4. **Редактирование.** Логика жестов — switch-каскады: `downInner`
   (`ui.js:2952–3959`, ~1000 строк), `move` (`5525–5851`), `up`, `key`
   (`5987–6219`). Undo — только снимки `sk` (`ui.js:440–476`); кромки
   (`state.butts`), операции (`cutEdits/holeEdits`, `ui.js:560–562`) и материал
   (`matEdits`) в истории не участвуют.
5. **Константы/формулы.** `Ширина/Высота` берутся из кэша `ext`
   (`systemConsts`, `ui.js:5379–5381`); значение применяется только к
   размерному ограничению (`consts.js:96–99`) и не ведёт геометрию при drag;
   `panel.w/h` из выражений не пересчитывается; ошибки — по одной тостом
   (`ui.js:699`).
6. **Тулбар.** 2д строит свой топбар-оверлей (`ui.js:341–352`, кнопки
   `topBtn` `ui.js:6660–6751`) мимо системы бэндов `toolbar.js`
   (`makeToolbar/ensureBand/TOOLBAR_NAMES`): не докится, стейт не сохраняется,
   текстовые кнопки без иконок, иконки 14px вместо 20px.

### 2.3 Техдолг

- **Монолит**: `src/sketch/ui.js` — 8 031 строка; `openSketchMode()` —
  замыкание 169→8031 с 251 вложенной функцией; `panelCtx()` — ~90 полей.
- **Хоткеи в 3+ реестрах с конфликтами**: `TOOL_KEYS`/`SHIFT_TOOLS`
  (`ui.js:5941–5975`), `CONS_KEYS` (`ui.js:6299`), `key:` в `commands.js`,
  подписи в `palette.js`. Задвоены `E`, `Shift+R`, `Shift+G`, `Shift+A`, `K`.
- Имена инструментов в 3 местах (`tools.js TOOL_INFO`, `TOOL_TITLE`
  `ui.js:2736–2750`, `palette.js`); `elemLength` дублируется (`edges.js:24`,
  `edgeband.js:31`); hex-фолбэки `THEME` (`ui.js:486–497`); панель сечения не в
  `panelbuild.js`; в реестр инструментов примешаны панели
  (`tools.js`: details, ops, edges, contour, expressions).
- Панели пересобираются целиком при каждом `refreshPanel` (`ui.js:1743–1752`).

## 3. Архитектура-мишень

```
src/sketch/
  core/          (без DOM, как сейчас: geom2d, shapeops, solver, turns,
                  constraints, expr, consts, model, contours, edges, edgeband,
                  edgeops, ops, bazis, persist — переезд без изменения логики)
  commands/
    registry.js  ЕДИНЫЙ реестр: { id, name, icon, hotkey, group, variant Families,
                  params:[контракт], prompts:[строки], runtime:{enter,down,move,
                  up,key,cancel,commit,cursor,overlay} }
    draw.js      line, polyline, rect(+3P/скругление), circle, arc, slot,
                  polygon, ellipse, spline, point
    modify.js    move, copy, rotate, mirror, scale, array(linear/polar), setpt
    curves.js    trim, extend, split, offset, fillet, chamfer, join, explode,
                  filletcorners, curveboolean
    annotate.js  dim (linear/aligned/chain/base), radius, angle, text, leader,
                  autodim
    edges.js     кромка: назначение, частичная, свойства
  session/       машина сессии GetPoint: очередь промптов, констрейнты
                  (линия/окружность/расстояние), числовой ввод, undo-опция
  osnap/         движок привязок v2 (см. Ф4)
  ui/            (уже есть; добить: топбар→бэнды, мульти-панели, section в
                  panelbuild, панель параметров операции, панель ошибок выражений)
```

Правила:
- каждая команда — объект в реестре; ни одного нового if-каскада в
  down/move/up; ввод-машина диспетчирует по `runtime` активной команды;
- контракты параметров — по схеме Rhino (`rhino_2d_param_map`):
  `number/enum/flag/object/boolean`; панель параметров операции строится
  генерически из контракта;
- хоткеи — только из реестра; подписи палитры и подсказки — генерируются;
- вся UI-графика — токены `src/ui/design/tokens.css`, иконки `icons.js` (сетка
  24, в кнопках 20px), литералы запрещены.

### 3.1 Компоновка из Rhino (66 панелей → тулбары/панели 2д)

Источник — фактическая поверхность Rhino 8:
`RhinoMCP/research/rhino_2d_commands.json` (66 панелей, сняты с живого Rhino) +
`rhino_2d_manual.md` (вкладка → панель → команда → шаги → опции). Компоновка
2д-редактора повторяет группы Rhino; из 66 панелей к 2д-редактированию
релевантны 18, остальные — 3D/меш/сетка/рендер (не переносим).

| Тулбар 2д (бэнд) | Панель-эталон Rhino | Состав (adopted) | Отложено | Не переносим |
|---|---|---|---|---|
| **Рисование** | Curve Drawing (30) + Lines/Arc/Circle/Ellipse/Rectangle/Polygon (флауты) | line, lines, polyline, curve/interpcrv, circle, arc, ellipse, rectangle, polygon, point; флауты-варианты (Rect: 3Point/Vertical/Rounded; Arc: Center/StartPoint/3Point/Tangent) — как флауты Rhino, у нас — шеврон-попап | helix, parabola, conic, handlecurve, sketch (P2) | curvaturegraph, emap, zebra, extractsrf |
| **Правка кривых** | Curve Tools (55) + Extend (4) | fillet, chamfer, filletcorners, connect, offset, offsetmultiple, extend, extenddynamic, trim, split, join, explode, curveboolean, pointson/pointsoff (grips) | blend, blendcrv, arcblend, match, symmetry, rebuild, fair, fitcrv, simplifycrv, convert, tweencurves, subcrv, insertknot (P1–P2) | offsetcrvonsrf, crv2view, csec, makeperiodic |
| **Трансформ** | Transform (32) + Move (8) + Array (6) + Scale (6) + Align And Distribute | move, copy, rotate, scale/scale2d/scale1d, mirror, array, arraypolar, orient, align, setpt, distribute; флауты Move/Array/Scale | softeditcrv, softmove (P1) | rotate3d, twist, bend, taper, shear, flow, cageedit, boxedit — 3D |
| **Размеры** | Dimension (24) + Drafting (частично) + Annotate (5) | dim, dimaligned, dimrotated, dimangle, dimradius, dimdiameter, centermark, text, leader, dot, hatch, setlinetype | dimordinate, dimarea, dimcurvelength, importannotationstyles, revcloud, dimrecentertext (P1) | dimvolume, dimcreaseangle |
| **Привязки/режимы** | панель Osnap (Modeling Aids) + Organic (gumball, dragstrength, lasso) | Osnap-панель: 12 тумблеров, Disable, Project, Ortho, Planar, pick-box; gumball 2д + drag strength; lasso | — | snaptosubdobject |
| **Вид/селекция** | Visibility (24) + Select-панели + Display (частично) | selall/none/invert, selcrv/seldim/selpolyline, lasso, selrectangular, hide/show/isolate/unisolate, lock/unlock, zoom/pan | selu/selv/nextu (точки NURBS, P2) | showindetail, clippingplane |
| **Измерения** | Analyze (33) + Mass Properties (7) | distance, length, angle, radius, area, boundingbox, evaluatept (координаты курсора) | areacentroid, gcon, crvdeviation (P2) | объёмные/3D-анализы |
| **Порядок/слои** | Draw Order (5) | bringtofront, sendtoback, bringforward, sendbackward | cleardraworder | — |
| **Панели (док)** | Drafting/Layout (частично) | стили размеров/линий (аналог DimensionStyle), свойства документа 2д | importlayout, print (P2 — есть «Выгрузка чертежей») | layout, detail, changespace |
| **Присадка (мебельное)** | **Holes Toolbar (10)** — готовый эталон! | roundhole/makehole/placehole, movehole, copyhole, rotatehole, arrayhole, arrayholepolar → маппинг на нашу фурнитуру/сверление (`fast.drill`): перенос/копия/массив отверстий через крепёж | untrimholes | revolvedhole (3D) |

Принцип соответствия: **вкладка Rhino → тулбар-бэнд 2д; флаут Rhino →
шеврон-попап варианта команды** (уже есть в `commands.js` — сохранить модель);
командная строка Rhino → наша командная строка + строка опций (Ф5).
Из 578 команд эталона в 2д-ядро входит ~95 (adopted выше), ~60 отложено (P1/P2),
остальные — вне домена 2д-редактора.

## 4. Фазы

### Ф0. Реестры (фундамент)
- Расширить `src/sketch/commands.js`: иконка, группа, контракт параметров,
  промпты, `runtime`-слоты; удалить `TOOL_INFO.name`-дубли и примесь панелей в
  `tools.js`; один реестр хоткеев, конфликты разрешить (таблица в файле).
- Критерий: палитра, командная строка и клавиатура читают один источник;
  grep не находит `TOOL_KEYS/SHIFT_TOOLS/CONS_KEYS/TOOL_TITLE`.

### Ф1. Декомпозиция ui.js
- Режем по швам `src/sketch/ui/`: ввод-машина (диспетчер на реестр), сессия,
  draw-слои, undo-стек, топбар, панели. Панель сечения → `panelbuild.js`.
  `panelCtx()` → явный интерфейс сессии. `openSketchMode()` сжимается до сборки
  (~300–400 строк).
- Критерий: `ui.js` < 1500 строк или исчезает; каждый слой < 1000 строк;
  все sketch-тесты зелёные.

### Ф2. Кадр и проекция (поверх 3D)
- Изоляция — **белый список**: скрыть всё поддерево сцены, кроме целевой
  панели (+ её ghost); объекты без `userData.node` скрываются тоже; асинхронный
  `attachFurnitureMeshes` не аттачит при активном `sketchMode` (или аттачит в
  скрытое). Восстановление видимости — только ранее видимого (снимок `visible`).
- Контур — мастер-геометрия: при входе сверять `panel.sketch` с `panel.contour`
  (версия/rev), при расхождении — пересборка скетча из контура; `ext` — живой
  (пересчёт при каждой правке контура, `applyEdits`, `setFace`).
- Критерий: на реальных .b3d из корпуса меши фурнитуры не видны в проекции;
  после ресайза детали в 3д проекция открывается по актуальному контуру;
  константы Ширина/Высота сразу актуальны.

### Ф3. Тулбары и панели по конвенции
- 2д-полосы — через `makeToolbar`/бэнды `toolbar.js`: группы «Рисование»,
  «Правка», «Размеры», «Привязки», «Вид»; докинг/перемещение, стейт в
  localStorage, иконки 20px, сплит-кнопки (иконка сверху, стрелка снизу).
- Панели: убрать режим «одна видима»; `mountDockPanels` без `openPanelId`-
  логики; докинг в колонки, видимость через `panelMenuEntries()`; точечный
  `refreshPanel` вместо пересборки DOM.
- Критерий: раскладка 2д-тулбаров и видимость панелей переживают перезагрузку;
  визуальная сверка с 3д-панелями (иконки/метрики) по §panels-layout.

### Ф4. Оснап-движок v2 (по Rhino)

**Правило моментов привязки (внедрено после жалобы «линии привязок при
простом ведении курсора»):** привязки и вся их визуализация (маркеры точек,
пунктирные направляющие выравнивания, орто/полярные лучи, пилюля координат)
считаются и рисуются **только при манипуляции** — активная команда (сессия
`state.session`), перетаскивание (`state.drag`) или выбранный инструмент
построения/правки (`state.tool !== 'select'`). Реализация: `isManipulating()`
в `src/sketch/ui.js`, гейт в `move()` и в пересчёте после клика. На простом
ховере инструментом «Выбор» привязка не вычисляется вовсе (`state.snap =
null`) — маркеры не должны преследовать курсор по холсту без жеста.
Динамический ввод (блок координат у курсора) — не привязка, живёт всегда.

**Набор режимов Rhino (внедрено):** к набору БАЗИС добавлены Perp
(перпендикуляр — основание на отрезке / точки на луче center→base для
окружности), Tan (касательная — пересечение окружности с окружностью
диаметра base—c, база вне окружности) и Parallel (луч от базовой точки
параллельно ближайшему отрезку, угловая зона 5°, пунктир-направляющая).
Все — тумблерами в меню «Состав активных привязок» (`SNAP_MODES`);
Perp/Tan по умолчанию включены, Parallel — выключен (агрессивное
отслеживание, как полярная). Knot у нас дают узлы сплайна кандидатом
«вершина»; Vertex/Focus — 3D/SubD, в плоском скетче не применимы.
Приоритет: оснап → Perp → Tan → орто → полярная → parallel → nearest →
align → сетка. **Починка базы:** `snapBase()` читает последний точечный
результат сессии (`session.results`) — до этого орто/полярная/Perp не
работали в командах Ф5 вовсе (это чинит 4 старых падения
`sketch.polar.e2e` и проверку орто в `sketch.cad.e2e`).
- Замена `snap.js`/`rubber.js`: битовая маска 12 режимов (End, Mid, Center,
  Quad, Int, Near, Perp, Tan, Point, Knot, Vertex, Focus), порядок генерации
  End→Quad→Mid→Cen, компаратор с гистерезисом 5% и правилом «режимы ≤ Center
  сильнее расстояния», pick-box в пикселях (13, по умолчанию), persistent/
  one-shot, Alt-инверсия (в т.ч. подавление при drag-ручки), порог 0,25 с,
  маркер + тултип вторичных режимов. Контракт: `research/rhino_gumball_and_snaps.md`.
- Критерий: юнит-тесты компаратора (таблица сцен); поведение привязок не
  «дёргается» при зуме.

### Ф5. Командная машина + правка кривых (P0)
- Состав и группировка команд — строго по §3.1 (бэнды «Рисование», «Правка
  кривых», «Трансформ», «Размеры» — колонка adopted). Сессия GetPoint: очередь промптов, констрейнты (линия/окружность/расстояние),
  числовой ввод с единицами, опции команды в строке-подсказке и в панели
  параметров (генерически из контракта). Gumball 2д — отдельной командой-виджетом
  на кадре (формула GetXform из research).
- Правка кривых по контрактам Rhino (панель Curve Tools): Trim (интервалы + Shift-extend), Offset
  (winding-number-trim, Corner enum, BothSides), Fillet/Chamfer/FilletCorners,
  Extend (Line/Arc/Natural), Split (по кривым и точкам), Join/Explode,
  CurveBoolean (граф границ). Ядро — `shapeops.js`/`geom2d.js` расширяются,
  без DOM.
- Трансформы (панель Transform): move/copy/rotate/mirror/scale/array —
  поверх существующих `modify.js`; setpt/align/distribute — новые.
- Размеры (панель Dimension): dim/dimaligned/chain/base, radius, angle —
  поверх `dims.js`; стили размеров — контракт DimensionStyle (подмножество:
  TextHeight, ArrowType, ExtensionLineOffset/Extension, LengthResolution,
  ZeroSuppress, Prefix/Suffix).
- Критерий: e2e-сценарий «начертил контур → offset → trim → fillet → вырезка»
  на тестовой модели; юнит-тесты операций ядра; состав кнопок тулбаров
  сверяется со списком §3.1.

### Ф6. Кромки (P0)
- Hover/подсветка ребра, клик — назначить с параметрами в момент клика
  (панель параметров операции «Кромка»); частичная кромка = деление ребра
  точками (данные БАЗИС поддерживают `elem cutIndex` на части — сверить с
  §edges-plan); правка `allow/clip/over`; таблица кромок с выбором строки↔ребро.
- Пересчёт при правке контура — уже есть (`edgeband.js`), подключить к undo.
- Критерий: назначить частичную кромку, поменять материал по клику, всё
  переживает round-trip (`verifyB3dRoundTrip`).

### Ф7. Константы/формулы — полная параметрика (P0)
- Живой `ext`; driving-размеры: правка значения размера ведёт геометрию
  (решатель), drag геометрии — пересчитывает размер; `Ширина/Высота` — запись в
  `panel.w/h` с пересчётом контура-рамки и габарита детали (мост через
  `applyEdits` + пересборка меша панели), подтверждение как отдельный шаг undo.
- Панель «Константы и выражения»: все ошибки сразу, клик → источник;
  подсветка зависимостей (кто от кого).
- Критерий: «поменял Ширина 600→650 — контур, рамка, отверстия, кромки
  пересчитались; Ctrl+Z возвращает всё».

### Ф8. Undo-стек и применение
- Единый снимок сеанса: `sk` + butts + cutEdits/holeEdits + matEdits; redo;
  мост в 3д-историю при «Применить» (одна запись, снимки до/после — как
  `editNode`).
- Критерий: последовательность «кромка → операция → формула → drag» откатывается
  шагами и целиком.

### Ф9. Проверка и документация
- `node --test 'tools/*.test.mjs'`, corpus-проверки (`b3d-corpus*`,
  `b3d-cuts-diff`, `b3d-fast-holes`), `sketch.consts.e2e` на dev-сервере,
  ручной прогон на боевых .b3d (корпус: изоляция, кромки, формулы).
- `graphify update .` (после удаления кода — `--force`), обновить
  `docs/agents/panels-layout.md` (§2D) и этот файл (статус фаз).

## 5. Порядок и зависимости

Ф0 → Ф1 → Ф2 → Ф3 (хаос/конвенция) → Ф4 → Ф5 → Ф6 → Ф7 → Ф8 → Ф9.
Ф4 можно начинать параллельно Ф3 (ядро без DOM). Ф6/Ф7 после Ф5 (общая
командная машина). Каждая фаза — отдельная ветка/PR с зелёными тестами ядра.

## 6. Эталоны и ссылки

- Rhino-контракты: `E:/Работа/Programming/RhinoMCP/research/README_2D.md`,
  `rhino_2d_param_map.md` (параметры операций), `rhino_gumball_and_snaps.md`
  (оснап+gumball, `web_editor_notes`), `mechanisms_manual.json` (алгоритмы
  Trim/Offset/Fillet/CurveBoolean/Dimensions).
- Правила проекта: §panels-layout (панели/тулбары), §ui-design (токены/иконки),
  §edges-plan, §cuts, §furniture-rules.
