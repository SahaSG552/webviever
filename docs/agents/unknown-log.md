# Журнал неизвестных сущностей .b3d

**Задача:** при открытии `.b3d` фиксировать всё, что ридер не понимает, в
структурированный журнал. Цикл: **увидели в журнале → изучили (REA/контрольные
опыты) → внедрили в ридер/writer → запись из журнала исчезла**. Журнал —
заменитель слепого перебора: он показывает, ГДЕ именно ридер теряет данные.

## Модуль `src/b3d/unknowns.js`

`createUnknownLog()` → `{ add(kind, key, ctx), summarize(), size }`.
`ctx`: `{ file?, name?, parent?, value? }` — на запись держится до 5 образцов.

| kind | смысл | точка фиксации |
|---|---|---|
| `objType` | код класса объекта вне `CLASS_TYPES` (шаблонный путь) | `adapter.js → collectModel → build()` |
| `rootBranch` | корневая ветка не из `NON_MODEL_ROOTS` (и не ветка модели № 4) | `adapter.js → collectModel` |
| `nativeType` | нативный Obj с `Type` вне {4002, 3001, 1005, 4001} | `native-doc.js → buildObj` (возвращал `null` молча) |
| `defField` | необычное поле def FurnList: `DatumMode≠1`, `RotHoleIndex/RotEdgeIndex≠-1`, `ParamType`, `ParamOffset≠0` | `native-doc.js → buildHolder` |

Запись `summarize()`: `{ kind, key, count, fileCount, files?, samples[] }` —
JSON-сериализуемая. `mergeUnknownLog(target, entries, fileName)` — слияние
пофайлово (сканер). Результат `readB3d`/`readB3dSync` несёт поле `unknown`
(массив; пустой — когда ридер покрыл файл полностью).

## Сканер `tools/b3d-unknown-scan.mjs`

```
node tools/b3d-unknown-scan.mjs [--dir <папка>] [--out report.json] [--maxmb N]
```

Read-only: обходит `.b3d` рекурсивно, прогоняет `readB3dSync` (тот же ридер,
что у вьюера), агрегирует журнал пофайлово, печатает таблицу по видам и пишет
JSON-отчёт. Корпус «----- В РАБОТУ» (663 файла, 2.5 ГБ) — запускать фоном
(`tools.process.start` / `nohup`), полный прогон — десятки минут.

## Проводка

- `readb3d.js`: оба пути (нативный/шаблонный) создают журнал и отдают
  `unknown` в результате; `opts.unknownLog` прокидывается в адаптер и native-doc.
- `adapter.js`: `opts.unknownLog` + `opts.fileName` опциональны — без них
  поведение прежнее.
- Браузерный путь (воркер) может передать свой журнал через opts при нужде.

## Правило работы с журналом

1. Прогнать сканер по корпусу → отчёт.
2. Для каждой записи (`kind, key`) — решить: это новая сущность (изучить и
   внедрить), вариант известной (расширить разбор) или мусор (добавить в
   известные списки `CLASS_TYPES`/`NON_MODEL_ROOTS`, чтобы журнал не шумел).
3. После внедрения — перегнать сканер: запись обязана исчезнуть.

## Первый прогон: корпус «----- В РАБОТУ» (663 файла, 2.5 ГБ)

Отчёт: `research/unknowns/report-v-rabotu-663.json`. Открыто 662, ошибок 0,
пропущен 1 (> 80 МБ). Итог по видам:

| kind | записей-ключей | событий | файлов |
|---|---|---|---|
| `defField` | 1078 | 432 015 | 313 |
| `nativeType` | 17 | 68 669 | 69 (по кодам — до 383) |
| `rootBranch` | 380 | 2 040 | 279 |
| `objType` | 5 | 166 | 7 |

Приоритеты (что теряется чаще всего):

1. ~~**nativeType 1001 «Габаритная рамка» ×60 758 (383 файла)**~~ — ВНЕДРЕНО
   (см. §L1): limits читаются и пишутся нативно.
2. ~~**nativeType 4004 (asmkit) ×692 (118 файлов)**~~ — ВНЕДРЕНО (см. §L2):
   комплекты фурнитуры читаются и пишутся как Obj/4004.
3. **nativeType 2004 (профили, «уплотнитель») ×3918 (232)** и **2001 ×71** —
   реальная геометрия (тела по траектории) не рисуется.
3. **nativeType 4004 (asmkit, «Комплект направляющих…») ×692 (118)** — сборки
   фурнитуры целиком не видны в дереве/3D.
4. **10001 ×269/142 (нативный/шаблонный), «HK top TIP-ON…», 10000 (importmesh)
   ×1223, 9000 (size3d) ×736, 1004 (CSG) ×666, 8100 ×123, 3000 «Отверстие»
   ×20, 8002 «Обозначение отверстия» ×15, 2002 «Вращение» ×6, 4006 «паз_двп»
   ×2, 7004 (bxf2/REVEGO) ×1** — коды, которых нет в CLASS_TYPES: кандидаты
   на новые классы.
5. **rootBranch**: у ~270 файлов корневые ветки #0/#1 без имён + ветка
   «model» на позиции 5 (279 файлов — копия модели рядом с веткой № 4?),
   «новая модель» ×247, а также axisstart/gridsize/furntype/radius/overhung/
   inverted/furnlist/texangle/grooveparams/furniture/ldistance — служебные,
   но не из NON_MODEL_ROOTS (пополнить список после изучения).
6. **defField**: DatumMode=2 ×61 356 и =3 ×55 931 (не только 1!),
   ParamType=1..7, ParamOffset≈16 (толщина панели) — семантика нативной
   присадки шире контракта DatumMode=1; RotHoleIndex/RotEdgeIndex активно
   используются (петли, направляющие, полкодержатели).

## L1: limits (1001) — ВНЕДРЕНО

Рамки в реальных файлах двух родов: габаритная рамка модели (верхний уровень
Model) и рамки нулевой глубины внутри блоков «открывание» (фасады).
Структура Obj/1001: `Name, ID, Color, Trans, Params, Width, Height, Depth,
GridSize, LDistance` — габариты ЯВНЫЕ, никаких позиционных догадок.

- Reader (`native-doc.js → buildObj`): Type=1001 → узел `type:'limits'` с
  `body {w,h,d}`, `gsize`, `draft:'limits'`, `color` — та же форма, что
  даёт шаблонный путь (plainNode → limitsDims).
- Writer (`buildNativeDocument → limitsObj`): узел limits сериализуется
  Obj/1001 c Trans всегда (замер: Trans есть у всех нативных рамок);
  синтетическая рамка по габариту панелей пишется ТОЛЬКО когда явной нет
  (иначе в Базисе их две).
- Round-trip на LERCOM1053.b3d: limits 4→4 (имена/габариты/вложенность
  совпали), панели/крепёж/отверстия без изменений, warnings без limits.
- Корпус: nativeType-события 68 669 → 7 911 (−60 758, ровно все 1001);
  `research/unknowns/report2-limits-done.json`.

## L2: asmkit (4004) — ВНЕДРЕНО

Комплект фурнитуры = контейнер `Trans + Params(Var…) + Objs из Obj/3001`
(каждый крепёж со своим FastID → своя def в FurnList со сверлениями).

- Reader: Type 1005 → `block`, 4001 → `asm`, 4004 → `asmkit` (uid = ID) —
  дети-крепежи строятся как держатели, присадка ложится на соседние панели.
- Writer: тип контейнера переживает round-trip (`blockTypeCode`).
- Round-trip LERCOM1059: asmkit 8→8, block 269→269, asm 4→4, limits 241,
  панели 157→157, крепёж 783→783, отверстия 1729→1729; unknown (nativeType)
  пуст. Ограничение: Var-параметры комплекта (Params) не переносятся —
  геометрия/сверления живут в def.

## L3: профили (2004) и тела по траектории (2001) — ВНЕДРЕНО

Реальная геометрия: 2004 — сечение Contour (blob) + длина протяжки
Thickness (f64); 2001 — сечение Contour + Trajectory (два blob'а);
Mat — «имяартикул»; порядок полей — по замеру эталона LERCOM1059.

- Reader (native-doc buildObj): 2004 → `extrusion` (body = { contour, thick,
  mat, matArt }), 2001 → `trajbody` (body = { prof, traj, mat, matArt });
  пустой Contour/Trajectory → null + запись в журнал (`2004-empty`/`2001-empty`).
- Writer: extrusionObj/trajbodyObj (Obj/2004: Name, ID, Trans, Params, Mat,
  Thickness, Contour; Obj/2001: + BazisFlags, Trajectory перед Contour);
  блобы — contourBlobOf(elemsToPrims(...)). Проводка в buildBlock и верхний
  уровень; из dropped-предупреждений исключены.
- Round-trip LERCOM1059: extrusion 2→2 (габарит blob'а, thick, mat, quat —
  побайтно; pos — шум 1e-13; uid — контракт нумерации writer'а); unknown
  nativeType после записи пуст.
- Корпус: nativeType 7 911 → 3 906 (−4 005, ровно все 2004/2001);
  `research/unknowns/report3-l3-bodies.json`.
- Тест: native-doc.test.mjs → «профили (2004) и тела по траектории (2001) —
  round-trip» (синтетические штанга Ø25 и ручка 8×20×128).

## Очередь (по убыванию пользы)

1. **10001 ×285** (пересчёт report3: ×285 в 13 ф.) — неизвестный класс (направляющие Blum; изучить, добавить в
   CLASS_TYPES).
2. **9000 size3d ×736 / 10000 importmesh ×1961 / 1004 CSG ×666 / 8100 ×123** —
   чертёжные и служебные тела.
3. **новые из report3: 6000 ×65 (32 ф.) / 8001 ×58 / 1002 ×35 / 999 ×12** —
   редкие классы, изучить.
4. **3000 «Отверстие» ×20 / 8002 «Обозначение отверстия» ×15 / 2002
   «Вращение» ×6 / 4006 «паз_двп» ×2 / 7004 (bxf2) ×1** — редкие.
5. **rootBranch #0/#1 без имён (~270 файлов), «model» на позиции 5** —
   выяснить содержимое и пополнить NON_MODEL_ROOTS или разобрать.
6. **defField DatumMode 2/3, ParamType 1..7** — семантика присадки.

