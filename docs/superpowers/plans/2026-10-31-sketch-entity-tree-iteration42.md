# Итерация 42 — Дерево сущностей: фундамент

> **Для агентных исполнителей:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 2D-редактор получает единый словарь операций (из `src/entities.js`), раздельные точки по мирам сущностей, свои цвета по видам, панель «Сущности» с деревом и понятие **активной сущности**.

**Architecture:** Словарь операций не дублируем — импортируем `src/entities.js` (владелец — 3D-сторона). Новый модуль `src/sketch/worlds.js` вводит понятие **мира** (`contour:0`, `contour:<n>`, `cut:<i>`, `hole:<i>`, `free`) и решает, какие точки можно склеивать. Сборка скетча из модели (`bazis.js`, `ops.js`) больше не делит узлы между мирами; `weldPoints()` склеивает только совместимые миры. Панель «Сущности» (новый файл `src/sketch/ui/entitiespanel.js`) строит дерево по общим категориям и переключает активную сущность.

**Tech Stack:** чистый ESM (браузер + node-тесты), Three.js/Canvas 2D, node:test, Playwright (e2e).

**Спека:** `docs/superpowers/specs/2026-10-31-sketch-entity-tree-design.md` (§4, §5, §6, §7).

## Global Constraints

- Язык интерфейса, комментариев и документации — **русский**.
- `src/entities.js` — **чужой файл** (3D-сторона): НЕ изменять, только импортировать. Новых `kind` не заводим (правило: вид различим в данных Базиса).
- **Формат `.b3d`/`model.xml` не меняем** — операции пишем в `panel.cuts[]` / `panel.holes[]`.
- Точки склеиваются **только внутри совместимых миров**; операции (паз/выборка/сверление) изолированы от контура и друг от друга.
- Переводы строк: `src/sketch/ui.js` — **CRLF**; `src/sketch/ui/panels.js`, `src/sketch/ui/palette.js`, `src/sketch/model.js`, `src/sketch/bazis.js`, `src/sketch/ops.js`, `src/sketch/holetable.js` — **LF**; новые файлы — **LF**.
- Правки в `src/` — точечные `edit` либо node-скрипты `tools/_patchNN.mjs` (определяют EOL и конвертируют вставки). Инлайн `node -e "..."` с записью файлов **заблокирован**.
- Тесты: юнит — `node --test tools/sketch.entities.test.mjs`; e2e — `node tools/sketch.entities.e2e.mjs` (нужен собранный `dist` и `$env:SKETCH_URL='http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top'`).
- Репозиторий **не под git** — шага «commit» нет; вместо него — запись в леджер и `AGENTS.md`.
- Временные скрипты `tools/_*.mjs` после работы — в корзину (`mavis-trash`, абсолютные пути).

---

### Task 1: Общий словарь в 2D — дедупликация таксономии отверстий

**Files:**
- Modify: `src/sketch/holetable.js` (шапка + `holeType`/`holeAxis`/`HOLE_LABEL`)
- Test: `tools/sketch.entities.test.mjs` (создать)

**Interfaces:**
- Consumes: `src/entities.js` → `DRILL_TYPES`, `drillTypeOf(hole, thk)`, `holeAxisOf(hole)`.
- Produces: `src/sketch/holetable.js` экспортирует `holeType`, `holeAxis`, `HOLE`, `HOLE_LABEL`, `HOLE_TITLE`, `holeDepthCell`, `buildHoleTable`, `groupHoleRows`, `num`, `holeGroupLabel` — сигнатуры **без изменений** (их используют `src/sketch/ops.js` и `src/sketch/ui.js`).

- [ ] **Step 1: Создать тест-файл с падающим тестом**

`tools/sketch.entities.test.mjs`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { DRILL_TYPES, drillTypeOf, holeAxisOf } from '../src/entities.js';
import { holeType, holeAxis, HOLE_LABEL } from '../src/sketch/holetable.js';

/* Таксономия отверстий должна жить в общем модуле — в 2D остаётся только
   таблица и форматирование. */
const HOLES = [
  { x: 10, y: 10, z: 0, dx: 0, dy: 0, dz: 1, d: 5, depth: 10, mode: 2 },   // лицевое
  { x: 20, y: 20, z: 16, dx: 0, dy: 0, dz: 1, d: 5, depth: 10, mode: 2 },  // обратное
  { x: 30, y: 30, z: 0, dx: 0, dy: 0, dz: 1, d: 5, depth: 16, mode: 1 },   // сквозное
  { x: 40, y: 40, z: 0, dx: 1, dy: 0, dz: 0, d: 5, depth: 10, mode: 2 }    // торцевое
];

test('таксономия отверстий в 2D — общая с 3D (src/entities.js)', () => {
  for (const h of HOLES) {
    assert.equal(holeType(h, 16), drillTypeOf(h, 16), 'вид сверления совпадает');
    assert.deepEqual(holeAxis(h), holeAxisOf(h), 'ось сверла совпадает');
  }
});

test('короткие подписи 2D совпадают с DRILL_TYPES.short', () => {
  for (const t of ['through', 'front', 'back', 'end']) {
    assert.equal(HOLE_LABEL[t], DRILL_TYPES[t].short, 'подпись ' + t);
  }
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node --test tools/sketch.entities.test.mjs`
Expected: FAIL — «таксономия отверстий в 2D — общая с 3D» (сейчас `holetable.js` содержит свою копию правил, а значения `HOLE_LABEL` — короткие подписи без связи с `DRILL_TYPES`).

- [ ] **Step 3: Перевести `holetable.js` на общий модуль**

В `src/sketch/holetable.js` заменить шапку и функции:

```js
// Типы отверстий и таблица отверстий — по БАЗИС-Мебельщику (Drawings.pdf §2.3.4, §2.3.10).
//
// ТАКСОНОМИЯ ЖИВЁТ В ОБЩЕМ МОДУЛЕ src/entities.js (владелец — 3D-сторона):
// вид сверления и ось сверла считаются там, чтобы 2D и 3D не разошлись.
// Здесь остались только таблица, группировка и форматирование.

import { DRILL_TYPES, drillTypeOf, holeAxisOf } from '../entities.js';

export const HOLE = { THROUGH: 'through', FRONT: 'front', BACK: 'back', END: 'end' };

const ORDER = [HOLE.THROUGH, HOLE.FRONT, HOLE.BACK, HOLE.END];

export const HOLE_LABEL = {
  [HOLE.THROUGH]: DRILL_TYPES.through.short,
  [HOLE.FRONT]: DRILL_TYPES.front.short,
  [HOLE.BACK]: DRILL_TYPES.back.short,
  [HOLE.END]: DRILL_TYPES.end.short
};

export const HOLE_TITLE = {
  [HOLE.THROUGH]: 'сквозное',
  [HOLE.FRONT]: 'с лицевой стороны',
  [HOLE.BACK]: 'с обратной стороны',
  [HOLE.END]: 'торцевое'
};

/** Ось сверла — общий модуль. */
export const holeAxis = holeAxisOf;

/** Тип отверстия по БАЗИС — общий модуль. */
export const holeType = drillTypeOf;
```

Остальной файл (`holeDepthCell`, `holeFaceSide`, `num`, `holeGroupLabel`, `buildHoleTable`, `groupHoleRows`) — **без изменений**.

- [ ] **Step 4: Убедиться, что тест проходит**

Run: `node --test tools/sketch.entities.test.mjs`
Expected: PASS (2/2).

- [ ] **Step 5: Проверить, что 2D не сломался**

Run: `node --test tools/sketch.entities.test.mjs tools/sketch.trim.test.mjs tools/sketch.fillet.test.mjs`
Expected: PASS. Если `ops.js`/`ui.js` сломались — починить импорт (`holeType`/`holeAxis` остаются экспортируемыми).

---

### Task 2: Модуль миров `src/sketch/worlds.js`

**Files:**
- Create: `src/sketch/worlds.js`
- Test: `tools/sketch.entities.test.mjs` (дополнить)

**Interfaces:**
- Consumes: `M.entityPoints(e)`, `M.pointOf(sk, id)`, `M.addPoint(sk, x, y)` из `src/sketch/model.js`.
- Produces:
  - `worldOf(entity) → { kind: 'contour'|'cut'|'hole'|'free', id: string }`
  - `worldKeyOf(entity) → string`
  - `pointWorlds(sk) → Map<pointId, Set<string>>`
  - `worldsCompatible(a, b) → boolean`
  - `splitSharedPoints(sk) → number` (сколько точек разделено)

- [ ] **Step 1: Написать падающие тесты**

Дописать в `tools/sketch.entities.test.mjs`:

```js
import { worldOf, worldKeyOf, worldsCompatible, splitSharedPoints } from '../src/sketch/worlds.js';
import * as M from '../src/sketch/model.js';

test('мир сущности: операция — по роли, контур — по loop, остальное — свободное', () => {
  assert.equal(worldKeyOf({ meta: { role: 'cut', idx: 3 } }), 'cut:3');
  assert.equal(worldKeyOf({ meta: { role: 'hole', idx: 7 } }), 'hole:7');
  assert.equal(worldKeyOf({ meta: { loop: 0 } }), 'contour:0');
  assert.equal(worldKeyOf({ meta: { loop: 2 } }), 'contour:2');
  assert.equal(worldKeyOf({ meta: {} }), 'free');
  assert.equal(worldKeyOf(null), 'free');
});

test('мир: роль проверяется ПЕРВОЙ (у паза по профилю loop=0)', () => {
  // ops.js задаёт пазу из профиля meta { role:'cut', idx:i, loop:0 } —
  // по loop он попал бы в мир контура детали
  assert.equal(worldKeyOf({ meta: { role: 'cut', idx: 2, loop: 0 } }), 'cut:2');
});

test('совместимость миров: операции изолированы, контуры — тоже', () => {
  assert.equal(worldsCompatible('cut:1', 'cut:1'), true);
  assert.equal(worldsCompatible('cut:1', 'cut:2'), false);
  assert.equal(worldsCompatible('cut:1', 'contour:0'), false);
  assert.equal(worldsCompatible('hole:1', 'hole:1'), true);
  assert.equal(worldsCompatible('hole:1', 'contour:0'), false);
  assert.equal(worldsCompatible('contour:0', 'contour:0'), true);
  assert.equal(worldsCompatible('contour:0', 'contour:1'), false);
  assert.equal(worldsCompatible('free', 'contour:0'), true);
  assert.equal(worldsCompatible('free', 'cut:1'), false);
});

test('разделение общих точек: контур и операция получают разные узлы', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0);
  const b = M.addPoint(sk, 0, 0);          // вторая точка в тех же координатах
  M.addLine(sk, a, M.addPoint(sk, 10, 0), { loop: 0 });
  M.addCircle(sk, b, 5, { role: 'hole', idx: 0 });
  const n = splitSharedPoints(sk);
  assert.equal(n, 0, 'разные точки — разделять нечего');
  // теперь одна точка используется и контуром, и операцией
  const shared = M.addPoint(sk, 50, 50);
  M.addLine(sk, shared, M.addPoint(sk, 60, 50), { loop: 0 });
  M.addCircle(sk, shared, 5, { role: 'hole', idx: 1 });
  const k = splitSharedPoints(sk);
  assert.equal(k, 1, 'одна точка разделена на две');
  const circle = sk.entities.find(e => e.meta && e.meta.role === 'hole' && e.meta.idx === 1);
  const line = sk.entities.find(e => e.meta && e.meta.loop === 0);
  assert.notEqual(circle.c, line.p1, 'у контура и у отверстия разные узлы');
  assert.equal(M.pointOf(sk, circle.c).x, 50);
  assert.equal(M.pointOf(sk, line.p1).x, 50);
});
```

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `node --test tools/sketch.entities.test.mjs`
Expected: FAIL — `Cannot find module '../src/sketch/worlds.js'`.

- [ ] **Step 3: Создать `src/sketch/worlds.js`**

```js
// src/sketch/worlds.js — МИРЫ сущностей скетча.
//
// Мир — это «владение» геометрией: контур детали, вырез, каждая операция
// (паз/выборка/сверление) и свободные построения. Точки склеиваются ТОЛЬКО
// внутри совместимых миров: иначе контур детали и паз «делят» узел, и
// правка одного тянет другой (жалоба пользователя: «у пазов свои фигуры,
// у контуров свои»).
//
// Правило совместимости:
//   • операция (cut:i / hole:i) изолирована: склеивается только сама с собой;
//   • разные контуры (contour:0 / contour:1) не склеиваются;
//   • свободные построения (free) склеиваются с контурами, но не с операциями.

import * as M from './model.js';

export const WORLD_FREE = 'free';

/** Мир сущности по её метаданным. Порядок ВАЖЕН: сначала роль (операция),
 *  потом контур (loop), потом свободное построение. */
export function worldOf(e) {
  const m = e && e.meta;
  if (!m) return { kind: WORLD_FREE, id: WORLD_FREE };
  if (m.role === 'cut') return { kind: 'cut', id: 'cut:' + (m.idx != null ? m.idx : 0) };
  if (m.role === 'hole') return { kind: 'hole', id: 'hole:' + (m.idx != null ? m.idx : 0) };
  if (m.loop != null) return { kind: 'contour', id: 'contour:' + m.loop };
  return { kind: WORLD_FREE, id: WORLD_FREE };
}

/** Ключ мира сущности. */
export function worldKeyOf(e) {
  return worldOf(e).id;
}

const isOp = k => k.startsWith('cut:') || k.startsWith('hole:');
const isLoop = k => k.startsWith('contour:');

/** Совместимы ли миры для склейки точек. */
export function worldsCompatible(a, b) {
  if (a === b) return true;
  if (isOp(a) || isOp(b)) return false;   // операции изолированы
  if (isLoop(a) && isLoop(b)) return false; // разные контуры — разные миры
  return true;                            // free ↔ контур — можно
}

/** Миры всех точек скетча: id точки → множество миров-владельцев. */
export function pointWorlds(sk) {
  const out = new Map();
  for (const e of sk.entities || []) {
    const w = worldKeyOf(e);
    for (const pid of M.entityPoints(e)) {
      if (pid == null) continue;
      if (!out.has(pid)) out.set(pid, new Set());
      out.get(pid).add(w);
    }
  }
  return out;
}

/** Заменить ссылку на точку в сущности. */
function replacePointRef(e, oldId, newId) {
  if (e.p1 === oldId) e.p1 = newId;
  if (e.p2 === oldId) e.p2 = newId;
  if (e.c === oldId) e.c = newId;
  if (Array.isArray(e.pts)) e.pts = e.pts.map(id => (id === oldId ? newId : id));
}

/**
 * Разделить точки, которыми пользуются сущности РАЗНЫХ миров: первый мир
 * оставляет исходный узел, остальные получают копию. Нужно для моделей, где
 * скетч сохранён и в нём точки уже слиплись.
 *
 * @returns {number} сколько точек разделено
 */
export function splitSharedPoints(sk) {
  const uses = new Map();
  for (const e of sk.entities || []) {
    const w = worldKeyOf(e);
    for (const pid of M.entityPoints(e)) {
      if (pid == null) continue;
      if (!uses.has(pid)) uses.set(pid, []);
      uses.get(pid).push({ e, w });
    }
  }
  let split = 0;
  for (const [pid, list] of uses) {
    const worlds = [...new Set(list.map(x => x.w))];
    if (worlds.length < 2) continue;
    const p = M.pointOf(sk, pid);
    if (!p) continue;
    for (const w of worlds.slice(1)) {
      const np = M.addPoint(sk, p.x, p.y);
      for (const x of list) if (x.w === w) replacePointRef(x.e, pid, np);
      split++;
    }
  }
  return split;
}
```

- [ ] **Step 4: Убедиться, что тесты проходят**

Run: `node --test tools/sketch.entities.test.mjs`
Expected: PASS (6/6).

---

### Task 3: Сборка скетча — точки не делятся между мирами

**Files:**
- Modify: `src/sketch/bazis.js` (`addPointDedup`, `contourToSketch`)
- Modify: `src/sketch/ops.js` (`addPointDedup`, `opsToSketch`)
- Test: `tools/sketch.entities.test.mjs` (дополнить)

**Interfaces:**
- Consumes: `M.addPoint`, `M.pointOf`, `M.addLine`, `M.addArc`, `M.addCircle`.
- Produces: `contourToSketchModel(contour)` и `opsToSketch(panel, thk, sk)` — сигнатуры **без изменений**; точки внутри одного контура/одной операции по-прежнему общие (замкнутость сохраняется), но разные миры — разные узлы.

- [ ] **Step 1: Написать падающие тесты**

Дописать в `tools/sketch.entities.test.mjs`:

```js
import { contourToSketchModel } from '../src/sketch/bazis.js';
import { opsToSketch } from '../src/sketch/ops.js';

test('сборка из модели: вырез не делит узлы с контуром детали', () => {
  const contour = {
    ccw: true,
    elems: [
      { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } },
      { t: 'line', p1: { x: 100, y: 0 }, p2: { x: 100, y: 100 } },
      { t: 'line', p1: { x: 100, y: 100 }, p2: { x: 0, y: 100 } },
      { t: 'line', p1: { x: 0, y: 100 }, p2: { x: 0, y: 0 } },
      { t: 'list', contour: {
          ccw: false,
          elems: [
            { t: 'line', p1: { x: 10, y: 10 }, p2: { x: 20, y: 10 } },
            { t: 'line', p1: { x: 20, y: 10 }, p2: { x: 20, y: 20 } },
            { t: 'line', p1: { x: 20, y: 20 }, p2: { x: 10, y: 20 } },
            { t: 'line', p1: { x: 10, y: 20 }, p2: { x: 10, y: 10 } }
          ]
        } }
    ]
  };
  const sk = contourToSketchModel(contour);
  const outer = sk.entities.filter(e => e.meta && e.meta.loop === 0);
  const inner = sk.entities.filter(e => e.meta && e.meta.loop === 1);
  assert.equal(outer.length, 4);
  assert.equal(inner.length, 4);
  const outerPts = new Set(outer.flatMap(e => [e.p1, e.p2]));
  const innerPts = new Set(inner.flatMap(e => [e.p1, e.p2]));
  for (const p of innerPts) assert.equal(outerPts.has(p), false, 'узлы выреза не совпадают с узлами контура');
});

test('сборка из модели: операция не делит узлы с контуром', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0), c = M.addPoint(sk, 100, 100), d = M.addPoint(sk, 0, 100);
  M.addLine(sk, a, b, { loop: 0 }); M.addLine(sk, b, c, { loop: 0 });
  M.addLine(sk, c, d, { loop: 0 }); M.addLine(sk, d, a, { loop: 0 });
  const panel = { holes: [{ x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, d: 8, depth: 10, mode: 2 }] };
  opsToSketch(panel, 16, sk);
  const hole = sk.entities.find(e => e.meta && e.meta.role === 'hole');
  const line = sk.entities.find(e => e.meta && e.meta.loop === 0);
  assert.ok(hole, 'отверстие построено');
  assert.notEqual(hole.c, line.p1, 'узел отверстия ≠ узлу контура');
  assert.equal(M.pointOf(sk, hole.c).x, 0);
});
```

- [ ] **Step 2: Убедиться, что тесты падают**

Run: `node --test tools/sketch.entities.test.mjs`
Expected: FAIL — «вырез не делит узлы с контуром детали» и «операция не делит узлы с контуром» (сейчас `addPointDedup` ищет по всему скетчу).

- [ ] **Step 3: Починить `bazis.js`**

Заменить `addPointDedup` и `contourToSketch` на версии с областью видимости:

```js
/** Точка с координатами p — но ищем совпадение ТОЛЬКО среди scope (свой мир). */
function addPointDedup(sk, p, tol, scope) {
  for (const pid of scope) {
    const q = M.pointOf(sk, pid);
    if (q && Math.hypot(q.x - p.x, q.y - p.y) <= tol) return q.id;
  }
  return M.addPoint(sk, p.x, p.y);
}

/**
 * Контур → сущности скетча. scope — узлы ЭТОГО контура: точки ищутся и
 * склеиваются только внутри контура, поэтому вырез (вложенный контур) не
 * делит узлы с контуром детали.
 */
function contourToSketch(contour, sk, loop, scope) {
  if (!contour || !contour.elems) return;
  const own = scope || [];
  for (const e of contour.elems) {
    if (e.t === 'line') {
      const a = addPointDedup(sk, e.p1, CHAIN_TOL, own); own.push(a);
      const b = addPointDedup(sk, e.p2, CHAIN_TOL, own); own.push(b);
      M.addLine(sk, a, b, { loop });
    } else if (e.t === 'arc') {
      const c = addPointDedup(sk, e.c, CHAIN_TOL, own); own.push(c);
      const p1 = addPointDedup(sk, e.p1, CHAIN_TOL, own); own.push(p1);
      const p2 = addPointDedup(sk, e.p2, CHAIN_TOL, own); own.push(p2);
      M.addArc(sk, c, p1, p2, e.r, !!e.dir, { loop });
    } else if (e.t === 'circle') {
      const c = addPointDedup(sk, e.c, CHAIN_TOL, own); own.push(c);
      M.addCircle(sk, c, e.r, { loop });
    } else if (e.t === 'list') {
      contourToSketch(e.contour, sk, loop + 1, []);   // вырез — СВОЙ мир
    }
  }
}
```

Вызов `contourToSketch(...)` в `contourToSketchModel` — передать `[]` (новый мир на каждый контур).

- [ ] **Step 4: Починить `ops.js`**

Заменить `addPointDedup` и использовать область видимости в `opsToSketch`:

```js
/** Точка операции: совпадение ищется ТОЛЬКО среди scope (своя операция) —
 *  операция не делит узлы с контуром детали и с другими операциями. */
function addPointDedup(sk, x, y, scope) {
  for (const pid of scope) {
    const p = M.pointOf(sk, pid);
    if (p && Math.hypot(p.x - x, p.y - y) < 1e-9) return pid;
  }
  return M.addPoint(sk, x, y);
}
```

В `opsToSketch`:
* каждое отверстие — свой `scope = []`;
* каждый паз — свой `scope = []` (общий для его сегментов, чтобы траектория
  оставалась замкнутой/связной);
* `addElem(sk, e, meta, scope)` — принимает `scope` и передаёт его в
  `addPointDedup`.

Конкретно: сигнатура `addElem(sk, e, meta)` → `addElem(sk, e, meta, scope)`,
внутри все вызовы `addPointDedup(sk, …)` получают `scope`.

- [ ] **Step 5: Убедиться, что тесты проходят**

Run: `node --test tools/sketch.entities.test.mjs`
Expected: PASS (8/8).

- [ ] **Step 6: Регрессия юнитов**

Run: `node --test tools/sketch.trim.test.mjs tools/sketch.fillet.test.mjs tools/sketch.entities.test.mjs`
Expected: PASS. Если упали `sketch.grips.test.mjs` — проверить, что не сломалась замкнутость контура (контур склеивается внутри своего мира ✓).

---

### Task 4: `weldPoints` не склеивает несовместимые миры

**Files:**
- Modify: `src/sketch/model.js` (`weldPoints`)
- Test: `tools/sketch.entities.test.mjs` (дополнить)

**Interfaces:**
- Consumes: `worldKeyOf`, `worldsCompatible`, `pointWorlds` из `src/sketch/worlds.js`.
- Produces: `weldPoints(sk, tol, only)` — сигнатура **без изменений**; сливаются только точки совместимых миров.

- [ ] **Step 1: Написать падающий тест**

Дописать в `tools/sketch.entities.test.mjs`:

```js
import { weldPoints } from '../src/sketch/model.js';

test('склейка: контур и операция с совпавшей точкой НЕ сливаются', () => {
  const sk = M.createSketch();
  const a = M.addPoint(sk, 0, 0), b = M.addPoint(sk, 100, 0);
  M.addLine(sk, a, b, { loop: 0 });
  const h = M.addPoint(sk, 50, 0);          // операция подъехала к узлу контура
  M.addCircle(sk, h, 5, { role: 'hole', idx: 0 });
  const before = sk.points.length;
  const res = weldPoints(sk, 0.05);
  assert.equal(res.merged, 0, 'ничего не слито');
  assert.equal(sk.points.length, before, 'число точек не изменилось');
  const line = sk.entities.find(e => e.meta && e.meta.loop === 0);
  const hole = sk.entities.find(e => e.meta && e.meta.role === 'hole');
  assert.notEqual(line.p1, hole.c, 'узлы остались разными');
});

test('склейка: две точки одной операции сливаются', () => {
  const sk = M.createSketch();
  const p = M.addPoint(sk, 0, 0), q = M.addPoint(sk, 0.001, 0);
  M.addCircle(sk, p, 5, { role: 'hole', idx: 0 });
  M.addCircle(sk, q, 5, { role: 'hole', idx: 0 });
  const res = weldPoints(sk, 0.05);
  assert.equal(res.merged, 1, 'точки одной операции слиты');
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node --test tools/sketch.entities.test.mjs`
Expected: FAIL — «контур и операция с совпавшей точкой НЕ сливаются» (сейчас `weldPoints` сливает по расстоянию без учёта мира).

- [ ] **Step 3: Починить `weldPoints`**

В `src/sketch/model.js` добавить импорт (цикл `model → worlds → model` безопасен:
`worlds.js` использует `model.js` только внутри функций, а `model.js` берёт из
`worlds.js` только чистые функции):

```js
import { worldKeyOf, worldsCompatible } from './worlds.js';
```

Добавить рядом с `weldPoints` вспомогательную функцию:

```js
/**
 * Мир каждой точки скетча — по сущностям, которые её используют.
 * Точка, принадлежащая нескольким мирам, получает «самый строгий» мир
 * (операцию): иначе контур и паз снова окажутся в одном мире.
 */
function worldMapOfPoints(sk) {
  const out = new Map();
  for (const e of sk.entities || []) {
    const w = worldKeyOf(e);
    for (const pid of entityPoints(e)) {
      if (pid == null) continue;
      const prev = out.get(pid);
      if (prev == null) { out.set(pid, w); continue; }
      if (w.startsWith('cut:') || w.startsWith('hole:')) out.set(pid, w);
    }
  }
  return out;
}
```

В `weldPoints` заменить построение `alias` (строки ~240-253) на:

```js
export function weldPoints(sk, tol = WELD_TOL, only = null) {
  const pts = sk.points || [];
  const all = pointClusters(pts, tol);
  if (!all.size) return { merged: 0, alias: all };
  /* Склеиваются только точки СОВМЕСТИМЫХ миров: контур детали и паз — разные
     миры, их узлы не должны слипаться (жалоба: «у пазов свои фигуры»). */
  const wmap = worldMapOfPoints(sk);
  const wp = id => wmap.get(id) || 'free';
  let alias = new Map();
  for (const [mid, rep] of all) {
    if (worldsCompatible(wp(mid), wp(rep))) alias.set(mid, rep);
  }
  if (!alias.size) return { merged: 0, alias };
  // фильтр: склеиваем только кластеры, которых касается перенесённый узел —
  // иначе склеились бы и случайно совпавшие точки в других местах скетча
  if (only && only.size) {
    const touched = new Set();
    for (const [mid, rep] of alias) if (only.has(mid) || only.has(rep)) touched.add(rep);
    const filtered = new Map();
    for (const [mid, rep] of alias) if (touched.has(rep)) filtered.set(mid, rep);
    alias = filtered;
    if (!alias.size) return { merged: 0, alias };
  }
  const rp = id => (alias.has(id) ? alias.get(id) : id);
  // … дальше без изменений (перенос ссылок, вырождение, merged) …
}
```

Остальное тело `weldPoints` (перенос ссылок на точки, удаление вырожденных
элементов, подсчёт `merged`) — **без изменений**.

- [ ] **Step 4: Убедиться, что тесты проходят**

Run: `node --test tools/sketch.entities.test.mjs`
Expected: PASS (10/10).

- [ ] **Step 5: Регрессия юнитов**

Run: `node --test tools/sketch.constraints.test.mjs tools/sketch.bugs37.test.mjs tools/sketch.entities.test.mjs`
Expected: PASS.

---

### Task 5: Цвета по видам сущностей

**Files:**
- Modify: `src/sketch/ui.js` (THEME + выбор цвета в отрисовке, ~строка 1763)
- Test: `tools/sketch.entities.e2e.mjs` (создать)

**Interfaces:**
- Consumes: `worldKeyOf(e)` из `src/sketch/worlds.js`.
- Produces: `colorOfEntity(e, opts) → string` (внутри `openSketchMode`) — цвет по миру/виду; активная сущность и выделение имеют приоритет.

- [ ] **Step 1: Создать e2e с падающей проверкой**

`tools/sketch.entities.e2e.mjs` (шаблон — `tools/sketch.props.e2e.mjs`): открыть
страницу, дождаться `window.__viewer.sketchMode`, `view.fitAll()`, затем:

```js
/* цвета: контур детали и отверстие — разные */
const colors = await page.evaluate(() => {
  const c = document.querySelector('canvas');
  const ctx = c.getContext('2d');
  const dpr = window.devicePixelRatio || 1;
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  const set = new Set();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue;
    set.add(data[i] + ',' + data[i + 1] + ',' + data[i + 2]);
  }
  return [...set];
});
```

Проверка: в наборе есть и «контурный» цвет, и «цвет отверстия»
(см. константы в тесте — они продублированы из THEME).

- [ ] **Step 2: Убедиться, что e2e падает**

Run: `$env:SKETCH_URL='http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top'; node tools/sketch.entities.e2e.mjs`
Expected: FAIL — цвета отверстия и контура совпадают.

- [ ] **Step 3: Добавить токены и правило цвета в `ui.js`**

В `THEME` (строка ~387) добавить:

```js
    inkDim: '#9fb3c8',  // вырез в контуре
    groove: '#f2a15c',  // паз
    pocket: '#b58cff',  // выборка
    mill: '#d78cff',    // фрезеровка (паз с профилем)
    drill: '#4fb3ff',   // сверление лицевое
    drillDim: '#2f7fd1' // сверление обратное
```

Рядом с `isSolid` добавить:

```js
  /** Цвет сущности по её миру/виду (контур, вырез, паз, выборка, сверление…). */
  function colorOfEntity(e) {
    const m = e && e.meta;
    if (!m) return THEME.free;
    if (m.role === 'cut') {
      const kind = m.kind || null;
      if (kind === 'selection') return THEME.pocket;
      if (kind === 'mill') return THEME.mill;
      return THEME.groove;
    }
    if (m.role === 'hole') {
      if (m.kind === 'end') return THEME.end;
      if (m.type === 'back') return THEME.drillDim;
      return THEME.drill;
    }
    if (m.loop != null) return m.loop === 0 ? THEME.ink : THEME.inkDim;
    return THEME.free;
  }
```

В месте отрисовки (строка ~1763) заменить:

```js
      ctx.strokeStyle = picked ? THEME.preview
        : hovered ? THEME.preview
          : (state.sel.has(e.id) ? THEME.select : (solid ? THEME.ink : THEME.sub));
```

на:

```js
      ctx.strokeStyle = picked ? THEME.preview
        : hovered ? THEME.preview
          : (state.sel.has(e.id) ? THEME.select : (solid ? colorOfEntity(e) : THEME.sub));
```

- [ ] **Step 4: Убедиться, что e2e проходит**

Run: `node tools/sketch.entities.e2e.mjs`
Expected: PASS.

- [ ] **Step 5: Собрать и прогнать регрессию e2e**

Run: `& npm --prefix . run build; node tools/sketch.props.e2e.mjs; node tools/sketch.grips.e2e.mjs`
Expected: PASS.

---

### Task 6: Панель «Сущности» с деревом

**Files:**
- Create: `src/sketch/ui/entitiespanel.js`
- Modify: `src/sketch/ui/palette.js` (кнопка панели), `src/sketch/ui.js` (список панелей, `panelCtx`), `src/sketch/ui/panels.js` (регистрация билдера, если билдеры собираются в map)
- Test: `tools/sketch.entities.e2e.mjs` (дополнить)

**Interfaces:**
- Consumes: `src/entities.js` (`ENTITY_GROUPS`, `ENTITY_KINDS`, `DRILL_TYPES`, `kindOfCut`, `kindOfHole`, `drillTypeOf`, `categoryOfCut`, `categoryOfHole`); `src/sketch/worlds.js` (`worldKeyOf`); `node.panel.cuts[]`, `node.panel.holes[]`.
- Produces:
  - `buildEntitiesPanel(box, ctx)` — дерево;
  - `ctx.entityTree()` → `{ groups: [...], active }`;
  - `ctx.setActiveEntity(id)`.

- [ ] **Step 1: Собрать дерево данных (чистая функция — тестируется юнитом)**

В новом файле `src/sketch/ui/entitiespanel.js` (или в `src/sketch/worlds.js`,
если панель не должна тянуть DOM — **вынесем в `worlds.js`**, чтобы тест был
юнитом):

```js
/**
 * Дерево сущностей панели — по общему словарю (src/entities.js).
 *   Деталь → Контур детали → (Вырезы, Пазы, Сверление, Выборки, Фрезеровка)
 *
 * @param {object} node узел (нужны node.panel.cuts/holes/sketch)
 * @param {number} thk толщина панели
 * @returns {{contour:{id,title}, cutouts:Array, groups:Array}}
 */
export function entityTree(node, thk) {
  const panel = (node && node.panel) || {};
  const cuts = panel.cuts || [];
  const holes = panel.holes || [];
  // вырезы — вложенные контуры эскиза 2D (loop > 0)
  const cutouts = [];
  const sk = panel.sketch;
  if (sk && sk.entities) {
    const loops = new Set();
    for (const e of sk.entities) {
      const m = e && e.meta;
      if (m && m.loop != null && m.loop > 0) loops.add(m.loop);
    }
    let n = 1;
    for (const loop of [...loops].sort((a, b) => a - b)) {
      cutouts.push({ id: 'contour:' + loop, title: 'Вырез ' + (n++) });
    }
  }
  // операции — по общему словарю
  const byGroup = new Map();
  const push = (group, title, item) => {
    if (!byGroup.has(group)) byGroup.set(group, { key: group, title, items: [] });
    byGroup.get(group).items.push(item);
  };
  for (let i = 0; i < cuts.length; i++) {
    const c = cuts[i];
    const kind = kindOfCut(c);
    const meta = ENTITY_KINDS[kind] || ENTITY_KINDS.groove;
    push(meta.group, meta.title, { id: 'cut:' + i, title: c.name || meta.title, kind });
  }
  for (let i = 0; i < holes.length; i++) {
    const type = drillTypeOf(holes[i], thk);
    push('drills', 'Отверстия ' + DRILL_TYPES[type].title.toLowerCase(),
      { id: 'hole:' + i, title: holeName(holes[i], i), kind: 'drill', type });
  }
  // группы — в порядке ENTITY_GROUPS.order
  const groups = [...byGroup.values()].map(g => {
    const meta = ENTITY_GROUPS[g.key] || { title: g.title, order: 99 };
    return { key: g.key, title: meta.title, order: meta.order, items: g.items };
  }).sort((a, b) => a.order - b.order);
  return { contour: { id: 'contour:0', title: 'Контур детали' }, cutouts, groups };
}
```

Импорты в `src/sketch/worlds.js`:

```js
import { ENTITY_GROUPS, ENTITY_KINDS, DRILL_TYPES, kindOfCut, drillTypeOf } from '../entities.js';
```

Имя отверстия — как в 3D (`holeName(h, i)` из `src/features/model.js`); если
импортировать его нельзя (модуль 3D-стороны) — взять локально:

```js
function holeName(h, i) {
  if (h && h.fast != null && h.fast !== '') return 'Крепёж ' + h.fast;
  const d = Number(h && h.d) || 0;
  const dp = Math.abs(Number(h && h.depth) || 0);
  if (d) return 'Ø' + d + (dp ? '×' + dp : '');
  return 'Отверстие ' + (i + 1);
}
```

Требования к структуре:
* `contour` = `{ id: 'contour:0', title: 'Контур детали' }`;
* `cutouts` — по контурам `loop > 0` (названия «Вырез N»);
* `groups` — в порядке `ENTITY_GROUPS.order`; для пазов — категория по
  `kindOfCut` (`ENTITY_KINDS[kind].title`), для отверстий — по
  `drillTypeOf` (`DRILL_TYPES[type].title`, с префиксом «Отверстия »), для
  выборок — «Выборка», для фрезеровки — «Фрезеровка»;
* элемент операции = `{ id: 'cut:<i>' | 'hole:<i>', title, kind }`.

- [ ] **Step 2: Юнит-тест дерева**

В `tools/sketch.entities.test.mjs`:

```js
test('дерево сущностей: группы в порядке ENTITY_GROUPS, категории по виду', () => {
  const node = { panel: {
    cuts: [
      { name: 'Паз 1', ptype: 3, traj: { elems: [] }, prof: { elems: [] } },
      { name: 'Скос 1', ptype: 5, traj: { elems: [] } },
      { name: 'Выборка 1', type: '2', prof: { elems: [] } }
    ],
    holes: [
      { x: 1, y: 1, z: 0, dx: 0, dy: 0, dz: 1, d: 5, depth: 16, mode: 1 },
      { x: 2, y: 2, z: 0, dx: 1, dy: 0, dz: 0, d: 5, depth: 8, mode: 2 }
    ]
  } };
  const t = entityTree(node, 16);
  assert.equal(t.contour.id, 'contour:0');
  const titles = t.groups.map(g => g.title);
  assert.deepEqual(titles, ['Пазы', 'Сверление', 'Выборки', 'Фрезеровка']);
  const grooves = t.groups[0].items.map(i => i.title);
  assert.deepEqual(grooves.sort(), ['Паз 1', 'Скос 1']);
  const drills = t.groups[1].items.map(i => i.title);
  assert.deepEqual(drills.sort(), ['Отверстия сквозные', 'Отверстия торцевые']);
  assert.equal(t.groups[2].items.length, 1);
});
```

- [ ] **Step 3: Убедиться, что тест падает → реализовать `entityTree`**

Run: `node --test tools/sketch.entities.test.mjs` → FAIL (нет функции) →
реализовать в `src/sketch/worlds.js` → PASS.

- [ ] **Step 4: Собрать DOM панели**

В `src/sketch/ui/entitiespanel.js`:

```js
// src/sketch/ui/entitiespanel.js — панель «Сущности»: дерево детали.
import { entityTree } from '../worlds.js';

export function buildEntitiesPanel(box, ctx) {
  const t = entityTree(ctx.node, ctx.thickness);
  // корень
  box.appendChild(node('Деталь', 'sk-entity-root'));
  // контур детали
  const contour = node(t.contour.title, 'sk-entity-contour');
  contour.onclick = () => ctx.setActiveEntity(t.contour.id);
  box.appendChild(contour);
  // вырезы
  for (const c of t.cutouts) {
    const el = node(c.title, 'sk-entity-cutout');
    el.onclick = () => ctx.setActiveEntity(c.id);
    box.appendChild(el);
  }
  // группы операций
  for (const g of t.groups) {
    if (!g.items.length) continue;
    const head = node(g.title, 'sk-entity-group');
    box.appendChild(head);
    for (const it of g.items) {
      const el = node(it.title, 'sk-entity-item');
      el.onclick = () => ctx.setActiveEntity(it.id);
      box.appendChild(el);
    }
  }
}
```

(функция `node(text, cls)` создаёт `div` с классом; стили — в
`src/ui/app.css` или в существующих классах панели 2D).

- [ ] **Step 5: Подключить панель**

* `src/sketch/ui/palette.js` — в группу «Панели» добавить
  `{ id: 'entities', icon: 'tree', title: 'Сущности', key: 'Shift+T' }`
  (иконку `tree` добавить в `src/ui/icons.js`, если её нет);
* `src/sketch/ui.js` — в список панелей добавить `{ id: 'entities', title: 'Сущности' }`;
* `src/sketch/ui.js` (`panelCtx`) — добавить:
  `node`, `thickness: panel.thickness`, `entityTree`, `setActiveEntity`.

- [ ] **Step 6: e2e — панель показывает дерево**

В `tools/sketch.entities.e2e.mjs`:

```js
await page.click('.rcad-palette button[data-id="entities"]');
await page.waitForTimeout(300);
const txt = await page.textContent('.panel[data-pid="sk-entities"]');
check('панель «Сущности»: есть корень и контур детали', txt.includes('Деталь') && txt.includes('Контур детали'), txt.slice(0, 80));
check('панель «Сущности»: есть группа «Сверление»', txt.includes('Сверление'), '');
```

- [ ] **Step 7: Убедиться, что e2e проходит; собрать и прогнать регрессию**

Run: `& npm --prefix . run build; node tools/sketch.entities.e2e.mjs`
Expected: PASS.

---

### Task 7: Активная сущность

**Files:**
- Modify: `src/sketch/ui.js` (`state.activeEntity`, выбор, клавиши, инструменты)
- Test: `tools/sketch.entities.e2e.mjs` (дополнить)

**Interfaces:**
- Consumes: `worldKeyOf(e)` из `src/sketch/worlds.js`.
- Produces: `mode.activeEntity()` → id активной сущности; `mode.setActiveEntity(id)`.

- [ ] **Step 1: e2e — выбор элемента переключает активную сущность**

В `tools/sketch.entities.e2e.mjs`:

```js
const before = await page.evaluate(() => window.__viewer.sketchMode.activeEntity());
check('активная сущность по умолчанию — контур детали', before === 'contour:0', before);
```

- [ ] **Step 2: Убедиться, что тест падает → реализовать состояние**

В `src/sketch/ui.js`:
* в `state` добавить `activeEntity: 'contour:0'`;
* в `panelCtx` — `activeEntity: () => state.activeEntity`,
  `setActiveEntity: id => { state.activeEntity = id; draw(); refreshPanel(); }`;
* в публичный `mode` — `activeEntity: () => state.activeEntity`,
  `setActiveEntity: id => { state.activeEntity = id; draw(); refreshPanel(); }`;
* при выборе элемента на холсте (ветка выбора сущности в `down()`) —
  `state.activeEntity = worldKeyOf(e)`;
* Escape (снятие выделения) — `state.activeEntity = 'contour:0'`.

- [ ] **Step 3: e2e — Escape возвращает к контуру детали**

```js
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
const after = await page.evaluate(() => window.__viewer.sketchMode.activeEntity());
check('Escape возвращает активную сущность к контуру детали', after === 'contour:0', after);
```

- [ ] **Step 4: Ограничить рисование активной сущностью**

Новые элементы (линия, окружность, дуга) добавляются в скетч как «свободные
построения» (`free`). Чтобы они попадали в активную сущность, после создания
элемента проставлять `meta.entityId = state.activeEntity` (и `meta.world`), а
при выборе такого элемента `worldKeyOf` должен возвращать мир активной
сущности. Реализация: в `worldOf` приоритет — `meta.entityId` (если задан),
затем роль, затем loop.

Изменение в `src/sketch/worlds.js`:

```js
export function worldOf(e) {
  const m = e && e.meta;
  if (!m) return { kind: WORLD_FREE, id: WORLD_FREE };
  if (m.entityId) return { kind: 'owner', id: m.entityId };
  ...
}
```

и `worldsCompatible`: `owner` совместим со своим `id` и с `free` (свободное
построение можно приклеить к контуру), но **не** с чужим контуром/операцией:

```js
export function worldsCompatible(a, b) {
  if (a === b) return true;
  const op = k => k.startsWith('cut:') || k.startsWith('hole:');
  if (op(a) || op(b)) return false;
  if (a.startsWith('owner:') || b.startsWith('owner:')) {
    const own = a.startsWith('owner:') ? a : b;
    const other = a.startsWith('owner:') ? b : a;
    return other === 'free';
  }
  if (a.startsWith('contour:') && b.startsWith('contour:')) return false;
  return true;
}
```

- [ ] **Step 5: Убедиться, что e2e проходит; собрать и прогнать регрессию**

Run: `& npm --prefix . run build; node tools/sketch.entities.e2e.mjs; node tools/sketch.props.e2e.mjs; node tools/sketch.contour.e2e.mjs`
Expected: PASS.

---

### Task 8: Регрессия и документация

**Files:**
- Modify: `docs/superpowers/specs/2026-10-23-sketch-editor-rewrite-design.md` (добавить §65), `.superpowers/sdd/2026-10-23-sketch-rewrite/progress.md` (запись «Итерация 42»), `AGENTS.md` (добавить §42)

- [ ] **Step 1: Полный юнит-прогон**

Run:
```powershell
$files = Get-ChildItem tools -Filter '*.test.mjs' | Where-Object { $_.Name -ne 'b3d.elastic-plane.test.mjs' } | ForEach-Object { $_.FullName }
node --test $files
```
Expected: PASS (все тесты, включая новые `sketch.entities.test.mjs`).

- [ ] **Step 2: Сводный e2e**

Run:
```powershell
$env:SKETCH_URL='http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top'
node tools/_e2e_all.mjs
```
Expected: `ИТОГО: N ok, 0 FAIL` (было 366 ok / 0 FAIL; + новый набор).

- [ ] **Step 3: Убрать временные скрипты**

```powershell
& 'C:\Users\User\.minimax\bin\mavis-trash.cmd' -- "<root>\tools\_patch*.mjs"
```
(абсолютные пути, без `cd` в той же команде)

- [ ] **Step 4: Дописать спеку §65 «Итерация 42 — миры, цвета, дерево, активная сущность»**

Приложить к `docs/superpowers/specs/2026-10-23-sketch-editor-rewrite-design.md`
(формат §62–§64: раздел с таблицами «что сделано» и «тест»).

- [ ] **Step 5: Запись в леджер**

В `.superpowers/sdd/2026-10-23-sketch-rewrite/progress.md` (CRLF!) добавить
раздел «Итерация 42 — дерево сущностей: миры, цвета, активная сущность» с
итогами регрессии.

- [ ] **Step 6: Раздел в AGENTS.md §42**

Кратко: общий словарь `src/entities.js` (владелец — 3D-сторона), модуль
`src/sketch/worlds.js` (миры + `splitSharedPoints`), правила склейки точек,
цвета по видам, панель «Сущности», активная сущность, измеренные числа.
