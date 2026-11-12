# Слой «Ядро» (П0): чистое геометрическое ядро + домен операций

**Дата:** 2026-11-08  
**Подпроект:** П0 «Ядро» (часть архитектурного дорожного плана)  
**Аналоги:** L0 (формат) → L1 (геометрия) → L2 (домен) → L3 (приложения) → L4 (сервисы) → L5 (оболочка)  
**Статус:** дизайн утверждён пользователем (секции 1–9), готов к плану

---

## 1. Назначение

П0 — **ядро для построения и моделирования** в вьювере Базис. Цель — изолировать чистую геометрию и домен операций от фасадов (2D-редактор, чертежи, скрипты), создав слоистую архитектуру с **строгой границей зависимостей** (только вниз).

### 1.1 Что входит в П0

- **L1 (`src/geom/`)** — чистое геометрическое ядро: векторы, трансформы, контур, примитивы, mировое ядро построений
- **L2 (`src/ops/`)** — домен операций: словарь сущностей, правила стороны, правки операций, построение новых операций
- **Разрыв цикла** `model ⇄ worlds` — транспорт через `world-rules.js`
- **Канон дублей** — `poly.js`: `pointInPolygon`, `segment.js`: `distToSeg`, `bbox.js`: `bboxOfPoints`
- **Guard-тест** — `tools/core-layers.test.mjs`: проверка строгих слоёв

### 1.2 Что НЕ входит в П0

| Подпроект | Причина |
|-----------|---------|
| П1 «Фурнитура» | отдельный микросервис/модуль |
| П2 «Материалы/Textures» | отдельный сервис с кэшем |
| П3 «Движок скриптов» | выносится в отдельный контекст (Э6) |
| П4 «Фасады» | `src/sketch/ui.js`, `src/draw/`, `src/panelops.js` → остаются в L3 |
| П5 «Отчёты/CLI» | `tools/` остаются внешними скриптами |
| П6 «История/Undo» | планируется к выносу (Э7) |

---

## 2. Границы слоёв

### 2.1 Правило зависимостей

```
L1 (geom/)  ← L0 (b3d/, modelxml.js)  ← формат
L2 (ops/)   ← L1 (geom/)              ← домен
L3 (sketch/, draw/, draft3d/) ← L2      ← приложения
L4 (scripts/, furn/, materials/) ← L3   ← сервисы
L5 (main.js, panels, tree) ← L4         ← оболочка
```

**L1 (геометрия) — чистый слой:**
- Никаких импортов DOM, three.js, wasm, localStorage, fetch
- Только npm (`polygon-clipping`) и `@classcad/smlibwasm/_planar.js` (через L1 → L2 мост)

**L2 (домен) — бизнес-логика:**
- Только импорт из L1 и L2; DOM/three/wasm/localStorage запрещены

### 2.2 Чек-лист контроля (guard-тест)

Запускается перед каждой правкой:

```powershell
node tools/core-layers.test.mjs
```

Проверяется:
- L1 — импортов DOM/three/wasm/localStorage **нет**
- L2 — импортов DOM/three/wasm/localStorage **нет**, импортов из `sketch|draw|draft3d|scripts|main|panels|tree|furn` **нет**
- Нет циклов в `src/**`

---

## 3. Структура L1: чистое геометрическое ядро

### 3.1 Файлы и назначение

| Файл | Экспортов | Роль |
|------|----------:|------|
| `src/geom/vec3.js` | 10 (vadd, vsub, vdot, vcross, vnorm, vlength, vnormalize, vcross2d, vangle, vrotate) | Векторная алгебра 3D |
| `src/geom/xform.js` | 8 (quatMul, quatRot, quatConj, quatArr, contourPolygon, pointInPolygon, distToPolygon, linePolygon) | Кватернионы, трансформы, полигон |
| `src/geom/segment.js` | 2 (distToSeg, distToSegment) | Расстояние до отрезка (объекты) |
| `src/geom/poly.js` | 1 (pointInPolygon) | Канон для проверки точки в полигоне |
| `src/geom/bbox.js` | 2 (bboxOfPoints, panelContourBBox) | Ограничивающий прямоугольник |
| `src/geom/contour.js` | 18 (цитирует `src/contour.js`) | Геометрия 2D-контура |
| `src/geom/arc3.js` | 8 (arcMidPoint, arcThrough3, arcAngles, syncArcApex, syncArcDerived, isSharedPoint, arcMeta, arcFromPoints) | Дуги в 3D |
| `src/geom/prims2d.js` + `src/geom/curves.js` | 23 | 2D-примитивы скетча (из `src/sketch/geom2d.js`) |
| `src/geom/world.js` | 50 (мировое ядро) | Проекции, плоскости, мировые координаты (из `src/draft3d/geom.js`) |

### 3.2 Перенос файлов

**Откуда → Куда:**

1. `src/contour.js` (18 импортеров) → `src/geom/contour.js`
2. `src/b3d/xform.js` (11 импортеров) → `src/geom/xform.js` + `src/geom/vec3.js`
3. `src/sketch/geom2d.js` (23) → `src/geom/prims2d.js` + `src/geom/curves.js`
4. `src/draft3d/geom.js` (50) → `src/geom/world.js` + `src/geom/plane.js`

### 3.3 Дубли → канон

| Дубль | Канон | Guard |
|-------|-------|-------|
| `pointInPolygon` (4 копии) | `src/geom/poly.js::pointInPolygon(pts, x, y)` | `pts.length < 3 → false` |
| `distToSeg` (3 копии) | `src/geom/segment.js::distToSeg(p, a, b)` | объект {x,y} |
| `contourBBox` (6 копий) | `src/geom/bbox.js::bboxOfPoints(pts)` → `panelContourBBox`, `worldContourBBox` | разные системы координат |

---

## 4. Структура L2: домен операций

### 4.1 Файлы Л2

| Файл | Экспортов | Роль |
|------|----------:|------|
| `src/ops/kinds.js` | 25+ | Словарь: `ENTITY_GROUPS`, `ENTITY_KINDS`, `DRILL_TYPES`, `DRILL_TYPE_SIDE`, `BASIS_PTYPE_KIND` (из `src/entities.js`) |
| `src/ops/side.js` | 8 | Стороны: `SIDE_TOP/BOTTOM/BOTH/EDGE`, `sideState(side, face) → {own, through}` |
| `src/ops/holetable.js` | 7 | Таблица отверстий: `holeMetrics`, `holeType`, `holeDepthCell`, `holeFaceSide` |
| `src/ops/profiles.js` | 5 | Профили и тела по траектории |
| `src/ops/assign.js` | 24 | Построение новых операций: `buildNewCut`, `buildNewHole`, `applyParamTo`, `applySectionEdit` |
| `src/ops/edit.js` | 12 | Правки: `cutMetrics`, `resizeCut`, `editHole`, `addHole`, `addCut` |
| `src/ops/features.js` | 15 | 3D-слой: `featuresOfNode`, `activeHoles`, `activeCuts` |
| `src/ops/entity-geom.js` | 8 | Преобразования: `entityPoints`, `entityBounds`, `chainFromEntity`, `kindOfCut` |
| `src/ops/world-rules.js` | 5 | Мировые правила: `worldOf`, `worldKeyOf`, `worldsCompatible`, `pointWorlds`, `worldMapOfPoints`, `replacePointRef` |
| `src/ops/world-mutate.js` | 2 | Мутирующие: `splitSharedPoints` |

### 4.2 Границы L2

- **Без localStorage.** `profilelib.js` остаётся в `src/sketch/` (листьевой узел), в L2 используется только чистая часть: `profileByIdAny`, `geomOf`, `anchorProfile`, `sectionBounds`, `matchProfile`, `profileOptions`
- **`side.js` переносится как есть** — это эталон стороны (см. §5)
- **`entities.js` → `ops/kinds.js`** — прецедент общего словаря 2D↔3D

---

## 5. Разрыв цикла model ⇄ worlds

### 5.1 Проблема

Единственный цикл импортов:

```
src/sketch/model.js → src/sketch/worlds.js → src/sketch/model.js
```

Причина: `model.js` использует `worldMapOfPoints`, `worldsCompatible`; `worlds.js` использует `M.entityPoints`, `M.pointOf`, `M.addPoint`.

### 5.2 Решение — транспортный слой

```
entity-geom.js (чистый) → world-rules.js (чистый) → sketch-model.js
```

| Файл | Роль |
|------|------|
| `src/ops/entity-geom.js` | `entityPoints(e)`, `pointOf(sk, id)`, `addPoint(sk, x, y)`, `chainFromEntity(e)` |
| `src/ops/world-rules.js` | `worldOf(e)`, `worldKeyOf(e)`, `worldsCompatible(a, b)`, `pointWorlds(sk)`, `worldMapOfPoints(sk)`, `replacePointRef(e, oldId, newId)` |
| `src/sketch/model.js` | Оригинал, использует `M.*` через транспорт |

### 5.3 Правило совместимости миров

```javascript
const WORLD_FREE = 'free';
const isOp = k => k.startsWith('cut:') || k.startsWith('hole:');
const isLoop = k => k.startsWith('contour:');

export function worldsCompatible(a, b) {
  if (a === b) return true;
  if (isOp(a) || isOp(b)) return false;   // операции изолированы
  if (isLoop(a) && isLoop(b)) return false; // разные контуры — разные миры
  return true; // free ↔ контур — можно
}

// Порядок миров важен: entityId → cut/hole роль → contour → free
// cut:idx:prof (сечение) — отдельный мир, не склеивается с cut:idx
```

**WELD_TOL = 1e-6** — порог склейки совместимых миров.

---

## 6. Семантика дублей

### 6.1 pointInPolygon

**Канон:**

```javascript
export function pointInPolygon(pts, x, y) {
  if (!pts || pts.length < 3) return false;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y;
    const xj = pts[j].x, yj = pts[j].y;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
```

**Отличия копий:**
- `src/draw/groove.js`: без guard `len < 3`, деление через `|| 1e-12`
- `src/draw/wire.js`: аналогично, но без guard

**Решение:** канон с guard, остальные заменяются на вызов канона.

### 6.2 distToSeg

**Канон (объекты):**

```javascript
export function distToSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  if (L2 < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
```

**Вариант в `src/solidcraft/sketch-adapter.js`** — массив `[x,y]`:

```javascript
function distToSeg(p, a, b) {
  const q = projectOnSeg(p, a, b); // возвращает [x, y]
  return Math.hypot(q[0] - p[0], q[1] - p[1]);
}
```

**Решение:** массивный вариант конвертируется в единый вызов в точке потребления.

### 6.3 contourBBox

Дубль в **6 местах** с **разными системами координат**:

| Файл | Система | Особенность |
|------|---------|-------------|
| `src/panelops.js` | Локальная (панель) | cчётчики `x0,x1,y0,y1` |
| `src/draft3d/geom.js` | Мировая | игнорирует нефинитные координаты |
| `src/b3d/elastic-model.js` | Локальная | использует `contourPoints` |
| `src/scripts/api/model.js` | Локальная | с `num()` для NaN-защиты |
| `src/sketch/ui.js` | Локальная | игнорирует нефинитные |
| `src/treeops.js` | Локальная | с `Number.isFinite` |

**Решение:** не слить наивно. Создать `bboxOfPoints(pts)` как канон, обернуть в `panelContourBBox(contour)` и `worldContourBBox(elems)`.

---

## 7. Порядок реализации (этапы Ш0–Ш5)

### Ш0: Страховочная сетка

```powershell
# characterisation-тесты на дубли
node tools/core-layers.test.mjs
node --test 'tools/core-layers.test.mjs'
```

Ожидаемый результат: **1178 тестов, 1170 pass, 8 fail** (baseline). Дубли фиксируются ДО правок.

### Ш1: Канон дублей

- Создать `src/geom/poly.js`, `src/geom/segment.js`, `src/geom/bbox.js`
- Написать тесты `tools/poly.test.mjs`, `tools/segment.test.mjs`, `tools/bbox.test.mjs`
- Заменить 4 копии `pointInPolygon` на импорт из канона

### Ш2: Остальное `src/geom/`

| Исходник | Приём |
|----------|------|
| `src/contour.js` | Переименовать → `src/geom/contour.js`, сохранить API |
| `src/b3d/xform.js` | Выделить векторные функции → `src/geom/vec3.js`, оставить полигон в L1 |
| `src/sketch/geom2d.js` | Переименовать → `src/geom/prims2d.js`, `src/geom/curves.js` |
| `src/draft3d/geom.js` | Переименовать → `src/geom/world.js` |

### Ш3: Разрыв цикла + `sketch-model.js`

1. Создать `src/ops/entity-geom.js` (чистый слой транспорта)
2. Создать `src/ops/world-rules.js` (чистый слой правил)
3. Обновить `src/sketch/model.js` → импорты через `src/ops/*`
4. Обновить `src/sketch/worlds.js` → уменьшить цикл до минимума

### Ш4: `src/ops/`

1. Переместить `src/entities.js` → `src/ops/kinds.js`
2. Переместить `src/sketch/side.js` → `src/ops/side.js`
3. Переместить `src/panelops.js` → `src/ops/edit.js`
4. Переместить `src/sketch/opassign.js` → `src/ops/assign.js`
5. Переместить `src/features/model.js` → `src/ops/features.js`

### Ш5: Уборка фасадов

Обновить импортёры во всех файлах L3, чтобы они тянули из `src/geom/` и `src/ops/` вместо старых путей.

---

## 8. Приёмка

| Критерий | Проверка |
|----------|----------|
| Тесты не хуже baseline | `node --test 'tools/*.test.mjs'` → 1170/1178 pass |
| Границы L1/L2 | `node tools/core-layers.test.mjs` → 0 нарушений |
| Нет циклов | `graphify diagnose multigraph --graph graphify-out/graph.json` → 0 |
| Корпусные скрипты | `b3d-corpus`, `b3d-corpus-tree`, `b3d-cuts-diff`, `b3d-fast-holes` без изменения вывода |

---

## 9. Риски и долги

| Риск | Описание | Митигaция |
|------|----------|-----------|
| R1 | Много импортёров (24/18/12/11) | Атомарные файлы, тесты после каждого |
| R2 | `assign.js` → `opassign.js` импортирует `profilelib.js` (localStorage) | `profilelib.js` остаётся в `src/sketch/` как лист; L2 использует только чистые функции |
| R3 | `draft3d/geom.js` → `b3d/xform.js` | Оба файла в L1, нет DOM/three/wasm |
| R4 | ~~Нет git~~ → репозиторий создан 2026-11-10 (`81c06bb`) | Откат — `git revert`; критичный: каждая правка — отдельный файл |
| R5 | Нет тестов для `splitSharedPoints` | Добавить characterisation-тест перед правками |

---

## 10. Связь с другими подпроектами

| Подпроект | Взаимодействие |
|-----------|----------------|
| П1 «Фурнитура» | L4, использует `src/ops/kinds.js` |
| П2 «Материалы» | L4, использует `src/ops/entity-geom.js` |
| П3 «Движок скриптов» | L4, будет вынесён в воркер (Э6) |
| П4 «Фасады» | L3, используют L1/L2 через адаптеры |

---

## 11. Открытые вопросы (не входят в П0)

1. Граница `profilelib.js` — решена: хранится в `src/sketch/` как лист, L2 использует только чистый API
2. Секция профилей в редакторе — вынесена в отдельную задачу (П1)
3. История (undo) — планируется к выносу (Э7)
4. Web Worker для BREP — уже существует (`src/brep-worker.js`), границы сохранены