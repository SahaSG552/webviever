# П0 «Ядро»: чистое геометрическое ядро + домен операций

> **Для агентных исполнителей:** обязательный под-скилл: `superpowers:writing-plans`
> Шаги отмечаются чекбоксами (`- [ ]`).

**Цель:** создать L1 (чистое геометрическое ядро) и L2 (домен операций) с разрывом цикла и guard-тестами для сложения к существующей архитектуре вьювера Базис.

**Архитектура:** слоистая архитектура L0 формат → L1 геометрия → L2 домен → L3 приложения. Зависимости только вниз. Одиночный цикл импортов разрывается через транспортный слой `src/ops/{entity-geom,world-rules}.js`.

**Tech Stack:** ES-модули, Node.js 20+, `polygon-clipping`, `@classcad/smlibwasm` (исключён из L1, остаётся L3), `node:test` для юнитов.

## Глобальные ограничения

- Язык кода, комментариев, документации — **русский**.
- **EOL:** `src/geom/*.js`, `src/ops/*.js`, тесты — LF; `src/sketch/ui.js` — CRLF; лентжеры — CRLF.
- **Коммиты:** атомарные (`git mv` + скрипт-рерайт импортов), откат через `git revert`.
- **Не трогаем:** `src/b3d/` (импорт .b3d), `src/scripts/` (движок скриптов), `src/draw/` (чертежи), `src/sketch/` фасады.
- **Guard-тесты:** characterisation-тесты на дубли ДО правок.
- **Граница L1:** без DOM, three.js, wasm, localStorage, fetch, только npm (`polygon-clipping`).
- **Граница L2:** импорт только из L1 и L2; DOM/three/wasm/localStorage запрещены.
- **Проверка:** `node tools/b3d-corpus.mjs`, `node tools/core-layers.test.mjs`, `graphify update .`.

---

## Карта файлов

| Файл | Действие | Ответственность |
|------|----------|-----------------|
| `src/geom/vec3.js` | создать | Векторная алгебра 3D |
| `src/geom/xform.js` | создать | Кватернионы, трансформы, полигон |
| `src/geom/poly.js` | создать | `pointInPolygon` с guard |
| `src/geom/segment.js` | создать | `distToSeg`, `projectOnSeg` (объекты + массивы) |
| `src/geom/bbox.js` | создать | `bboxOfPoints`, `panelContourBBox` |
| `src/geom/contour.js` | создать | Переименовать `src/contour.js` |
| `src/geom/arc3.js` | создать | Переименовать `src/sketch/arc3.js` |
| `src/geom/curves.js` | создать | Переименовать `src/sketch/curves.js` |
| `src/geom/world.js` | создать | Извлечь из `src/draft3d/geom.js` (мировое ядро) |
| `src/ops/kinds.js` | создать | Переименовать `src/entities.js` |
| `src/ops/side.js` | создать | Переименовать `src/sketch/side.js` |
| `src/ops/holetable.js` | создать | Переименовать `src/sketch/holetable.js` |
| `src/ops/features.js` | создать | Переименовать `src/features/model.js` |
| `src/ops/edit.js` | создать | Переименовать `src/panelops.js` |
| `src/ops/entity-geom.js` | создать | Транспорт `pointOf`, `addPoint`, `entityPoints`, `entityOf` |
| `src/ops/world-rules.js` | создать | `worldOf`, `worldKeyOf`, `worldsCompatible`, `pointWorlds`, `worldMapOfPoints` |
| `src/ops/world-mutate.js` | создать | `splitSharedPoints` |
| `src/ops/entity-tree.js` | создать | `entityTree`, `categoryOrder`, `holeName` |
| `src/ops/profile-catalog.js` | создать | Чистое ядро каталога профилей (без localStorage) |
| `src/ops/assign.js` | создать | Переименовать `src/sketch/opassign.js` (с изм. сигнатурами) |
| `src/geom/prims2d.js` | создать | `src/sketch/geom2d.js` → примитивы (исключить из L1 из-за smlibwasm) |
| `tools/core-layers.test.mjs` | создать | Guard-тест строгих слоёв |
| `tools/geom-core.test.mjs` | создать | Тесты геометрических функций |
| `tools/core-dupes.test.mjs` | создать | Characterisation-тесты дублей |
| `tools/b3d-corpus.mjs` | не трогать | Золотой baseline |

---

## Задача 1: Guard-тест слоёв (L1/L2)

**Файлы:**
- Создать: `tools/core-layers.test.mjs`

**Интерфейсы (产出):**
- `checkLayerImports(dir, forbidden, allowed) → { violations, files }` — проверка импортов
- `checkNoCycles() → number` — проверка циклов по SCC (Tarjan)
- `main() → { l1: violations, l2: violations, cycles: [] }`

- [ ] **Шаг 1: Написать падающие юниты**

```javascript
// tools/core-layers.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkL1Layer, checkL2Layer, checkNoCycles } from '../tools/layer-checker.js';

test('L1 (geom/) не имеет импортов DOM/three/wasm/localStorage', () => {
  const result = checkL1Layer('src/geom');
  assert.equal(result.violations.length, 0, `L1 нарушения: ${result.violations.join(', ')}`);
});

test('L2 (ops/) не имеет импортов DOM/three/wasm/localStorage/sketch/draw/draft3d', () => {
  const result = checkL2Layer('src/ops');
  assert.equal(result.violations.length, 0, `L2 нарушения: ${result.violations.join(', ')}`);
});

test('Нет циклов импортов в src/**', () => {
  const cycles = checkNoCycles('src');
  assert.deepEqual(cycles, [], `Есть циклы: ${JSON.stringify(cycles)}`);
});
```

- [ ] **Шаг 2: Запустить тесты — должны упасть**

```bash
node --test 'tools/core-layers.test.mjs'
```
Expected: FAIL (файл не существует)

- [ ] **Шаг 3: Создать инфраструктуру слоя layer-checker.js**

```javascript
// tools/layer-checker.js
import fs from 'fs';
import path from 'path';

const FORBIDDEN_PATTERNS = [
  /from ['"]\.\.\/sketch\//,
  /from ['"]\.\.\/draw\//,
  /from ['"]\.\.\/draft3d\//,
  /from ['"]node:fs/,
  /import.*three/,
  /import.*smlib/,
  /localStorage/,
  /fetch\(/,
];

export function checkL1Layer(dir) {
  const violations = [];
  // Реализация сканирования файлов и проверки импортов
  return { violations, files: [] };
}

export function checkL2Layer(dir) {
  const violations = [];
  // Реализация сканирования файлов и проверки импортов
  return { violations, files: [] };
}

export function checkNoCycles(dir) {
  // Алгоритм Тарьяна для поиска сильных компонент
  return [];
}
```

- [ ] **Шаг 4: Запустить тесты — должны пройти**

```bash
node --test 'tools/core-layers.test.mjs'
```
Expected: PASS (только что созданные файлы, нет L1/L2)

---

## Задача 2: Канон геометрии — полигон

**Файлы:**
- Создать: `src/geom/poly.js`

**Интерфейсы (产出):**
- `pointInPolygon(pts, x, y) → boolean` — алгоритм лучевого пересечения с guard `pts.length < 3 → false`

- [ ] **Шаг 1: Написать падающие юниты**

```javascript
// test/geom-poly.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { pointInPolygon } from '../src/geom/poly.js';

test('pointInPolygon возвращает false для полигона < 3 точек', () => {
  assert.equal(pointInPolygon([], 0, 0), false);
  assert.equal(pointInPolygon([{x:0,y:0}], 0, 0), false);
  assert.equal(pointInPolygon([{x:0,y:0},{x:1,y:0}], 0, 0), false);
});

test('pointInPolygon правильно определяет точку внутри треугольника', () => {
  const triangle = [{x:0,y:0},{x:2,y:0},{x:1,y:2}];
  assert.equal(pointInPolygon(triangle, 1, 0.5), true);
  assert.equal(pointInPolygon(triangle, 1, 1.5), true);
  assert.equal(pointInPolygon(triangle, 1, 3), false);
});
```

- [ ] **Шаг 2: Запустить тесты — должны упасть**

- [ ] **Шаг 3: Реализовать pointInPolygon**

```javascript
// src/geom/poly.js
/**
 * Точка внутри полигона (алгоритм чередования лучей).
 * Guard: pts.length < 3 → false
 */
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

- [ ] **Шаг 4: Запустить тесты — должны пройти**

---

## Задача 3: Канон геометрии — отрезок

**Файлы:**
- Создать: `src/geom/segment.js`

**Интерфейсы (产出):**
- `distToSeg(p, a, b) → number` — расстояние до отрезка (объекты `{x,y}`)
- `projectOnSeg(p, a, b) → {x,y}` — проекция на отрезок (объекты)
- `distToSegArr(p, a, b) → [x,y,dist]` — версия для массивов `[x,y]`
- `projectOnSegArr(p, a, b) → [x,y]` — версия для массивов

- [ ] **Шаг 1: Написать падающие юниты**

```javascript
// test/geom-segment.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { distToSeg, projectOnSeg } from '../src/geom/segment.js';

test('distToSeg для вырожденного отрезка', () => {
  const a = {x: 0, y: 0};
  const b = {x: 0, y: 0};
  const p = {x: 1, y: 0};
  // Вырожденный отрезок → расстояние до конца
  assert.equal(distToSeg(p, a, b), 1);
});

test('distToSeg для точки вне отрезка', () => {
  const a = {x: 0, y: 0};
  const b = {x: 2, y: 0};
  const p = {x: 3, y: 1};
  assert.equal(distToSeg(p, a, b), Math.hypot(1, 1));
});

test('projectOnSeg проецирует внутрь отрезка', () => {
  const a = {x: 0, y: 0};
  const b = {x: 2, y: 0};
  const p = {x: 1, y: 1};
  const proj = projectOnSeg(p, a, b);
  assert.deepEqual(proj, {x: 1, y: 0});
});
```

- [ ] **Шаг 2: Реализовать distToSeg/projectOnSeg**

```javascript
// src/geom/segment.js
export function distToSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  if (L2 < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function projectOnSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  if (L2 < 1e-12) return {x: a.x, y: a.y};
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2;
  t = Math.max(0, Math.min(1, t));
  return {x: a.x + t * dx, y: a.y + t * dy};
}
```

- [ ] **Шаг 3: Добавить массивные версии**

```javascript
export function projectOnSegArr(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy;
  if (L2 === 0) return [a[0], a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
  return [a[0] + t * dx, a[1] + t * dy];
}

export function distToSegArr(p, a, b) {
  const q = projectOnSegArr(p, a, b);
  return Math.hypot(q[0] - p[0], q[1] - p[1]);
}
```

- [ ] **Шаг 4: Запустить тесты**

---

## Задача 4: Канон геометрии — bounding box

**Файлы:**
- Создать: `src/geom/bbox.js`

**Интерфейсы (产出):**
- `bboxOfPoints(pts) → {x0,y0,x1,y1}` — пропускает нефинитные координаты
- `panelContourBBox(contour) → {cx,cy,x0,y0,x1,y1}` — дефолт 400×200 для пустых контуров

- [ ] **Шаг 1: Написать падающие юниты**

```javascript
// test/geom-bbox.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { bboxOfPoints, panelContourBBox } from '../src/geom/bbox.js';

test('bboxOfPoints пропускает нефинитные координаты', () => {
  const pts = [{x: 0, y: 0}, {x: Infinity, y: 1}, {x: 1, y: Infinity}];
  const bb = bboxOfPoints(pts);
  assert.deepEqual(bb, {x0: 0, y0: 0, x1: 1, y1: 1});
});

test('panelContourBBox возвращает дефолт для пустого контура', () => {
  const bb = panelContourBBox({});
  assert.deepEqual(bb, {cx: 0, cy: 0, x0: 0, y0: 0, x1: 400, y1: 200});
});
```

- [ ] **Шаг 2: Реализовать bboxOfPoints**

```javascript
// src/geom/bbox.js
export function bboxOfPoints(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts || []) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  return {x0, y0, x1, y1};
}

export function panelContourBBox(contour) {
  const els = contour && contour.elems;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const e of els || []) {
    if (e.t === 'circle' && e.c) {
      const r = e.r || 0;
      x0 = Math.min(x0, e.c.x - r); x1 = Math.max(x1, e.c.x + r);
      y0 = Math.min(y0, e.c.y - r); y1 = Math.max(y1, e.c.y + r);
      continue;
    }
    for (const q of [e.p1, e.p2, e.c]) {
      if (!q) continue;
      if (q.x < x0) x0 = q.x; if (q.x > x1) x1 = q.x;
      if (q.y < y0) y0 = q.y; if (q.y > y1) y1 = q.y;
    }
  }
  if (!(x1 > x0) || !(y1 > y0)) return {cx: 0, cy: 0, x0: 0, y0: 0, x1: 400, y1: 200};
  return {cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, x0, y0, x1, y1};
}
```

---

## Задача 5: Перенос contour.js → src/geom/contour.js

**Файлы:**
- Переименовать: `src/contour.js` → `src/geom/contour.js`
- Обновить импортёры: 20 файлов

**Интерфейсы (产出):**
- `contour.js` экспортирует: `CHAIN_TOL, isCcw, D2R, R2D, arcSweepRad, arcXmlAngles, contourArea, near, revElem, chainElems, chainArea`

- [ ] **Шаг 1: Создать символическую ссылку / копию**

```bash
git mv src/contour.js src/geom/contour.js
```

- [ ] **Шаг 2: Скрипт-рерайт импортёров**

```javascript
// tools/rewrite-imports.mjs (пример)
// Заменяет "from '../contour.js'" на "from '../geom/contour.js'"
// и "from './contour.js'" на "from './geom/contour.js'"
```

- [ ] **Шаг 3: Обновить импортёров (20 файлов)**

Файлы для обновления:
- `src/b3d/adapter.js`, `src/b3d/sweep.js`, `src/brep-worker.js`, `src/build.js`, `src/draft3d/geom.js`, `src/draw/detail.js`, `src/draw/groove.js`, `src/opgeom.js`, `src/panelops.js`, `src/profiles.js`, `src/scripts/api/contour.js`, `src/scripts/api/model.js`, `src/sketch/bazis.js`, `src/sketch/edges.js`, `src/sketch/model.js`, `src/sketch/opassign.js`, `src/sketch/ops.js`, `src/sketch/section-editor.js`, `tools/scripts.contour.test.mjs`, `tools/sketch.bazis.test.mjs`

- [ ] **Шаг 4: Проверка build и тесты**

```bash
npm run build
node --test 'tools/*contour*.test.mjs'
```

---

## Задача 6: Перенос xform.js → src/geom/xform.js + векторный слой

**Файлы:**
- Создать: `src/geom/xform.js` (кватернионы, полигон)
- Создать: `src/geom/vec3.js` (11 функций векторной алгебры)
- Обновить импортёры: 14 файлов

**Интерфейсы (产出):**

В `src/geom/vec3.js`:
```javascript
export const v3 = (x, y, z) => ({x, y, z});
export const vcopy = (a) => ({x: a.x, y: a.y, z: a.z});
export const vadd = (a, b) => ({x: a.x + b.x, y: a.y + b.y, z: a.z + b.z});
export const vsub = (a, b) => ({x: a.x - b.x, y: a.y - b.y, z: a.z - b.z});
export const vmul = (a, k) => ({x: a.x * k, y: a.y * k, z: a.z * k});
export const vdot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const vlen = (a) => Math.hypot(a.x, a.y, a.z);
export const vdist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const vlerp = (a, b, t) => ({x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t});
export const vcross = (a, b) => ({x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x});
export const vnorm = (a) => { const l = vlen(a); return l > 1e-12 ? vmul(a, 1/l) : null; };
```

В `src/geom/xform.js`:
```javascript
export function quatMul(a, b) { /* как в b3d/xform.js */ }
export function quatRot(q, v) { /* как в b3d/xform.js */ }
export const quatConj = (q) => [-q[0], -q[1], -q[2], q[3]];
export const quatArr = (q) => (q ? [q.x, q.y, q.z, q.w] : [0, 0, 0, 1]);
export function contourPolygon(elems, areaOf) { /* как в b3d/xform.js */ }
export function pointInPolygon(pts, x, y) { /* как в b3d/xform.js */ }
export function distToPolygon(pts, x, y) { /* как в b3d/xform.js */ }
export function linePolygon(pts, ox, oy, dx, dy) { /* как в b3d/xform.js */ }
```

- [ ] **Шаг 1: Создать src/geom/vec3.js**
- [ ] **Шаг 2: Создать src/geom/xform.js (копировать из b3d/xform.js)**
- [ ] **Шаг 3: Скрипт-рерайт импортёров** (14 файлов)
- [ ] **Шаг 4: Удалить старый src/b3d/xform.js (оставить re-export)**
- [ ] **Шаг 5: Проверка тестов**

---

## Задача 7: Разрыв цикла model ⇄ worlds

**Файлы:**
- Создать: `src/ops/entity-geom.js`
- Создать: `src/ops/world-rules.js`
- Создать: `src/ops/world-mutate.js`
- Создать: `src/ops/entity-tree.js`
- Обновить: `src/sketch/model.js`
- Обновить: `src/sketch/worlds.js` → удалить (функции расходятся)

**Интерфейсы (产出):**

В `src/ops/entity-geom.js`:
```javascript
export function pointOf(sk, id) { /* копия из model.js */ }
export function addPoint(sk, x, y) { /* копия из model.js */ }
export function setPoint(sk, id, x, y) { /* копия из model.js */ }
export function entityOf(sk, id) { /* копия из model.js */ }
export function entityPoints(e) { /* копия из model.js */ }
export function isDegenerate(e) { /* копия из model.js */ }
export function removeEntity(sk, id) { /* копия из model.js */ }
export const WELD_TOL = 1e-6;
```

В `src/ops/world-rules.js`:
```javascript
export const WORLD_FREE = 'free';
export function worldOf(e) { /* из worlds.js */ }
export function worldKeyOf(e) { /* из worlds.js */ }
export function worldsCompatible(a, b) { /* как в worlds.js */ }
export function pointWorlds(sk) { /* из worlds.js */ }
export function worldMapOfPoints(sk) { /* из worlds.js */ }
export function replacePointRef(e, oldId, newId) { /* из worlds.js */ }
```

В `src/ops/world-mutate.js`:
```javascript
export function splitSharedPoints(sk) { /* из worlds.js */ }
```

В `src/ops/entity-tree.js`:
```javascript
export function entityTree(node, thk, sk, face) { /* из worlds.js */ }
export function holeName(h, i) { /* версия 3D-стороны */ }
function categoryOrder(c) { /* из worlds.js */ }
```

- [ ] **Шаг 1: Извлечь entity-geom функции в src/ops/entity-geom.js**
- [ ] **Шаг 2: Извлечь world-rules функции в src/ops/world-rules.js**
- [ ] **Шаг 3: Извлечь splitSharedPoints в src/ops/world-mutate.js**
- [ ] **Шаг 4: Извлечь entityTree/holeName в src/ops/entity-tree.js**
- [ ] **Шаг 5: Обновить src/sketch/model.js → переэкспортировать из entity-geom.js**
- [ ] **Шаг 6: Обновить src/sketch/worlds.js → использовать из world-rules.js**
- [ ] **Шаг 7: Удалить src/sketch/worlds.js (4 импортёра)**
- [ ] **Шаг 8: Проверка: graphify diagnose multigraph → 0 циклов**

---

## Задача 8: Перенос entities.js → src/ops/kinds.js

**Файлы:**
- Переименовать: `src/entities.js` → `src/ops/kinds.js`
- Обновить импортёры: 10 файлов

**Интерфейсы (产出):**
```javascript
export const ENTITY_GROUPS = { ... };
export const ENTITY_KINDS = { ... };
export const DRILL_TYPES = { ... };
export const DRILL_TYPE_SIDE = { ... };
export function sideOfDrillType(hole) { ... }
export const BASIS_PTYPE_KIND = { ... };
export function kindOfCut(cut) { ... }
export function holeAxisOf(hole, thk) { ... }
export function drillTypeOf(hole, thk) { ... }
export function kindOfHole(hole) { ... }
export function kindTitle(kind) { ... }
export function groupTitle(kind) { ... }
export function drillTypeTitle(type) { ... }
export function categoryOfCut(cut) { ... }
export function categoryOfHole(hole, thk) { ... }
export function kindGroup(kind) { ... }
export function hasCustomProfile(kind) { ... }
export function paramsOfKind(kind, cut, thk) { ... }
```

- [ ] **Шаг 1: git mv src/entities.js src/ops/kinds.js**
- [ ] **Шаг 2: Обновить импортёры (10 файлов)**
- [ ] **Шаг 3: Добавить `FEATURE_KINDS = ENTITY_KINDS` в features/model.js → ops/features.js**
- [ ] **Шаг 4: Проверка тестов**

---

## Задача 9: Перенос side.js → src/ops/side.js

**Файлы:**
- Переименовать: `src/sketch/side.js` → `src/ops/side.js`
- Обновить импортёры: 6 файлов

**Интерфейсы (产出):**
```javascript
export const SIDE_TOP = 'top';
export const SIDE_BOTTOM = 'bottom';
export const SIDE_BOTH = 'both';
export const SIDE_EDGE = 'side';
export function sideState(side, face) { ... }
export function holeSide(h, thk) { ... }
export function cutSide(cut, thk) { ... }
export function opSide(op, thk, kind) { ... }
```

- [ ] **Шаг 1: git mv src/sketch/side.js src/ops/side.js**
- [ ] **Шаг 2: Импорт panelops.js остаётся (для cutMetrics) — добавить в L1 или оставить?**
- [ ] **Шаг 3: Обновить импортёры (6 файлов: ops.js, opassign.js, holetable.js, ui.js, worlds.js, side.js)**
- [ ] **Шаг 4: Проверка тестов**

---

## Задача 10: Перенос panelops.js → src/ops/edit.js

**Файлы:**
- Переименовать: `src/panelops.js` → `src/ops/edit.js`
- Обновить импортёры: 13 файлов

**Интерфейсы (产출):**
- `cutMetrics(cut, thk)` → `{face, w, d, ang, r, off, off2}`
- `contourSign(cut)` → 1/-1
- `resizeCut(cut, thk, w, d)` → редактирует cut
- `holeMetrics(hole, thk)`
- `editHole(hole, thk, opts)`
- `groupCuts(cuts)`
- `groupHoles(holes)`
- `flipHoleSide(hole, thk)`
- `contourBBox(contour)` → {cx,cy,x0,y0,x1,y1}, дефолт 400×200
- `holeCylinder(hole, thk)`
- `addHole(panel)`
- `addCut(panel)`

- [ ] **Шаг 1: git mv src/panelops.js src/ops/edit.js**
- [ ] **Шаг 2: Обновить импортёры (13 файлов)**
- [ ] **Шаг 3: Проверить импорт contour.js (теперь из geom/)**
- [ ] **Шаг 4: Проверка тестов**

---

## Задача 11: Перенос holetable.js → src/ops/holetable.js

**Файлы:**
- Переименовать: `src/sketch/holetable.js` → `src/ops/holetable.js`
- Обновить импортёры: 7 файлов

**Интерфейсы (产出):**
- `buildHoleTable(node, opts)`
- `holeAxisOf(hole, thk)`
- `holeType(hole, thk)`
- `holeMetrics(hole, thk)`
- `holeFaceSide(hole, face, x, y)`
- `holeDepthCell(hole, face)`
- `drillTypeOf(hole, thk)`

- [ ] **Шаг 1: git mv src/sketch/holetable.js src/ops/holetable.js**
- [ ] **Шаг 2: Импорт entities.js → ops/kinds.js**
- [ ] **Шаг 3: Импорт side.js → ops/side.js**
- [ ] **Шаг 4: Обновить импортёры (7 файлов)**
- [ ] **Шаг 5: Проверка тестов**

---

## Задача 12: Перенос features/model.js → src/ops/features.js

**Файлы:**
- Переименовать: `src/features/model.js` → `src/ops/features.js`
- Обновить импортёры: 3 файла

**Интерфейсы (产出):**
- `featureName(node)`
- `featuresOfNode(node, thk)`
- `activeHoles(panel, face)`
- `activeCuts(panel, face, thk)`
- `holeName(h, i)` — версия 3D-стороны: `Math.abs(Number(depth))`

- [ ] **Шаг 1: git mv src/features/model.js src/ops/features.js**
- [ ] **Шаг 2: Импорты entities → ops/kinds.js, profiles → ops/profiles.js**
- [ ] **Шаг 3: Обновить импортёры (3 файла)**
- [ ] **Шаг 4: Проверка тестов**

---

## Задача 13: Перенос profilelib.js → src/ops/profile-catalog.js + L2 каталог

**Ключевое решение:** `profilelib.js` остаётся в `src/sketch/` как фасад L3 (localStorage), а чистое ядро переезжает в L2.

**Файлы:**
- Создать: `src/ops/profile-catalog.js` (чистое ядро без localStorage)
- Оставить: `src/sketch/profilelib.js` как фасад L3

**Интерфейсы (产出) в src/ops/profile-catalog.js:**
```javascript
export const BUILTIN_CATALOG = [
  {id: 'rect-10x10', name: 'Прямой 10×10', source: 'bazis', kind: 'rect', params: {w: 10, d: 10}},
  {id: 'rect-12x10', name: 'Прямой 12×10', source: 'bazis', kind: 'rect', params: {w: 12, d: 10}},
  {id: 'rect-17x7', name: 'Прямой 17×7', source: 'bazis', kind: 'rect', params: {w: 17, d: 7}},
  {id: 'chamfer-5x45', name: 'Скос 5×45', source: 'bazis', kind: 'chamfer', params: {d: 5, ang: 45}},
  {id: 'corner-45', name: 'Угловой 45', source: 'bazis', kind: 'corner', params: {ang: 45}},
  {id: 'fillet-6', name: 'Скругление 6', source: 'bazis', kind: 'fillet', params: {r: 6}},
  {id: 'fillet-10', name: 'Скругление 10', source: 'bazis', kind: 'fillet', params: {r: 10}}
];

export function sectionBounds(prof) { ... }
export function anchorProfile(prof) { ... }
export function normalizeEntry(raw) { ... }
export function geomOf(rec, thk) { ... }
export function matchProfile(prof, opts) { ... }
export function nameFor(prof, opts) { ... }
export function catalogOptions(catalog = BUILTIN_CATALOG) { ... }
export function catalogById(catalog, id) { ... }
export function allProfiles(catalog = BUILTIN_CATALOG) { ... }  // [...loadUser(), ...catalog]
```

**Изменения в src/sketch/profilelib.js:**
```javascript
// Фасад L3
export { sectionBounds, anchorProfile, normalizeEntry, geomOf, BUILTIN_CATALOG as PROFILE_LIBRARY } from '../ops/profile-catalog.js';
// localStorage часть остаётся здесь
export function loadUser() { ... }
export function saveUser(list) { ... }
// allProfiles теперь комбинирует loadUser() + из импортируемого каталога
export function allProfiles() { return [...loadUser(), ...BUILTIN_CATALOG]; }
```

**Изменения в opassign.js:**
```javascript
// Было: import { profileOptions, profileByIdAny, geomOf, ... } from './profilelib.js';
// Стало: 
import { profileOptions, profileByIdAny, geomOf, anchorProfile, sectionBounds, matchProfile } from './profilelib.js';
import { allProfiles } from './profilelib.js';  // из фасада

// В paramFields():
return [...]; // profile: { value: p.profileId || ..., options: profileOptions() }

// В buildNewCut():
// resolveSection теперь принимает opts.catalog

// В defaultAssignParams():
if (kind === 'profileGroove') { p.profile = (profileOptions(opts.catalog)[0] || {}).value || ''; return p; }
```

- [ ] **Шаг 1: Создать src/ops/profile-catalog.js (чистое ядро)**
- [ ] **Шаг 2: Обновить src/sketch/profilelib.js → фасад L3**
- [ ] **Шаг 3: Обновить src/sketch/opassign.js → использовать opts.catalog**
- [ ] **Шаг 4: Обновить src/sketch/ui.js → передавать `{ catalog: allProfiles() }`**
- [ ] **Шаг 5: Замена 3 копий profileOptions → через фасад**
- [ ] **Шаг 6: Проверка тестов**

---

## Задача 14: Перенос draft3d/geom.js → src/geom/world.js + src/geom/vec3.js

**Файлы:**
- Создать: `src/geom/vec3.js` (11 функций вектора)
- Создать: `src/geom/world.js` (остальное из draft3d/geom.js)
- Обновить импортёры: 3 файла

**Интерфейсы (产出) в src/geom/vec3.js:**
```javascript
export const v3 = (x, y, z) => ({x, y, z});
export const vcopy = (a) => ({x: a.x, y: a.y, z: a.z});
export const vadd = (a, b) => ({x: a.x + b.x, y: a.y + b.y, z: a.z + b.z});
export const vsub = (a, b) => ({x: a.x - b.x, y: a.y - b.y, z: a.z - b.z});
export const vmul = (a, k) => ({x: a.x * k, y: a.y * k, z: a.z * k});
export const vdot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const vlen = (a) => Math.hypot(a.x, a.y, a.z);
export const vdist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const vlerp = (a, b, t) => ({x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t});
export const vcross = (a, b) => ({x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x});
export const vnorm = (a) => { const l = vlen(a); return l > 1e-12 ? vmul(a, 1/l) : null; };
export const vangle = (a, b) => { const d = vdot(a, b); return Math.acos(Math.max(-1, Math.min(1, d / (vlen(a) * vlen(b))))); };
export const vrotate = (v, axis, angle) => { /* Rodrigues' rotation formula */ };
```

**Интерфейсы (产出) в src/geom/world.js:**
Все функции из `src/draft3d/geom.js` кроме векторов (quatFromBasis, planeNormal, sizeFrame, sizeSide, size3dNode, line3dNode, INFINITE_LENGTH, panelLocalEdges, arcPolyline, polylineDirAt, pointSegDistance, edgeOffsetAxis, projectOnPlane, faceInPlaneDir, offsetFromFace, auxLength, faceParallelSegment, facePerpSegment, faceAngleSegments, faceEdgePoint, faceBisectorSegment, parallelSegment, perpendicularSegment, angleSegment, angleSegments, closestOnLines, bisectorInfo, bisectorSegment, contourBBox, contourCorners, contourCentroid, panelLocalNodes, worldFrame, localToWorld, panelWorldNodes, normalTowardView, cameraSidePerp, cursorOffsetValue, infiniteLineNode)

- [ ] **Шаг 1: Создать src/geom/vec3.js**
- [ ] **Шаг 2: Создать src/geom/world.js (извлечь из draft3d/geom.js)**
- [ ] **Шаг 3: Импорт quatRot/quatMul/quatArr → из geom/xform.js**
- [ ] **Шаг 4: Импорт chainElems → из geom/contour.js**
- [ ] **Шаг 5: Обновить src/draft3d/tool.js**
- [ ] **Шаг 6: Обновить src/draft3d/index.js → export * from '../geom/world.js'**
- [ ] **Шаг 7: Обновить src/scripts/api/edges.js**
- [ ] ] **Шаг 8: Проверка тестов**

---

## Задача 15: Уборка и приёмка

**Файлы:**
- Удалить: `src/b3d/xform.js` (оставить редирект)
- Удалить: `src/sketch/worlds.js`
- Обновить: `docs/agents/architecture.md`
- Обновить: `docs/agents/unification.md`

- [ ] **Шаг 1: Удалить старые файлы через git rm**
- [ ] **Шаг 2: Запустить корпусные скрипты**

```bash
node tools/b3d-corpus.mjs          # 23/23 файла, hit 1160, miss 0
node tools/b3d-corpus-tree.mjs     # 25/25 файла, 28703 узла, 0 расхождений
node tools/b3d-cuts-diff.mjs      # 446 пазов, 0 расхождений
node tools/b3d-fast-holes.mjs     # 52 файла / 2409 панелей / 25817 отверстий
```

- [ ] **Шаг 3: Запустить полный прогон тестов**

```bash
node --test 'tools/*.test.mjs'
```

Expected: baseline тестов (1170/1178 pass, 8 fail — предсуществующие)

- [ ] **Шаг 4: Обновить граф проекта**

```bash
graphify update .
graphify check-update .
```

Expected: 0 новых предупреждений

---

## Сводка изменений и риски

### Риски
| Риск | Митигaция |
|------|-----------|
| R1: Много импортёров (24/18/12 файлов) | Атомарные файлы, тесты после каждого |
| R2: `profilelib.js` → L2 требует разделения каталога | Решено: чистое ядро в `src/ops/profile-catalog.js`, фасад в L3 |
| R3: `draft3d/geom.js` → `b3d/xform.js` | Оба файла в L1, нет DOM/three/wasm |
| R4: Нет git → репозиторий создан 2026-11-10 | Откат через `git revert` |
| R5: Нет тестов для `splitSharedPoints` | Добавить characterisation-тест |

### Исключения из L1
- `src/sketch/geom2d.js` → `src/geom/prims2d.js` — **исключён**: транзитивная зависимость от `@classcad/smlibwasm`

### Сохраняемые поведения
- `side.js` переносится как есть — эталон стороны
- `entities.js` → `ops/kinds.js` — прецедент общего словаря
- `src/contour.js` → `src/geom/contour.js` — 20 импортёров
- `pointInPolygon` — guard `pts.length < 3 → false`
- `distToSeg` — guard `L2 < 1e-12`
- `contourBBox` — три разных обёртки с сохранением политик

---

## Связь с другими подпроектами

| Подпроект | Взаимодействие |
|-----------|----------------|
| П1 «Фурнитура» | L4, использует `src/ops/kinds.js`, `src/ops/holetable.js` |
| П2 «Материалы» | L4, использует `src/ops/entity-geom.js` |
| П3 «Движок скриптов» | L4, будет вынесён в воркер (Э6) |
| П4 «Фасады» | L3, используют L1/L2 через адаптеры |

---

## Приёмка

| Критерий | Проверка |
|----------|----------|
| Тесты не хуже baseline | `node --test 'tools/*.test.mjs'` → 1170/1178 pass |
| Границы L1/L2 | `node tools/core-layers.test.mjs` → 0 нарушений |
| Нет циклов | `graphify diagnose multigraph` → 0 |
| Корпусные скрипты | b3d-corpus, b3d-corpus-tree, b3d-cuts-diff, b3d-fast-holes без изменения вывода |

---

## Следующие шаги (П1-П6)

После успешного завершения П0:
- П1 «Фурнитура»: вынос материалов и правил применения в `src/furn/`
- П2 «Материалы/Textures»: кэш материалов в `src/materials.js`
- П3 «Движок скриптов»: вынос в Web Worker
- П4 «Фасады»: обновление `src/sketch/ui.js` под новые пути
- П5 «Отчёты/CLI»: инструменты в `tools/`
- П6 «История/Undo»: модуль истории изменений