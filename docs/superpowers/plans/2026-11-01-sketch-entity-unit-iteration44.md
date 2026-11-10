# Итерация 44 — Сущность как единица: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Выделение в 2D-редакторе по умолчанию оперирует **единицей** (контур детали, операция, нарисованная цепочка), отдельные элементы и точки выбираются только по Ctrl+Shift; правка параметров операции доезжает до 3D; дорисованные сегменты присоединяются к выделенной сущности.

**Architecture:** Новое чистое ядро выбора — `src/sketch/selection.js` (единицы, элементы единицы, выбор рамкой по единицам). `ui.js` переводит точки клика и рамки на единицы, оставляя `state.sel` набором id элементов (все существующие инструменты продолжают работать). Правка параметров операции пишет в существующие карты правок `cutEdits`/`holeEdits`, которые `applyEdits()` переносит в выходную панель — это и устраняет потерю правки при «Применить». Новые элементы при активной операции получают `meta.role='cut'` + `meta.idx`, поэтому попадают в её траекторию.

**Tech Stack:** чистый ESM без `node:`-API (браузер + node-тесты), Three.js-канвас, `node:test` для юнитов, Playwright (`playwright-core` + локальный Chrome) для e2e, сборка `npm run build` (Vite).

**Спека:** `docs/superpowers/specs/2026-11-01-sketch-entity-unit-design.md` §1; основная спека §67.

## Global Constraints

- Язык кода, комментариев, документации, сообщений — **русский**.
- Формат `.b3d` / `model.xml` **не меняем**: операции пишем в `node.panel.cuts[]` / `node.panel.holes[]`.
- `src/entities.js` — **чужой файл (3D-сторона): НЕ изменять**, только импортировать.
- Репозиторий **не под git** — шага «commit» нет; запись ведётся в леджер `.superpowers/sdd/2026-10-23-sketch-rewrite/progress.md` и `AGENTS.md` (в Task 8).
- EOL: `src/sketch/ui.js` — **CRLF**; новые файлы (`src/sketch/selection.js`, `src/sketch/ui/sectionpreview.js`, тесты) — **LF**; спека и план — LF; леджер — **CRLF**.
- Правки в `src/` — точечные `edit` либо node-скрипты `tools/_patchNN.mjs` (инлайн `node -e` с записью файлов **заблокирован**). Скрипт обязан проверять `indexOf` и печатать «НЕ НАЙДЕНО» при промахе.
- `read` может показать устаревший текст файла — **точные строки для патчей сверять скриптом**.
- Удаление файлов — только через `mavis-trash` (`C:\Users\User\.minimax\bin\mavis-trash.cmd`, **абсолютные** пути, без `cd` в той же команде).
- Сборка: `npm --prefix $root run build`; e2e — на **собранной** версии: preview 5181, `$env:SKETCH_URL='http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top'`.
- Юниты: `node --test tools/*.test.mjs` — **исключить** `b3d.elastic-plane.test.mjs` (чужое падение, не чинить). Сводный e2e: `node tools/_e2e_all.mjs`.
- В 2D-режиме Escape закрывает редактор — для сброса инструмента `mode.setTool('select')`.
- Навигация: `view.zoom(f)` — **f > 1 отдаляет**.
- Порядок работы: `Set-Location -LiteralPath $root`, где `$root='E:\Работа\YandexDisk\Bazis8\Скрипты\Кабанизм\AGENTS\webviewer'`.

---

### Task 1: Ядро выбора — модуль `src/sketch/selection.js`

**Files:**
- Create: `src/sketch/selection.js` (LF)
- Test: `tools/sketch.selection.test.mjs` (LF)

**Interfaces:**
- Consumes: `chainFromEntity` из `src/sketch/opassign.js`; `normBox`, `entityBounds`, `entityHitsBox`, `xlineHitsBox` из `src/sketch/select.js` (домен рамки уже есть в проекте — дублировать нельзя).
- Produces:
  - `unitKeyOf(sk, e) → {kind:'contour'|'cut'|'hole'|'chain', key:string}`
  - `unitElements(sk, unit) → Array<entity>`
  - `unitOf(sk, e) → unit` (единица элемента)
  - `selectUnit(sk, state, unit) → void` (заполняет `state.sel`; ключи единиц выводятся на лету)
  - `selectElements(sk, state, ids) → void` (посегментный выбор)
  - `boxSelectUnits(sk, box, mode) → Array<entity>` (`mode: 'window'|'crossing'`)

- [ ] **Step 1: Написать падающий юнит-тест**

`tools/sketch.selection.test.mjs`:

```js
// Юнит-тесты итерации 44: единица выделения (контур / операция / цепочка).
import test from 'node:test';
import assert from 'node:assert/strict';
import { unitKeyOf, unitElements, unitOf, boxSelectUnits } from '../src/sketch/selection.js';
import * as M from '../src/sketch/model.js';

const sk = () => M.createSketch();

test('контур детали — единица', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 10, 0), c = M.addPoint(s, 10, 10), d = M.addPoint(s, 0, 10);
  M.addLine(s, a, b, { loop: 0 }); M.addLine(s, b, c, { loop: 0 });
  M.addLine(s, c, d, { loop: 0 }); M.addLine(s, d, a, { loop: 0 });
  const e0 = s.entities[1];
  assert.equal(unitKeyOf(s, e0).kind, 'contour');
  assert.equal(unitKeyOf(s, e0).key, 'contour:0');
  assert.equal(unitElements(s, unitOf(s, e0)).length, 4, 'весь контур — один элемент выбора');
});

test('операция — единица (роль важнее контура)', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 10, 0);
  /* профиль выборки приходит с role='cut' + loop:0 (opsToSketch) — роль впереди */
  M.addLine(s, a, b, { role: 'cut', idx: 3, seg: 0, loop: 0 });
  const e0 = s.entities[0];
  assert.equal(unitKeyOf(s, e0).kind, 'cut');
  assert.equal(unitKeyOf(s, e0).key, 'cut:3');
});

test('дорисованный в операцию сегмент — часть операции', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 10, 0);
  M.addLine(s, a, b, { role: 'cut', idx: 1, seg: 0 });
  const c = M.addPoint(s, 10, 5);
  M.addLine(s, b, c, { entityId: 'cut:1' });
  const ents = unitElements(s, unitOf(s, s.entities[1]));
  assert.equal(ents.length, 2, 'оба сегмента — одна операция');
});

test('свободная цепочка — единица', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 10, 0), c = M.addPoint(s, 10, 10);
  M.addLine(s, a, b); M.addLine(s, b, c);
  const u = unitOf(s, s.entities[0]);
  assert.equal(u.kind, 'chain');
  assert.equal(unitElements(s, u).length, 2, 'клик по звену — вся цепочка');
});

test('рамка по единицам: в окне — целиком, через — пересекает', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 100, 0), c = M.addPoint(s, 100, 100), d = M.addPoint(s, 0, 100);
  M.addLine(s, a, b, { loop: 0 }); M.addLine(s, b, c, { loop: 0 });
  M.addLine(s, c, d, { loop: 0 }); M.addLine(s, d, a, { loop: 0 });
  const inside = boxSelectUnits(s, { x0: -10, y0: -10, x1: 200, y1: 200 }, 'window');
  assert.equal(inside.length, 4, 'контур целиком в окне');
  const part = boxSelectUnits(s, { x0: 50, y0: -10, x1: 60, y1: 10 }, 'crossing');
  assert.equal(part.length, 4, 'через — единица пересекает рамку');
  const none = boxSelectUnits(s, { x0: 50, y0: -10, x1: 60, y1: 10 }, 'window');
  assert.equal(none.length, 0, 'в окне — единица не помещается');
});

test('рамка нормализуется: перевёрнутые углы дают тот же результат', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 100, 0);
  M.addLine(s, a, b, { loop: 0 });
  const norm = boxSelectUnits(s, { x0: 50, y0: -10, x1: 60, y1: 10 }, 'crossing');
  const rev = boxSelectUnits(s, { x0: 60, y0: 10, x1: 50, y1: -10 }, 'crossing');
  assert.equal(norm.length, 1, 'отрезок пересекает рамку');
  assert.equal(rev.length, 1, 'перевёрнутая рамка — тот же результат');
});

test('в окне — по габариту: окружность, торчащая за рамку, не выбрана', () => {
  const s = sk();
  const c = M.addPoint(s, 0, 0);
  M.addCircle(s, c, 50);
  const out = boxSelectUnits(s, { x0: -10, y0: -10, x1: 10, y1: 10 }, 'window');
  assert.equal(out.length, 0, 'окружность Ø100 не помещается в рамку 20×20');
});

test('элемент с миром операции (entityId) — часть операции', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 10, 0);
  M.addLine(s, a, b, { entityId: 'cut:2' });
  const u = unitKeyOf(s, s.entities[0]);
  assert.equal(u.kind, 'cut', 'мир-владелец cut:2 даёт операцию');
  assert.equal(u.key, 'cut:2');
});

test('сегмент, нарисованный в контур, выбирается отдельно от контура', () => {
  const s = sk();
  const a = M.addPoint(s, 0, 0), b = M.addPoint(s, 100, 0);
  M.addLine(s, a, b, { loop: 0 });
  const c = M.addPoint(s, 100, 0), d = M.addPoint(s, 100, 50);
  M.addLine(s, c, d, { entityId: 'contour:0' });
  const u = unitOf(s, s.entities[1]);
  assert.equal(u.kind, 'chain');
  assert.equal(unitElements(s, u).length, 1, 'ребро контура в цепочку не входит');
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node --test tools/sketch.selection.test.mjs`
Expected: FAIL — `Cannot find module '../src/sketch/selection.js'`.

- [ ] **Step 3: Создать модуль**

`src/sketch/selection.js`:

```js
// src/sketch/selection.js — ЕДИНИЦА ВЫДЕЛЕНИЯ (итерация 44).
//
// По умолчанию выделяется ЕДИНИЦА: контур детали, операция (паз/выборка/
// сверление) или нарисованная цепочка. Отдельные элементы и точки — только
// по Ctrl+Shift (режим «элементы»).
//
// Мир (worlds.js) отвечает за СКЛЕЙКУ точек, единица — за ВЫБОР: отрезок,
// нарисованный в контуре детали, склеивается с контуром по узлу, но
// ВЫБИРАЕТСЯ ОТДЕЛЬНО (иначе клик по нему выделял бы всю деталь).
//
// Геометрию рамки берём из src/sketch/select.js: там уже есть нормализация
// прямоугольника (углы приходят в любом порядке), точный габарит элемента
// и пересечение с рамкой («в окне» / «через»).
import { chainFromEntity } from './opassign.js';
import { normBox, entityBounds, entityHitsBox, xlineHitsBox } from './select.js';

/**
 * Ключ единицы элемента.
 *
 * Порядок ВАЖЕН: сначала РОЛЬ операции, потом мир-владелец 'cut:3' / 'hole:3'
 * (дорисованный сегмент), потом контур, иначе — цепочка построения.
 * Роль впереди контура: профиль выборки приходит с role='cut' + loop:0
 * (opsToSketch) — иначе профиль попал бы в контур детали.
 * Отличие от worlds.js → worldOf (там владелец впереди роли) — осознанное:
 * в единице выделения операция должна побеждать контур.
 *
 * @param {object} sk скетч
 * @param {object} e элемент
 * @returns {{kind:'contour'|'cut'|'hole'|'chain', key:string}|null}
 */
export function unitKeyOf(sk, e) {
  if (!e) return null;
  const m = e.meta || {};
  if (m.role === 'cut') return { kind: 'cut', key: 'cut:' + (m.idx != null ? m.idx : 0) };
  if (m.role === 'hole') return { kind: 'hole', key: 'hole:' + (m.idx != null ? m.idx : 0) };
  // дорисованный в операцию сегмент: мир задан entityId ('cut:3' / 'hole:3')
  const w = m.entityId ? String(m.entityId) : null;
  if (w && w.startsWith('cut:')) return { kind: 'cut', key: w };
  if (w && w.startsWith('hole:')) return { kind: 'hole', key: w };
  if (m.loop != null) return { kind: 'contour', key: 'contour:' + m.loop };
  return { kind: 'chain', key: 'chain:' + e.id };
}

/**
 * Единица элемента.
 * @returns {{kind:string, key:string, startId?:number}}
 */
export function unitOf(sk, e) {
  const u = unitKeyOf(sk, e);
  if (!u) return null;
  return u.kind === 'chain' ? { ...u, startId: e.id } : u;
}

/**
 * Элементы единицы.
 * @returns {Array<object>}
 */
export function unitElements(sk, unit) {
  if (!unit) return [];
  if (unit.kind === 'chain') {
    const startId = unit.startId != null ? unit.startId : +String(unit.key).split(':')[1];
    const e = sk.entities.find(x => x.id === startId);
    if (!e) return [];
    /* цепочка построения — только свои элементы: чужой мир (контур детали)
       в цепочку не входит, иначе клик по дорисованному в контур сегменту
       выделил бы весь контур */
    const group = buildGroupOf(e);
    return (chainFromEntity(sk, e) || [e]).filter(x => buildGroupOf(x) === group);
  }
  return sk.entities.filter(e => {
    const k = unitKeyOf(sk, e);
    return !!k && k.kind === unit.kind && k.key === unit.key;
  });
}

/**
 * Группа построения: элементы, нарисованные в одну сущность (entityId),
 * образуют цепочку; элементы контура (meta.loop) — отдельная группа.
 */
function buildGroupOf(e) {
  const m = (e && e.meta) || {};
  if (m.loop != null) return 'loop:' + m.loop;
  return m.entityId ? 'own:' + String(m.entityId) : 'free';
}

/**
 * Выделить единицу: все её элементы.
 *
 * Ключи единиц НЕ хранятся в state: они выводятся из state.sel на лету
 * (в ui.js — selUnitsNow()). Кэш расходился бы с выделением при любой
 * правке state.sel (Esc, Delete, «выделить всё») — источник истины один.
 *
 * @param {object} sk скетч
 * @param {object} state состояние редактора (state.sel)
 * @param {object} unit единица
 */
export function selectUnit(sk, state, unit) {
  const ents = unitElements(sk, unit);
  state.sel = new Set(ents.map(e => e.id));
  return state.sel;
}

/**
 * Выделить отдельные элементы (режим Ctrl+Shift).
 */
export function selectElements(sk, state, ids) {
  state.sel = new Set(ids || []);
  return state.sel;
}

/**
 * Отбор единиц рамкой.
 * @param {'window'|'crossing'} mode «в окне» / «через»
 * @returns {Array<object>} элементы выбранных единиц
 */
export function boxSelectUnits(sk, box, mode) {
  const b = normBox(box);
  const out = [];
  const seen = new Set();
  const done = new Set();
  for (const e of sk.entities) {
    const u = unitOf(sk, e);
    if (!u) continue;
    const id = u.kind + '|' + u.key;
    if (done.has(id)) continue;
    done.add(id);
    const ents = unitElements(sk, u);
    if (!ents.length) continue;
    /* «в окне» — единица целиком внутри; «через» — пересекает рамку */
    const ok = mode === 'window'
      ? ents.every(x => unitInside(sk, x, b))
      : ents.some(x => unitCrosses(sk, x, b));
    if (!ok) continue;
    for (const x of ents) {
      if (seen.has(x.id)) continue;
      seen.add(x.id);
      out.push(x);
    }
  }
  return out;
}

/**
 * «в окне» — габарит элемента целиком внутри рамки.
 * Бесконечная прямая в окно не помещается никогда (у неё нет габарита).
 */
function unitInside(sk, e, b) {
  if (e.type === 'xline') return false;
  const bb = entityBounds(sk, e);
  return !!bb && bb.x0 >= b.x0 && bb.x1 <= b.x1 && bb.y0 >= b.y0 && bb.y1 <= b.y1;
}

/**
 * «через» — элемент пересекает рамку либо лежит в ней целиком.
 * Прямая (xline) — только по пересечению (бесконечна, внутри не помещается).
 */
function unitCrosses(sk, e, b) {
  if (e.type === 'xline') return xlineHitsBox(sk, e, b);
  const bb = entityBounds(sk, e);
  const inside = !!bb && bb.x0 >= b.x0 && bb.x1 <= b.x1 && bb.y0 >= b.y0 && bb.y1 <= b.y1;
  return inside || entityHitsBox(sk, e, b);
}
```

- [ ] **Step 4: Прогнать тест**

Run: `node --test tools/sketch.selection.test.mjs`
Expected: PASS (9/9).

- [ ] **Step 5: Проверить сборку**

Run: `npm --prefix $root run build`
Expected: `✓ built in …`, ошибок нет.

---

### Task 2: Клик и рамка выделяют единицы (Ctrl+Shift — элементы)

**Files:**
- Modify: `src/sketch/ui.js` (CRLF) — состояние `state.selUnits` (~line 316), клик в инструменте «Выделение» (~lines 2462–2499), рамка (~lines 4883–4892)
- Test: `tools/sketch.entityunit.e2e.mjs` (LF, новый)

**Interfaces:**
- Consumes: `unitOf`, `unitElements`, `selectUnit`, `selectElements`, `boxSelectUnits` из `src/sketch/selection.js`.
- Produces: `state.selGranular` (bool — режим выделения: посегментно или по единицам) и ПРОИЗВОДНАЯ `selUnitsNow()` (Set строковых миров выделенных единиц). Кэша единиц нет: он расходился с `state.sel` при Esc/Delete/«выделить всё».

- [ ] **Step 1: Написать падающий e2e**

`tools/sketch.entityunit.e2e.mjs` (шаблон — как в `tools/sketch.entities.e2e.mjs`; ключевые проверки):

```js
/* e2e итерации 44: единица выделения (контур/операция/цепочка) + Ctrl+Shift. */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const EXE = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find(p => existsSync(p));
const URL_ = process.env.SKETCH_URL || 'http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top';
let pass = 0, fail = 0;
const check = (name, ok, info = '') => { ok ? pass++ : fail++; console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? '   :: ' + info : '')); };

const browser = await chromium.launch({ executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const pageErrors = [];
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 3).join(' | ')));
await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(700);

const proj = (x, y) => page.evaluate(([x, y]) => window.__viewer.sketchMode.view.project({ x, y }), [x, y]);
const clickM = async (x, y, opts = {}) => {
  const p = await proj(x, y);
  if (opts.shift) await page.keyboard.down('Shift');
  if (opts.ctrl) await page.keyboard.down('Control');
  await page.mouse.click(p.x, p.y);
  if (opts.ctrl) await page.keyboard.up('Control');
  if (opts.shift) await page.keyboard.up('Shift');
  await page.waitForTimeout(200);
};
const sel = () => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  return { ids: [...window.__viewer.sketchMode.selection], units: [...(window.__viewer.sketchMode.selUnits || [])] };
});
/* рабочее поле: отходим от детали, чтобы было где рисовать
   (как в tools/sketch.assign.e2e.mjs — zoom 2.5 + отход на 900 мм влево) */
await page.evaluate(() => window.__viewer.sketchMode.view.zoom(2.5));
await page.waitForTimeout(300);
const geo = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys) };
});
const BASE = { x: geo.x0 - 900, y: geo.y0 + 200 };
/* клик по цепочке — в середине ДЛИННОГО звена (150 мм от узлов): радиус
   привязки ≈ 72 мм, клик не должен притянуться к вершине */

/* рисуем цепочку из двух отрезков */
await page.click('.rcad-palette button[data-id="line"]');
await page.waitForTimeout(150);
await clickM(BASE.x, BASE.y);
await clickM(BASE.x + 300, BASE.y);
await page.click('.rcad-palette button[data-id="line"]');
await page.waitForTimeout(150);
await clickM(BASE.x + 300, BASE.y);
await clickM(BASE.x + 300, BASE.y + 300);
await page.waitForTimeout(300);

/* клик по среднему звену — вся цепочка */
await page.click('.rcad-palette button[data-id="select"]');
await page.waitForTimeout(150);
await clickM(BASE.x + 150, BASE.y);
let s1 = await sel();
check('клик по звену выделяет всю цепочку', s1.ids.length === 2, 'выделено: ' + s1.ids.length);

/* Ctrl+Shift — отдельный элемент */
await page.keyboard.down('Control'); await page.keyboard.down('Shift');
await page.mouse.click((await proj(BASE.x + 150, BASE.y)).x, (await proj(BASE.x + 150, BASE.y)).y);
await page.keyboard.up('Shift'); await page.keyboard.up('Control');
await page.waitForTimeout(250);
let s2 = await sel();
check('Ctrl+Shift выделяет отдельный элемент', s2.ids.length === 1, 'выделено: ' + s2.ids.length);

/* публичный API: вся единица выделена — ключ есть */
const unitAll = await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const s = m.sketch;
  const ids = s.entities.filter(e => e.meta && e.meta.loop === 0).map(e => e.id);
  if (!ids.length) return null;
  m.setSelection(ids);
  return { n: m.selection.length, units: m.selUnits() };
});
check('mode.selUnits(): выделена вся единица — ключ есть',
  unitAll && unitAll.units.indexOf('contour:0') >= 0, JSON.stringify(unitAll));

/* публичный API: выделена часть единицы — ключа нет */
const unitPart = await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const s = m.sketch;
  const one = s.entities.find(e => e.meta && e.meta.loop === 0);
  if (!one) return null;
  m.setSelection([one.id]);
  return { n: m.selection.length, units: m.selUnits() };
});
check('mode.selUnits(): выделена часть единицы — ключа нет',
  unitPart && unitPart.units.length === 0, JSON.stringify(unitPart));

/* ПЕРЕТАСКИВАНИЕ ТЕЛА ЕДИНИЦЫ: тянем звено цепочки — едет ВСЯ цепочка */
const farId = await page.evaluate(([x, y]) => {
  const s = window.__viewer.sketchMode.sketch;
  const p = s.points.find(q => Math.abs(q.x - x) < 0.5 && Math.abs(q.y - y) < 0.5);
  return p ? p.id : null;
}, [BASE.x + 300, BASE.y + 300]);
const farBefore = await page.evaluate(id => {
  const s = window.__viewer.sketchMode.sketch;
  const p = s.points.find(q => q.id === id);
  return p ? { x: p.x, y: p.y } : null;
}, farId);
const mid2 = await proj(BASE.x + 150, BASE.y);
await page.mouse.move(mid2.x, mid2.y);
await page.mouse.down();
await page.mouse.move(mid2.x + 30, mid2.y + 18, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(300);
const farAfter = await page.evaluate(id => {
  const s = window.__viewer.sketchMode.sketch;
  const p = s.points.find(q => q.id === id);
  return p ? { x: p.x, y: p.y } : null;
}, farId);
check('перетаскивание тела единицы двигает всю единицу',
  farId != null && farBefore && farAfter
    && (Math.abs(farAfter.x - farBefore.x) > 0.5 || Math.abs(farAfter.y - farBefore.y) > 0.5),
  'дальняя точка цепочки: ' + JSON.stringify(farAfter));

check('нет ошибок страницы', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
await browser.close();
console.log('\nИТОГО: ' + pass + ' ok, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
```

- [ ] **Step 2: Убедиться, что e2e падает**

Run: `node tools/sketch.entityunit.e2e.mjs`
Expected: FAIL — «клик по звену выделяет всю цепочку» (выделен 1 элемент).

- [ ] **Step 3: Добавить состояние и перевести клик**

В `src/sketch/ui.js` рядом с прочим `state` (искать `assign: null,` ~line 316) добавить:

```js
    selGranular: false,       // режим выделения: Ctrl+Shift — посегментно (итерация 44)
```

Импорт (рядом с прочими импортами `./worlds.js`):

```js
import { unitOf, unitElements, selectUnit, selectElements, boxSelectUnits } from './selection.js';
```

В клике инструмента «Выделение» (ветка `else if (e) {`, ~line 2481) заменить тело выбора:

```js
      } else if (e) {
        /* ВЫДЕЛЕНИЕ ПО ЕДИНИЦЕ (итерация 44): по умолчанию — вся сущность
           (контур/операция/цепочка); Ctrl+Shift — отдельный элемент. */
        const granular = ev.ctrlKey && ev.shiftKey;
        state.selGranular = granular;
        if (granular) {
          if (ev.ctrlKey && !ev.shiftKey) { state.sel.delete(e.id); refreshSelectionInfo(); draw(); return; }
          if (ev.shiftKey && !ev.ctrlKey) selectElements(sk, state, [...state.sel, e.id]);
          else selectElements(sk, state, [e.id]);
        } else {
          if (ev.ctrlKey) { state.sel.delete(e.id); refreshSelectionInfo(); draw(); return; }
          if (ev.shiftKey) {
            const u = unitOf(sk, e);
            for (const x of unitElements(sk, u)) state.sel.add(x.id);
          } else {
            selectUnit(sk, state, unitOf(sk, e));
          }
        }
        /* выбранный элемент задаёт активную сущность (мир): новые построения
           попадают в неё — контур детали, вырез или операцию */
        setActiveEntity(worldKeyOf(e));
        refreshSelectionInfo();
```

Ветку вершины (`if (pt) {`, ~line 2468) оставить как есть, но **перед** ней добавить режим: если не granular — выделяем единицу первого владельца:

```js
      if (pt) {
        const owners = sk.entities.filter(en => isSolid(en) && M.entityPoints(en).includes(pt.id));
        const granular = ev.ctrlKey && ev.shiftKey;
        state.selGranular = granular;
        if (!granular && owners.length) {
          selectUnit(sk, state, unitOf(sk, owners[0]));
        } else {
          const oid = owners.length ? owners[0].id : null;
          if (ev.ctrlKey) { if (oid != null) state.sel.delete(oid); refreshSelectionInfo(); draw(); return; }
          if (ev.shiftKey) { if (oid != null) state.sel.add(oid); }
          else { state.sel.clear(); for (const o of owners) state.sel.add(o.id); }
        }
        state.drag = {
          point: pt.id, start: raw, orig: [{ x: pt.x, y: pt.y }],
          grabOrig: { x: pt.x, y: pt.y }, stay0: snapPoints()
        };
        state.snapExclude = new Set([pt.id]);
```

Рамку (в `up`, ~lines 4883–4892) перевести на единицы:

```js
        } else {
          const a = project({ x: b.x0, y: b.y0 }), c = project({ x: b.x1, y: b.y1 });
          const mode = c.x >= a.x ? 'window' : 'crossing';
          /* Ctrl+Shift — рамка по элементам; иначе — по единицам (итерация 44) */
          const granular = !!(d.ctrl && d.shift);
          state.selGranular = granular;
          const ids = granular
            ? selectInBoxLocal(b, mode)
            : boxSelectUnits(sk, b, mode).filter(e => isSolid(e)).map(e => e.id);
          state.sel = applyBoxSelection(state.sel, ids, d.ctrl && !d.shift ? 'remove' : d.shift && !d.ctrl ? 'add' : 'replace');
        }
```

И добавить в публичный API `mode` (рядом с `selection:`):

```js
    selUnits: () => [...selUnitsNow()],
    selGranular: () => state.selGranular,
```

Ключи единиц ВЫВОДЯТСЯ из `state.sel` на лету — кэша нет (иначе он расходится с
выделением при Esc/Delete/«выделить всё»). Помощник в `ui.js`:

```js
  /**
   * Единицы текущего выделения — ключи миров выделенных сущностей.
   * Посегментный выбор (Ctrl+Shift) единиц не даёт: выбраны элементы.
   * Свободная цепочка единицей не считается — это набор рёбер
   * (в дереве «Сущности» у неё нет строки).
   * @returns {Set<string>}
   */
  function selUnitsNow() {
    if (state.selGranular) return new Set();
    const out = new Set();
    // группа: ключ единицы + все её элементы
    const groups = new Map();
    for (const e of sk.entities) {
      if (!state.sel.has(e.id)) continue;
      const u = unitOf(sk, e);
      if (!u || u.kind === 'chain') continue;
      const key = u.kind + '|' + u.key;
      let g = groups.get(key);
      if (!g) { g = { key: u.key, ids: new Set() }; groups.set(key, g); }
      for (const x of unitElements(sk, u)) g.ids.add(x.id);
    }
    // единица считается выделенной, только если выделены ВСЕ её элементы:
    // выделенное одно ребро контура — это ещё не контур
    for (const g of groups.values()) {
      let all = true;
      for (const id of g.ids) if (!state.sel.has(id)) { all = false; break; }
      if (all) out.add(g.key);
    }
    return out;
  }
```

`state.selGranular` ОБЯЗАН обнуляться везде, где выделение снимается или
заменяется (Esc, Delete, «Снять выделение», «выделить всё»): иначе подсказка
инструментов по рёбрам (задача 3) и подсветка единицы (задача 7) будут судить
о старом жесте.

- [ ] **Step 4: Перетаскивание тела единицы двигает всю единицу**

В `ui.js` (CRLF), ветка элемента (~line 2496), заменить:

```js
        const cp = (pid) => { const q = M.pointOf(sk, pid); return { x: q.x, y: q.y }; };
        const ids = e.type === 'line' ? [e.p1, e.p2] : [e.c];
        state.drag = { id: e.id, start: raw, ids, orig: ids.map(cp), stay0: snapPoints() };
```

на:

```js
        const cp = (pid) => { const q = M.pointOf(sk, pid); return { x: q.x, y: q.y }; };
        /* ТЕЛО ЕДИНИЦЫ (итерация 44): тянем элемент — едет вся единица
           (контур/операция целиком), как в CAD. Посегментно (Ctrl+Shift) —
           тянется только этот элемент. */
        const unit = unitOf(sk, e);
        /* вся единица, включая свободную цепочку: иначе цепочка деформировалась
           бы (двигалось бы одно звено, а дальний конец соседнего стоял бы) */
        const whole = !granular;
        const ids = whole
          ? [...new Set(unitElements(sk, unit).flatMap(x => M.entityPoints(x)))]
          : (e.type === 'line' ? [e.p1, e.p2] : [e.c]);
        state.drag = { id: e.id, start: raw, ids, orig: ids.map(cp), stay0: snapPoints() };
```

- [ ] **Step 5: Пересобрать и прогнать e2e**

Run: `npm --prefix $root run build` → `node tools/sketch.entityunit.e2e.mjs`
Expected: `ИТОГО: 6 ok, 0 FAIL` (2 базовые + перетаскивание единицы + 3 проверки публичного API).

- [ ] **Step 6: Юниты не сломались**

Run: `node --test tools/sketch.entities.test.mjs tools/sketch.assign.test.mjs tools/sketch.selection.test.mjs`
Expected: PASS.

---

### Task 3: Инструменты по рёбрам — только посегментное выделение

**Files:**
- Modify: `src/sketch/ui.js` (CRLF) — вход в инструменты «Обрезать», «Смещение», «Скругление», «Соединить»
- Test: `tools/sketch.entityunit.e2e.mjs` (доработка)

**Interfaces:**
- Consumes: `state.selGranular`, `unitOf`, `unitElements` (Task 2).
- Produces: единая проверка `granularSelection(sk) → boolean` — «выделены рёбра, а не единица».

- [ ] **Step 1: Дописать падающую проверку в e2e**

В `tools/sketch.entityunit.e2e.mjs` после проверки Ctrl+Shift добавить:

```js
/* 1) ПОСЕГМЕНТНОЕ выделение — подсказки нет (сначала: сообщение не должно
      содержать старую подсказку от предыдущих шагов) */
await page.keyboard.down('Control'); await page.keyboard.down('Shift');
await page.mouse.click((await proj(BASE.x + 150, BASE.y)).x, (await proj(BASE.x + 150, BASE.y)).y);
await page.keyboard.up('Shift'); await page.keyboard.up('Control');
await page.waitForTimeout(250);
const msgBefore = await page.textContent('.rcad-cmd-msg').catch(() => '');
await page.click('.rcad-palette button[data-id="trim"]');
await page.waitForTimeout(300);
const msgAfter = await page.textContent('.rcad-cmd-msg').catch(() => '');
check('при посегментном выделении подсказки нет',
  !(msgAfter || '').includes('Ctrl+Shift'), (msgAfter || '').slice(0, 80));

/* 2) выделена ЕДИНИЦА (контур детали) — подсказка есть.
      Сообщение должно ИЗМЕНИТЬСЯ и содержать 'Ctrl+Shift'. */
await page.click('.rcad-palette button[data-id="select"]');
await page.waitForTimeout(200);
await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const s = m.sketch;
  const ids = s.entities.filter(e => e.meta && e.meta.loop === 0).map(e => e.id);
  m.setSelection(ids);
});
const msgB2 = await page.textContent('.rcad-cmd-msg').catch(() => '');
await page.click('.rcad-palette button[data-id="trim"]');
await page.waitForTimeout(300);
const msgA2 = await page.textContent('.rcad-cmd-msg').catch(() => '');
check('инструмент по рёбрам подсказывает посегментный выбор',
  (msgA2 || '').includes('Ctrl+Shift') && msgA2 !== msgB2,
  'стало: ' + (msgA2 || '').slice(0, 60));
await page.click('.rcad-palette button[data-id="select"]');
```

Единица в сценарии — **контур детали**: он выделяется публичным `setSelection`
по всем элементам `meta.loop === 0`. Свободная цепочка единицей НЕ считается
(это набор рёбер), поэтому для неё подсказки нет — иначе подсказка врала бы.

- [ ] **Step 2: Убедиться, что проверка падает**

Run: `node tools/sketch.entityunit.e2e.mjs`
Expected: FAIL — сообщения нет (инструмент стартовал).

- [ ] **Step 3: Добавить проверку в ui.js**

Рядом с прочими помощниками выделения (например, после `selectedEntities()` ~line 6009) добавить:

```js
  /**
   * Выделены ли РЁБРА (а не единица)? Инструменты по рёбрам (обрезка, смещение,
   * скругление, соединение) работают только с посегментным выбором —
   * Ctrl+Shift (итерация 44).
   */
  function granularSelection() {
    if (!state.sel.size) return false;
    if (state.selGranular) return true;
    for (const e of sk.entities) {
      if (!state.sel.has(e.id)) continue;
      const u = unitOf(sk, e);
      if (!u) continue;
      if (u.kind === 'chain') return true;                   // цепочка — это рёбра
      const ents = unitElements(sk, u);
      if (ents.some(x => !state.sel.has(x.id))) return true; // выделена часть единицы
    }
    return false;
  }

```

Инструменты по рёбрам подбирают элементы **кликом** (`pickEntity`), а не из
выделения, — единица выделения им не мешает. Поэтому правило реализуется как
подсказка в командной строке.

Добавить в `ui.js` рядом с `selectedEntities()`:

```js
  /**
   * Текст подсказки инструментам по рёбрам (пусто, если подсказка не нужна).
   * Единица выделяется целиком — инструментам по рёбрам нужен посегментный выбор.
   */
  function edgesHintText() {
    if (!state.sel.size) return '';
    if (granularSelection()) return '';          // посегментный выбор — подсказка не нужна
    if (!selUnitsNow().size) return '';          // выделены элементы, а не целая единица
    return 'Выделите рёбра: Ctrl+Shift (единица выделяется целиком)';
  }

  /**
   * Показать подсказку. Сообщение идёт в КАНАЛ СООБЩЕНИЙ (.rcad-cmd-msg), а не
   * в подсказку шага (.rcad-cmd-prompt) — иначе её не видно и e2e её не находит.
   */
  function edgesHint() {
    const t = edgesHintText();
    if (t) toast(t, 'info');
  }
```

ГДЕ ВЫЗЫВАТЬ: пользователь жмёт кнопку палитры и **не кликает по холсту** —
значит, подсказка должна появиться при АКТИВАЦИИ инструмента, а не в ветке
инструмента внутри `downInner`. В `ui.js` функция `setTool(t, variantId)`
(~line 5476), сразу после `state.tool = t;`:

```js
    // инструменты по рёбрам работают с посегментным выбором (итерация 44)
    if (EDGE_TOOLS.has(t)) edgesHint();
```

и рядом со словарём названий инструментов (~line 2190):

```js
  // инструменты, работающие по РЁБРАМ: им нужен посегментный выбор (Ctrl+Shift).
  // «Смещение» (offset) сюда НЕ входит: оно выбирает КОНТУР целиком
  // (ui.js:2716-2735, loopsOf → индекс контура), а не рёбра.
  const EDGE_TOOLS = new Set(['join', 'trim', 'extend', 'fillet']);
```

Точные места в `ui.js` (ветка `downInner`) — для справки, актуальные строки:
join ~2570, trim ~2598, extend ~2624, fillet ~2760.

ОТДЕЛЬНО — путь «командная строка». `runCommand` (ui.js ~2266) вызывает
`setTool` (подсказка пишется в канал сообщений) и тут же тем же каналом пишет
«Команда: …» — подсказка затирается ещё до отрисовки. Поэтому в `runCommand`
сообщение о команде собирается С ТЕКСТОМ ПОДСКАЗКИ:

```js
    const hint = EDGE_TOOLS.has(t) ? edgesHintText() : '';
    cmdBar.setMessage('Команда: ' + cmd + (hint ? ' — ' + hint : ''));
```

(если `t` в `runCommand` называется иначе — используй фактическое имя
переменной инструмента; порядок: сначала вычислить `t`, потом сообщение).

- [ ] **Step 4: Пересобрать и прогнать e2e**

Run: `npm --prefix $root run build` → `node tools/sketch.entityunit.e2e.mjs`
Expected: `ИТОГО: 8 ok, 0 FAIL` (6 из задачи 2 + 2 проверки подсказки).

---

### Task 4: Правка параметров переживает «Применить»

**Files:**
- Modify: `src/sketch/ui.js` (CRLF) — `setOpParam()` (~lines 858–888), `applyEdits()` (~line 6145)
- Test: `tools/sketch.assign.test.mjs` (доработка) + e2e

**Interfaces:**
- Consumes: `applyParamTo` (итерация 43), карты `cutEdits` / `holeEdits`, `cutMetrics` и `resizeCut` из `src/panelops.js` (привязка сечения к грани).
- Produces: `setOpParam()` пишет `{ param, value, kind }` в `cutEdits[idx]` / `holeEdits[idx]`; `applyEdits()` вызывает `applyEditsToPanel(out, cutEdits, holeEdits, thick)` и переносит значения в выходную панель (толщина — параметром).

- [ ] **Step 1: Написать падающий юнит-тест**

В `tools/sketch.assign.test.mjs` добавить тест (чистая функция — вынести перенос в `src/sketch/opassign.js`):

```js
test('правка параметра переносится в выходную панель при «Применить»', () => {
  const rec = buildNewCut('fillet', { traj: null, thk: 16, side: 'top', params: { r: 5 } });
  const edits = {};
  const changed = applyParamEdit(rec, 'fillet', 'r', 10, 16, 2, edits);
  assert.equal(changed, true);
  assert.equal(rec.r, 10);
  assert.equal(edits[2].param, 'r', 'правка записана в карту правок');
  assert.equal(edits[2].value, 10);
  assert.equal(edits[2].params.r, 10, 'параметр лежит в карте параметров');
  // перенос в выходную панель — как в applyEdits()
  const out = { cuts: [buildNewCut('fillet', { traj: null, thk: 16, side: 'top', params: { r: 5 } })] };
  applyEditsToPanel(out, edits, {}, 16);
  assert.equal(out.cuts[0].r, 10, 'R10 доехал до панели');
  assert.ok(out.cuts[0].prof.elems.length === 3, 'сечение пересобрано');
});
```

- [ ] **Step 2: Убедиться, что тест падает**

Run: `node --test tools/sketch.assign.test.mjs`
Expected: FAIL — `applyParamEdit` не найден.

- [ ] **Step 3: Реализовать в `src/sketch/opassign.js` (LF)**

Добавить в конец файла:

```js
/**
 * Правка параметра операции — запись + карта правок.
 * Карта нужна, чтобы правка ПЕРЕЖИЛА «Применить»: applyEdits() собирает
 * выходную панель с принзипной копии node.panel (итерация 44).
 * @param {object} rec запись операции
 * @param {string} kind вид операции
 * @param {string} key параметр
 * @param {number|string} value значение
 * @param {number} thk толщина
 * @param {number} idx индекс операции
 * @param {object} edits карта правок (cutEdits / holeEdits)
 * @returns {boolean} записано ли
 */
export function applyParamEdit(rec, kind, key, value, thk, idx, edits) {
  const v = key === 'side' ? value : Number(value);
  if (key !== 'side' && !isFinite(v)) return false;
  if (!applyParamTo(rec, kind, key, v, thk)) return false;
  if (edits && idx != null) {
    /* ВСЕ параметры операции храним в карте params: одна запись на параметр
       затирала бы предыдущий (правка w, потом d — в модель уходило старое w). */
    const prev = edits[idx] || {};
    edits[idx] = {
      ...prev,
      param: key,
      value: v,
      kind,
      params: { ...(prev.params || {}), [key]: v },
    };
  }
  return true;
}

/**
 * Перенос карт правок в выходную панель (вызывается из applyEdits()).
 *
 * Вызывается ПОСЛЕ sketchToOps(): тот пересобирает профиль операции из
 * геометрии скетча, и без переноса правка параметра (R5 → R10) затиралась бы.
 * applyParamTo сам разбирает и 'side': для сверления это z/dz, для выборки
 * front/thick, для прочих — front.
 *
 * @param {object} panel выходная панель
 * @param {object} cutEdits правки операций
 * @param {object} holeEdits правки отверстий
 * @param {number} thk толщина детали (профиль пересобирается под неё)
 * @returns {object} та же панель
 */
export function applyEditsToPanel(panel, cutEdits, holeEdits, thk) {
  const t = Math.abs(Number(thk) || 16);
  for (const [i, ed] of Object.entries(cutEdits || {})) {
    const c = panel.cuts && panel.cuts[i];
    if (!c) continue;
    const params = ed.params || (ed.param ? { [ed.param]: ed.value } : null);
    if (!params) continue;
    /* сечение правили вручную — параметр его не перестраивает */
    if (ed.profEdited) continue;
    for (const [key, value] of Object.entries(params)) {
      if (ed.kind === 'slot' && (key === 'w' || key === 'd')) {
        /* прямоугольное сечение: перестраиваем С ПРИВЯЗКОЙ К ГРАНИ
           (resizeCut сохраняет грань и якорь по X) */
        if (key === 'w') c.w = Math.abs(value);
        if (key === 'd') c.d = Math.abs(value);
        resizeCut(c, t, c.w, c.d);
        continue;
      }
      const m = cutMetrics(c, t);        // привязка к грани ДО пересборки
      if (!applyParamTo(c, ed.kind || 'slot', key, value, t)) continue;
      if (m) placeProfileToFace(c, m, t);
    }
  }
  for (const [i, ed] of Object.entries(holeEdits || {})) {
    const h = panel.holes && panel.holes[i];
    if (!h) continue;
    const params = ed.params || (ed.param ? { [ed.param]: ed.value } : null);
    if (!params) continue;
    for (const [key, value] of Object.entries(params)) {
      applyParamTo(h, 'drill', key, value, t);
    }
  }
  return panel;
}

/**
 * Вернуть пересобранное сечение на ту же грань, что была до правки.
 *
 * Сечение строится канонически (у нижней или верхней грани), а операция может
 * быть на другой грани — без возврата паз «переезжает» на другую сторону
 * толщины (Базис: профиль живёт в prof, Y — координата толщины 0..thk).
 *
 * @param {object} cut запись операции
 * @param {object} m метрики ДО правки (cutMetrics)
 * @param {number} thk толщина
 */
function placeProfileToFace(cut, m, thk) {
  const prof = cut && cut.prof && cut.prof.elems;
  if (!prof || !prof.length) return;
  const bb = cutMetrics(cut, thk);
  if (!bb) return;
  const h = bb.y1 - bb.y0;
  let y0;
  if (m.face === 'high') y0 = m.thk - h;
  else if (m.face === 'low') y0 = 0;
  else if (m.face === 'mid') y0 = (m.y0 + m.y1) / 2 - h / 2;
  else return;                          // mill — сечение вне толщины, не трогаем
  const dy = y0 - bb.y0;
  const dx = m.x0 - bb.x0;
  if (!dy && !dx) return;
  for (const e of prof) {
    for (const q of [e.p1, e.p2, e.c]) { if (!q) continue; q.x += dx; q.y += dy; }
  }
}
```

- [ ] **Step 4: Подключить в `ui.js`**

В `setOpParam()` (CRLF, ~line 866) заменить вызов:

```js
    if (!applyParamTo(rec, op.kind, key, v, thick)) { fail('Параметр не применим'); return; }
```

на:

```js
    const edits = op.kind === 'drill' ? holeEdits : cutEdits;
    if (!applyParamEdit(rec, op.kind, key, v, thick, op.idx, edits)) { fail('Параметр не применим'); return; }
```

и добавить в импорт из `./opassign.js`: `applyParamEdit, applyEditsToPanel`.

В `applyEdits()` (CRLF, сейчас ~line 6265; перенос ставится ПОСЛЕ блока
`for (const [i, ed] of Object.entries(cutEdits))` — он переносит w/d и
пересобирает профиль через `resizeCut`) добавить перенос:

```js
    // ПРАВКА ПАРАМЕТРА ОПЕРАЦИИ ПЕРЕЖИЛА «ПРИМЕНИТЬ» (итерация 44): профиль
    // пересобирается из значения (R5 → R10), иначе sketchToOps затрёт правку
    // геометрией скетча.
    applyEditsToPanel(out, cutEdits, holeEdits, thick);
```

Порядок важен: `applyEditsToPanel` идёт после `sketchToOps` (ui.js:6295) —
иначе пересборка профиля из геометрии скетча затрёт правку.

Известное ограничение: если у одной операции правили сечение вручную
(`cutEdits[i].profEdited`) И затем меняли её параметр, последняя правка
побеждает — сечение пересобирается из параметра.

- [ ] **Step 5: Прогнать юнит и e2e**

Run: `node --test tools/sketch.assign.test.mjs` → Expected: PASS (19/19).
Run: `npm --prefix $root run build` → `node tools/sketch.assign.e2e.mjs` → Expected: `ИТОГО: 25 ok, 0 FAIL` (24 прежних + новая проверка «правка пережила Применить»).

Постоянная e2e-проверка (юнит не покрывает ui.js — а именно там правка терялась):
в `tools/sketch.assign.e2e.mjs` ПОСЛЕ нажатия «Применить» читать из МОДЕЛИ
(не из редактора) параметр операции и ГЕОМЕТРИЮ её сечения, и ждать, что оба
изменились. Существующий e2e после «Применить» проверяет только ЧИСЛО операций —
такая проверка прошла бы и при потере правки.

Ориентир (uid детали — как в существующем e2e; индекс операции — та, которую
правит сценарий):

```js
const applied = await page.evaluate(() => {
  const model = window.__viewer.model;
  const walk = n => { if (!n) return null; if (String(n.uid) === '577') return n; for (const c of (n.children || [])) { const r = walk(c); if (r) return r; } return null; };
  const n = walk(model && model.root);
  const cuts = (n && n.panel && n.panel.cuts) || [];
  const c = cuts[0];
  if (!c) return null;
  const pts = [];
  for (const e of (c.prof && c.prof.elems) || []) for (const q of [e.p1, e.p2, e.c]) if (q) pts.push(q);
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  return {
    w: c.w, d: c.d,
    profW: xs.length ? Math.max(...xs) - Math.min(...xs) : 0,
    profY: ys.length ? [Math.min(...ys), Math.max(...ys)] : null,
  };
});
check('правка параметра пережила «Применить»',
  applied && applied.w === 9 && Math.abs(applied.profW - 9) < 0.01, JSON.stringify(applied));
```

(подставь фактические значения параметра и индекс операции из сценария e2e;
если правится не ширина — проверяй соответствующий размер сечения).

---

### Task 5: Дорисовка сегментов в операцию

**Files:**
- Modify: `src/sketch/ui.js` (CRLF) — `curveMeta()` (~line 3327), создание элементов
- Test: `tools/sketch.entityunit.e2e.mjs` (доработка)

**Interfaces:**
- Consumes: `panel.cuts[]`, `state.activeEntity` ('cut:<i>'), `kindOfCut` из `src/entities.js`.
- Produces: `curveMeta()` возвращает `{role:'cut', idx, side, kind}` для активной операции.

- [ ] **Step 1: Дописать падающую проверку в e2e**

В `tools/sketch.entityunit.e2e.mjs` добавить:

```js
/* ДОРИСОВКА В ОПЕРАЦИЮ (итерация 44): активна операция → новый сегмент
   становится её частью (паз из 1 линии → паз из 2 линии). */
const cutSegs = () => page.evaluate(() => {
  const sk = window.__viewer.sketchMode.sketch;
  return sk.entities.filter(e => e.meta && e.meta.role === 'cut' && e.meta.idx === 0).length;
});
const segsBefore = await cutSegs();

/* активируем операцию (публичный API: так же, как клик по строке в дереве) */
await page.evaluate(() => window.__viewer.sketchMode.setActiveEntity('cut:0'));
/* рисуем линию рядом с операцией */
await page.click('.rcad-palette button[data-id="line"]');
await clickM(BASE.x + 150, BASE.y);
await clickM(BASE.x + 450, BASE.y);
await page.click('.rcad-palette button[data-id="select"]');
await page.waitForTimeout(300);

const segsAfter = await cutSegs();
check('дорисованный сегмент стал частью операции',
  segsAfter === segsBefore + 1, 'было ' + segsBefore + ', стало ' + segsAfter);
```

Проверка содержательная: без дорисовки в операцию нарисованный сегмент НЕ получает
`meta.role='cut'` (он остаётся свободной геометрией), и число элементов
операции не растёт.

- [ ] **Step 2: Убедиться, что проверка падает**

Run: `node tools/sketch.entityunit.e2e.mjs`
Expected: FAIL (дорисовка не попадает в операцию — сегментов столько же).

- [ ] **Step 3: Реализовать в `curveMeta()`**

`src/sketch/ui.js` (CRLF), функция `curveMeta()` (~line 3327):

```js
  function curveMeta() {
    if (state.lineType === 'aux') return { aux: true };
    if (state.lineType === 'center') return { aux: true, centerline: true };
    /* ДОРИСОВКА В ОПЕРАЦИЮ (итерация 44): если активна сущность-операция,
       новый сегмент становится её частью (паз из 1 линии → паз из 2). */
    const m = /^cut:(\d+)$/.exec(state.activeEntity || '');
    if (m) {
      const idx = +m[1];
      const rec = (panel.cuts || [])[idx];
      if (rec) {
        const kind = kindOfCut(rec);
        const side = rec.front ? 'top' : 'bottom';
        return { role: 'cut', idx, side, kind, seg: segOfCut(idx) };
      }
    }
    return null;
  }
```

и добавить помощник (рядом):

```js
  /** Порядковый номер сегмента в траектории операции (для meta.seg). */
  function segOfCut(idx) {
    const ents = sk.entities.filter(e => e.meta && e.meta.role === 'cut' && e.meta.idx === idx);
    return ents.length;
  }
```

Для выборки (`kind === 'pocket'`) добавить `loop: 0` в meta — чтобы дорисованные элементы стали **профилем**:

```js
        return { role: 'cut', idx, side, kind, seg: segOfCut(idx), ...(kind === 'pocket' ? { loop: 0 } : {}) };
```

- [ ] **Step 4: Выборка требует замкнутого контура**

В `ui.js` (CRLF), функция `commitAssign()` (~line 818), в ветке вида `pocket`
перед `buildNewCut` добавить проверку:

```js
    if (kind === 'pocket' && A.geom !== 'closed') {
      fail('Выборка требует замкнутого контура');
      return;
    }
```

(иначе дорисованный незамкнутый контур станет «выборкой» без области.)

- [ ] **Step 5: Дописать проверку в e2e и прогнать**

В e2e после создания цепочки из двух отрезков добавить: назначить цепочку прямой паз (через инструмент назначения), затем дорисовать третий отрезок при активной операции и проверить, что `panel.cuts[idx].traj.elems.length` вырос на 1.

Run: `npm --prefix $root run build` → `node tools/sketch.entityunit.e2e.mjs`
Expected: PASS.

---

### Task 6: Превью сечения операции

**Files:**
- Create: `src/sketch/ui/sectionpreview.js` (LF)
- Modify: `src/sketch/ui/entitiespanel.js` (LF) — блок «Параметры: <операция»
- Test: `tools/sketch.entityunit.e2e.mjs` (доработка — пиксельная проверка)

**Interfaces:**
- Consumes: `op.prof` / `op.traj` (элементы профиля), `thick`.
- Produces: `drawSection(canvas, elems, thk, opts)` — рисует профиль в локальной СК (X поперёк, Y по толщине).

- [ ] **Step 1: Создать модуль**

`src/sketch/ui/sectionpreview.js`:

```js
// src/sketch/ui/sectionpreview.js — ПРЕВЬЮ СЕЧЕНИЯ операции.
//
// Сечение (прямоугольник паза, треугольник скоса, четверть-круг скругления)
// задано в локальной СК: X поперёк, Y по толщине. Рисуем его маленьким
// холстом, чтобы правка параметров (R5 → R10) была видна сразу.
const BG = '#12161c';
const INK = '#e8eef6';
const PLATE = '#3d4653';

/**
 * Нарисовать сечение.
 * @param {HTMLCanvasElement} canvas холст
 * @param {Array} elems элементы профиля ({t:'line'|'arc', p1,p2,c,r})
 * @param {number} thk толщина плиты (для фона)
 */
export function drawSection(canvas, elems, thk, opts = {}) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, w, h);
  const list = flatten(elems);
  if (!list.length) return;
  const bb = bounds(list);
  const pad = 10;
  const sx = (w - 2 * pad) / Math.max(1e-6, bb.w);
  const sy = (h - 2 * pad) / Math.max(1e-6, bb.h);
  const s = Math.min(sx, sy);
  const ox = pad + ((w - 2 * pad) - bb.w * s) / 2;
  const oy = h - pad - ((h - 2 * pad) - bb.h * s) / 2;   // Y вверх
  const X = x => ox + (x - bb.x0) * s;
  const Y = y => oy - (y - bb.y0) * s;
  /* плита — серым */
  ctx.fillStyle = PLATE;
  ctx.globalAlpha = 0.25;
  ctx.fillRect(X(0), Y(thk), (bb.x1 - bb.x0) * s, thk * s);
  ctx.globalAlpha = 1;
  /* сечение */
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (const e of list) {
    if (e.t === 'line') { ctx.moveTo(X(e.p1.x), Y(e.p1.y)); ctx.lineTo(X(e.p2.x), Y(e.p2.y)); }
    else if (e.t === 'arc') {
      const a0 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
      const a1 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
      ctx.moveTo(X(e.c.x + e.r * Math.cos(a0)), Y(e.c.y + e.r * Math.sin(a0)));
      ctx.arc(X(e.c.x), Y(e.c.y), e.r * s, -a0, -a1, e.dir !== false);
    }
  }
  ctx.stroke();
}

/** Развернуть контур в плоский список элементов. */
function flatten(elems) {
  const out = [];
  const push = c => {
    if (!c) return;
    if (c.t === 'list') (c.elems || []).forEach(push);
    else if (c.elems) (c.elems || []).forEach(push);
    else out.push(c);
  };
  push(elems);
  return out;
}

/** Габарит списка элементов. */
function bounds(list) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = p => { if (!p) return; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); };
  for (const e of list) {
    if (e.t === 'line') { take(e.p1); take(e.p2); }
    else if (e.t === 'arc') { take(e.c); take(e.p1); take(e.p2); }
    else if (e.t === 'circle') { take(e.c); }
  }
  if (!isFinite(x0)) return { x0: 0, y0: 0, x1: 1, y1: 1, w: 1, h: 1 };
  return { x0, y0, x1, y1, w: Math.max(1e-6, x1 - x0), h: Math.max(1e-6, y1 - y0) };
}
```

- [ ] **Step 2: Показать превью в панели «Сущности»**

В `ui.js` (CRLF) расширить `activeOpInfo()` (~line 838) — вернуть профиль
операции и толщину:

```js
    const c = (panel.cuts || [])[i];
    if (!c) return null;
    const kind = kindOfCut(c);
    const p = paramsOfKind(kind, c, thick);
    const src = c.prof && c.prof.elems ? c.prof : (c.traj && c.traj.elems ? c.traj : null);
    return { kind, title: kindLabel(kind), idx: i, fields: paramFields(kind, p, thick),
             profile: src, thick };
```

В `src/sketch/ui/entitiespanel.js` (LF) в блоке параметров (конец функции,
~line 141) после полей добавить холст:

```js
  const op = ctx.activeOp ? ctx.activeOp() : null;
  if (op) {
    box.appendChild(head('Параметры: ' + op.title));
    const box2 = el('div', 'rcad-tree');
    for (const f of op.fields) box2.appendChild(paramRow(f, ctx));
    /* ПРЕВЬЮ СЕЧЕНИЯ (итерация 44): сечение видно, когда правишь параметр */
    if (op.profile && op.profile.length) {
      const cv = document.createElement('canvas');
      cv.width = 180; cv.height = 90;
      cv.className = 'rcad-tree-section';
      box2.appendChild(cv);
      drawSection(cv, op.profile, op.thick || (ctx.thick || 16));
    }
    box.appendChild(box2);
  }
```

и импорт `import { drawSection } from './sectionpreview.js';` в начало файла.

- [ ] **Step 3: Пересобрать и проверить пиксели**

Добавить в e2e:

```js
/* превью сечения нарисовано */
const px = await page.evaluate(() => {
  const cv = document.querySelector('.rcad-tree-section');
  if (!cv) return null;
  const c = cv.getContext('2d');
  const d = c.getImageData(0, 0, cv.width, cv.height).data;
  let light = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] > 120 && d[i + 1] > 120) light++;
  return light;
});
check('превью сечения отрисовано', px != null && px > 20, 'светлых пикселей: ' + px);
```

Run: `npm --prefix $root run build` → `node tools/sketch.entityunit.e2e.mjs`
Expected: PASS.

- [ ] **Step 4: Стиль**

В `src/ui/theme.css` (LF) добавить:

```css
.rcad-tree-section {
  display: block;
  margin: 6px 0 2px;
  border: 1px solid #2b3340;
  border-radius: 4px;
  background: #12161c;
}
```

---

### Task 7: Подсветка единицы на холсте и в дереве

**Files:**
- Modify: `src/sketch/ui.js` (CRLF) — подсветка выделенных элементов при отрисовке, API `selectUnit` наружу
- Modify: `src/sketch/ui/entitiespanel.js` (LF) — подсветка строки выделенной единицы
- Test: `tools/sketch.entityunit.e2e.mjs` (доработка)

**Interfaces:**
- Consumes: `state.selUnits` (Task 2), `unitKeyOf` (Task 1).
- Produces: публичный `mode.selectUnitByKey(key)`; подсветка строки дерева по `state.selUnits`.

- [ ] **Step 1: Дописать проверку в e2e**

```js
/* «выделить сущность» из API подсвечивает на холсте */
const selUnit = await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const s = m.sketch;
  const e = s.entities.find(x => x.meta && x.meta.role === 'cut');
  if (!e) return null;
  m.selectUnitByKey('cut:' + e.meta.idx);
  return { n: m.selection.length, units: m.selUnits() };
});
check('выделение сущности выбирает все её элементы',
  selUnit && selUnit.n >= 1 && selUnit.units.length === 1, JSON.stringify(selUnit));
```

- [ ] **Step 2: Реализовать в ui.js**

В публичный API `mode` (рядом с `selection:`) добавить:

```js
    selUnits: () => [...state.selUnits],
    /** Выделить единицу по ключу мира ('cut:3', 'contour:0'). */
    selectUnitByKey: key => {
      const e = sk.entities.find(x => unitKeyOf(sk, x).key === key);
      if (!e) return 0;
      selectUnit(sk, state, unitOf(sk, e));
      draw(); refreshPanel();
      return state.sel.size;
    },
```

и в импорт из `./selection.js` добавить `unitKeyOf`.

Подсветка на холсте — в функции отрисовки выделения (искать место, где рисуется выбранный элемент; обычно `drawSelection`/`isSel`): элемент считается выбранным, если `state.sel.has(e.id)` **или** его единица в `state.selUnits`:

```js
  /** Выбран ли элемент (единица целиком или посегментно). */
  function isSelected(e) {
    if (state.sel.has(e.id)) return true;
    const units = selUnitsNow();
    if (units.size) return units.has(unitKeyOf(sk, e).key);
    return false;
  }
```

- [ ] **Step 3: Подсветка строки дерева**

В `ui.js` (CRLF) в `panelCtx()` (~line 890) добавить в контекст:

```js
      sel: [...state.sel],
      selUnits: () => [...selUnitsNow()],
```

В `src/sketch/ui/entitiespanel.js` (LF) считать строку выделенной, если её
world-ключ входит в `ctx.selUnits()`:

```js
  const selUnits = ctx.selUnits ? ctx.selUnits() : [];
  const isSel = id => selUnits.indexOf(id) >= 0;
```

и в местах построения строк (контур ~line 107, вырезы ~line 112, элементы
операций ~line 135) активность считать как
`isSel(t.contour.id) || active === t.contour.id` — то же для вырезов и
элементов операций.

- [ ] **Step 4: Пересобрать и прогнать**

Run: `npm --prefix $root run build` → `node tools/sketch.entityunit.e2e.mjs`
Expected: PASS.

---

### Task 8: Регрессия и документация

**Files:**
- Modify: `docs/superpowers/specs/2026-10-23-sketch-editor-rewrite-design.md` — §68
- Modify: `.superpowers/sdd/2026-10-23-sketch-rewrite/progress.md` — «Итерация 44»
- Modify: `AGENTS.md` — §45

**Interfaces:**
- Consumes: всё, что сделано в Tasks 1–7.
- Produces: закрытая итерация 44.

- [ ] **Step 1: Полная регрессия юнитов**

Run:
```powershell
$files = Get-ChildItem (Join-Path $root 'tools') -Filter '*.test.mjs' | Where-Object { $_.Name -ne 'b3d.elastic-plane.test.mjs' } | ForEach-Object { $_.FullName }
node --test $files
```
Expected: все PASS, 0 fail.

- [ ] **Step 2: Сводный e2e**

Run: `$env:SKETCH_URL='http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top'; node tools/_e2e_all.mjs`
Expected: `ИТОГО: N ok, 0 FAIL` (N = 415 + число новых проверок).

- [ ] **Step 3: Спека §68**

Дописать в основную спеку раздел:

```markdown
## 68. Итерация 44 — сущность как единица (2026-11-01)

**Единица выделения = сущность.** `src/sketch/selection.js`: `unitKeyOf`,
`unitElements`, `unitOf`, `selectUnit`, `selectElements`, `boxSelectUnits`.
По умолчанию клик выделяет контур детали, операцию или нарисованную цепочку;
Ctrl+Shift — отдельные элементы и точки (в том числе рамкой). Инструменты по
рёбрам (обрезка, смещение, скругление, соединение) работают только с
посегментным выделением.

**Правка параметров переживает «Применить»:** `applyEdits()` собирает
выходную панель с принзипной копии `node.panel`, поэтому изменения пишутся в
карты `cutEdits`/`holeEdits` (`applyParamEdit`, `applyEditsToPanel`).

**Дорисовка в операцию:** новые элементы при активной операции получают
`meta.role='cut'` + `meta.idx` → попадают в её траекторию.

**Превью сечения** операции рисуется в блоке параметров панели «Сущности»
(`src/sketch/ui/sectionpreview.js`).
```

- [ ] **Step 4: Леджер и AGENTS.md**

В леджер — запись «Итерация 44 — сущность как единица» (что сделано, что
закрыто, числа проверок). В `AGENTS.md` — раздел §45 с тем же содержанием
(коротко).

- [ ] **Step 5: Чистка временных файлов**

Удалить через `mavis-trash` (абсолютные пути, без `cd` в той же команде):
все `tools/_patch44*.mjs`, `tools/_probe44*.mjs`, `tools/_plan44*.mjs`,
`tools/_check44*.mjs`, промежуточные `tools/_doc44*.mjs`.

Проверка: `Get-ChildItem tools -File | Where-Object { $_.Name -like '_*' }` — остаться должен только `tools/_e2e_all.mjs`.

---

## Критерии приёмки итерации 44

1. Клик по ребру контура выделяет **весь контур**; Ctrl+Shift — один элемент.
2. Рамка без модификаторов выделяет единицы; Ctrl+Shift+рамка — элементы.
3. Инструмент по рёбрам при единичном выделении не стартует, выдаёт подсказку.
4. Правка параметра (R5 → R10) переживает «Применить» и доезжает до 3D.
5. Дорисованный сегмент попадает в траекторию операции (паз из 2 линий).
6. Превью сечения нарисовано и меняется при правке параметра.
7. «Выделить сущность» подсвечивает её на холсте и в дереве.
8. Юниты — 0 fail; сводный e2e — 0 FAIL; сборка без ошибок.
