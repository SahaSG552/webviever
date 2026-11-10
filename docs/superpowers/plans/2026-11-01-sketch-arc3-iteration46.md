# План итерации 46 — дуга по трём точкам (вынесена вперёд)

**Основа:** спека `docs/superpowers/specs/2026-11-01-sketch-entity-unit-design.md` §3
(«Итерация 46 — арка по 3 точкам») и §67 основной спеки.

**Задача пользователя (дословно):** «редактирование арки — при перемещении центральной
точки начальная и конечная точка остаются на месте, а перемещаемая точка работает как
3 точка арки — то есть арка по 3м точкам, и в данном случае возможно инвертирование
арки в противоположную четверть».

**Текущее поведение (дефект):** ручка «центр» дуги тянет точку центра (`grips.js` →
`gripTarget` → `mode:'point'`), из-за чего дуга едет вместе с центром, а концы
смещаются (радиус держится ограничением). Отдельной ручки вершины нет; переход дуги
в противоположную четверть при пересечении хорды невозможен.

**Что делаем:** дуга задаётся **тремя точками** — начало `p1`, вершина `apex`, конец
`p2`. Центр, радиус и направление — производные. Ручка «центра» становится ручкой
**вершины**. При перетаскивании вершины концы стоят на месте; когда вершина
пересекает хорду, дуга сама переходит в противоположную четверть (знак `dir`
меняется) — это и есть инверсия.

**Глобальные ограничения:**

* язык кода, комментариев и документации — русский;
* формат `.b3d` / `model.xml` **не меняется** (выгрузка дуги идёт по `c`/`r`/`dir` —
  это кеш, он всегда актуален);
* `src/entities.js` — **чужой файл (3D-сторона): не изменять**, только импортировать;
* правки в `src/` — точечные `edit` либо node-скрипт `tools/_patchNN.mjs` с проверкой
  `indexOf` и печатью «НЕ НАЙДЕНО» при промахе; **инлайн `node -e` с записью файлов
  заблокирован**;
* EOL: `src/sketch/arc3.js`, `src/sketch/grips.js`, `src/sketch/model.js`,
  `src/sketch/ops.js`, новые тесты — **LF**; `src/sketch/ui.js` — **CRLF**;
* репозиторий **не под git** — шага «commit» нет; прогресс пишется в леджер
  `.superpowers/sdd/2026-11-01-sketch-arc3-iteration46/progress.md`;
* удаление файлов — только через `mavis-trash` (абсолютные пути, отдельной командой).

---

## Task 1: Модуль `arc3` — геометрия дуги по трём точкам

**Files:**
- Create: `src/sketch/arc3.js` (LF)
- Test: `tools/sketch.arc3.test.mjs` (LF, новый)

**Interfaces:**
- Produces: `arcThrough3(p1, apex, p2) → {c:{x,y}, r:number, dir:boolean}|null`,
  `circumcircle3(p1, p2, p3) → {x,y,r}|null`, `arcMidPoint(c, p1, p2, dir) → {x,y}|null`.

- [ ] **Step 1: Написать падающий юнит-тест**

`tools/sketch.arc3.test.mjs` (шаблон — как в `tools/sketch.selection.test.mjs`):

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { arcThrough3, circumcircle3, arcMidPoint } from '../src/sketch/arc3.js';

test('окружность через три точки', () => {
  const cc = circumcircle3({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 5 });
  assert.ok(cc);
  assert.ok(Math.abs(cc.x - 5) < 1e-9, 'центр по X');
  assert.ok(Math.abs(cc.y - 2.5) < 1e-9, 'центр по Y');
  assert.ok(Math.abs(cc.r - Math.hypot(5, 2.5)) < 1e-9, 'радиус');
});

test('коллинеарные точки — дуги нет', () => {
  assert.equal(circumcircle3({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }), null);
  assert.equal(arcThrough3({ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 }), null);
});

test('дуга по трём точкам: концы и вершина на дуге', () => {
  const p1 = { x: 0, y: 0 }, apex = { x: 5, y: 5 }, p2 = { x: 10, y: 0 };
  const g = arcThrough3(p1, apex, p2);
  assert.ok(g);
  assert.ok(Math.abs(Math.hypot(p1.x - g.c.x, p1.y - g.c.y) - g.r) < 1e-9, 'начало на окружности');
  assert.ok(Math.abs(Math.hypot(p2.x - g.c.x, p2.y - g.c.y) - g.r) < 1e-9, 'конец на окружности');
  assert.ok(Math.abs(Math.hypot(apex.x - g.c.x, apex.y - g.c.y) - g.r) < 1e-9, 'вершина на окружности');
});

test('инверсия четверти: вершина по другую сторону хорды — другой обход', () => {
  const p1 = { x: 0, y: 0 }, p2 = { x: 10, y: 0 };
  const up = arcThrough3(p1, { x: 5, y: 5 }, p2);
  const down = arcThrough3(p1, { x: 5, y: -5 }, p2);
  assert.notEqual(up.dir, down.dir, 'направление обхода инвертируется');
  assert.ok(Math.abs(up.r - down.r) < 1e-9, 'радиус тот же');
  assert.ok(Math.abs(up.c.x - down.c.x) < 1e-9 && Math.abs(up.c.y - down.c.y) < 1e-9,
    'центр той же окружности');
});

test('середина дуги лежит на дуге', () => {
  const p1 = { x: 0, y: 0 }, p2 = { x: 10, y: 0 };
  const g = arcThrough3(p1, { x: 5, y: 5 }, p2);
  const m = arcMidPoint(g.c, p1, p2, g.dir);
  assert.ok(Math.abs(Math.hypot(m.x - g.c.x, m.y - g.c.y) - g.r) < 1e-9, 'середина на окружности');
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node --test tools/sketch.arc3.test.mjs`
Expected: FAIL — модуля нет (`ERR_MODULE_NOT_FOUND`).

- [ ] **Step 3: Реализовать `src/sketch/arc3.js`**

```js
// arc3.js — дуга по трём точкам (итерация 46).
//
// Дуга задана ТРЕМЯ точками: начало (p1), вершина на дуге (apex), конец (p2).
// Центр, радиус и направление — ПРОИЗВОДНЫЕ: пересчитываются при каждом
// изменении вершины. Это поведение «арка по 3 точкам» (AutoCAD ARC 3P,
// БАЗИС): тянешь вершину — концы стоят на месте, дуга пересчитывается; когда
// вершина пересекает хорду, дуга переходит в противоположную четверть
// (знак направления меняется) — это и есть «инверсия».

/**
 * Окружность через три точки.
 * @param {object} p1
 * @param {object} p2
 * @param {object} p3
 * @returns {{x:number,y:number,r:number}|null} null — точки коллинеарны
 */
export function circumcircle3(p1, p2, p3) {
  if (!p1 || !p2 || !p3) return null;
  const d = 2 * (p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y));
  if (Math.abs(d) < 1e-9) return null;
  const s1 = p1.x * p1.x + p1.y * p1.y;
  const s2 = p2.x * p2.x + p2.y * p2.y;
  const s3 = p3.x * p3.x + p3.y * p3.y;
  const x = (s1 * (p2.y - p3.y) + s2 * (p3.y - p1.y) + s3 * (p1.y - p2.y)) / d;
  const y = (s1 * (p3.x - p2.x) + s2 * (p1.x - p3.x) + s3 * (p2.x - p1.x)) / d;
  return { x, y, r: Math.hypot(p1.x - x, p1.y - y) };
}

/**
 * Дуга по трём точкам: центр, радиус и направление обхода.
 *
 * Направление выбирается по знаку ориентации тройки (p1, apex, p2):
 * вершина по одну сторону хорды — обход против часовой, по другую — по
 * часовой. Отсюда же автоматическая инверсия: вершина перешла хорду —
 * направление обхода перевернулось, дуга стала противоположной четвертью.
 *
 * @param {object} p1 начало дуги
 * @param {object} apex вершина на дуге
 * @param {object} p2 конец дуги
 * @returns {{c:{x:number,y:number}, r:number, dir:boolean}|null}
 *   dir — true: обход против часовой; null — точки вырождены
 */
export function arcThrough3(p1, apex, p2) {
  const cc = circumcircle3(p1, apex, p2);
  if (!cc) return null;
  const cross = (apex.x - p1.x) * (p2.y - p1.y) - (apex.y - p1.y) * (p2.x - p1.x);
  if (Math.abs(cross) < 1e-9) return null;   // вершина на хорде — вырождено
  return { c: { x: cc.x, y: cc.y }, r: cc.r, dir: cross > 0 };
}

/**
 * Середина дуги (угол средней дуги по направлению обхода).
 * @param {object} c центр
 * @param {object} p1 начало
 * @param {object} p2 конец
 * @param {boolean} dir true — обход против часовой
 * @returns {{x:number,y:number}|null}
 */
export function arcMidPoint(c, p1, p2, dir) {
  if (!c || !p1 || !p2) return null;
  const r = Math.hypot(p1.x - c.x, p1.y - c.y);
  if (!(r > 1e-9)) return null;
  const TAU = Math.PI * 2;
  const s1 = Math.atan2(p1.y - c.y, p1.x - c.x);
  const s2 = Math.atan2(p2.y - c.y, p2.x - c.x);
  let sw = s2 - s1;
  if (dir === false) { while (sw > 0) sw -= TAU; while (sw < -Math.PI) sw += TAU; }
  else { while (sw < 0) sw += TAU; while (sw > Math.PI) sw -= TAU; }
  const am = s1 + sw / 2;
  return { x: c.x + r * Math.cos(am), y: c.y + r * Math.sin(am) };
}
```

- [ ] **Step 4: Прогнать юнит-тест**

Run: `node --test tools/sketch.arc3.test.mjs`
Expected: PASS (5/5).

---

## Task 2: Точка-вершина в модели и в дугах из Базиса

**Files:**
- Modify: `src/sketch/model.js` (LF) — `addArc`, `entityPoints`
- Modify: `src/sketch/ops.js` (LF) — `addElem` (дуга из Базиса получает вершину)
- Test: `tools/sketch.arc3.test.mjs` (доработка)

**Interfaces:**
- Consumes: `arcMidPoint` из `src/sketch/arc3.js`.
- Produces: у дуги `meta.apex` — id точки-вершины; `entityPoints` дуги включает вершину.

- [ ] **Step 1: Дописать юнит-тест**

В `tools/sketch.arc3.test.mjs` добавить:

```js
import * as M from '../src/sketch/model.js';
import { opsToSketch } from '../src/sketch/ops.js';

test('дуга из Базиса получает точку-вершину', () => {
  const sk = M.createSketch();
  const panel = {
    thickness: 16,
    cuts: [{
      ptype: 3, front: 1, w: 4, d: 6, traj: { ccw: 0, elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }] },
    }],
  };
  const sk = opsToSketch(panel, 16);
  const arc = sk.entities.find(e => e.type === 'arc');
  assert.ok(arc, 'дуга создана');
  assert.ok(arc.meta && arc.meta.apex != null, 'вершина записана в meta');
  const apex = M.pointOf(sk, arc.meta.apex);
  assert.ok(apex, 'точка-вершина существует');
  const c = M.pointOf(sk, arc.c);
  assert.ok(Math.abs(Math.hypot(apex.x - c.x, apex.y - c.y) - arc.r) < 1e-6, 'вершина на дуге');
  assert.ok(M.entityPoints(arc).includes(arc.meta.apex), 'вершина — зависимая точка дуги');
});
```

(идентификаторы и сигнатуры `opsToSketch`/`createSketch` проверь по коду — в
`src/sketch/ops.js` и `src/sketch/model.js`; если сигнатура иная, подставь
фактическую, а проверку оставь по смыслу.)

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node --test tools/sketch.arc3.test.mjs`
Expected: FAIL — `meta.apex` нет.

- [ ] **Step 3: Реализовать**

`src/sketch/model.js`:
* в `entityPoints` дуга возвращает `[e.c, e.p1, e.p2]` **+ вершину**:

```js
  if (e.type === 'arc') {
    const out = [e.c, e.p1, e.p2];
    if (e.meta && e.meta.apex != null) out.push(e.meta.apex);
    return out;
  }
```

`src/sketch/ops.js` — в `addElem`, ветка дуги, после создания дуги завести
вершину (в СВОЕМ scope операции — `scope`, чтобы не склеить с контуром детали):

```js
  if (e.t === 'arc') {
    const ccw = e.dir === true || e.dir === '1' || e.dir === 1;
    const c = { x: e.c.x, y: e.c.y };
    const mid = arcMidPoint(c, e.p1, e.p2, ccw);
    const apexId = mid ? addPointDedup(sk, mid.x, mid.y, scope) : null;
    return M.addArc(sk,
      addPointDedup(sk, e.c.x, e.c.y, scope),
      addPointDedup(sk, e.p1.x, e.p1.y, scope),
      addPointDedup(sk, e.p2.x, e.p2.y, scope),
      e.r, ccw, apexId != null ? { apex: apexId } : null);
  }
```

(импорт `arcMidPoint` из `./arc3.js` — в `src/sketch/ops.js`.)

- [ ] **Step 4: Прогнать юнит-тест и полный suite юнитов**

Run: `node --test tools/sketch.arc3.test.mjs` → PASS (6/6).
Run: полный suite (все `tools/*.test.mjs`, кроме `b3d.elastic-plane.test.mjs`) → 0 fail.

---

## Task 3: Ручка вершины и перетаскивание (инверсия четверти)

**Files:**
- Modify: `src/sketch/grips.js` (LF) — `gripsOf`, `gripTarget`, `removeGrip`
- Modify: `src/sketch/ui.js` (CRLF) — режим перетаскивания `arcApex`; инструменты
  дуги задают вершину
- Test: `tools/sketch.arc3.test.mjs` (доработка) + `tools/sketch.arc3.e2e.mjs` (новый)

**Interfaces:**
- Consumes: `arcThrough3`, `arcMidPoint` из `src/sketch/arc3.js`; `meta.apex`.
- Produces: grip дуги `c` → `kind:'apex'`; `gripTarget` → `mode:'arcApex'`.

- [ ] **Step 1: Написать падающий юнит-тест (grip)**

В `tools/sketch.arc3.test.mjs` добавить:

```js
import { gripsOf, gripTarget } from '../src/sketch/grips.js';

test('ручка дуги тянет вершину, а не центр', () => {
  const sk = M.createSketch();
  const c = M.addPoint(sk, 0, 0);
  const p1 = M.addPoint(sk, 10, 0);
  const p2 = M.addPoint(sk, 0, 10);
  const apex = M.addPoint(sk, 10, 10);
  const id = M.addArc(sk, c, p1, p2, 10, true, { apex });
  const e = M.entityOf(sk, id);
  const g = gripsOf(sk, e).find(x => x.key === 'c');
  assert.ok(g, 'ручка «центр» есть');
  assert.equal(g.kind, 'apex', 'ручка стала вершиной');
  assert.equal(g.ptId, apex, 'ручка тянет точку-вершину');
  const t = gripTarget(sk, { ...g, entityId: id });
  assert.equal(t.mode, 'arcApex', 'режим перетаскивания — вершина');
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node --test tools/sketch.arc3.test.mjs` → FAIL (grip не 'apex').

- [ ] **Step 3: `src/sketch/grips.js`**

`gripsOf`, ветка дуги: вместо ручки центра — ручка вершины (если вершины нет —
остаётся прежняя ручка центра, чтобы старые дуги не теряли управление):

```js
  if (e.type === 'arc') {
    const a = P(e.p1), b = P(e.p2), c = P(e.c);
    if (a) out.push({ key: 'p1', kind: 'end', ptId: e.p1, x: a.x, y: a.y });
    if (b) out.push({ key: 'p2', kind: 'end', ptId: e.p2, x: b.x, y: b.y });
    // ВЕРШИНА (итерация 46): ручка «центра» тянет вершину дуги — концы на месте
    const apexId = e.meta && e.meta.apex != null ? e.meta.apex : null;
    const ap = apexId != null ? P(apexId) : null;
    if (ap) out.push({ key: 'c', kind: 'apex', ptId: apexId, x: ap.x, y: ap.y });
    else if (c) out.push({ key: 'c', kind: 'center', ptId: e.c, x: c.x, y: c.y });
    // середина дуги — по биссектрисе угла, охватываемого дугой
    ... (существующий код без изменений)
  }
```

`gripTarget` — новая ветка:

```js
  if (grip.kind === 'apex') {
    return {
      mode: 'arcApex', points: grip.ptId != null ? [grip.ptId] : [],
      entityId: grip.entityId, key: grip.key, apexId: grip.ptId
    };
  }
```

`removeGrip` — вершина не удаляется:

```js
  if (grip.kind === 'apex') return { ok: false, error: 'Вершина дуги не удаляется' };
```

- [ ] **Step 4: `src/sketch/ui.js` — перетаскивание вершины**

В обработчике движения (рядом с веткой `gripTarget.mode === 'arcRadius'`, ~строка
4821) добавить ветку:

```js
      } else if (state.drag.gripTarget && state.drag.gripTarget.mode === 'arcApex') {
        /* РУЧКА ВЕРШИНЫ ДУГИ (итерация 46): тянем вершину — концы на месте,
           дуга пересчитывается по трём точкам. Переход вершины через хорду
           переворачивает обход — дуга становится противоположной четвертью. */
        const t = state.drag.gripTarget;
        const e = M.entityOf(sk, t.entityId);
        const ap = M.pointOf(sk, t.apexId);
        const p1 = e ? M.pointOf(sk, e.p1) : null;
        const p2 = e ? M.pointOf(sk, e.p2) : null;
        if (e && ap && p1 && p2) {
          ap.x = s.x; ap.y = s.y;
          const g = arcThrough3(p1, ap, p2);
          if (g) {
            const c = M.pointOf(sk, e.c);
            if (c) { c.x = g.c.x; c.y = g.c.y; }
            e.r = g.r;
            e.dir = g.dir;
            solveNow();
            state.drag.moved = true;
          }
        }
      }
```

(если `s` (привязанная позиция курсора) в этой ветке недоступна — используй
`raw`, как в ветке `arcRadius`.)

Инструменты дуги в `ui.js` задают вершину:
* `commitArc3(p1, p2, p3)` — вершина = вторая точка пользователя: создай её
  точкой скетча и запиши в `meta.apex`;
* `commitArc(a, b, r)` и `commitArcC(c, a, b)` — вершина = середина дуги
  (`arcMidPoint`), точка скетча, `meta.apex`;
* `commitArcTan(...)` — то же.

`setArcRadius(entId, r)` (ручка «середина дуги» — радиус, solidcraft) при смене
радиуса тоже обязан вести вершину за собой, иначе она сойдёт с дуги: вершина
сдвигается по своему лучу от центра (`c + r_new × (apex − c)/|apex − c|`).
Углы концов при этом сохраняются — как сейчас.

Импорт в `ui.js`: `import { arcThrough3, arcMidPoint } from './arc3.js';`

- [ ] **Step 5: e2e `tools/sketch.arc3.e2e.mjs` (новый)**

Сценарий (шаблон — `tools/sketch.entityunit.e2e.mjs`; preview на 5181, образец
MEBCOM1245, деталь 577):

1. нарисовать дугу по трём точкам (палитра «Дуга», вариант `arc3pt`);
2. снять координаты `p1`, `p2`, вершины и центра;
3. перетащить ручку вершины (она на экране — там, где вершина) на новое место;
4. проверить: `p1` и `p2` **не сдвинулись**, вершина — на новом месте, центр
   пересчитался, дуга проходит через вершину;
5. перетащить вершину **за хорду** — проверить, что знак обхода (четверть)
   поменялся: дуга стала по другую сторону хорды.

- [ ] **Step 6: Прогнать всё**

Run: `node --test tools/sketch.arc3.test.mjs` → PASS (7/7).
Run: `npm --prefix $root run build` → `node tools/sketch.arc3.e2e.mjs` → 0 FAIL.
Run: полный suite юнитов и сводный e2e `node tools/_e2e_all.mjs` → без падений.

---

## Task 4: Регрессия и документация

- [ ] Сводный e2e `node tools/_e2e_all.mjs` → 0 FAIL; полный suite юнитов → 0 fail.
- [ ] Проверить, что выгрузка в Базис не изменилась: дуга выгружается по
  `c`/`r`/`dir` (`arcXmlAngles`), кеш всегда актуален (Task 3 пересчитывает его).
- [ ] Спека: основная спека `docs/superpowers/specs/2026-10-23-sketch-editor-rewrite-design.md`
  — раздел про арку по 3 точкам (добавить §68 или дополнить существующий).
- [ ] Леджер `.superpowers/sdd/2026-11-01-sketch-arc3-iteration46/progress.md`.
- [ ] `AGENTS.md` — раздел про итерацию 46.
- [ ] Убрать временные скрипты (`tools/_patch*arc*`, `tools/_verify*`) через
  `mavis-trash` (абсолютные пути, отдельной командой, без `cd`).
