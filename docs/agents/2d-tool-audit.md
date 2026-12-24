# Аудит 2D-инструментов: hints / preview / params / edit-after-create (21.12)

Требования владельца: для каждого инструмента — подсказка на каждом шаге, ghost preview
результата шага, редактируемые параметры, редактирование созданных элементов (grips,
пересчёт значения/геометрии, undo/redo).

## Архитектура

Два параллельных пути:
- **сессии Ф5** (`src/sketch/session.js`, `ui/sessions.js`): line, polyline, spline, rect,
  circle CR/2pt/3pt, chamfer, connect, offsetMultiple, setpt, align, distribute;
- **легаси-модули** `ui/drawtools.js`, `curvetools.js`, `optools.js`, `geomtools.js`,
  `misc-tools.js`, `dimtools.js`, `selecttools.js` + inline `downInner`.

## Итог P2 (c022640)

Кодовые gap'ы аудита закрыты: мост session preview, покрытие TOOL_INFO, NaN-guard и hist.sync;
dim-сессии всех типов + chain ghost, единый `nextDimId`, удалён dead `dimSelection`;
entity ghost для auxParallel/auxNormal/bisector/circle2tan (circle3tan — существующий overlay);
params после коммита для fillet/offset, chamfer/connect/offsetMultiple, legacy drawing и трансформов,
включая сохранение `cutAttach` при пересборке arc; ассоциативные copy/pattern с persistence,
cloned constraints и topology remap для split/trim/connect; convert в реестре; aux hints/L и boolean ghost.

Явно зафиксированные исключения contract (не silent gap): explode/convert — одношаговые операции,
loop — операция выбора, assign — результат зависит от параметров, setpt/align/distribute — preselect
и enum/number-ввод без курсорного шага. Безопасное retirement паттерна остаётся только когда все
исходники удалены без замены. Ниже — исходный аудит 21.12 как историческая находка.

## Текущий contract CAD-редактора

- **Выбор:** обычный клик/рамка выбирают единицу целиком (контур детали — целиком);
  посегментный режим остаётся явным `Ctrl+Shift`, default не меняется.
- **Rotate (Rhino):** объекты → базовая точка → опорный вектор → угол. `Fi` — дельта
  относительно опорного вектора, а не абсолютный угол чертежа. До указания вектора
  геометрия не вращается; после него живой preview и числовой ввод используют один
  pure-хелпер `rotationDeltaDeg`.
- **Ghost transform/modify:** исходник рисуется пунктиром и остаётся отдельной целью
  object-snap/nearest; для modify исходная сплошная копия не рисуется поверх ghost.
  Move/rotate preview перестраивает живую геометрию (результат виден на холсте), а
  `previewPolys` используется для оверлеев операций, а не как обязательный канал rotate.
- **Привязки:** постоянная dock-панель с галочками `SNAP_MODES`; Ctrl-tap ставит/снимает
  временную опорную точку `R#` только во время построения, редактуры узлов или
  перетаскивания (нажать и отпустить Ctrl без клика), Ctrl+другие сочетания точку
  не создают. Точка участвует в орто/полярной базе и object-snap, а после
  завершения жеста/команды или выхода из редактора все временные опоры удаляются.
  Aux/xline участвуют в nearest и intersections; пары пересечений отбираются по
  bbox около курсора, без прежнего `slice(0, 60)`.
- **Сечение/профиль:** редактор сечения имеет локальную историю undo/redo, pan/zoom,
  Finish/Cancel/Delete и требует замкнутый контур для применения. В нём доступны все
  реализованные в основном редакторе инструменты (`SECTION_TOOLS`): построение,
  выбор/рамка, трансформы, операции, aux/xline, размеры и анализ. Команды NURBS/кривых
  с внешним геометрическим ядром (`rebuild`, `fair`, `match`, `fitcrv`, `simplifycrv`,
  `blendcrv`, `flip`, `insertknot`, `removeknot`) не объявляются рабочими — они остаются
  в общем списке «в разработке», как и на основном канвасе. Профиль хранится только в
  `cut.prof` и локальном sketches панели «Сечение паза»; сущности `role:'profile'` и мир
  `cut:N:prof` не создаются, поэтому save/reopen не дублирует профиль на канвасе детали.
- **Хром:** `rcad-cmdbar` встроен в общий `#statusbar`, `.rcad-palette` в Programming
  отсутствует, «Опции эскиза» — dock-панель; 2D canvas.clip ограничен рабочей `area`.

## Ключевые находки

| группа | hints | preview | params | edit-after-create |
|---|---|---|---|---|
| сессионное построение | ✅ prompt | ❌ **мост session.preview → state.preview отсутствует** | ✅ числовые альтернативы | ✅ grips/constraints |
| легаси построение | ✅ cmd.set | ⚠️ part previewShape/previewPolys | ⚠️ не у всех вариантов | ✅ grips, ellipse rx/ry только панель |
| dim-домен | ⚠️ неверные стартовые промпты | ❌ везде; chain preview битый | ⚠️ только «Тип» до создания | ⚠️ значение в панели, нет grips на холсте |
| трансформы | ✅/⚠️ | ✅ move/rotate, modGhost | ✅ кроме mirror | ✅ hist.sync; копии статичны |
| операции | ✅/⚠️ | ✅ trim/extend/offset/fillet | ⚠️ не у всех | ✅ в-place/grips |
| select/nodeEdit | ⚠️ selecttools не получает cmd | живой drag ✅, ghost ❌ | ❌ | ✅ solveDrag + hist.sync |

## Главные gap'ы

1. **Критично:** `session.preview/previewShape/previewPolys` заполняются в `session.js`,
   но `draw()` читает только `state.preview*` — ghost сессионных инструментов теряется.
2. `TOOL_INFO` не покрывает реестр: slot, polygon, offsetMultiple, chamfer, connect, join,
   explode, align, distribute, setpt, mirror, copy, scale, pattern, edge, nodeEdit, grips,
   convert; `dim` описывает несуществующий 4-й шаг.
3. dim-домен полностью на легаси: нет сессий, ghost, неверные промпты, chain preview NaN,
   `dimSelection` — dead code, две конвенции id размеров.
4. Generic preview ломается при entity в `state.tmp` (auxParallel/auxNormal/bisector,
   circle2tan): `project(entity)` → NaN.
5. rubber: params Dx/Dy не реализованы, подсказки — toast, нет ghost деформации.
6. selecttools не получает `cmd` в deps; `state.nodeEdit` не сбрасывается в `setTool`.
7. Params после коммита не привязаны к геометрии (R fillet, Dl offset и т.п.).
8. Мелочи: `convert` вне реестра; Delete в `key()` и `placeAutoDims/clearAutoDims` без
   `hist.sync()`; копии copy/pattern статичны.

## Общий контракт tool wrapper

```js
toolDef = {
  id, variant,
  steps: [{ get, key, prompt, number?, values?, filter?, constraints? }],
  options: [{ name, type, values, value }],
  preview(s, cursor) → { preview | previewShape | previewPolys },
  commit(s) → entities,             // onDone + hist.sync + afterEdit
  editAfter: { grips: true, params: { R: applyArcRadius, … } },
};
```

Wrapper гарантирует hints → `cmd.set`, preview → `state.preview*`, params из контракта,
commit/edit с `hist.sync()` и grips.

## План фаз

- **P0 — инфраструктура:**
  1. **Выполнено b000e28:** `syncSessionPreview(state)` + вызовы в pointer/down/cancelStep/key;
     SP1–SP5 зелёные; база 2286/2284. Доп. minor: numeric input в sessions stepUi не вызывает
     draw — ghost обновится на следующем mousemove.
  2. **Выполнено 3c3593f:** покрытие TOOL_INFO реестра 26/42 → **42/42**;
     unit-тест `tools/sketch.toolinfo.test.mjs` (5 тестов) ловит отсутствие записей
     и несоответствие вариантов. `dim` без несуществующего 4-го шага.
  3. **Выполнено e656a90:** гард `tmpAllPoints(state.tmp)` — generic preview строится только
     для point-based tmp; entity-based tmp даёт preview=null вместо NaN. Тесты
     `tools/sketch.tmp-entity-preview.test.mjs` (8/8). **Остаток для P1:** полноценный ghost
     по геометрии entity для auxParallel/auxNormal/bisector/circle2tan пока отсутствует.
  4. **Выполнено 4529e18:** `hist.sync()` в Delete (pointer.js key), ctxmenu «Удалить выделенное»
     и `placeAutoDims/clearAutoDims` (вынесены в `ui/autodim-actions.js`). Тесты K16 + A1–A5;
     база 2305/2303. **P0 завершён.**
- **P1 — миграция на единый контракт:**
  1. **Выполнено 63aa7af:** dim linear/aligned → сессии (buildDef + dimGhostPolys), hints/preview/
     commit через createDim + hist.sync; тесты 2314/2312. Новые findings: `startDimChain` задаёт
     dimChainMode ДО setTool('dim'), который сбрасывает его в 'single'; toolStep не читает
     variant-specific TOOL_INFO → legacy dim types показывают generic linear start prompt.
  2. **Выполнено 91b1fbc:** dim radius/diameter/angle → сессии с variant prompts, ghost preview
     и createDim + hist.sync; toolStep читает variant-specific TOOL_INFO. База 2328/2326.
     Новые findings: chain mode — startDimChain задаёт dimChainMode ДО setTool('dim'), который
     сбрасывает в 'single'; активная dimlinear сессия перехватывает клики цепочки; смена типа
     в chain mode сбрасывает chain; после Esc активная dim-сессия оставляет инструмент без реакции.
  3. **Выполнено 444bf33 (P1-3):** `startDimChain` передаёт режим в `setTool` явно,
     chain mode не запускает dim-сессию и не перехватывает клики; смена linear/aligned
     сохраняет набор точек, unsupported type явно возвращает в single; Esc на первом
     шаге отменяет команду вместо висящей сессии; после Enter цепочка перезапускает
     единичный dim-сессионный режим. База 2329/2327.
  4. **Выполнено P1-4 (`c49e68f`, `d6b57aa`, `9452fdd`):** onDynamic/ghost и live-draft
     для chamfer/connect/offsetMultiple; rubber получил cmd-подсказки, Dx/Dy,
     ghost деформации на клоне и hist.sync; selecttools получил cmd, nodeEdit
     показывает подсказку и сбрасывается в setTool. Новая база 2342/2340.
     Далее — **P2 edit-after-create** (grips ellipse/размеров, params после коммита).
- **P2 — edit-after-create: завершён.** grips ellipse rx/ry и размеров на холсте; params после
  коммита привязаны к геометрии для fillet/offset, session operations, legacy drawing и трансформов;
  copy/pattern ассоциативны с topology/constraint handling; convert добавлен в реестр. Итог и
  документированные исключения — в разделе «Итог P2» выше.

Критерий готовности каждого будущего tool-модуля: статическая проверка наличия
def'ов hints/preview/params/edit + динамический e2e ghost preview.
