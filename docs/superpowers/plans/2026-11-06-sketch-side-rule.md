# Правило стороны операции в 2D-редакторе — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Сделать правило «каждая операция только на своей стороне детали» единым: чужая сторона рисуется бледным пунктиром, не выбирается мышью и не редактируется нигде (холст, дерево «Сущности», таблица операций, параметры, запись в модель).

**Architecture:** Новый листовой модуль `src/sketch/side.js` — единственный источник истины: `sideState(side, face) → { own, through }` плюс перенесённые `cutSide`/`holeSide`/`opSide`. `ops.js` выражает `visibleOn`/`opEditable`/`solidOn` через `sideState`. Потребители (холст, дерево, таблица, запись) читают один и тот же предикат. Решение о стиле отрисовки выносится из цикла `draw()` в функцию `styleOf()` — её результат отдаётся наружу через публичный API `mode.entityStyle(id)`, поэтому правило проверяется детерминированно, а не «на глаз по пикселям».

**Tech Stack:** vanilla ES-модули, three.js (только 3D-сторона), Canvas 2D, `node --test` (юниты), Playwright + локальный Chrome (e2e), SMLib (сборка геометрии — не трогаем).

**Спека:** `docs/superpowers/specs/2026-11-05-sketch-side-rule-design.md`
**Леджер:** `.superpowers/sdd/2026-11-05-sketch-side-rule-iterationA/progress.md`

## Global Constraints

- **Репозиторий не под git.** Шаг «Commit» заменяется записью в леджер:
  `node tools/_ledger.mjs $root '2026-11-05-sketch-side-rule-iterationA' "<строка>"`.
- **EOL (переводы строк) жёсткие:**
  - CRLF: `src/sketch/ui.js`, леджеры (`.superpowers/sdd/**/progress.md`);
  - LF: `src/sketch/side.js`, `src/sketch/{ops,worlds}.js`, `src/sketch/ui/*.js`, `src/sketch/holetable.js`, `src/sketch/opassign.js`, `src/ui/theme.css`, `tools/*.mjs`, спеки и планы.
- **Правки в `src/`** — точечным `edit` либо node-скриптом `tools/_patch*.mjs` с проверкой `indexOf` (промах → «НЕ НАЙДЕНО», правка не применяется). Инлайн `node -e` с записью файлов запрещён.
- **Временные скрипты `tools/_*`** удаляются в конце итерации через
  `& 'C:\Users\User\.minimax\bin\mavis-trash.cmd' -- "<абсолютный путь>"` (без `cd` в той же команде). Остаются `_crlf.mjs`, `_e2e_all.mjs`, `_ledger.mjs`.
- **Язык** — русский: комментарии, тексты UI, сообщения пользователю, документация.
- **Формат `model.xml` / `b3d` не меняется.** 3D-сторона (`src/main.js`, `src/tree.js`, `src/part-drawing-mode.js`) не затрагивается.
- **Мутационная проверка обязательна** (M1–M4), откат — побайтовый, контроль по SHA-256.
- **e2e** — Playwright + локальный Chrome, на **собранной** версии (`npm run build`), preview на `http://localhost:5181`.
- Счётчики юнитов/сводного e2e в соседних итерациях плавают — свои числа не сравнивать с чужими, только «0 FAIL».

---

## Карта файлов

| Файл | Ответственность в этой итерации | Действие |
|---|---|---|
| `src/sketch/side.js` | Единственный источник истины: `sideState`, `cutSide`, `holeSide`, `opSide` | **создать** |
| `src/sketch/ops.js` | Реэкспорт `side.js`; `visibleOn`/`opEditable`/`solidOn` через `sideState` | изменить |
| `src/sketch/worlds.js` | `entityTree` → у элементов операций `side`/`own` | изменить |
| `src/sketch/holetable.js` | Строка отверстия получает `ownSide` (по `holeSide`) | изменить |
| `src/sketch/opassign.js` | Гейт переноса правок в модель (чужая сторона — отказ) | изменить |
| `src/sketch/ui.js` | `styleOf()` + бледный пунктир; `activeOpInfo` → `own`/`side`; гейт `setOpParam`; фильтр карт правок; публичный API `face`/`setFace`/`entityStyle` | изменить (CRLF) |
| `src/sketch/ui/entitiespanel.js` | Пометка чужой стороны, read-only параметры, пункт «Перейти на пласть B» | изменить |
| `src/sketch/ui/panels.js` | Таблица отверстий и блок паза: чужая сторона — только просмотр | изменить |
| `src/ui/theme.css` | `.rcad-tree-item.other-side`, `.rcad-tree-note.other-side` | изменить |
| `tools/sketch.side.test.mjs` | Юниты правила стороны | **создать** |
| `tools/sketch.side.e2e.mjs` | e2e правила стороны | **создать** |
| `docs/agents/cuts.md` | Контракт «Сторона операции» | изменить |
| `AGENTS.md` | Строка в критические правила | изменить |

---

### Task 1: Модуль правила стороны `src/sketch/side.js`

**Files:**
- Create: `src/sketch/side.js`
- Modify: `src/sketch/ops.js` (убрать `holeSide`/`cutSide`/`opSide`, импорт + реэкспорт)
- Test: `tools/sketch.side.test.mjs`

**Interfaces:**
- Consumes: `cutMetrics` из `../panelops.js`, `holeAxisOf` из `../entities.js` (оба — листья, циклов импортов не будет).
- Produces:
  - `sideState(side: string|null, face: string|null) → { own: boolean, through: boolean }`
  - `cutSide(cut: object, thk: number) → 'top'|'bottom'|'both'|'side'`
  - `holeSide(h: object, thk: number) → 'top'|'bottom'|'both'|'side'`
  - `opSide(op: object, thk: number, kind: 'cut'|'hole') → string`
  - `SIDE_TOP='top'`, `SIDE_BOTTOM='bottom'`, `SIDE_BOTH='both'`, `SIDE_EDGE='side'`

- [x] **Step 1: Создать `src/sketch/side.js`**

```js
// src/sketch/side.js — ПРАВИЛО СТОРОНЫ ОПЕРАЦИИ (единственный источник истины).
//
// Каждая операция детали живёт на своей грани: паз или отверстие на лицевой
// пласти — 'top', на обратной — 'bottom', сквозное — на обеих ('both'),
// торцевое — на торцу ('side') и видно на больших гранях проекцией.
// Операция другой стороны показывается бледным пунктиром и не редактируется.
//
// Модуль стоит в основании графа импортов: на нём — ops.js, worlds.js,
// holetable.js. Импортирует только листья (panelops.js, entities.js) — циклов нет.

import { cutMetrics } from '../panelops.js';
import { holeAxisOf } from '../entities.js';

export const SIDE_TOP = 'top';
export const SIDE_BOTTOM = 'bottom';
export const SIDE_BOTH = 'both';   // сквозная — принадлежит обеим граням
export const SIDE_EDGE = 'side';   // торцевая — принадлежит торцу

/**
 * Состояние операции на грани face.
 * @param {string|null} side сторона операции ('top'|'bottom'|'both'|'side'|null)
 * @param {string|null} face текущая грань ('top'|'bottom'); null — грань не задана
 * @returns {{own: boolean, through: boolean}} own — операция «своя» для этой грани
 */
export function sideState(side, face) {
  if (!face) return { own: true, through: side === SIDE_BOTH };
  if (side == null) return { own: true, through: false };      // свободная геометрия, контур
  if (side === SIDE_BOTH) return { own: true, through: true };
  if (side === SIDE_EDGE) return { own: true, through: false }; // проекция торца
  return { own: side === face, through: false };
}

/** Сторона отверстия: по ВХОДУ (h.z — точка входа на грани), а не по знаку dz. */
export function holeSide(h, thk) {
  const len = Math.hypot(h.dx || 0, h.dy || 0, h.dz || 0);
  if (!(len > 0) || Math.abs(h.dz || 0) / len <= 0.9) return SIDE_EDGE;
  const t = Math.abs(thk || 0);
  const depth = Math.abs(h.depth || 0);
  if (t > 0 && depth >= t - 0.5) return SIDE_BOTH;
  const z = h.z || 0;
  if (z <= 0.5) return SIDE_BOTTOM;
  if (t > 0 && z >= t - 0.5) return SIDE_TOP;
  return SIDE_BOTH;
}

/** Сторона паза: XML отдаёт её явно (front: 1 — лицевая/Z+, 0 — обратная/Z−). */
export function cutSide(cut, thk) {
  const f = cut && cut.front;
  if (f === 1 || f === '1') return SIDE_TOP;
  if (f === 0 || f === '0') return SIDE_BOTTOM;
  const m = cutMetrics(cut, thk);
  if (!m) return SIDE_EDGE;
  if (m.face === 'high') return SIDE_TOP;
  if (m.face === 'low') return SIDE_BOTTOM;
  return SIDE_BOTH;
}

/** Сторона операции по виду записи. */
export function opSide(op, thk, kind) {
  return kind === 'hole' ? holeSide(op, thk) : cutSide(op, thk);
}
```

- [x] **Step 2: Перенести функции в `ops.js` (импорт + реэкспорт)**

В `src/sketch/ops.js` удалить определения `holeSide` (стр. 21–34), `cutSide` (стр. 36–48), `opSide` (стр. 50–52) и добавить импорт:

```js
import { cutSide, holeSide, opSide, sideState } from './side.js';
/* ПРАВИЛО СТОРОНЫ живёт в side.js — здесь только реэкспорт (публичные имена
   прежние, код вызывающих не меняется). */
export { cutSide, holeSide, opSide };
```

`cutMetrics` из `../panelops.js` в `ops.js` остаётся (используется в стр. 306–315).

- [x] **Step 3: Написать юнит `tools/sketch.side.test.mjs`**

```js
// Юнит-тесты итерации A: правило стороны операции.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sideState, cutSide, holeSide, opSide, SIDE_TOP, SIDE_BOTTOM, SIDE_BOTH, SIDE_EDGE } from '../src/sketch/side.js';

test('своя сторона: операция видна и правится только на своей грани', () => {
  assert.equal(sideState(SIDE_TOP, 'top').own, true);
  assert.equal(sideState(SIDE_TOP, 'bottom').own, false);
  assert.equal(sideState(SIDE_BOTTOM, 'bottom').own, true);
  assert.equal(sideState(SIDE_BOTTOM, 'top').own, false);
});

test('сквозная операция — своя с обеих сторон', () => {
  assert.equal(sideState(SIDE_BOTH, 'top').own, true);
  assert.equal(sideState(SIDE_BOTH, 'bottom').own, true);
  assert.equal(sideState(SIDE_BOTH, 'top').through, true);
});

test('торцевая операция — проекция, своя на обеих больших гранях', () => {
  assert.equal(sideState(SIDE_EDGE, 'top').own, true);
  assert.equal(sideState(SIDE_EDGE, 'bottom').own, true);
  assert.equal(sideState(SIDE_EDGE, 'top').through, false);
});

test('свободная геометрия и контур — всегда свои', () => {
  assert.equal(sideState(null, 'top').own, true);
  assert.equal(sideState(null, 'bottom').own, true);
});

test('грань не задана — правится всё', () => {
  assert.equal(sideState(SIDE_TOP, null).own, true);
  assert.equal(sideState(SIDE_BOTTOM, null).own, true);
});

test('сторона паза: front=1 — лицевая, front=0 — обратная', () => {
  assert.equal(cutSide({ front: 1 }, 16), SIDE_TOP);
  assert.equal(cutSide({ front: 0 }, 16), SIDE_BOTTOM);
});

test('сторона отверстия: торец / сквозное / по точке входа', () => {
  assert.equal(holeSide({ dx: 0, dy: 0, dz: 1, depth: 5, z: 0 }, 16), SIDE_BOTTOM);
  assert.equal(holeSide({ dx: 0, dy: 0, dz: 1, depth: 5, z: 16 }, 16), SIDE_TOP);
  assert.equal(holeSide({ dx: 0, dy: 0, dz: 1, depth: 16, z: 0 }, 16), SIDE_BOTH);
  assert.equal(holeSide({ dx: 1, dy: 0, dz: 0, depth: 10 }, 16), SIDE_EDGE);
});

test('opSide разводит вид записи', () => {
  assert.equal(opSide({ front: 1 }, 16, 'cut'), SIDE_TOP);
  assert.equal(opSide({ dx: 0, dy: 0, dz: 1, depth: 5, z: 0 }, 16, 'hole'), SIDE_BOTTOM);
});
```

- [x] **Step 4: Запустить юнит — должен пройти**

Run: `node --test tools/sketch.side.test.mjs`
Expected: PASS, 8 ok, 0 FAIL.

- [x] **Step 5: Записать в леджер**

```
node tools/_ledger.mjs $root '2026-11-05-sketch-side-rule-iterationA' 'T1: создан src/sketch/side.js (sideState/cutSide/holeSide/opSide), ops.js реэкспортирует; юнит tools/sketch.side.test.mjs — 8/8.'
```

---

### Task 2: Три функции правила через `sideState` + публичный API грани

**Files:**
- Modify: `src/sketch/ops.js` (строки 54–76)
- Modify: `src/sketch/ui.js` (публичный API `mode`)
- Test: `tools/sketch.side.test.mjs` (дополнить)

**Interfaces:**
- Consumes: `sideState` из `src/sketch/side.js` (Task 1).
- Produces: `mode.face() → 'top'|'bottom'`, `mode.setFace(f) → 'top'|'bottom'` (для e2e и MCP-моста).

- [x] **Step 1: Переписать `visibleOn` / `opEditable` / `solidOn` в `ops.js`**

Заменить блок строк 54–76 на:

```js
/* ПРАВИЛО СТОРОНЫ (итерация A) — единственный источник истины side.js.
   Видимая на грани операция — своя: рисуется сплошной и правится.
   Невидимая (чужая сторона) — бледный пунктир, не выбирается и не правится.
   Торцевая операция ('side') — проекция торца, своя на обеих больших гранях. */
export function visibleOn(side, face) {
  return sideState(side, face).own;
}

export function opEditable(side, face) {
  return sideState(side, face).own;
}

// Контур панели (meta.loop/section) и обычные сущности (без meta.role) — всегда свои.
export function solidOn(e, face) {
  const m = e && e.meta;
  if (!m) return true;
  if (m.loop != null || m.section || m.role == null) return true;
  return sideState(m.side, face).own;
}
```

- [x] **Step 2: Дополнить юнит проверкой согласованности**

Дописать в `tools/sketch.side.test.mjs`:

```js
import { visibleOn, opEditable, solidOn } from '../src/sketch/ops.js';

test('visibleOn и opEditable не расходятся (итерация A)', () => {
  for (const side of ['top', 'bottom', 'both', 'side', null]) {
    for (const face of ['top', 'bottom', null]) {
      assert.equal(visibleOn(side, face), opEditable(side, face),
        'расхождение для side=' + side + ' face=' + face);
    }
  }
});

test('solidOn: контур и свободная геометрия — свои; операция — по стороне', () => {
  const contour = { meta: { loop: 0 } };
  const free = { meta: {} };
  const other = { meta: { role: 'hole', side: 'bottom' } };
  const own = { meta: { role: 'hole', side: 'top' } };
  assert.equal(solidOn(contour, 'top'), true);
  assert.equal(solidOn(free, 'top'), true);
  assert.equal(solidOn(other, 'top'), false);
  assert.equal(solidOn(other, 'bottom'), true);
  assert.equal(solidOn(own, 'top'), true);
});
```

- [x] **Step 3: Запустить юнит**

Run: `node --test tools/sketch.side.test.mjs`
Expected: PASS, 10 ok, 0 FAIL.

- [x] **Step 4: Добавить публичный API грани в `src/sketch/ui.js`**

В объекте `mode` (рядом с `activeEntity: () => state.activeEntity`, ~стр. 7242) добавить:

```js
    /* текущая грань и её переключение (правило стороны, автотесты, MCP-мост) */
    face: () => face,
    setFace: f => { setFace(f); return face; },
```

- [x] **Step 5: Записать в леджер**

```
node tools/_ledger.mjs $root '2026-11-05-sketch-side-rule-iterationA' 'T2: visibleOn/opEditable/solidOn выражены через sideState; публичный API face()/setFace(); юнит — 10/10.'
```

---

### Task 3: Бледный пунктир на холсте

**Files:**
- Modify: `src/sketch/ui.js` — функция `draw()` (~стр. 2030–2077) и новая функция `styleOf()`
- Modify: `src/sketch/ui.js` — публичный API `mode.entityStyle(id)`
- Test: `tools/sketch.side.e2e.mjs` (создать)

**Interfaces:**
- Consumes: `sideState` (Task 1), `isSolid` (внутри `ui.js`).
- Produces: `styleOf(e, opts) → { width: number, dash: number[], color: string, alpha: number }`; публичный `mode.entityStyle(id) → { width, dash, color, alpha } | null`.

- [x] **Step 1: Добавить `styleOf()` в `src/sketch/ui.js` (рядом с `draw()`)**

```js
  /**
   * Стиль отрисовки сущности. Решение вынесено из цикла отрисовки, чтобы
   * правило стороны можно было проверить снаружи (mode.entityStyle) — и
   * чтобы «бледный пунктир» был описан в одном месте.
   *
   * ЧУЖАЯ СТОРОНА (итерация A): alpha 0.32, мелкий пунктир [2;3], линия 1 px.
   *
   * @param {object} e сущность скетча
   * @param {object} [opts] picked/hovered/selected — состояние взаимодействия
   * @returns {{width:number, dash:number[], color:string, alpha:number}}
   */
  function styleOf(e, opts) {
    const o = opts || {};
    const solid = isSolid(e);
    const center = !!(e && e.meta && e.meta.centerline);
    let dash, color, alpha;
    if (o.picked) { dash = [8, 4]; color = THEME.preview; alpha = 1; }
    else if (o.selected) { dash = [10, 4]; color = THEME.select; alpha = 1; }
    else if (center) { dash = [12, 4, 3, 4]; color = solid ? colorOfEntity(e) : THEME.sub; alpha = solid ? 1 : 0.32; }
    else if (solid) { dash = []; color = colorOfEntity(e); alpha = 1; }
    else { dash = [2, 3]; color = THEME.sub; alpha = 0.32; }
    if (o.hovered) color = THEME.preview;
    const width = o.hovered ? 3 : (solid ? 2.2 : 1);
    return { width, dash, color, alpha };
  }
```

- [x] **Step 2: Применить `styleOf()` в цикле `draw()`**

Заменить в `draw()` блок строками 2062–2077:

```js
      // первый контур булевой операции подсвечиваем — видно, что выбрано
      const picked = pickIds.has(e.id);
      // в режиме обрезки подсвечиваем элемент под курсором — видно, что останется
      const hovered = state.hoverTrim != null && state.hoverTrim === e.id;
      const st = styleOf(e, { picked, hovered, selected: isSelected(e, selUnits) });
      ctx.lineWidth = st.width;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.setLineDash(st.dash);
      ctx.strokeStyle = st.color;
      if (st.alpha !== 1) ctx.globalAlpha = st.alpha;
      ctx.stroke();
      if (st.alpha !== 1) ctx.globalAlpha = 1;
```

Переменная `const dash = [6, 4];` (стр. 2031) становится неиспользуемой — удалить её, если после правки на неё не осталось ссылок (`grep -n "dash" src/sketch/ui.js`).

- [x] **Step 3: Отдать стиль наружу — публичный API**

В объекте `mode` рядом с `elementProps` (~стр. 7239) добавить:

```js
    /* стиль отрисовки сущности — по правилу стороны (проверки, MCP-мост) */
    entityStyle: id => {
      const e = sk.entities.find(x => x.id === id);
      if (!e) return null;
      return styleOf(e, { selected: isSelected(e, unitsCache().get()) });
    },
```

- [x] **Step 4: Создать e2e `tools/sketch.side.e2e.mjs` (первая проверка)**

```js
/**
 * E2E-проверка итерации A — ПРАВИЛО СТОРОНЫ операции:
 *
 *   1. операция чужой стороны рисуется бледным пунктиром (alpha < 0.5, dash [2;3]);
 *   2. операция своей стороны — сплошная (alpha 1, dash пустой);
 *   3. клик по операции чужой стороны НЕ выделяет её;
 *   4. переключение стороны (кнопка «Сторона») меняет «свою/чужую»;
 *   5. параметры операции чужой стороны — только для чтения;
 *   6. правка операции чужой стороны отклоняется, модель не меняется.
 *
 * Запуск:  node tools/sketch.side.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
const URL_ = process.env.SKETCH_URL
  || 'http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top';

let pass = 0, fail = 0;
function check(name, ok, info = '') {
  ok ? pass++ : fail++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? '   :: ' + info : ''));
}

const browser = await chromium.launch({
  executablePath: EXE,
  headless: process.env.SKETCH_HEADFUL ? false : true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox']
});
const pageErrors = [];
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 3).join(' | ')));
await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(700);

const M = 'window.__viewer.sketchMode';
const face = () => page.evaluate(() => window.__viewer.sketchMode.face());
const setFace = async f => {
  await page.evaluate(f => window.__viewer.sketchMode.setFace(f), f);
  await page.waitForTimeout(350);
};

/* список отверстий: индекс, сторона, «своя» для текущей грани */
const holes = async () => page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const out = [];
  for (let i = 0; i < 60; i++) {
    m.setActiveEntity('hole:' + i);
    const op = m.activeOp();
    if (!op) break;
    out.push({ i, side: op.side, own: op.own });
  }
  return out;
});

/* стиль сущности отверстия по индексу */
const styleOfHole = async idx => page.evaluate(idx => {
  const m = window.__viewer.sketchMode;
  const e = m.sketch.entities.find(x => x.meta && x.meta.role === 'hole' && x.meta.idx === idx);
  return e ? m.entityStyle(e.id) : null;
}, idx);

/* экранная точка центра отверстия (для клика мышью) */
const holePoint = async idx => page.evaluate(idx => {
  const m = window.__viewer.sketchMode;
  const e = m.sketch.entities.find(x => x.meta && x.meta.role === 'hole' && x.meta.idx === idx);
  if (!e) return null;
  const p = m.sketch.points[e.c];
  const s = m.view.project({ x: p.x, y: p.y });
  return { x: s.x, y: s.y, mx: p.x, my: p.y };
}, idx);

/* --- 1. находим отверстие чужой стороны и сквозное --- */
await setFace('top');
const list = await holes();
const other = list.find(h => h.side === 'bottom');
const through = list.find(h => h.side === 'both');
const endHole = list.find(h => h.side === 'side');
check('в детали есть отверстие обратной пласти', !!other, 'отверстий: ' + list.length);
check('в детали есть сквозное отверстие', !!through, '');

/* --- 2. чужая сторона — бледный пунктир --- */
if (other) {
  const st = await styleOfHole(other.i);
  check('чужая сторона — бледная (alpha < 0.5)', !!st && st.alpha < 0.5, JSON.stringify(st));
  check('чужая сторона — мелкий пунктир [2;3]', !!st && st.dash.length === 2 && st.dash[0] === 2, JSON.stringify(st));
  check('чужая сторона — тонкая линия', !!st && st.width <= 1.2, JSON.stringify(st));
}

/* --- 2б. торцевое отверстие — проекция, своя на обеих больших гранях --- */
if (endHole) {
  const st = await styleOfHole(endHole.i);
  check('торцевое отверстие — сплошное (своя проекция)', !!st && st.alpha === 1, JSON.stringify(st));
} else {
  console.log('info  торцевых отверстий в детали нет — проверка пропущена');
}

/* --- 3. своя сторона — сплошная --- */
if (through) {
  const st = await styleOfHole(through.i);
  check('своя сторона — сплошная (alpha 1)', !!st && st.alpha === 1, JSON.stringify(st));
  check('своя сторона — без пунктира', !!st && st.dash.length === 0, JSON.stringify(st));
}

/* --- 4. клик по чужой стороне не выделяет --- */
if (other) {
  const pt = await holePoint(other.i);
  await page.evaluate(() => window.__viewer.sketchMode.setSelection([]));
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(220);
  const sel = await page.evaluate(() => [...window.__viewer.sketchMode.selection]);
  check('клик по чужой стороне не выделяет', sel.length === 0, 'выделено: ' + sel.length);
}

/* --- 5. переключение стороны меняет «свою/чужую» --- */
if (other) {
  await setFace('bottom');
  const st = await styleOfHole(other.i);
  check('после переключения стороны отверстие своё', !!st && st.alpha === 1, JSON.stringify(st));
  await setFace('top');
}

check('без ошибок страницы', pageErrors.length === 0, pageErrors.join(' | '));

await browser.close();
console.log('\nИТОГО: ' + pass + ' ok, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
```

- [x] **Step 5: Пересобрать и запустить e2e**

Run:
```powershell
& npm --prefix $root run build
node tools/sketch.side.e2e.mjs
```
Expected: `ИТОГО: N ok, 0 FAIL` (N ≥ 7).

Если шаг 5 даёт «в детали нет отверстия обратной пласти» — сменить образец в `SKETCH_URL` на панель, где есть отверстия на обеих пластях (взять из `public/samples/*.model.xml`), и зафиксировать выбор в леджере.

- [x] **Step 6: Записать в леджер**

```
node tools/_ledger.mjs $root '2026-11-05-sketch-side-rule-iterationA' 'T3: styleOf() вынесен из draw(), чужая сторона — alpha 0.32 / dash [2;3] / 1 px; публичный mode.entityStyle(); e2e tools/sketch.side.e2e.mjs создан.'
```

---

### Task 4: Дерево «Сущности» — пометка, read-only и контекстное меню

**Files:**
- Modify: `src/sketch/worlds.js` — `entityTree(node, thk, sk, face)`
- Modify: `src/sketch/ui/entitiespanel.js` — `item()`, `paramRow()`, `buildEntitiesPanel()`
- Modify: `src/sketch/ui.js` — `activeOpInfo()` → `own`/`side`; вызовы `entityTree`; контекстное меню `openCtxMenuAt()`
- Modify: `src/ui/theme.css` — `.rcad-tree-item.other-side`, `.rcad-tree-note.other-side`
- Test: `tools/sketch.side.e2e.mjs` (дополнить)

**Interfaces:**
- Consumes: `opSide`, `sideState` из `src/sketch/side.js`; `holeSide`, `cutSide` (реэкспорт из `ops.js`).
- Produces: элемент дерева `{ id, title, kind, type, side, own }`; `activeOp()` → `{ …, side, own }`.

- [x] **Step 1: `worlds.js` — элементы дерева получают `side`/`own`**

В `src/sketch/worlds.js` добавить импорт:

```js
import { opSide, sideState } from './side.js';
```

Изменить подпись и тело:

```js
/**
 * @param {object} node узел (нужны node.panel.cuts/holes/sketch)
 * @param {number} thk толщина панели
 * @param {object} [sk] рабочий скетч (для вырезов); по умолчанию panel.sketch
 * @param {string|null} [face] текущая грань ('top'|'bottom') — правило стороны
 * @returns {{contour:{id,title}, cutouts:Array, groups:Array}}
 */
export function entityTree(node, thk, sk, face) {
```

и в двух местах сбора операций:

```js
  for (let i = 0; i < cuts.length; i++) {
    const c = cuts[i];
    const cat = categoryOfCut(c);
    const side = opSide(c, t, 'cut');
    push(cat, { id: 'cut:' + i, title: c.name || c.sign || kindTitle(cat.kind), kind: cat.kind, side, own: sideState(side, face).own });
  }
  for (let i = 0; i < holes.length; i++) {
    const cat = categoryOfHole(holes[i], t);
    const side = opSide(holes[i], t, 'hole');
    push(cat, { id: 'hole:' + i, title: holeName(holes[i], i), kind: 'drill', type: cat.type, side, own: sideState(side, face).own });
  }
```

- [x] **Step 2: `ui.js` — передать грань в `entityTree`**

В `src/sketch/ui.js` **четыре** вызова `entityTree(node, thick, sk)` — в `panelCtx()`
(стр. 942), `worldTitle()` (стр. 6660), `ctxTitle()` (стр. 6673) и `categoryInfo()`
(стр. 6682). Во всех заменить на `entityTree(node, thick, sk, face)` — переменная
`face` уже есть в области видимости замыкания.

- [x] **Step 3: `ui.js` — `activeOpInfo()` отдаёт `side`/`own`**

В `src/sketch/ui.js` расширить импорт из `./ops.js` (стр. 11) — добавить `holeSide`, `sideState`:

```js
import { opsToSketch, sketchToOps, visibleOn, solidOn, opEditable, endHoleRect, cutSide, holeSide, sideState } from './ops.js';
```

(реэкспорт `sideState` из `ops.js` — добавить в `ops.js` строку `export { cutSide, holeSide, opSide, sideState };`.)

В `activeOpInfo()`:

```js
    if (m[1] === 'hole') {
      const h = (panel.holes || [])[i];
      if (!h) return null;
      const kind = 'drill';
      const p = paramsOfKind(kind, h, thick);
      const side = holeSide(h, thick);
      return { kind, title: kindLabel(kind), idx: i, fields: paramFields(kind, p, thick), side, own: sideState(side, face).own };
    }
    const c = (panel.cuts || [])[i];
    if (!c) return null;
    const kind = kindOfCut(c);
    const p = paramsOfKind(kind, c, thick);
    const section = SECTION_KINDS.has(kind) && c.prof && c.prof.elems ? c.prof.elems : null;
    const side = cutSide(c, thick);
    return {
      kind, title: kindLabel(kind), idx: i, fields: paramFields(kind, p, thick),
      side, own: sideState(side, face).own,
      profile: section, thick
    };
```

- [x] **Step 4: `entitiespanel.js` — пометка строки и read-only поля**

Изменить `item()` — добавить необязательный признак «чужая сторона»:

```js
function item(text, lvl, active, id, color, onCtx, sel, other) {
  const d = el('div', 'rcad-tree-item lvl' + lvl + (active ? ' active' : '') + (sel ? ' sel' : '') + (other ? ' other-side' : ''));
  ...
}
```

В цикле вывода элементов категории (`for (const it of c.items)`):

```js
        for (const it of c.items) {
          const row = item(it.title, 2, active === it.id, it.id, colorOfKind(it.kind),
            ctx.onEntityContext, isSel(it.id), it.own === false);
          if (it.own === false) {
            row.title = 'Операция на другой стороне — переключите сторону, чтобы править';
          }
          row.onclick = () => ctx.setActiveEntity(it.id);
          tree.appendChild(row);
        }
```

Изменить `paramRow()` — добавить параметр `locked`:

```js
function paramRow(f, ctx, locked) {
  ...
    sel.disabled = !!locked;
    sel.addEventListener('change', () => ctx.setOpParam(f.key, sel.value));
  ...
  inp.disabled = !!locked || !!f.readonly || f.value == null;
```

В `buildEntitiesPanel()` — блок параметров:

```js
  const op = ctx.activeOp ? ctx.activeOp() : null;
  if (op) {
    box.appendChild(head('Параметры: ' + op.title));
    const box2 = el('div', 'rcad-tree');
    /* ПРАВИЛО СТОРОНЫ (итерация A): операция чужой стороны — только просмотр */
    const locked = op.own === false;
    if (locked) {
      const otherFace = op.side === 'top' ? 'bottom' : 'top';
      const note = el('div', 'rcad-tree-note other-side',
        'Операция на другой стороне (' + (ctx.sideName ? ctx.sideName(otherFace) : otherFace) + ') — переключите сторону, чтобы править');
      box2.appendChild(note);
    }
    for (const f of op.fields) box2.appendChild(paramRow(f, ctx, locked));
```

и ниже — блоки, которые правят (кнопка «Сохранить в библиотеку» и список библиотеки профилей) — закрыть условием `if (!locked && ...)`:

```js
    if (!locked && op.profile && op.profile.length) { ... }
    if (!locked && pf && ctx.profileLib) { ... }
```

- [x] **Step 5: `ui.js` — контекстное меню: для чужой стороны один пункт «Перейти на пласть»**

В `openCtxMenuAt()` (стр. 6938) после `const op = activeOpInfo();` вычислить, чужую
сторону имеет мир (в дерево попадает `cut:i` / `hole:i`):

```js
    /* ПРАВИЛО СТОРОНЫ (итерация A): операция чужой стороны не правится —
       вместо пунктов правки предлагаем переход на другую пласть. */
    const otherFace = (() => {
      const wc = /^cut:(\d+)$/.exec(String(world || ''));
      const wh = /^hole:(\d+)$/.exec(String(world || ''));
      const rec = wc ? (panel.cuts || [])[+wc[1]] : (wh ? (panel.holes || [])[+wh[1]] : null);
      if (!rec) return null;
      const side = wc ? cutSide(rec, thick) : holeSide(rec, thick);
      if (sideState(side, face).own) return null;
      return face === 'top' ? 'bottom' : 'top';
    })();
```

далее:

1. В ветке `if (worldId)` пункты «Выделить на холсте» и «Параметры…» оставить
   (навигация и просмотр), но при `otherFace` **не добавлять** пункт
   «Изменить сущность: …» и «Изменить сущность: Паз с профилем».
2. Перед `for (const it of constItems()) items.push(it);` вставить:

```js
    if (otherFace) {
      items.push({
        label: 'Перейти на пласть ' + (otherFace === 'bottom' ? 'B (обратная)' : 'A (лицевая)'),
        hint: 'Операция на другой стороне — переключить сторону, чтобы править',
        onClick: () => { setActiveEntity(world); setFace(otherFace); }
      });
    }
```

3. Пункт «Параметры операции…» (стр. 7008) оставить — он открывает панель
   параметров, а она для чужой стороны уже read-only (Task 4, шаг 4).

- [x] **Step 6: `theme.css` — стиль бледной строки**

```css
/* ИТЕРАЦИЯ A: операция на другой стороне — бледная строка дерева */
.rcad-tree-item.other-side { opacity: .55; }
.rcad-tree-item.other-side .rcad-tree-dot { opacity: .5; }
.rcad-tree-note { margin: 4px 0 6px; padding: 6px 8px; font-size: 12px; line-height: 1.35; border-radius: 4px; background: rgba(255,255,255,.05); }
.rcad-tree-note.other-side { border-left: 2px solid #73849a; }
```

- [x] **Step 7: Дополнить e2e — дерево, параметры и контекстное меню**

В `tools/sketch.side.e2e.mjs` добавить перед финальным `check('без ошибок страницы'…)`:

```js
/* --- 6. дерево: чужая операция помечена, параметры read-only --- */
if (other) {
  const row = await page.evaluate(idx => {
    const it = [...document.querySelectorAll('.rcad-tree-item')].find(r => r.dataset.entity === 'hole:' + idx);
    return it ? { cls: it.className, title: it.title } : null;
  }, other.i);
  check('строка чужой стороны помечена', !!row && row.cls.indexOf('other-side') >= 0, JSON.stringify(row));

  await page.evaluate(idx => window.__viewer.sketchMode.setActiveEntity('hole:' + idx), other.i);
  await page.waitForTimeout(250);
  const st = await page.evaluate(() => {
    const inp = document.querySelector('.rcad-tree-param input');
    return { disabled: inp ? inp.disabled : null, note: !!document.querySelector('.rcad-tree-note.other-side') };
  });
  check('параметры чужой стороны — read-only', st.disabled === true, JSON.stringify(st));
  check('есть пометка «на другой стороне»', st.note === true, JSON.stringify(st));

  /* контекстное меню чужой стороны: пункт перехода вместо пунктов правки */
  const menu = await page.evaluate(idx => {
    const m = window.__viewer.sketchMode;
    m.ctxMenuAt(10, 10, 'hole:' + idx);
    const rows = [...document.querySelectorAll('.rcad-ctxmenu *')].map(n => (n.textContent || '').trim());
    const labels = [...document.querySelectorAll('.rcad-ctxmenu button, .rcad-ctxmenu .rcad-ctxmenu-item')]
      .map(n => (n.textContent || '').trim()).filter(Boolean);
    m.ctxMenuAt(10, 10, null);
    return { labels: labels.join(' | '), has: rows.join(' | ') };
  }, other.i);
  check('в меню чужой стороны есть переход на другую пласть',
    /Перейти на пласть/.test(menu.has), menu.labels);
  check('в меню чужой стороны нет «Изменить сущность»',
    !/Изменить сущность/.test(menu.has), menu.labels);
}
```

- [x] **Step 8: Пересобрать и запустить e2e**

Run:
```powershell
& npm --prefix $root run build
node tools/sketch.side.e2e.mjs
```
Expected: `ИТОГО: N ok, 0 FAIL` (N ≥ 10).

- [x] **Step 9: Записать в леджер**

```
node tools/_ledger.mjs $root '2026-11-05-sketch-side-rule-iterationA' 'T4: entityTree отдаёт side/own; дерево помечает чуждую сторону, параметры read-only, библиотека профилей скрыта, контекстное меню предлагает переход на другую пласть; тема .other-side.'
```

---

### Task 5: Таблица операций — чужая сторона только для просмотра

**Files:**
- Modify: `src/sketch/holetable.js` — строка отверстия получает `ownSide`
- Modify: `src/sketch/ui/panels.js` — `holeRow()`, `cutBlock()`
- Test: `tools/sketch.side.e2e.mjs` (дополнить)

**Interfaces:**
- Consumes: `holeSide` из `src/sketch/side.js` (импорт в `holetable.js` — цикла нет: `side.js` тянет только `panelops.js` и `entities.js`); `sideState`, `cutSide` в `panels.js`.
- Produces: строка отверстия `{ …, side, ownSide }` (`side` — вид сверления, `ownSide` — сторона по правилу).

- [x] **Step 1: `holetable.js` — добавить `ownSide` в строку**

Добавить импорт:

```js
import { holeSide } from './side.js';
```

и в `buildHoleTable(holes, thk, mapX)` в объект строки добавить:

```js
      ownSide: holeSide(h, thk),   // сторона по правилу (holeSide), не вид сверления
```

- [x] **Step 2: `panels.js` — `holeRow()`: чужая строка без полей ввода**

Импорт в `src/sketch/ui/panels.js` (файл лежит в `src/sketch/ui/`, поэтому путь `../side.js`):

```js
import { sideState, cutSide } from '../side.js';
```

В `holeRow(r, ctx)`:

```js
  const onFace = sideState(r.ownSide, ctx.face).own;
  if (!onFace) tr.className = 'is-other';
```

Колонка Ø:

```js
  const tdD = document.createElement('td');
  const ent = ctx.holeEntity(r.i);
  if (onFace && ent) {
    // в колонке Ø — диаметр (в скетче радиус)
    const inp = numberInput((ent.r * 2).toFixed(1), v => {
      if (v > 0) { ent.r = v / 2; ctx.applyHoleSize(r.i, v); }
    }, { step: '0.5', title: 'диаметр, мм', className: 'rcad-cell-in' });
    tdD.appendChild(inp);
  } else tdD.textContent = fmt(r.dia);
```

Колонка глубины:

```js
  const tdH = document.createElement('td');
  if (r.through) {
    tdH.appendChild(badge('скв', 'сквозное — глубина не задаётся', 'rcad-badge-through'));
  } else if (onFace) {
    const inp = numberInput(fmt(r.depth), v => {
      if (v > 0) ctx.editHole(r.i, { depth: v });
    }, { step: '0.5', title: 'глубина, мм', className: 'rcad-cell-in' });
    tdH.appendChild(inp);
  } else {
    tdH.textContent = fmt(r.depth);
  }
```

Колонка типа (кнопка «сменить сторону»):

```js
  } else if (!onFace) {
    tdT.appendChild(badge('др. сторона', 'операция на другой стороне — переключите сторону, чтобы править', 'rcad-badge-end'));
  } else {
    const b = button(r.label, 'сменить сторону сверления (лицевая ↔ обратная)',
      () => ctx.editHole(r.i, { flip: true }), 'rcad-badge-btn');
    tdT.appendChild(b);
  }
```

- [x] **Step 3: `panels.js` — `cutBlock()`: чужой паз — только просмотр**

В `cutBlock(i, ctx)`:

```js
  const own = sideState(cutSide(cut, ctx.thick), ctx.face).own;
```

бейдж стороны:

```js
  head.appendChild(own
    ? badge(cut.front === 1 ? 'лиц.' : 'обр.', 'сторона паза: лицевая / обратная')
    : badge('др. сторона', 'паз на другой стороне — переключите сторону, чтобы править', 'rcad-badge-end'));
```

блок «Сечение»:

```js
  const ed = ctx.getCutEdit(i);
  let wIn = null, dIn = null;
  if (own) {
    wIn = numberInput(ed.w != null ? ed.w : fmt(info.w), v => ctx.setCutEdit(i, { w: v }), { title: 'ширина сечения, мм', className: 'rcad-cell-in' });
    dIn = numberInput(ed.d != null ? ed.d : fmt(info.d), v => ctx.setCutEdit(i, { d: v }), { title: 'глубина сечения, мм', className: 'rcad-cell-in' });
    sec.appendChild(wIn);
    sec.appendChild(dIn);
  } else {
    const wv = document.createElement('span');
    wv.className = 'rcad-cut-val';
    wv.textContent = fmt(ed.w != null ? ed.w : info.w);
    const dv = document.createElement('span');
    dv.className = 'rcad-cut-val';
    dv.textContent = fmt(ed.d != null ? ed.d : info.d);
    sec.appendChild(wv);
    sec.appendChild(dv);
  }
```

и в колбэке превью сечения —guard:

```js
  const view = ctx.makeSection(i, () => {
    if (!wIn || !dIn) return;
    const e2 = ctx.getCutEdit(i);
    wIn.value = e2.w != null ? e2.w : wIn.value;
    dIn.value = e2.d != null ? e2.d : dIn.value;
  });
```

- [x] **Step 4: Дополнить e2e — таблица операций**

В `tools/sketch.side.e2e.mjs` добавить:

```js
/* --- 7. таблица операций: чужая строка без полей ввода --- */
if (other) {
  const row = await page.evaluate(idx => {
    const tr = [...document.querySelectorAll('.rcad-holes tbody tr')].find(r => r.className === 'is-other');
    return { has: !!tr, inputs: tr ? tr.querySelectorAll('input').length : -1, text: tr ? tr.textContent : '' };
  }, other.i);
  check('в таблице есть строка чужой стороны', row.has === true, JSON.stringify(row));
  check('в строке чужой стороны нет полей ввода', row.inputs === 0, JSON.stringify(row));
}
```

- [x] **Step 5: Пересобрать и запустить e2e**

Run:
```powershell
& npm --prefix $root run build
node tools/sketch.side.e2e.mjs
```
Expected: `ИТОГО: N ok, 0 FAIL` (N ≥ 12).

- [x] **Step 6: Записать в леджер**

```
node tools/_ledger.mjs $root '2026-11-05-sketch-side-rule-iterationA' 'T5: строка отверстия получила ownSide; чужая строка — текст без полей; блок паза на чужой стороне — только просмотр.'
```

---

### Task 6: Гейты записи — правка чужой стороны не попадает в модель

**Files:**
- Modify: `src/sketch/ui.js` — `setOpParam()`, `applyEdits()` (фильтр карт правок)
- Modify: `src/sketch/opassign.js` — `applyEditsToPanel(panel, cutEdits, holeEdits, thk, face, warn)`
- Test: `tools/sketch.side.e2e.mjs` (дополнить)

**Interfaces:**
- Consumes: `sideState`, `cutSide`, `holeSide` из `src/sketch/side.js`.
- Produces: `setOpParam(key, value) → boolean` (false — отказ); `applyEditsToPanel(..., face, warn)` — `warn(msg)` для каждой отклонённой правки.

- [x] **Step 1: `ui.js` — гейт в `setOpParam`**

В `setOpParam` (стр. 893) сразу после `if (!op) return;`:

```js
    /* ПРАВИЛО СТОРОНЫ (итерация A): операция чужой стороны не правится */
    if (op.own === false) {
      fail('Операция на другой стороне — переключите сторону, чтобы править');
      return false;
    }
```

и в конце функции — `return true;` (функция сейчас возвращает `undefined`; публичная обёртка `setOpParam: (key, value) => setOpParam(key, value)` отдаст результат).

- [x] **Step 2: `ui.js` — фильтр карт правок в `applyEdits()`**

В `applyEdits()` перед циклами переноса правок (стр. 7123) вставить:

```js
    /* ПРАВИЛО СТОРОНЫ (итерация A): правки операций чужой стороны в модель
       не переносятся — раньше они попадали в неё в обход правила. */
    const sideWarns = [];
    const ownCutEdits = {};
    for (const [i, ed] of Object.entries(cutEdits)) {
      const c = out.cuts && out.cuts[+i];
      if (c && !sideState(cutSide(c, thick), face).own) {
        sideWarns.push('Правка паза на другой стороне не применена');
        continue;
      }
      ownCutEdits[i] = ed;
    }
    const ownHoleEdits = {};
    for (const [i, ed] of Object.entries(holeEdits)) {
      const h = out.holes && out.holes[+i];
      if (h && !sideState(holeSide(h, thick), face).own) {
        sideWarns.push('Правка отверстия на другой стороне не применена');
        continue;
      }
      ownHoleEdits[i] = ed;
    }
    if (sideWarns.length) toast(sideWarns.join('; '), 'info');
```

далее в этом же `applyEdits()` заменить `holeEdits` → `ownHoleEdits` и `cutEdits` → `ownCutEdits` **в циклах переноса правок** (стр. 7123–7144) и в вызове `applyEditsToPanel` (стр. 7148). Остальные обращения к `cutEdits`/`holeEdits` (например, в `setOpParam`) не трогать.

- [x] **Step 3: `opassign.js` — гейт в `applyEditsToPanel`**

Изменить подпись и добавить проверку:

```js
/**
 * @param {object} panel выходная панель
 * @param {object} cutEdits правки операций
 * @param {object} holeEdits правки отверстий
 * @param {number} thk толщина детали (профиль пересобирается под неё)
 * @param {string|null} [face] текущая грань — правило стороны (итерация A)
 * @param {(msg:string)=>void} [warn] сборщик предупреждений
 * @returns {object} та же панель
 */
export function applyEditsToPanel(panel, cutEdits, holeEdits, thk, face, warn) {
  const t = Math.abs(Number(thk) || 16);
  for (const [i, ed] of Object.entries(cutEdits || {})) {
    const c = panel.cuts && panel.cuts[i];
    if (!c) continue;
    /* ПРАВИЛО СТОРОНЫ (итерация A): правка чужой стороны в модель не идёт */
    if (face && !sideState(cutSide(c, t), face).own) {
      if (warn) warn('Правка паза на другой стороне не применена');
      continue;
    }
    ...
```

и аналогично в цикле отверстий:

```js
  for (const [i, ed] of Object.entries(holeEdits || {})) {
    const h = panel.holes && panel.holes[i];
    if (!h) continue;
    if (face && !sideState(holeSide(h, t), face).own) {
      if (warn) warn('Правка отверстия на другой стороне не применена');
      continue;
    }
```

Импорт в `src/sketch/opassign.js`:

```js
import { cutSide, holeSide, sideState } from './side.js';
```

- [x] **Step 4: Вызов `applyEditsToPanel` из `ui.js` — передать грань и сборщик**

Строка 7148:

```js
    applyEditsToPanel(out, ownCutEdits, ownHoleEdits, thick, face, m => sideWarns.push(m));
```

- [x] **Step 5: Дополнить e2e — правка чужой стороны отклоняется и модель не меняется**

В `tools/sketch.side.e2e.mjs` добавить:

```js
/* --- 8. правка чужой стороны отклоняется; модель не меняется --- */
if (other) {
  const before = await page.evaluate(idx => {
    const m = window.__viewer.sketchMode;
    m.setActiveEntity('hole:' + idx);
    const op = m.activeOp();
    const e = m.sketch.entities.find(x => x.meta && x.meta.role === 'hole' && x.meta.idx === idx);
    return { d: e ? e.meta.d : null, own: op ? op.own : null };
  }, other.i);
  const res = await page.evaluate(() => {
    const m = window.__viewer.sketchMode;
    return { r: m.setOpParam('d', 99), own: m.activeOp().own };
  });
  check('правка чужой стороны отклонена', res.r === false, JSON.stringify(res));
  const after = await page.evaluate(idx => {
    const m = window.__viewer.sketchMode;
    const e = m.sketch.entities.find(x => x.meta && x.meta.role === 'hole' && x.meta.idx === idx);
    return e ? e.meta.d : null;
  }, other.i);
  check('диаметр чужого отверстия не изменился', after === before.d, 'было ' + before.d + ', стало ' + after);
}
```

- [x] **Step 6: Пересобрать и запустить e2e**

Run:
```powershell
& npm --prefix $root run build
node tools/sketch.side.e2e.mjs
```
Expected: `ИТОГО: N ok, 0 FAIL` (N ≥ 14).

- [x] **Step 7: Записать в леджер**

```
node tools/_ledger.mjs $root '2026-11-05-sketch-side-rule-iterationA' 'T6: гейт в setOpParam (отказ с сообщением), фильтр карт правок в applyEdits, гейт в applyEditsToPanel — правка чужой стороны в модель не идёт.'
```

---

### Task 7: Мутационная проверка и полный регресс

**Files:**
- Test: `tools/sketch.side.e2e.mjs`, `tools/sketch.side.test.mjs`
- Modify (временно, с откатом): `src/sketch/ui.js`, `src/sketch/side.js`, `src/sketch/ui/entitiespanel.js`, `src/sketch/ui/panels.js`

**Interfaces:**
- Consumes: всё из Tasks 1–6.
- Produces: доказательство, что проверки ловят откат правила.

- [x] **Step 1: Зафиксировать контрольные суммы файлов**

```powershell
$root='E:\Работа\YandexDisk\Bazis8\Скрипты\Кабанизм\AGENTS\webviewer'
Get-FileHash -Algorithm SHA256 "$root\src\sketch\ui.js","$root\src\sketch\side.js","$root\src\sketch\ui\entitiespanel.js","$root\src\sketch\ui\panels.js" | Format-Table Hash,Path -AutoSize
```
Сохранить вывод в `.superpowers/sdd/2026-11-05-sketch-side-rule-iterationA/sha256-before.txt`.

- [x] **Step 2: Мутация M1 — убрать гейт в `setOpParam`**

В `src/sketch/ui.js` удалить блок
```js
    if (op.own === false) {
      fail('Операция на другой стороне — переключите сторону, чтобы править');
      return false;
    }
```
Пересобрать, запустить e2e.
Expected: **FAIL** на проверке «правка чужой стороны отклонена».

- [x] **Step 3: Откат M1 и мутация M2 — обычный пунктир вместо бледного**

Восстановить `ui.js` (SHA-256 должен совпасть с шагом 1). В `src/sketch/ui.js` в `styleOf()` заменить ветку «чужой стороны»:
```js
    else { dash = [2, 3]; color = THEME.sub; alpha = 0.32; }
```
на
```js
    else { dash = [6, 4]; color = THEME.sub; alpha = 1; }
```
Пересобрать, запустить e2e.
Expected: **FAIL** на проверках «чужая сторона — бледная (alpha < 0.5)» и «своя сторона — сплошная» не падает, а падают именно бледность/пунктир.

- [x] **Step 4: Откат M2 и мутация M3 — вернуть `visibleOn` со старой логикой**

Восстановить `ui.js`. В `src/sketch/side.js` заменить `sideState` на:
```js
export function sideState(side, face) {
  if (side === 'both') return { own: true, through: true };
  if (face === 'top' || face === 'bottom') return { own: side === face, through: false };
  return { own: side === 'side', through: false };
}
```
(то есть торцевая операция на большой грани — «чужая»).
Пересобрать, запустить e2e и юниты.
Expected: **FAIL** на проверке «после переключения стороны отверстие своё» и/или юнитах.

- [x] **Step 5: Откат M3 и мутация M4 — снять `disabled` с полей чужой операции**

Восстановить `side.js`. В `src/sketch/ui/entitiespanel.js` заменить
```js
  inp.disabled = !!locked || !!f.readonly || f.value == null;
```
на
```js
  inp.disabled = !!f.readonly || f.value == null;
```
Пересобрать, запустить e2e.
Expected: **FAIL** на проверке «параметры чужой стороны — read-only».

- [x] **Step 6: Откат M4 — побайтовая сверка**

Восстановить все четыре файла; сверить SHA-256 с `sha256-before.txt`.
Expected: **совпадение всех хешей**.

- [x] **Step 7: Полный регресс**

```powershell
$files = Get-ChildItem (Join-Path $root 'tools') -Filter '*.test.mjs' | Where-Object { $_.Name -ne 'b3d.elastic-plane.test.mjs' } | ForEach-Object { $_.FullName }
node --test $files
node tools/sketch.side.e2e.mjs
node tools/_e2e_all.mjs
& npm --prefix $root run build
```
Expected: юниты — 0 FAIL; e2e — 0 FAIL; сводный e2e — `ИТОГО: N ok, 0 FAIL`; сборка — код 0.

- [x] **Step 8: Записать в леджер**

```
node tools/_ledger.mjs $root '2026-11-05-sketch-side-rule-iterationA' 'T7: мутационная проверка M1-M4 — 4/4 отбиты, откат побайтовый (SHA-256 совпал); регресс: юниты 0 FAIL, e2e итерации A 0 FAIL, сводный e2e 0 FAIL, сборка OK.'
```

---

### Task 8: Документация и уборка

**Files:**
- Modify: `docs/agents/cuts.md` — раздел «Сторона операции»
- Modify: `AGENTS.md` — строка в критические правила
- Modify: `docs/superpowers/specs/2026-10-23-sketch-editor-rewrite-design.md` — §72: итог итерации
- Modify: `.superpowers/sdd/2026-11-05-sketch-side-rule-iterationA/progress.md` — статус
- Delete: временные `tools/_*` (кроме `_crlf.mjs`, `_e2e_all.mjs`, `_ledger.mjs`)

**Interfaces:**
- Consumes: итог Tasks 1–7.
- Produces: документация, синхронная с кодом.

- [x] **Step 1: `docs/agents/cuts.md` — раздел «Сторона операции»**

Дописать в конец файла:

```markdown
## Сторона операции (правило «своя / чужая»)

Каждая операция детали принадлежит своей грани. Сторона операции — единственный
источник истины `src/sketch/side.js → sideState(side, face) → { own, through }`:

| сторона | на своей грани | на чужой грани |
|---|---|---|
| `both` (сквозная) | своя, сплошная, правится | — |
| `top` (лицевая) | своя | чужая: бледный пунктир, не правится |
| `bottom` (обратная) | своя | чужая: бледный пунктир, не правится |
| `side` (торцевая) | своя (проекция) на обеих больших гранях | — |
| `null` (свободная геометрия, контур) | своя | — |

* Сторону операции считает `holeSide` / `cutSide` (из `side.js`); у отверстия она
  геометрическая (по оси сверления и точке входа), у паза — из атрибута `front`.
* `holeFaceSide` (`holetable.js`) — **вид сверления** (бейджи «скв»/«торц»), а не
  сторона для правила; в строке таблицы отверстий рядом с ним лежит `ownSide`.
* Чужая сторона: `alpha 0.32`, пунктир `[2;3]`, линия 1 px, мышью не выбирается,
  в дереве «Сущности» и в таблице операций — только просмотр, прямая правка
  (`setOpParam`) отклоняется, в модель не переносится (`applyEditsToPanel`).
* Торцевая операция — одна и та же операция с обеих больших граней: она сплошная
  и выбирается мышью (раньше была пунктиром — `visibleOn` и `opEditable`
  противоречили друг другу).
```

- [x] **Step 2: `AGENTS.md` — строка в критические правила**

В раздел «КРИТИЧЕСКИЕ ПРАВИЛА (кратко…)» добавить:

```markdown
**Сторона сущности:** каждая операция — только на своей грани (`src/sketch/side.js → sideState`); чужая сторона — бледный пунктир, не выбирается и не правится (холст, дерево, таблица, запись в модель). Сквозные операции — свои с обеих сторон; торцевые — своя проекция на обеих больших гранях.
```

- [x] **Step 3: Основная спека §72 — итог итерации**

Дописать в конец §72 основной спеки:

```markdown
**Итог (2026-11-06).** Реализовано: `src/sketch/side.js` (единый предикат стороны),
`styleOf()` с бледным пунктиром на холсте, дерево «Сущности» и таблица операций —
только просмотр для чужой стороны, гейты в `setOpParam` и `applyEditsToPanel`.
Проверки: `tools/sketch.side.test.mjs`, `tools/sketch.side.e2e.mjs`, мутация M1–M4
(4/4 отбиты, откат по SHA-256), сводный e2e — 0 FAIL, сборка — код 0.
```

- [x] **Step 4: Леджер — статус итерации**

Дописать в `.superpowers/sdd/2026-11-05-sketch-side-rule-iterationA/progress.md` раздел «Статус»:

```markdown
ИТЕРАЦИЯ A ЗАКРЫТА (2026-11-06): T1–T8 выполнены, все гейты зелёные.
Дальше — подпроект B (редактор профиля), затем C (поворот проекции).
```

- [x] **Step 5: Убрать временные файлы**

```powershell
& 'C:\Users\User\.minimax\bin\mavis-trash.cmd' -- "<абсолютный путь>"
```
(только файлы `tools/_*`, созданные в этой итерации; `_crlf.mjs`, `_e2e_all.mjs`, `_ledger.mjs` — оставить).

- [x] **Step 6: Проверить EOL и записать финал в леджер**

```powershell
node tools/_crlf.mjs $root '.superpowers/sdd/2026-11-05-sketch-side-rule-iterationA/progress.md'
```
и проверить, что `src/sketch/ui.js` не содержит одиночных LF:
```powershell
$b=[System.IO.File]::ReadAllText("$root\src\sketch\ui.js"); ([regex]::Matches($b,"(?<!`r)`n")).Count
```
Expected: `0`.

Финальная строка леджера:
```
node tools/_ledger.mjs $root '2026-11-05-sketch-side-rule-iterationA' 'T8: документация (docs/agents/cuts.md, AGENTS.md, спека §72), временные файлы убраны, EOL проверен. ИТЕРАЦИЯ A ЗАКРЫТА.'
```

---

## Итог итерации A

| Проверка | Ожидание | Факт |
|---|---|---|
| `node --test tools/sketch.side.test.mjs` | 10/10, 0 FAIL | **11/11** |
| `node tools/sketch.side.e2e.mjs` | 0 FAIL | **22/22** |
| `node --test tools/*.test.mjs` (кроме `b3d.elastic-plane.test.mjs`) | 0 FAIL | **1059/1059** |
| `node tools/_e2e_all.mjs` | `ИТОГО: N ok, 0 FAIL` | **646 ok, 0 FAIL** (41 набор) |
| `npm run build` | код 0 | **0** |
| Мутация M1–M4 | 4/4 отбиты, откат по SHA-256 | **4/4**, SHA-256 совпал по 5 файлам |
| EOL (19 файлов) | конвенция проекта | **нарушений нет** |

Итерация A закрыта 2026-11-05. Побочная правка: `src/ui/theme.css` →
`.rcad-palette { bottom: 100px }` — палитра 2D уступает угол чипу «Скрипты»
(чужой файл `src/scripts/panel.js` не трогали); подробно — основная спека §72.4.

**Дальше по разбиению:** подпроект **B** (редактор профиля — спека и план), затем
подпроект **C** (переход 3D→2D поворотом проекции — спека и план).
