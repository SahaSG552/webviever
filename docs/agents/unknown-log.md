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
