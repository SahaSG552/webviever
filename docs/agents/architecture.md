# AGENTS ·'architecture — слои, порядок проверки, команды сверки

## Назначение
Вьюер открывает модель Базиса из `.b3d` (закрытый формат) наравне с `.model.xml` — дерево объектов, ориентация, панели, контуры, кромки, пазы и отверстия присадки. Все модули — чистый ESM без `node:`-API (браузер + node-тесты).

## Слои архитектуры
| слой | файл | что делает |
|---|---|---|
| 1 | `src/b3d/container.js` | контейнер BZ85: магия, таблица полей уровня файла, PNG-превью, границы zlib-payload (payload — до конца файла, хвост 64 Б опционален) |
| 2 | `src/b3d/records.js` | грамматика payload → дерево записей `{name, type, v, raw, kids}` |
| 3 | `src/b3d/geom.js` | блобы → примитивы геометрии (line/arc/circle), габарит, признак замкнутости |
| 4 | `src/b3d/roles.js` | распознавание ролей и панелей (структурное, без имён полей) |
| 5 | `src/b3d/adapter.js` | дерево записей → модель вьюера (формат `parse.js`/`model.xml`) + движок сверления |
| 6 | `src/b3d/readb3d.js` | `readB3d(buf) → { model, stats }` |
| 6a | `src/b3d/readb3d-async.js` + `b3d-worker.js` | файлы > 8 МБ → Web Worker |

## Статус по корпусу (30 файлов со stage model.xml)
| область | результат |
|---|---|
| панели | 1446/1446, 100 % |
| дерево узлов | 29 083 узла, 0 расхождений (30/30) |
| пазы (cuts) | 451/451, 0 расхождений |
| профили (extrusion) | 988/988, 0 расхождений |
| отверстия присадки | 27 773 — 0 не найдено, 0 лишних (100 % / 100 %) |
| front / tex | 0 расхождений, 2409 панелей |
| чертёжные сущности | 100 % (limits 4664, size3d 195, line3d 22, contour3d 7) |
| толщина | 0 расхождений |

## Слои ядра (L0–L3)

Помимо конвейера чтения `.b3d` (слои 1–6a выше) код разложен по слоям зависимостей
(см. `docs/agents/unification.md` §6): зависимости только вниз.

| слой | папка | что делает | правило |
|---|---|---|---|
| L1 геометрическое ядро | `src/geom/` | векторы (`vec3.js`), кватернионы/трансформы (`xform.js`), полигон (`poly.js`), отрезок (`segment.js`), bbox (`bbox.js`), контур (`contour.js`), дуги/кривые (`arc3.js`, `curves.js`), мировое ядро построений (`world.js`) | без DOM, three.js, wasm, `node:`-API, `localStorage`, `fetch` |
| L2 домен операций | `src/ops/` | словарь операций (`kinds.js`), стороны (`side.js`), правки (`edit.js`), таблица отверстий (`holetable.js`), 3D-слой (`features.js`), каталог профилей (`profile-catalog.js`), транспорт геометрии/миров (`entity-geom.js`, `world-rules.js`, `world-mutate.js`, `entity-tree.js`) | импорт только из L1 и L2 |
| L3 приложения | `src/sketch/`, `src/draw/`, `src/draft3d/`, `src/scripts/` | редакторы, чертежи, 3D, движок скриптов | могут брать L1/L2; фасады старых путей остаются реэкспортами |

Фасады совместимости (старые пути продолжают работать): `src/contour.js` → `src/geom/contour.js`,
`src/b3d/xform.js` → `src/geom/xform.js` + `src/geom/poly.js`, `src/draft3d/geom.js` → `src/geom/world.js`.

Сторожевые тесты слоёв: `tools/core-layers.test.mjs` (L1/L2 — без запрещённых импортов;
нет циклов импортов в `src/**`), реализация проверки — `tools/layer-checker.js`.

## Быстрая проверка
```
node tools/b3d-corpus.mjs              # весь корпус vs model.xml
node tools/b3d-corpus-tree.mjs         # дерево 30/30, 0 расхождений
node tools/b3d-cuts-diff.mjs           # пазы против model.xml
node tools/b3d-fast-holes.mjs          # атрибут fast
node --test 'tools/core-layers.test.mjs' # границы L1/L2, циклы
node --test 'tools/*.test.mjs'         # тесты
```
Подробности по предметам — в остальных файлах `docs/agents/*.md`.
