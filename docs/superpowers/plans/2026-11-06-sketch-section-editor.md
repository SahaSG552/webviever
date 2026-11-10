# Редактор сечения (профиля) паза в 2D-редакторе — план реализации

> **Для агентных исполнителей:** обязательный под-скилл: `superpowers:executing-plans`
> (пошагово, с контрольными точками) или `superpowers:subagent-driven-development`.
> Шаги отмечаются чекбоксами (`- [ ]`).

**Цель:** дать пользователю 2D-редактора собственный редактор сечения паза — панель
справа, где сечение рисуется в своей системе координат (поперёк траектории ×
по толщине) рядом с видимым материалом, и записывается в модель существующим путём
карты правок.

**Архитектура:** новый изолированный модуль `src/sketch/section-editor.js` поверх
общего ядра (`model.js`, `families.js`, `arc3.js`, `snap.js`, `TOOL_INFO`,
`createPalette`). `src/sketch/ui.js` — монолит, второй экземпляр редактора детали
из него не сделать, поэтому редактор сечения отдельный, а палитра — одна общая:
инструменты выбираются в ней, а цель («Деталь» / «Сечение») переключается
последним кликом. Запись — существующим путём: карта правок
`{profEdited, profElems, profCc, w, d}` → `applyEdits` (`ui.js:7207`), вместе с
гейтом стороны итерации A.

**Технологии:** ES-модули без сборки, Canvas 2D, `node:test` (юниты),
Playwright + локальный Chrome (e2e), `npm run build` (Vite).

---

## Глобальные ограничения

- Язык кода, комментариев, документации — **русский**.
- **Репозиторий не под git.** «Коммит» = строка в леджере:
  `node tools/_ledger.mjs <root> '2026-11-06-sketch-section-editor-iterationB' "<строка>"`.
- **EOL (перевод строки) — строго:**
  - `src/sketch/ui.js` — **CRLF**;
  - `src/sketch/{side,ops,worlds,holetable,opassign}.js`, `src/sketch/ui/*.js`,
    `src/ui/theme.css`, `tools/*`, спеки/планы/docs/AGENTS.md — **LF**;
  - новый `src/sketch/section-editor.js` — **LF**;
  - леджеры — **CRLF**.
- **Удаление файлов — только через `mavis-trash`:**
  `& 'C:\Users\User\.minimax\bin\mavis-trash.cmd' -- "<абсолютный путь>"`.
  `Remove-Item` / `rm` / `Set-Content` заблокированы политикой.
- **Правки в `src/`** — точечные `edit` либо node-скрипты `tools/_patchNN*.mjs`
  с обязательной проверкой `indexOf` до записи. Инлайн `node -e` с записью
  файлов запрещён.
- **Формат `.b3d` / `model.xml` не меняем.** Атрибут `layer` в `<butt>` не вводим.
- **Границы:** 3D-сторона (`src/main.js`, `src/tree.js`, `src/part-drawing-mode.js`,
  `src/brep-worker.js`) — не трогаем. 2D-сторона — `src/sketch/*`, `src/draw/*`,
  `src/entities.js`, `src/panels.js`.
- **Чужое не трогаем:** `src/scripts/panel.js` (чип «Скрипты»), чужие временные
  пробы в `tools/` (`_probe_overlay.mjs`, `_probe_panels.mjs`, `_probe_profile3d.mjs`).
- **Правило стороны (итерация A) не обходим:** чужая сторона — только просмотр,
  запись в модель не идёт (`src/sketch/side.js → sideState`).
- Параллельно в том же workspace работают другие сессии — их файлы не трогаем,
  счётчики юнитов в отчётах могут плавать.

## Спецификация

`docs/superpowers/specs/2026-11-06-sketch-section-editor-design.md` (утверждена
пользователем 2026-11-06). Ссылки ниже — на её разделы.

---

## Карта файлов

| файл | действие | ответственность |
|---|---|---|
| `src/sketch/section-editor.js` | **новый** | редактор сечения: чистая геометрия перевода СК + интерактивный чертёж (модель, проекция, рендер, инструменты, выбор узлов) |
| `src/sketch/opassign.js` | изменить | путь записи: `resolveSection` / `applySectionTo` / `applySectionEdit` — без привязки к началу (`keep`) и финальная посадка на грань (`final`); `applyEditsToPanel` — уважать `profFinal` |
| `src/sketch/ui.js` | изменить | док-панель `sk-section`, кнопка «Сечение…», цель (target) и маршрутизация палитры, автооткрытие при смене вида операции, запись сечения в карту правок |
| `src/sketch/ui/panels.js` | изменить | мини-вид сечения → кнопка «Сечение…»; убрать неиспользуемый импорт `createSectionView` (стр. 2) |
| `src/sketch/ui/entitiespanel.js` | изменить | кнопка «Сечение…» в блоке параметров активной операции |
| `src/sketch/ui/section.js` | **удалить** | старый мини-вид сечения (заменён редактором) |
| `src/ui/theme.css` | изменить | стили панели сечения (вместо `.rcad-section*`) |
| `tools/sketch.section.test.mjs` | **новый** | юниты перевода СК, контура, габарита, пути записи |
| `tools/sketch.section.e2e.mjs` | **новый** | e2e редактора сечения |
| `docs/agents/cuts.md` | изменить | раздел «Редактор сечения» |
| `AGENTS.md` | изменить | правило «сечение рисуется в панели сечения; точки вне материала допустимы» |
| `docs/superpowers/specs/2026-10-23-sketch-editor-rewrite-design.md` | изменить | §73 — итог подпроекта B |

### Ключевые решения (зафиксированы здесь, чтобы задачи не расходились)

1. **СК редактора = канон операции.** X — поперёк траектории (`0` — линия
   траектории, вправо — плюс); Y — глубина от грани (`0` — грань, вглубь материала;
   **на экране Y вниз**). Полоса материала `0…thk` — фон.
2. **Перевод модель ↔ редактор — одно отражение** `Y → thk − Y`
   (`mirrorProfileY` из `src/profiles.js:259`), то есть инволюция:
   `mirrorForFace(prof, front, thk)`. Для нижней грани (`front=0`) — без
   отражения, для верхней (`front=1`) — с отражением. Отражение меняет и знак
   обхода (`ccw`), и направление дуг — как в эталоне Базиса
   (`front="1" → prof ccw="0"`, `front="0" → ccw="1"`).
3. **Позиция по X не теряется.** Существующий `resolveSection` привязывает сечение
   к началу (`anchorProfile`) — ради этого и затевался редактор. Поэтому путь
   записи получает флаг `keep`: привязки нет, `X` остаётся как нарисовано.
4. **Точки вне полосы материала разрешены** (решение пользователя №2): ничего не
   обрезается, профиль символичен. Побочный эффект известен и будет записан в
   документацию: сечение, вышедшее за полосу, 3D трактует как **профиль фрезы**
   (`src/brep-worker.js:123 cutterBBox` — верх профиля на грани, кончик вглубь).
5. **`off` у профильных пазов остаётся `0`** — 3D-сборка его не читает
   (`src/brep-worker.js` — поля `off` нет), позиция живёт в X координат `prof`.
6. **Секция в карте правок — финальная** (уже посажена на грань операции).
   Флаг `profFinal` запрещает `applyEditsToPanel` двигать её ещё раз при смене
   грани. Без этого флага сечение, вышедшее за толщину, зеркалилось бы дважды.
7. **Палитра одна** (левая). В режиме сечения работают только «Геометрия» и
   «Выбор»; остальные кнопки гасятся через `palette.setEnabled`
   (`src/sketch/ui/palette.js:107`).
8. **Цель показывается в командной строке 2D-режима** (`cmd.set(null, …)`) и в
   шапке панели сечения. Отклонение от буквы спеки §4.4 (`#stHint`): `#stHint`
   принадлежит 3D-режиму и перезаписывается тостами, в 2D-режиме надёжнее
   командная строка.
9. **Дополнение к спеке §4.1:** в панели сечения есть строка параметров
   **инструмента** (R, W, H и т. п.) — без неё «те же инструменты, что в чертеже»
   (§4.3) неприменимы: в чертеже эти числа живут в панели параметров команды.
10. **Новый «паз с профилем»:** при выборе вида операции редактор сечения
    открывается сразу в режиме **pending** (операции ещё нет). Нарисованное
    сечение применяется при создании операции (`commitAssign`).

---

## Задача 1: чистая геометрия сечения (перевод СК, контур, габарит, смещение)

**Файлы:**
- Создать: `src/sketch/section-editor.js` (только чистые функции, без DOM)
- Создать: `tools/sketch.section.test.mjs`

**Интерфейсы (产出):**
- `sectionToEditor(prof, front, thk)` → `{ccw, elems} | null` — модель → редактор.
- `sectionFromEditor(prof, front, thk)` → `{ccw, elems} | null` — редактор → модель.
- `mirrorForFace(prof, front, thk)` → `{ccw, elems} | null` — общее отражение.
- `contourFromSketch(sk, ents)` → `{ccw, elems} | null` — контур из нарисованного.
- `sectionBoundsOf(prof)` → `{x0,y0,x1,y1,w,h} | null` — габарит по реальному обходу дуг.
- `offsetContourX(prof, dx)` → `{ccw, elems}` — сдвиг по X (смещение от траектории).

- [ ] **Шаг 1: написать падающий юнит**

`tools/sketch.section.test.mjs`:

```js
// Юнит-тесты подпроекта B: редактор сечения (профиля) паза.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mirrorForFace, sectionToEditor, sectionFromEditor,
  contourFromSketch, sectionBoundsOf, offsetContourX
} from '../src/sketch/section-editor.js';
import { createSketch, addPoint, addLine, addArc } from '../src/sketch/model.js';
import { arcThrough3 } from '../src/sketch/arc3.js';
import { slotStadium } from '../src/sketch/families.js';

const rect = (x0, y0, x1, y1) => ({
  ccw: true,
  elems: [
    { t: 'line', p1: { x: x0, y: y0 }, p2: { x: x1, y: y0 } },
    { t: 'line', p1: { x: x1, y: y0 }, p2: { x: x1, y: y1 } },
    { t: 'line', p1: { x: x1, y: y1 }, p2: { x: x0, y: y1 } },
    { t: 'line', p1: { x: x0, y: y1 }, p2: { x: x0, y: y0 } }
  ]
});

test('перевод модель→редактор: нижняя грань — как есть', () => {
  const p = rect(0, 0, 10, 6);
  const e = sectionToEditor(p, 0, 16);
  assert.equal(e.elems.length, 4);
  assert.deepEqual(e.elems[0].p1, { x: 0, y: 0 });
  assert.deepEqual(e.elems[2].p2, { x: 0, y: 6 });
});

test('перевод модель→редактор: верхняя грань — зеркало относительно середины толщины', () => {
  const p = rect(0, 10, 10, 16);          // модель: сечение у HighZ
  const e = sectionToEditor(p, 1, 16);
  assert.deepEqual(e.elems[0].p1, { x: 0, y: 6 });   // 16 − 10
  assert.deepEqual(e.elems[2].p2, { x: 0, y: 0 });   // 16 − 16
  assert.equal(e.ccw, false);                        // знак обхода меняется
});

test('перевод редактор→модель — обратное отражение (round-trip)', () => {
  const p = rect(0, 0, 10, 6);
  const back = sectionFromEditor(sectionToEditor(p, 1, 16), 1, 16);
  assert.deepEqual(back.elems.map(e => [e.p1.x, e.p1.y]),
    p.elems.map(e => [e.p1.x, e.p1.y]));
  assert.equal(back.ccw, p.ccw);
});

test('перевод сохраняет позицию по X (смещение от траектории)', () => {
  const p = rect(7, 0, 17, 6);
  const e = sectionToEditor(p, 0, 16);
  assert.equal(e.elems[0].p1.x, 7);
  assert.equal(e.elems[0].p2.x, 17);
});

test('смещение по X сдвигает контур, не меняя габарит', () => {
  const p = rect(0, 0, 10, 6);
  const m = offsetContourX(p, 3);
  assert.equal(m.elems[0].p1.x, 3);
  assert.equal(m.elems[0].p2.x, 13);
  assert.equal(sectionBoundsOf(m).w, sectionBoundsOf(p).w);
});

test('точки вне полосы материала не отбрасываются', () => {
  const p = rect(0, -5, 10, 6);           // точка выше грани
  const bb = sectionBoundsOf(p);
  assert.equal(bb.y0, -5);
  assert.equal(bb.h, 11);
});

test('контур из нарисованного: замкнутый, ccw, дуги с a1/a2', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 10, 0), c = addPoint(sk, 10, 6), d = addPoint(sk, 0, 6);
  addLine(sk, a, b); addLine(sk, b, c); addLine(sk, c, d); addLine(sk, d, a);
  const prof = contourFromSketch(sk, sk.entities);
  assert.equal(prof.elems.length, 4);
  assert.equal(prof.ccw, true);
  assert.equal(prof.closed, true);
});

test('контур из нарисованного: дуга получает a1/a2 (иначе XML пишет undefined)', () => {
  const sk = createSketch();
  const a = addPoint(sk, 0, 0), b = addPoint(sk, 10, 0), c = addPoint(sk, 10, 10);
  addLine(sk, a, b); addLine(sk, b, c);
  const g = arcThrough3({ x: 10, y: 10 }, { x: 5, y: 14 }, { x: 0, y: 10 });
  const cc = addPoint(sk, g.c.x, g.c.y);
  const p1 = addPoint(sk, 10, 10), p2 = addPoint(sk, 0, 10);
  addArc(sk, cc, p1, p2, g.r, g.dir);
  const prof = contourFromSketch(sk, sk.entities);
  const arc = prof.elems.find(e => e.t === 'arc');
  assert.ok(arc, 'дуга не собрана');
  assert.ok(Number.isFinite(Number(arc.a1)) && Number.isFinite(Number(arc.a2)),
    'a1/a2 не вычислены');
});

test('контур собирается, даже если элементы созданы не в цепочном порядке (слот)', () => {
  const sk = createSketch();
  const s = slotStadium({ x: 0, y: 0 }, { x: 20, y: 0 }, 6);
  const mkLine = l => {
    const a = addPoint(sk, l.a.x, l.a.y), b = addPoint(sk, l.b.x, l.b.y);
    addLine(sk, a, b);
  };
  const mkArc = arc => {
    const c = addPoint(sk, arc.c.x, arc.c.y);
    const a = addPoint(sk, arc.a.x, arc.a.y), b = addPoint(sk, arc.b.x, arc.b.y);
    addArc(sk, c, a, b, arc.r, arc.dir);
  };
  s.lines.forEach(mkLine);
  s.arcs.forEach(mkArc);
  const prof = contourFromSketch(sk, sk.entities);
  assert.equal(prof.elems.length, 4);
  assert.equal(prof.closed, true);
});

test('пустое сечение — null, а не исключение', () => {
  assert.equal(sectionToEditor(null, 0, 16), null);
  assert.equal(sectionToEditor({ ccw: true, elems: [] }, 0, 16), null);
  assert.equal(sectionBoundsOf(null), null);
});
```

- [ ] **Шаг 2: убедиться, что тест падает**

Запуск: `node --test tools/sketch.section.test.mjs`
Ожидаемо: FAIL — `Cannot find module '../src/sketch/section-editor.js'`.

- [ ] **Шаг 3: реализовать чистые функции**

`src/sketch/section-editor.js` (создать, LF):

```js
// src/sketch/section-editor.js — РЕДАКТОР СЕЧЕНИЯ (профиля) паза.
//
// Свой чертёж в собственной системе координат:
//   X — поперёк траектории (0 — линия траектории, вправо — положительно);
//   Y — глубина от грани (0 — грань, вглубь материала; НА ЭКРАНЕ Y ВНИЗ).
// Полоса материала 0…thk — фон; точки вне полосы разрешены (символика).
//
// МОДЕЛЬНАЯ СК сечения (src/brep-worker.js:218): X — поперёк траектории,
// Y — координата толщины (0 — LowZ, thk — HighZ). Перевод между СК —
// отражение Y → thk − Y (mirrorProfileY): оно инволюция, поэтому один и тот же
// вызов обслуживает оба направления.
//
// Часть модуля — чистая геометрия (без DOM), её проверяют юниты.

import { mirrorProfileY, profileNormalize } from '../profiles.js';
import { sectionBounds } from './profilelib.js';
import { chainElems, contourArea, near } from '../contour.js';
import { pointOf } from './model.js';

const elemsOf = prof => (prof && Array.isArray(prof.elems) ? prof.elems : []);

/**
 * Отражение сечения по грани операции: Y → thk − Y.
 *
 * Для нижней грани (front=0) сечение в модели уже лежит каноном
 * (грань при Y=0, глубина в +Y) — отражение не нужно. Для верхней (front=1)
 * модель хранит сечение зеркально (эталон Базиса: front="1" → prof ccw="0",
 * Y[thk−d…thk]), поэтому отражение обязательно.
 *
 * @param {object} prof сечение {ccw, elems}
 * @param {number} front 1 — верхняя грань, 0 — нижняя
 * @param {number} thk толщина
 * @returns {object|null}
 */
export function mirrorForFace(prof, front, thk) {
  if (!elemsOf(prof).length) return null;
  return front ? mirrorProfileY(prof, thk) : prof;
}

/** Модель → редактор (канон: грань при Y=0, глубина в +Y). */
export function sectionToEditor(prof, front, thk) {
  return mirrorForFace(prof, front, thk);
}

/** Редактор → модель (та же операция — отражение инволюция). */
export function sectionFromEditor(prof, front, thk) {
  return mirrorForFace(prof, front, thk);
}

/**
 * Элементы скетча → элементы контура Базиса.
 * @param {object} sk модель скетча
 * @param {Array} ents сущности
 */
function entsToContourElems(sk, ents) {
  const out = [];
  for (const e of ents || []) {
    if (!e) continue;
    if (e.type === 'line') {
      const a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
      if (!a || !b) continue;
      out.push({ t: 'line', p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y } });
    } else if (e.type === 'arc') {
      const c = pointOf(sk, e.c), a = pointOf(sk, e.p1), b = pointOf(sk, e.p2);
      if (!c || !a || !b) continue;
      out.push({
        t: 'arc', c: { x: c.x, y: c.y },
        p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y },
        r: e.r, dir: e.dir
      });
    } else if (e.type === 'circle') {
      const c = pointOf(sk, e.c);
      if (!c) continue;
      out.push({ t: 'circle', c: { x: c.x, y: c.y }, r: e.r });
    }
  }
  return out;
}

/**
 * Контур из нарисованного в редакторе: элементы скетча → контур Базиса.
 *
 * Сборка — через chainElems (src/contour.js): он переставляет элементы в цепочку
 * и разворачивает их (revElem) там, где иначе цепь разорвалась бы. Это важно
 * для слота и многоугольника: их элементы создаются не в цепочном порядке.
 *
 * Дуги получают a1/a2 (profileNormalize) — без них выгрузка в model.xml пишет
 * «undefined» и Базис дугу не восстановит.
 *
 * @param {object} sk модель скетча
 * @param {Array} ents выбранные сущности
 * @returns {{ccw:boolean, elems:Array, closed:boolean}|null}
 */
export function contourFromSketch(sk, ents) {
  if (!sk || !ents || !ents.length) return null;
  const elems = entsToContourElems(sk, ents);
  if (!elems.length) return null;
  const chains = chainElems(elems);
  let best = null;
  for (const ch of chains) {
    if (ch.circle) continue;
    if (!best || ch.elems.length > best.elems.length) best = ch;
  }
  if (!best || best.elems.length < 2) return null;
  const el = best.elems;
  const closed = !!near(el[el.length - 1].p2, el[0].p1);
  const area = closed ? contourArea(el) : 0;
  const norm = profileNormalize({ ccw: area ? area >= 0 : true, elems: el });
  if (!norm) return null;
  return { ccw: norm.ccw !== false, elems: norm.elems, closed };
}

/** Габарит сечения по фактическому обходу дуг (sectionBounds, profilelib.js). */
export function sectionBoundsOf(prof) {
  return sectionBounds(prof);
}

/**
 * Сдвиг сечения по X — смещение от линии траектории.
 * Позиция уходит в prof вместе с геометрией: поле off 3D-сторона не читает.
 */
export function offsetContourX(prof, dx) {
  const elems = elemsOf(prof);
  if (!elems.length) return prof;
  const d = Number(dx) || 0;
  if (!d) return prof;
  const moved = elems.map(e => {
    const o = { ...e };
    for (const k of ['p1', 'p2', 'c']) {
      if (o[k]) o[k] = { x: o[k].x + d, y: o[k].y };
    }
    return o;
  });
  return { ccw: prof.ccw !== false, elems: moved };
}
```

- [ ] **Шаг 4: прогнать тест**

Запуск: `node --test tools/sketch.section.test.mjs`
Ожидаемо: PASS 10/10.

- [ ] **Шаг 5: записать в леджер**

```powershell
node tools/_ledger.mjs $root '2026-11-06-sketch-section-editor-iterationB' "T1: чистая геометрия редактора сечения (src/sketch/section-editor.js): перевод СК, контур (chainElems), габарит, смещение по X; юниты tools/sketch.section.test.mjs — 10/10"
```

---

## Задача 2: путь записи без привязки к началу + финальная посадка на грань

**Файлы:**
- Изменить: `src/sketch/opassign.js` — `resolveSection` (211), `applySectionTo` (415),
  `applySectionEdit` (569), `applyEditsToPanel` (612), `buildNewCut` (250)
- Изменить: `tools/sketch.section.test.mjs`

**Интерфейсы (потребляет):** `sectionBoundsOf`, `offsetContourX` из задачи 1.
**Интерфейсы (производит):**
- `resolveSection(o, thk, opts)` — `opts.keep === true` → без привязки к началу.
- `applySectionTo(rec, profileId, drawn, thk, opts)` — `opts.keep`.
- `applySectionEdit(rec, kind, prof, thk, idx, edits, opts)` — `opts.keep`,
  `opts.final` (сечение уже посажено на грань; в карту кладётся `profFinal: true`
  и `params.side`).
- `buildNewCut(kind, o)` — `o.keep === true` → сечение не привязывается к началу.

- [ ] **Шаг 1: написать падающие юниты**

Дописать в `tools/sketch.section.test.mjs`:

```js
import { resolveSection, applySectionEdit, buildNewCut } from '../src/sketch/opassign.js';

test('resolveSection с keep: позиция по X сохраняется (без привязки к началу)', () => {
  const sec = resolveSection({ prof: rect(7, 0, 17, 6) }, 16, { keep: true });
  assert.ok(sec);
  assert.equal(sec.prof.elems[0].p1.x, 7);
  assert.equal(sec.bb.w, 10);
  assert.equal(sec.bb.h, 6);
});

test('resolveSection без keep: поведение прежнее (привязка к началу)', () => {
  const sec = resolveSection({ prof: rect(7, 3, 17, 9) }, 16);
  assert.equal(sec.prof.elems[0].p1.x, 0);
  assert.equal(sec.prof.elems[0].p1.y, 0);
});

test('applySectionEdit: профиль без привязки, ширина/высота из габарита', () => {
  const rec = { type: '0', front: 0, w: 0, d: 0, off: 0 };
  const edits = {};
  const ok = applySectionEdit(rec, 'profileGroove', rect(7, 0, 17, 6), 16, 0, edits, { keep: true, final: true });
  assert.equal(ok, true);
  assert.equal(rec.prof.elems[0].p1.x, 7);
  assert.equal(rec.w, 10);
  assert.equal(rec.d, 6);
  assert.equal(edits[0].profEdited, true);
  assert.equal(edits[0].profFinal, true);
  assert.equal(edits[0].params.side, 'bottom');
});

test('applySectionEdit: верхняя грань — сечение зеркалится (Y → thk − Y)', () => {
  const rec = { type: '0', front: 1, w: 0, d: 0, off: 0 };
  const edits = {};
  applySectionEdit(rec, 'profileGroove', rect(0, 0, 10, 6), 16, 0, edits, { keep: true, final: true });
  // канон Y[0;6] → модель Y[10;16]
  assert.equal(rec.prof.elems[0].p1.y, 16);
  assert.equal(rec.prof.elems[2].p2.y, 10);
  assert.equal(edits[0].profFinal, true);
});

test('buildNewCut с keep: профиль нового «паза с профилем» не привязан к началу', () => {
  const rec = buildNewCut('profileGroove', {
    traj: { ccw: true, elems: [{ t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } }] },
    thk: 16, side: 'bottom', params: { profile: '' }, prof: rect(7, 0, 17, 6), keep: true
  });
  assert.ok(rec);
  assert.equal(rec.prof.elems[0].p1.x, 7);
  assert.equal(rec.w, 10);
  assert.equal(rec.d, 6);
});
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Запуск: `node --test tools/sketch.section.test.mjs`
Ожидаемо: FAIL на новых тестах (`opts` не поддерживается, `profFinal` нет).

- [ ] **Шаг 3: правки в `src/sketch/opassign.js`**

**(3a) `resolveSection` — добавить `opts`:**

Было (стр. 211–223):

```js
export function resolveSection(o, thk) {
  const t = Math.abs(Number(thk) || 16);
  let src = null;
  if (o && o.profile) {
    const rec = profileByIdAny(o.profile);
    if (rec) src = geomOf(rec, t);
  }
  if (!src && o && o.prof) src = profileNormalize(o.prof);
  if (!src || !src.elems || !src.elems.length) return null;
  const anchored = anchorProfile(src);
  if (!anchored) return null;
  return { prof: anchored.prof, anchor: anchored.anchor, bb: sectionBounds(anchored.prof) };
}
```

Стало:

```js
/**
 * @param {object} o { profile — id библиотеки, prof — нарисованное сечение }
 * @param {number} thk толщина панели
 * @param {object} [opts] { keep: true } — НЕ привязывать к началу.
 *   Привязка убивает позицию сечения поперёк траектории (она живёт в X
 *   координат prof), поэтому редактор сечения работает без неё.
 */
export function resolveSection(o, thk, opts) {
  const t = Math.abs(Number(thk) || 16);
  let src = null;
  if (o && o.profile) {
    const rec = profileByIdAny(o.profile);
    if (rec) src = geomOf(rec, t);
  }
  if (!src && o && o.prof) src = profileNormalize(o.prof);
  if (!src || !src.elems || !src.elems.length) return null;
  if (opts && opts.keep) {
    const bb = sectionBounds(src);
    if (!bb) return null;
    return { prof: src, anchor: { x: bb.x0, y: bb.y0 }, bb };
  }
  const anchored = anchorProfile(src);
  if (!anchored) return null;
  return { prof: anchored.prof, anchor: anchored.anchor, bb: sectionBounds(anchored.prof) };
}
```

**(3b) `applySectionTo` — добавить `opts`:**

Было (415–425):

```js
function applySectionTo(rec, profileId, drawn, thk) {
  const sec = resolveSection({ profile: profileId, prof: drawn }, thk);
  if (!sec) return false;
  rec.prof = sec.prof;
  rec.w = r3(sec.bb.w);
  rec.d = r3(sec.bb.h);
  rec.ptype = '1';
  return true;
}
```

Стало:

```js
function applySectionTo(rec, profileId, drawn, thk, opts) {
  const sec = resolveSection({ profile: profileId, prof: drawn }, thk, opts);
  if (!sec) return false;
  rec.prof = sec.prof;
  rec.w = r3(sec.bb.w);
  rec.d = r3(sec.bb.h);
  rec.ptype = '1';
  return true;
}
```

**(3c) `applySectionEdit` — `opts.keep` и `opts.final`:**

Было (569–594):

```js
export function applySectionEdit(rec, kind, prof, thk, idx, edits) {
  const t = Math.abs(Number(thk) || 16);
  const m = cutMetrics(rec, t);
  if (!applySectionTo(rec, null, prof, t)) return false;
  placeSectionOnFace(rec, t, m);
  if (edits && idx != null) {
    const prev = edits[idx] || {};
    const params = { ...(prev.params || {}) };
    delete params.profile;
    if (prev.param === 'profile') { delete prev.param; delete prev.value; }
    edits[idx] = {
      ...prev,
      kind: 'profileGroove',
      profEdited: true,
      profElems: cloneElems(rec.prof.elems),
      profCc: rec.prof.ccw !== false,
      w: rec.w,
      d: rec.d,
      params,
      metrics: prev.metrics || m,
    };
  }
  return true;
}
```

Стало:

```js
export function applySectionEdit(rec, kind, prof, thk, idx, edits, opts) {
  const t = Math.abs(Number(thk) || 16);
  const o = opts || {};
  const m = cutMetrics(rec, t);
  if (!applySectionTo(rec, null, prof, t, { keep: o.keep })) return false;
  placeSectionOnFace(rec, t, m);
  if (edits && idx != null) {
    const prev = edits[idx] || {};
    const params = { ...(prev.params || {}) };
    delete params.profile;
    if (prev.param === 'profile') { delete prev.param; delete prev.value; }
    /* грань операции — в карту правок: без неё «Применить» вернул бы прежнюю
       грань, а сечение осталось бы посаженным по старой (final — уже посажено,
       двигать его второй раз нельзя) */
    if (o.final) params.side = rec.front ? 'top' : 'bottom';
    edits[idx] = {
      ...prev,
      kind: 'profileGroove',
      profEdited: true,
      profElems: cloneElems(rec.prof.elems),
      profCc: rec.prof.ccw !== false,
      w: rec.w,
      d: rec.d,
      params,
      metrics: prev.metrics || m,
      /* final — сечение УЖЕ посажено на грань (редактор сечения), при смене
         грани двигать его второй раз нельзя (для сечения вне толщины
         moveSectionToSide отзеркалил бы его повторно) */
      ...(o.final ? { profFinal: true } : {}),
    };
  }
  return true;
}
```

**(3d) `applyEditsToPanel` — уважать `profFinal`:**

Было (641–646):

```js
      if (ed.profEdited && key === 'side') {
        /* смена грани переносит нарисованное сечение на другую сторону толщины */
        moveSectionToSide(c, t, value);
        applyParamTo(c, ed.kind || 'slot', key, value, t);
        continue;
      }
```

Стало:

```js
      if (ed.profEdited && key === 'side') {
        /* смена грани переносит нарисованное сечение на другую сторону толщины.
           profFinal — сечение уже посажено на грань (редактор сечения): двигать
           его второй раз нельзя, отражение повторилось бы. */
        if (!ed.profFinal) moveSectionToSide(c, t, value);
        applyParamTo(c, ed.kind || 'slot', key, value, t);
        continue;
      }
```

**(3e) `buildNewCut` — `o.keep`:**

Было (286–295):

```js
    case 'profileGroove': {
      const sec = resolveSection({ profile: p.profile, prof: o.prof || p.prof }, thk);
      if (!sec) return null;
      rec = { ...base, ptype: '1', w: r3(sec.bb.w), d: r3(sec.bb.h), prof: sec.prof };
      break;
    }
```

Стало:

```js
    case 'profileGroove': {
      /* Паз с профилем: сечение — из библиотеки (id) или нарисованное.
         id НЕ пишется в запись: формат model.xml поля «профиль» не знает
         (passthrough() залил бы его в файл), поэтому вид и имя восстанавливаются
         по геометрии (`matchProfile`).
         keep — сечение НЕ привязывается к началу: позиция поперёк траектории
         живёт в X координат prof (редактор сечения, спека §4.5). */
      const sec = resolveSection({ profile: p.profile, prof: o.prof || p.prof }, thk, { keep: o.keep });
      if (!sec) return null;
      rec = { ...base, ptype: '1', w: r3(sec.bb.w), d: r3(sec.bb.h), prof: sec.prof };
      break;
    }
```

- [ ] **Шаг 4: прогнать юниты**

Запуск: `node --test tools/sketch.section.test.mjs`
Ожидаемо: PASS 15/15 (10 из задачи 1 + 5 новых).

Дополнительно: `node --test 'tools/*.test.mjs'` — не меньше, чем до правки
(сейчас 1059/1059; счётчик может плавать из-за других сессий — важно, чтобы
новых FAIL не появилось).

- [ ] **Шаг 5: записать в леджер**

```powershell
node tools/_ledger.mjs $root '2026-11-06-sketch-section-editor-iterationB' "T2: путь записи — resolveSection/applySectionTo/applySectionEdit с keep (без привязки к началу) и final (profFinal); applyEditsToPanel уважает profFinal; buildNewCut с keep; юниты 15/15"
```

---

## Задача 3: интерактивный модуль — чертёж, проекция, рендер, инструменты

**Файлы:**
- Изменить: `src/sketch/section-editor.js` — добавить интерактивную часть
- Изменить: `tools/sketch.section.test.mjs`

**Интерфейсы (производит):**

```js
export function createSectionEditor(opts) → {
  element,          // HTMLElement — корень виджета (переносится в док-панель)
  setContext(ctx),  // { prof, front, thk, idx, own, title } — контекст операции
  setTool(tool),    // включить инструмент
  tool(),           // текущий инструмент
  contour(),        // { ccw, elems } | null — нарисованный контур (без смещения)
  offsetX(), setOffsetX(dx),
  clear(),          // очистить холст
  render(),
  project(p),       // мм → экранные координаты ВНУТРИ канваса
  toModel(x, y),    // экранные координаты → мм
  state(),          // { tool, dirty, offsetX, front, thk, idx, own, count }
  destroy(),
}
```

`opts`: `{ getThk, getFront, onChange, onApply, onClear, onSave, onPickLibrary,
onStatus, onFocus }`.

**Инструменты:** `select`, `line`, `polyline`, `rect`, `circle`, `arc`, `slot`,
`polygon`, `ellipse`, `spline` — те же, что в палитре чертежа (группа
«Геометрия»), плюс «Выбор».

- [ ] **Шаг 1: написать падающие юниты**

Дописать в `tools/sketch.section.test.mjs`:

```js
import { createSectionEditor } from '../src/sketch/section-editor.js';

test('редактор сечения: контур собирается из нарисованного, смещение по X применяется', () => {
  const ed = createSectionEditor({ getThk: () => 16, getFront: () => 'bottom' });
  try {
    ed.setContext({ prof: null, front: 'bottom', thk: 16, idx: 0, own: true });
    ed.setTool('rect');
    ed.addAt({ x: 0, y: 0 });
    ed.addAt({ x: 10, y: 6 });
    const prof = ed.contour();
    assert.equal(prof.elems.length, 4);
    ed.setOffsetX(4);
    assert.equal(ed.contour().elems[0].p1.x, 4);
    assert.equal(ed.state().offsetX, 4);
  } finally {
    ed.destroy();
  }
});

test('редактор сечения: пустой холст — contour() === null, apply отклоняется', () => {
  const ed = createSectionEditor({ getThk: () => 16, getFront: () => 'bottom' });
  try {
    ed.setContext({ prof: null, front: 'bottom', thk: 16, idx: 0, own: true });
    assert.equal(ed.contour(), null);
    assert.equal(ed.apply(), false);
  } finally {
    ed.destroy();
  }
});

test('редактор сечения: контекст с готовым сечением — контур читается обратно', () => {
  const ed = createSectionEditor({ getThk: () => 16, getFront: () => 'bottom' });
  try {
    ed.setContext({ prof: rect(0, 0, 10, 6), front: 'bottom', thk: 16, idx: 0, own: true });
    const prof = ed.contour();
    assert.equal(prof.elems.length, 4);
    assert.equal(ed.state().dirty, false);
  } finally {
    ed.destroy();
  }
});
```

- [ ] **Шаг 2: убедиться, что тесты падают**

Запуск: `node --test tools/sketch.section.test.mjs`
Ожидаемо: FAIL — `createSectionEditor is not a function`.

- [ ] **Шаг 3: реализовать интерактивную часть**

Дописать в `src/sketch/section-editor.js`:

```js
import { createSketch, addPoint, addLine, addArc, addCircle, addEllipse, addSpline,
  pointOf, setPoint, setArcApex, syncArcDerived } from './model.js';
import { arcThrough3 } from './arc3.js';
import { rectThreePoint, slotStadium, polygonPoints } from './families.js';
import { TOOL_INFO, toolStep } from './tools.js';

const PAD = 8;
const PICK_PX = 8;

/** Инструменты редактора сечения — те же, что в палитре чертежа. */
export const SECTION_TOOLS = ['select', 'line', 'polyline', 'rect', 'circle',
  'arc', 'slot', 'polygon', 'ellipse', 'spline'];

/**
 * Редактор сечения: свой чертёж, своя проекция, свой рендер.
 *
 * @param {object} opts
 * @param {() => number} opts.getThk толщина панели
 * @param {() => string} opts.getFront 'top' | 'bottom' — грань операции
 * @param {(msg:string) => void} [opts.onStatus] подсказка в статус
 * @param {() => void} [opts.onChange] сигнал «геометрия изменилась»
 * @param {() => boolean} [opts.onApply] применить к операции
 * @param {() => void} [opts.onClear] очистить
 * @param {() => void} [opts.onSave] сохранить в библиотеку
 * @param {() => void} [opts.onPickLibrary] выбрать из библиотеки
 * @param {() => void} [opts.onFocus] цель перешла в «Сечение»
 */
export function createSectionEditor(opts) {
  const o = opts || {};
  const st = {
    sk: createSketch(),
    tool: 'select',
    sel: new Set(),
    tmp: [],
    params: { r: 10, w: 10, h: 10, sides: 6 },
    offsetX: 0,
    front: 'bottom',
    thk: 16,
    idx: null,
    own: true,
    dirty: false,
    enabled: false,
  };
  let view = { w: 1, h: 1, scale: 1, ox: 0, oy: 0 };
  let drag = null;
  let preview = null;

  /* ---------- DOM ---------- */
  const root = document.createElement('div');
  root.className = 'rcad-sk-section';
  const cv = document.createElement('canvas');
  cv.className = 'rcad-sk-section-canvas';
  root.appendChild(cv);
  const ctx = cv.getContext('2d');

  /* ---------- модель ---------- */
  const reset = () => { st.sk = createSketch(); st.sel.clear(); st.tmp = []; preview = null; };

  /** Точки всех сущностей (для габарита и отрисовки узлов). */
  const allPoints = () => {
    const out = [];
    for (const p of st.sk.points) out.push(p);
    return out;
  };

  const contentBounds = () => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of allPoints()) {
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    if (!isFinite(x0)) return null;
    return { x0, y0, x1, y1 };
  };

  /* ---------- проекция ---------- */
  function layout() {
    const r = cv.getBoundingClientRect();
    const w = Math.max(120, r.width || 320);
    const h = Math.max(80, r.height || 220);
    const dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bb = contentBounds();
    const t = st.thk;
    const x0 = Math.min(bb ? bb.x0 : 0, 0) - 4;
    const x1 = Math.max(bb ? bb.x1 : 20, 20) + 4;
    const y0 = Math.min(bb ? bb.y0 : 0, 0) - 4;
    const y1 = Math.max(bb ? bb.y1 : t, t) + 4;
    const scale = Math.min((w - 2 * PAD) / Math.max(1e-6, x1 - x0), (h - 2 * PAD) / Math.max(1e-6, y1 - y0));
    view = {
      w, h, scale,
      ox: PAD + (w - 2 * PAD - (x1 - x0) * scale) / 2 - x0 * scale,
      oy: PAD + (h - 2 * PAD - (y1 - y0) * scale) / 2 - y0 * scale,
    };
  }
  /** Y — вниз: в редакторе глубина вглубь материала. */
  const toScreen = p => ({ x: view.ox + p.x * view.scale, y: view.oy + p.y * view.scale });
  const toModel = (x, y) => ({ x: (x - view.ox) / view.scale, y: (y - view.oy) / view.scale });

  /* ---------- рисование ---------- */
  function arcPts(e, n = 24) {
    const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
    let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
    let a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
    const ccw = e.dir === true || e.dir === 1 || e.dir === '1';
    if (ccw) { while (a2 <= a1 + 1e-12) a2 += Math.PI * 2; }
    else { while (a2 >= a1 - 1e-12) a2 -= Math.PI * 2; }
    const out = [];
    for (let i = 0; i <= n; i++) {
      const a = a1 + (a2 - a1) * (i / n);
      out.push({ x: e.c.x + r * Math.cos(a), y: e.c.y + r * Math.sin(a) });
    }
    return out;
  }

  function strokeEntity(e, color, width) {
    ctx.beginPath();
    if (e.type === 'line') {
      const a = toScreen(e.p1), b = toScreen(e.p2);
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    } else if (e.type === 'arc') {
      arcPts(e).forEach((q, i) => { const s = toScreen(q); i ? ctx.lineTo(s.x, s.y) : ctx.moveTo(s.x, s.y); });
    } else if (e.type === 'circle') {
      const c = toScreen(e.c);
      ctx.moveTo(c.x + e.r * view.scale, c.y);
      ctx.arc(c.x, c.y, e.r * view.scale, 0, Math.PI * 2);
    } else if (e.type === 'ellipse') {
      const c = toScreen(e.c);
      ctx.ellipse(c.x, c.y, e.rx * view.scale, e.ry * view.scale, 0, 0, Math.PI * 2);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function render() {
    layout();
    const { w, h } = view;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(18,22,28,0.35)';
    ctx.fillRect(0, 0, w, h);

    /* полоса материала: Y 0…thk (грань сверху) */
    const g0 = toScreen({ x: 0, y: 0 });
    const g1 = toScreen({ x: 0, y: st.thk });
    ctx.fillStyle = 'rgba(140,150,165,0.16)';
    ctx.fillRect(0, Math.min(g0.y, g1.y), w, Math.abs(g1.y - g0.y));
    /* линия траектории (X = 0) */
    ctx.strokeStyle = 'rgba(150,165,185,0.55)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(g0.x, 0); ctx.lineTo(g0.x, h);
    ctx.stroke();
    ctx.setLineDash([]);
    /* грань (Y = 0) — сплошная, низ полосы — тонкая */
    ctx.strokeStyle = 'rgba(190,205,225,0.9)';
    ctx.beginPath();
    ctx.moveTo(0, g0.y); ctx.lineTo(w, g0.y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(140,150,165,0.5)';
    ctx.beginPath();
    ctx.moveTo(0, g1.y); ctx.lineTo(w, g1.y);
    ctx.stroke();

    /* геометрия */
    for (const e of st.sk.entities) {
      const sel = st.sel.has(e.id);
      strokeEntity(e, sel ? '#ffd27f' : '#7fd1ff', sel ? 2 : 1.6);
    }
    /* узлы выбранного */
    ctx.fillStyle = '#ffb020';
    for (const e of st.sk.entities) {
      if (!st.sel.has(e.id)) continue;
      for (const pid of pointIdsOf(e)) {
        const p = pointOf(st.sk, pid);
        if (!p) continue;
        const s = toScreen(p);
        ctx.beginPath();
        ctx.arc(s.x, s.y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    /* предпросмотр текущего инструмента */
    if (preview) strokeEntity(preview, 'rgba(127,209,255,0.55)', 1.2);
    if (st.tmp.length) {
      ctx.fillStyle = 'rgba(255,176,32,0.9)';
      for (const p of st.tmp) {
        const s = toScreen(p);
        ctx.beginPath(); ctx.arc(s.x, s.y, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    }
    if (!st.sk.entities.length) {
      ctx.fillStyle = 'rgba(180,195,215,0.75)';
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillText('нет сечения — рисуйте инструментом', 10, h - 10);
    }
  }

  function pointIdsOf(e) {
    if (e.type === 'line') return [e.p1, e.p2];
    if (e.type === 'arc') return [e.c, e.p1, e.p2];
    if (e.type === 'circle' || e.type === 'ellipse') return [e.c];
    if (e.type === 'spline') return [...e.pts];
    return [];
  }

  /* ---------- инструменты ---------- */
  function addPointAt(p) { return addPoint(st.sk, p.x, p.y); }

  function commitEntity(e) {
    if (!e) return;
    st.sk.entities.push(e);
    st.dirty = true;
    render();
    if (o.onChange) o.onChange();
  }

  /** Сборка сущности по инструменту и накопленным точкам. */
  function buildEntity(tool, pts, params) {
    if (tool === 'line' && pts.length === 2) {
      const a = addPointAt(pts[0]), b = addPointAt(pts[1]);
      return { id: st.sk.entities.length + 1, type: 'line', p1: a, p2: b };
    }
    if (tool === 'polyline' && pts.length >= 2) {
      const out = [];
      const ids = pts.map(p => addPointAt(p));
      for (let i = 0; i + 1 < ids.length; i++) out.push({ id: st.sk.entities.length + 1 + i, type: 'line', p1: ids[i], p2: ids[i + 1] });
      return out;
    }
    if (tool === 'rect' && pts.length === 2) {
      const p0 = pts[0], p1 = pts[1];
      const x0 = Math.min(p0.x, p1.x), x1 = Math.max(p0.x, p1.x);
      const y0 = Math.min(p0.y, p1.y), y1 = Math.max(p0.y, p1.y);
      const ids = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => addPointAt({ x, y }));
      const out = [];
      for (let i = 0; i < 4; i++) out.push({ id: st.sk.entities.length + 1 + i, type: 'line', p1: ids[i], p2: ids[(i + 1) % 4] });
      return out;
    }
    if (tool === 'circle' && pts.length === 2) {
      const c = addPointAt(pts[0]);
      const r = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (!(r > 1e-6)) return null;
      return { id: st.sk.entities.length + 1, type: 'circle', c, r };
    }
    if (tool === 'arc' && pts.length === 3) {
      const g = arcThrough3(pts[0], pts[1], pts[2]);
      if (!g) return null;
      const c = addPointAt(g.c), a = addPointAt(pts[0]), b = addPointAt(pts[2]);
      return { id: st.sk.entities.length + 1, type: 'arc', c, p1: a, p2: b, r: g.r, dir: g.dir, meta: {} };
    }
    if (tool === 'slot' && pts.length === 2) {
      const w = Math.max(0.1, Number(params.w) || 10);
      const s = slotStadium(pts[0], pts[1], w);
      if (!s) return null;
      const out = [];
      for (const l of s.lines) {
        out.push({ id: st.sk.entities.length + 1 + out.length, type: 'line', p1: addPointAt(l.a), p2: addPointAt(l.b) });
      }
      for (const a of s.arcs) {
        out.push({
          id: st.sk.entities.length + 1 + out.length, type: 'arc',
          c: addPointAt(a.c), p1: addPointAt(a.a), p2: addPointAt(a.b), r: a.r, dir: a.dir, meta: {}
        });
      }
      return out;
    }
    if (tool === 'polygon' && pts.length === 2) {
      const c = pts[0];
      const r = Math.hypot(pts[1].x - c.x, pts[1].y - c.y);
      const sides = Math.max(3, Math.round(Number(params.sides) || 6));
      const vs = polygonPoints('inscribed', { center: c, radius: r, sides });
      if (!vs) return null;
      const ids = vs.map(v => addPointAt(v));
      const out = [];
      for (let i = 0; i < ids.length; i++) out.push({ id: st.sk.entities.length + 1 + i, type: 'line', p1: ids[i], p2: ids[(i + 1) % ids.length] });
      return out;
    }
    if (tool === 'ellipse' && pts.length === 2) {
      const c = addPointAt(pts[0]);
      const rx = Math.abs(pts[1].x - pts[0].x), ry = Math.abs(pts[1].y - pts[0].y);
      if (!(rx > 1e-6) || !(ry > 1e-6)) return null;
      return { id: st.sk.entities.length + 1, type: 'ellipse', c, rx, ry, rot: 0 };
    }
    if (tool === 'spline' && pts.length >= 2) {
      const ids = pts.map(p => addPointAt(p));
      return { id: st.sk.entities.length + 1, type: 'spline', pts: ids, closed: false };
    }
    return null;
  }

  function addEntity(e) {
    if (!e) return;
    const list = Array.isArray(e) ? e : [e];
    for (const x of list) {
      if (!x) continue;
      st.sk.entities.push(x);
      if (x.type === 'arc') {
        // вершина дуги — для пересчёта по трём точкам (model.js → syncArcDerived)
        const ent = st.sk.entities[st.sk.entities.length - 1];
        ent.id = st.sk.entities.length;
        setArcApex(st.sk, ent);
      }
    }
    st.dirty = true;
    render();
    if (o.onChange) o.onChange();
  }

  /** Точка в мм (для юнитов и для вызовов из кода). */
  function addAt(p) {
    st.tmp.push({ x: p.x, y: p.y });
    if (st.tool === 'select') return;
    const need = stepsOf(st.tool);
    if (st.tmp.length >= need) {
      const built = buildEntity(st.tool, st.tmp, st.params);
      st.tmp = [];
      addEntity(built);
    }
  }

  function stepsOf(tool) {
    if (tool === 'line' || tool === 'rect' || tool === 'circle' || tool === 'slot'
      || tool === 'polygon' || tool === 'ellipse') return 2;
    if (tool === 'arc') return 3;
    return 2;
  }

  /* ---------- выбор и перетаскивание ---------- */
  function pickPoint(px, py) {
    let best = null, bd = PICK_PX;
    for (const p of st.sk.points) {
      const s = toScreen(p);
      const d = Math.hypot(s.x - px, s.y - py);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  function entityAt(px, py) {
    let best = null, bd = PICK_PX;
    for (const e of st.sk.entities) {
      for (const pid of pointIdsOf(e)) {
        const p = pointOf(st.sk, pid);
        if (!p) continue;
        const s = toScreen(p);
        const d = Math.hypot(s.x - px, s.y - py);
        if (d < bd) { bd = d; best = e; }
      }
    }
    return best;
  }

  /* ---------- события канваса ---------- */
  function localPoint(ev) {
    const r = cv.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }

  cv.addEventListener('pointerdown', ev => {
    if (!st.enabled) return;
    const lp = localPoint(ev);
    if (o.onFocus) o.onFocus();
    if (st.tool === 'select') {
      const p = pickPoint(lp.x, lp.y);
      if (p) {
        drag = { point: p };
        st.sel.clear();
        for (const e of st.sk.entities) if (pointIdsOf(e).includes(p.id)) st.sel.add(e.id);
        render();
        try { cv.setPointerCapture(ev.pointerId); } catch (e) { /* указатель отпущен */ }
        return;
      }
      const e = entityAt(lp.x, lp.y);
      if (e) {
        if (!st.sel.has(e.id)) { st.sel.clear(); st.sel.add(e.id); }
        render();
        return;
      }
      st.sel.clear();
      render();
      return;
    }
    const m = toModel(lp.x, lp.y);
    addAt(m);
    try { cv.setPointerCapture(ev.pointerId); } catch (e) { /* указатель отпущен */ }
  });

  cv.addEventListener('pointermove', ev => {
    if (!drag) return;
    const lp = localPoint(ev);
    const m = toModel(lp.x, lp.y);
    const before = {};
    for (const e of st.sk.entities) {
      for (const pid of pointIdsOf(e)) {
        const p = pointOf(st.sk, pid);
        if (p) before[pid] = { x: p.x, y: p.y };
      }
    }
    setPoint(st.sk, drag.point.id, m.x, m.y);
    for (const e of st.sk.entities) syncArcDerived(st.sk, e, before);
    st.dirty = true;
    render();
    if (o.onChange) o.onChange();
  });

  const stop = ev => {
    if (!drag) return;
    drag = null;
    try { cv.releasePointerCapture(ev.pointerId); } catch (e) { /* уже отпущен */ }
    render();
  };
  cv.addEventListener('pointerup', stop);
  cv.addEventListener('pointercancel', stop);

  cv.addEventListener('dblclick', ev => {
    if (st.tool === 'polyline' || st.tool === 'spline') {
      const built = buildEntity(st.tool, st.tmp, st.params);
      st.tmp = [];
      addEntity(built);
    }
  });

  /* ---------- публичный интерфейс ---------- */
  function setContext(ctxIn) {
    const c = ctxIn || {};
    st.front = c.front || st.front;
    st.thk = Math.abs(Number(c.thk) || st.thk || 16);
    st.idx = c.idx == null ? null : c.idx;
    st.own = c.own !== false;
    st.offsetX = 0;
    st.dirty = false;
    reset();
    /* готовое сечение операции — в редактор (в каноне: грань при Y=0).
       Точки сечения — объекты {x,y}, а модель скетча ждёт id точек: переводим
       через кэш по координате (общие вершины остаются общими — иначе цепь
       разорвётся). */
    const src = c.prof;
    if (src && src.elems && src.elems.length) {
      const canon = mirrorForFace(src, c.front === 'top' || c.front === 1 ? 1 : 0, st.thk);
      if (canon && canon.elems.length) {
        const ids = new Map();
        const pid = (q) => {
          if (!q) return null;
          const key = q.x + ';' + q.y;
          if (ids.has(key)) return ids.get(key);
          const id = addPoint(st.sk, q.x, q.y);
          ids.set(key, id);
          return id;
        };
        let n = 0;
        for (const e of canon.elems) {
          n++;
          if (e.t === 'line') {
            st.sk.entities.push({ id: n, type: 'line', p1: pid(e.p1), p2: pid(e.p2) });
          } else if (e.t === 'arc') {
            const ent = {
              id: n, type: 'arc', c: pid(e.c), p1: pid(e.p1), p2: pid(e.p2),
              r: e.r, dir: e.dir, meta: {}
            };
            st.sk.entities.push(ent);
            setArcApex(st.sk, ent);
          } else if (e.t === 'circle') {
            st.sk.entities.push({ id: n, type: 'circle', c: pid(e.c), r: e.r });
          }
        }
      }
    }
    render();
  }

  function setTool(t) {
    st.tool = SECTION_TOOLS.includes(t) ? t : 'select';
    st.tmp = [];
    preview = null;
    render();
    if (o.onStatus) o.onStatus(toolStep(st.tool, 0) || TOOL_INFO[st.tool].name);
  }

  function contour() {
    const ents = st.sk.entities;
    if (!ents.length) return null;
    const prof = contourFromSketch(st.sk, ents);
    if (!prof) return null;
    return offsetContourX(prof, st.offsetX);
  }

  function apply() {
    const prof = contour();
    if (!prof) return false;
    if (o.onApply) return !!o.onApply(prof);
    return false;
  }

  function clear() {
    reset();
    st.dirty = false;
    render();
    if (o.onClear) o.onClear();
  }

  return {
    element: root,
    setContext,
    setTool,
    tool: () => st.tool,
    contour,
    offsetX: () => st.offsetX,
    setOffsetX(dx) { st.offsetX = Number(dx) || 0; render(); if (o.onChange) o.onChange(); },
    clear,
    apply,
    render,
    addAt,
    project: p => toScreen(p),
    toModel,
    state: () => ({
      tool: st.tool, dirty: st.dirty, offsetX: st.offsetX, front: st.front,
      thk: st.thk, idx: st.idx, own: st.own, count: st.sk.entities.length,
      enabled: st.enabled,
    }),
    setEnabled(on) { st.enabled = !!on; root.classList.toggle('is-disabled', !on); },
    destroy() { root.remove(); },
  };
}
```

> Внимание: `setContext` переносит готовое сечение в модель редактора «как есть»
> (канон). Точки скетча добавляются копиями, поэтому исходная запись операции
> не мутируется. Знак обхода при переносе сохраняется (`ccw` из `canon`).

- [ ] **Шаг 4: прогнать юниты**

Запуск: `node --test tools/sketch.section.test.mjs`
Ожидаемо: PASS 18/18.

- [ ] **Шаг 5: записать в леджер**

```powershell
node tools/_ledger.mjs $root '2026-11-06-sketch-section-editor-iterationB' "T3: интерактивный модуль редактора сечения — своя модель, проекция (Y вниз), рендер, инструменты геометрии, выбор узлов; юниты 18/18"
```

---

## Задача 4: док-панель `sk-section` и её сборка

**Файлы:**
- Изменить: `src/sketch/ui.js` — `SK_PANELS` (1171), `buildPanel` (1247),
  `panelCtx` (937), публичный `mode` (7330+)
- Изменить: `src/ui/theme.css`

**Интерфейсы (потребляет):** `createSectionEditor` (задача 3).
**Интерфейсы (производит):** в `mode` —
`section: { open(idx), openPending(), apply(), state(), contour(), setTool(t), project(p), isOpen() }`.

- [ ] **Шаг 1: добавить панель в док**

В `src/sketch/ui.js` массив `SK_PANELS` (стр. 1171) — добавить строку:

```js
    { id: 'section', title: 'Сечение паза' },
```

(в конец списка, после `{ id: 'entities', title: 'Сущности' }`).

- [ ] **Шаг 2: добавить сборку панели**

В `buildPanel` (стр. 1247) добавить ветку:

```js
    else if (id === 'section') buildSectionPanel(box, ctx);
```

- [ ] **Шаг 3: реализовать `buildSectionPanel`**

В `src/sketch/ui.js` рядом с другими `build*Panel` добавить:

```js
  /**
   * Панель «Сечение паза» (подпроект B): свой холст, поля и кнопки.
   *
   * Редактор сечения — ОДИН экземпляр на весь редактор: панель пересобирается
   * при каждой правке (refreshPanel), поэтому его DOM переносится в новую
   * коробку, а состояние (нарисованное) живёт в переменной.
   */
  function buildSectionPanel(box, ctx) {
    if (!sectionEditor) {
      sectionEditor = createSectionEditor({
        getThk: () => thick,
        getFront: () => (sectionCtx && sectionCtx.front) || 'bottom',
        onStatus: msg => { if (msg) cmd.set(null, msg); },
        onFocus: () => setTarget('section'),
        onChange: () => { sectionDirty = true; refreshSectionFields(); },
        onApply: prof => applySectionToOp(prof),
        onClear: () => { sectionDirty = false; refreshSectionFields(); },
        onSave: () => saveSectionToLibrary(sectionCtx && sectionCtx.idx),
        onPickLibrary: () => pickSectionFromLibrary(),
      });
    }
    box.appendChild(sectionEditor.element);
    sectionEditor.setContext(sectionContext());
    sectionEditor.setEnabled(sectionCtx ? sectionCtx.own : true);
    refreshSectionFields();
    requestAnimationFrame(() => sectionEditor.render());
  }
```

- [ ] **Шаг 4: контекст, поля и кнопки панели**

В `src/sketch/ui.js` рядом с `buildSectionPanel` добавить:

```js
  /* --- редактор сечения (подпроект B) --- */
  let sectionEditor = null;
  let sectionCtx = null;        // { idx, front, own, title }
  let sectionDirty = false;     // сечение нарисовано/изменено

  /** Контекст сечения из операции (канон: грань при Y=0). */
  function sectionContext() {
    if (!sectionCtx || sectionCtx.idx == null) {
      return { prof: null, front: 'bottom', thk, idx: null, own: true };
    }
    const cut = (panel.cuts || [])[sectionCtx.idx];
    if (!cut) return { prof: null, front: 'bottom', thk, idx: null, own: true };
    const front = cut.front ? 'top' : 'bottom';
    return { prof: cut.prof || null, front, thk, idx: sectionCtx.idx, own: sectionCtx.own !== false };
  }

  /** Перерисовать поля панели сечения (габарит, смещение, грань). */
  function refreshSectionFields() {
    const box = panelBoxes.get('section');
    if (!box || !isPanelVisible('sk-section')) return;
    const prof = sectionEditor ? sectionEditor.contour() : null;
    const bb = prof ? sectionBoundsOf(prof) : null;
    const wEl = box.querySelector('.rcad-sk-w');
    const dEl = box.querySelector('.rcad-sk-d');
    if (wEl) wEl.textContent = bb ? bb.w.toFixed(2) : '—';
    if (dEl) dEl.textContent = bb ? bb.h.toFixed(2) : '—';
  }
```

- [ ] **Шаг 5: публичный API в `mode`**

В объект `mode` (`src/sketch/ui.js`, блок `/* параметры активной операции … */`)
добавить:

```js
    /* редактор сечения (подпроект B) */
    section: {
      open: idx => openSectionEditor(idx),
      openPending: () => openSectionEditor(null),
      apply: () => (sectionEditor ? sectionEditor.apply() : false),
      state: () => (sectionEditor ? sectionEditor.state() : null),
      contour: () => (sectionEditor ? sectionEditor.contour() : null),
      setTool: t => sectionEditor && sectionEditor.setTool(t),
      project: p => (sectionEditor ? sectionEditor.project(p) : null),
      isOpen: () => !!sectionCtx,
    },
```

- [ ] **Шаг 6: стили панели**

В `src/ui/theme.css` вместо блока `.rcad-section { … }` / `.rcad-section-canvas { … }`
(стр. 640–651) добавить:

```css
.rcad-sk-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.rcad-sk-section-canvas {
  display: block;
  width: 100%;
  height: 240px;
  border: 1px solid var(--rcad-border);
  border-radius: 4px;
  background: var(--rcad-bg, #14181e);
  touch-action: none;
}

.rcad-sk-section.is-disabled {
  opacity: 0.55;
}

.rcad-sk-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font: 11px/1.4 var(--rcad-font-mono);
}

.rcad-sk-row > span:first-child {
  min-width: 96px;
  color: var(--rcad-fg-dim, #9aa6b6);
}

.rcad-sk-val {
  font: 11px/1.4 var(--rcad-font-mono);
}

.rcad-sk-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
```

- [ ] **Шаг 7: собрать проект и проверить, что ничего не развалилось**

Запуск: `npm run build` → код 0.
Запуск: `node --test 'tools/*.test.mjs'` → без новых FAIL.

- [ ] **Шаг 8: записать в леджер**

```powershell
node tools/_ledger.mjs $root '2026-11-06-sketch-section-editor-iterationB' "T4: док-панель sk-section (ui.js SK_PANELS + buildPanel + buildSectionPanel), публичный API mode.section, стили theme.css; сборка — код 0"
```

---

## Задача 5: кнопка «Сечение…» и удаление мини-вида

**Файлы:**
- Изменить: `src/sketch/ui/panels.js` — `cutBlock` (288–334), импорт (стр. 2)
- Изменить: `src/sketch/ui/entitiespanel.js` — блок параметров операции (163–203)
- Удалить: `src/sketch/ui/section.js`

- [ ] **Шаг 1: заменить мини-вид на кнопку в панели операций**

В `src/sketch/ui/panels.js` блок «сечение (профиль)» (стр. 288–334) — вместо
вызова `ctx.makeSection(i, …)` оставить строку параметров и добавить кнопку:

```js
  // --- сечение (профиль): правится в редакторе сечения (панель справа) ---
  const sec = document.createElement('div');
  sec.className = 'rcad-cut-row';
  const sLbl = document.createElement('span');
  sLbl.textContent = 'Сечение';
  sec.appendChild(sLbl);

  const ed = ctx.getCutEdit(i);
  let wIn = null, dIn = null;
  if (own) {
    wIn = numberInput(ed.w != null ? ed.w : fmt(info.w), v => ctx.setCutEdit(i, { w: v }), { title: 'ширина сечения, мм', className: 'rcad-cell-in' });
    dIn = numberInput(ed.d != null ? ed.d : fmt(info.d), v => ctx.setCutEdit(i, { d: v }), { title: 'глубина сечения, мм', className: 'rcad-cell-in' });
    sec.appendChild(wIn);
    sec.appendChild(dIn);
  } else {
    /* паз чужой стороны — сечение только для чтения */
    const wv = document.createElement('span');
    wv.className = 'rcad-cut-val';
    wv.textContent = fmt(ed.w != null ? ed.w : info.w);
    const dv = document.createElement('span');
    dv.className = 'rcad-cut-val';
    dv.textContent = fmt(ed.d != null ? ed.d : info.d);
    sec.appendChild(wv);
    sec.appendChild(dv);
  }
  blk.appendChild(sec);

  /* РЕДАКТОР СЕЧЕНИЯ (подпроект B): отдельная панель справа — рисование,
     глубина и позиция. Мини-вид с перетаскиванием точек удалён. */
  const secBtn = document.createElement('button');
  secBtn.type = 'button';
  secBtn.className = 'rcad-tree-btn';
  secBtn.textContent = 'Сечение…';
  secBtn.title = 'Открыть редактор сечения (профиля) паза';
  secBtn.disabled = !own || !ctx.openSectionEditor;
  secBtn.onclick = () => ctx.openSectionEditor && ctx.openSectionEditor(i);
  const secRow = document.createElement('div');
  secRow.className = 'rcad-cut-row';
  secRow.appendChild(secBtn);
  blk.appendChild(secRow);
```

Удалить блок с `const view = ctx.makeSection(i, …)` (стр. 323–333) целиком.

- [ ] **Шаг 2: убрать импорт мини-вида**

В `src/sketch/ui/panels.js` строка 2 — удалить:

```js
import { createSectionView } from './section.js';
```

- [ ] **Шаг 3: кнопка «Сечение…» в панели «Сущности»**

В `src/sketch/ui/entitiespanel.js`, в блоке параметров активной операции
(после цикла `for (const f of op.fields) box2.appendChild(paramRow(f, ctx, locked));`,
стр. 177) добавить:

```js
    /* РЕДАКТОР СЕЧЕНИЯ (подпроект B): кнопка открывает панель сечения справа.
       Для чужой стороны кнопка недоступна — операция только для просмотра. */
    if (op.kind === 'profileGroove' && ctx.openSectionEditor) {
      const secRow = el('div', 'rcad-tree-item lvl1 rcad-tree-actions');
      const b = el('button', 'rcad-tree-btn', 'Сечение…');
      b.type = 'button';
      b.title = 'Открыть редактор сечения (профиля) паза';
      b.disabled = locked;
      b.onclick = () => ctx.openSectionEditor(op.idx);
      secRow.appendChild(b);
      box2.appendChild(secRow);
    }
```

- [ ] **Шаг 4: отдать `openSectionEditor` в `panelCtx`**

В `src/sketch/ui.js` → `panelCtx()` (стр. 937) в блок «пазы» добавить:

```js
      getCutEdit, setCutEdit, makeSection, selectCut,
      /* РЕДАКТОР СЕЧЕНИЯ (подпроект B): открыть панель сечения для операции */
      openSectionEditor: idx => openSectionEditor(idx),
```

- [ ] **Шаг 5: удалить мини-вид**

Удалить `src/sketch/ui/section.js`:

```powershell
& 'C:\Users\User\.minimax\bin\mavis-trash.cmd' -- "<root>\src\sketch\ui\section.js"
```

Удалить импорт в `src/sketch/ui.js` (стр. 64):

```js
import { createSectionView } from './ui/section.js';
```

- [ ] **Шаг 6: собрать и прогнать юниты**

Запуск: `npm run build` → код 0.
Запуск: `node --test 'tools/*.test.mjs'` → без новых FAIL.

- [ ] **Шаг 7: записать в леджер**

```powershell
node tools/_ledger.mjs $root '2026-11-06-sketch-section-editor-iterationB' "T5: кнопка «Сечение…» в панели операций (panels.js) и в панели «Сущности» (entitiespanel.js); мини-вид src/sketch/ui/section.js удалён, импорт из panels.js:2 и ui.js:64 убран"
```

---

## Задача 6: цель («Деталь» / «Сечение») и маршрутизация палитры

**Файлы:**
- Изменить: `src/sketch/ui.js` — палитра (5804), `setTool` (5845), обработчик
  `down` (канвас детали), `state`

**Интерфейсы (производит):** `state.target` — `'detail' | 'section'`;
`setTarget(t)`; `applyTargetPalette()`.

- [ ] **Шаг 1: состояние цели**

В `src/sketch/ui.js` в объекте `state` добавить поле:

```js
    target: 'detail',     // активная цель: 'detail' | 'section'
```

- [ ] **Шаг 2: запомнить исходную доступность кнопок палитры**

Сразу после создания палитры (`const palette = createPalette(paletteEl, {…})`, стр. 5804)
добавить:

```js
  /* Исходная доступность кнопок палитры (для восстановления при смене цели):
     при !editable инструменты детали выключены, и гашение по цели не должно
     их «оживить». */
  const paletteBase = new Map([...palette.buttons].map(([id, b]) => [id, !!b.disabled]));
```

- [ ] **Шаг 3: переключение цели**

Добавить в `src/sketch/ui.js`:

```js
  /* Инструменты, доступные в цели «Сечение» (спека §4.3–4.4): геометрия и выбор. */
  const SECTION_TOOL_IDS = new Set(['select', 'line', 'polyline', 'rect', 'circle',
    'arc', 'slot', 'polygon', 'ellipse', 'spline']);

  /**
   * Активная цель: «Деталь» или «Сечение» (спека §4.4 — следует за последним кликом).
   * В цели «Сечение» инструменты детали гасятся, палитра общая.
   */
  function setTarget(t) {
    const target = t === 'section' ? 'section' : 'detail';
    if (state.target === target) return;
    state.target = target;
    applyTargetPalette();
    updateTargetHint();
    if (sectionEditor) sectionEditor.setEnabled(target === 'section');
    draw();
  }

  /** Гашение инструментов детали в цели «Сечение». */
  function applyTargetPalette() {
    const sec = state.target === 'section';
    for (const [id] of palette.buttons) {
      const base = paletteBase.get(id);
      palette.setEnabled(id, sec ? (SECTION_TOOL_IDS.has(id) && !base) : base);
    }
  }

  /** Подсказка о цели — в командной строке 2D-режима.
   *  `cmd.set(null, …)` — не сбрасывать шаг идущей многошаговой команды. */
  function updateTargetHint() {
    if (state.target === 'section') {
      cmd.set(null, 'Цель: Сечение — рисуем сечение; клик по чертежу — вернуться к детали');
    } else if (state.tool && state.tool !== 'select') {
      cmd.set(null, toolStep(state.tool, cmd.step || 0));
    } else {
      cmd.set(null, 'Цель: Деталь');
    }
  }
```

- [ ] **Шаг 4: маршрутизация палитры**

В `onSelect` палитры (стр. 5809) — первой строкой внутри:

```js
    onSelect: (item, variantId) => {
      const id = item.id;
      /* ЦЕЛЬ «СЕЧЕНИЕ»: инструменты рисуют в панели сечения (палитра одна) */
      if (state.target === 'section' && SECTION_TOOL_IDS.has(id)) {
        if (sectionEditor) {
          sectionEditor.setTool(id);
          palette.setActive(id);
        }
        return;
      }
      if (id === 'details' || id === 'ops' || id === 'expressions' || id === 'edges'
```

- [ ] **Шаг 5: клик по холсту детали возвращает цель «Деталь»**

В обработчике `down` (канвас детали, `src/sketch/ui.js:2474`) — в самом начале:

```js
  function down(ev) {
    /* ЦЕЛЬ (спека §4.4): клик по чертежу детали — цель «Деталь» */
    if (state.target !== 'detail') setTarget('detail');
```

(вставка — первыми строками тела `down`, до обработки активного инлайн-поля).

- [ ] **Шаг 6: клик по холсту сечения переключает цель**

В `createSectionEditor` (задача 3) обработчик `pointerdown` уже вызывает
`o.onFocus()` — в `buildSectionPanel` он связан с `setTarget('section')` ✓.

- [ ] **Шаг 7: собрать и проверить**

Запуск: `npm run build` → код 0.
Запуск: `node --test 'tools/*.test.mjs'` → без новых FAIL.

- [ ] **Шаг 8: записать в леджер**

```powershell
node tools/_ledger.mjs $root '2026-11-06-sketch-section-editor-iterationB' "T6: цель «Деталь»/«Сечение» — переключение последним кликом, гашение инструментов детали через palette.setEnabled, маршрутизация палитры в цель"
```

---

## Задача 7: открытие редактора сечения, запись в карту правок, автооткрытие

**Файлы:**
- Изменить: `src/sketch/ui.js` — `openSectionEditor`, `applySectionToOp`,
  `pickSectionFromLibrary`, `commitAssign` (799), `optCard.onVariant` (5786),
  `setOpKind` (6742)

**Интерфейсы (производит):** `openSectionEditor(idx)`, `applySectionToOp(prof)`,
`state.sectionPending` — `{ prof, front } | null`.

- [ ] **Шаг 1: открытие редактора**

Добавить в `src/sketch/ui.js`:

```js
  /**
   * Открыть редактор сечения.
   * @param {number|null} idx индекс операции; null — новое сечение (pending)
   */
  function openSectionEditor(idx) {
    const cut = idx == null ? null : (panel.cuts || [])[idx];
    if (idx != null && !cut) { toast('Операция не найдена', 'err'); return false; }
    let own = true;
    if (cut) {
      const side = cutSide(cut, thick);
      own = sideState(side, face).own;
      if (!own) {
        fail('Операция на другой стороне — переключите сторону, чтобы править сечение');
        return false;
      }
    }
    sectionCtx = {
      idx: idx == null ? null : idx,
      front: cut ? (cut.front ? 'top' : 'bottom') : 'bottom',
      own,
      title: cut ? (kindLabel(kindOfCut(cut)) + ' #' + (idx + 1)) : 'Новый паз с профилем',
    };
    sectionDirty = false;
    openSketchPanel('section');
    setTarget('section');
    return true;
  }
```

- [ ] **Шаг 2: запись сечения в карту правок**

Добавить рядом:

```js
  /**
   * «Применить к операции»: сечение из редактора → карта правок операции.
   *
   * Запись идёт существующим путём: applySectionEdit кладёт в карту
   * {profEdited, profElems, profCc, w, d, params.side}; в модель её переносит
   * applyEdits (ui.js) вместе с гейтом стороны итерации A.
   *
   * @param {object} prof контур в СК редактора (канон: грань при Y=0)
   */
  function applySectionToOp(prof) {
    if (!prof) { fail('Сечение не нарисовано'); return false; }
    const t = Math.abs(thick || 16);
    if (sectionCtx && sectionCtx.idx == null) {
      /* НОВОЕ сечение (pending): операции ещё нет — ждём создания */
      state.sectionPending = { prof: JSON.parse(JSON.stringify(prof)), front: sectionCtx.front };
      toast('Сечение готово — подтвердите создание операции', 'ok');
      refreshSectionFields();
      return true;
    }
    const idx = sectionCtx ? sectionCtx.idx : null;
    const cut = idx == null ? null : (panel.cuts || [])[idx];
    if (!cut) { fail('Операция не найдена', 'err'); return false; }
    /* ПРАВИЛО СТОРОНЫ (итерация A): чужую сторону не правим */
    if (!sideState(cutSide(cut, t), face).own) {
      fail('Операция на другой стороне — переключите сторону, чтобы править');
      return false;
    }
    /* грань — из панели сечения */
    const front = (sectionCtx.front === 'top') ? 'top' : 'bottom';
    if ((cut.front ? 'top' : 'bottom') !== front) {
      applyParamTo(cut, 'profileGroove', 'side', front, t);
    }
    /* сечение — каноном (грань при Y=0); посадку на грань делает
       placeSectionOnFace внутри applySectionEdit */
    if (!applySectionEdit(cut, 'profileGroove', prof, t, idx, cutEdits, { keep: true, final: true })) {
      fail('Сечение не применено', 'err');
      return false;
    }
    sectionDirty = false;
    draw();
    refreshPanel();
    toast('Сечение применено к операции', 'ok');
    return true;
  }
```

> `applyParamTo` нужно добавить в импорт из `./opassign.js` (стр. 32–36).

- [ ] **Шаг 3: автооткрытие при смене вида операции**

В `optCard.onVariant` (стр. 5786) — в ветке `state.tool === 'assign'`:

```js
    onVariant: id => {
      if (state.tool === 'assign' && state.assign) {
        state.assign.kind = id;
        state.assign.params = defaultAssignParams(id, state.assign.ents);
        state.variant = id;
        setupAssignParams();
        draw();
        /* НОВЫЙ «ПАЗ С ПРОФИЛЕМ»: редактор сечения открывается сразу
           (спека §4.7) — сечение рисуется до создания операции. */
        if (id === 'profileGroove') {
          state.sectionPending = null;
          openSectionEditor(null);
        }
        return;
      }
      setTool(state.tool, id); draw();
    },
```

- [ ] **Шаг 4: новый «паз с профилем» — pending-сечение при создании операции**

В `commitAssign` (стр. 799) перед `const rec = buildNewCut(...)` внести:

```js
    /* НОВЫЙ «ПАЗ С ПРОФИЛЕМ» с нарисованным сечением (pending): сечение
       создаётся в редакторе сечения до операции — переносим его в запись.
       keep — без привязки к началу: позиция поперёк траектории живёт в X. */
    const pending = kind === 'profileGroove' ? state.sectionPending : null;
    const p2 = pending ? { ...p, profile: '' } : p;
    const rec = buildNewCut(kind, {
      traj, thk: t, side: pending ? (pending.front === 'top' ? 'top' : 'bottom') : side,
      params: p2, prof: pending ? pending.prof : undefined, keep: !!pending
    });
```

и сразу после `panel.cuts.push(rec);` / присвоения `idx`:

```js
    if (pending) {
      /* сечение — на грань операции (placeSectionOnFace) и в карту правок */
      applySectionEdit(rec, 'profileGroove', pending.prof, t, idx, cutEdits, { keep: true, final: true });
      state.sectionPending = null;
    }
```

- [ ] **Шаг 5: «Из библиотеки…» и «Сохранить в библиотеку…»**

Добавить в `src/sketch/ui.js`:

```js
  /** Профиль из библиотеки — в редактор сечения (копия геометрии). */
  function pickSectionFromLibrary() {
    const opts = profileOptions();
    if (!opts.length) { toast('Библиотека профилей пуста', 'info'); return; }
    const box = panelBoxes.get('section');
    if (!box) return;
    let sel = box.querySelector('select.rcad-sk-profile');
    if (!sel) {
      const row = document.createElement('div');
      row.className = 'rcad-sk-row';
      const lbl = document.createElement('span');
      lbl.textContent = 'Из библиотеки';
      sel = document.createElement('select');
      sel.className = 'rcad-sk-profile';
      row.appendChild(lbl);
      row.appendChild(sel);
      box.insertBefore(row, box.firstChild);
    }
    sel.innerHTML = '';
    for (const o of opts) {
      const op = document.createElement('option');
      op.value = o.value;
      op.textContent = o.label;
      sel.appendChild(op);
    }
    sel.onchange = () => {
      const rec = profileByIdAny(sel.value);
      const geom = rec ? geomOf(rec, Math.abs(thick || 16)) : null;
      if (!geom) return;
      if (sectionEditor) {
        sectionEditor.setContext({ prof: geom, front: sectionCtx ? sectionCtx.front : 'bottom', thk, idx: sectionCtx ? sectionCtx.idx : null, own: true });
        sectionDirty = true;
        refreshSectionFields();
      }
    };
  }
```

> `geomOf` нужно импортировать из `./profilelib.js` (стр. 37).

Кнопка «Сохранить в библиотеку…» использует существующий `saveSectionToLibrary(idx, name)`
(стр. 6847) — он берёт сечение из записи операции; для pending-сечения (операции
нет) сохранять нечего — кнопка в pending-режиме выводит подсказку.

- [ ] **Шаг 6: кнопки и поля панели сечения**

В `buildSectionPanel` (задача 4) добавить содержимое панели:

```js
    /* шапка */
    const head = document.createElement('div');
    head.className = 'rcad-sk-row';
    const hLbl = document.createElement('span');
    hLbl.textContent = sectionCtx && sectionCtx.title ? sectionCtx.title : 'Сечение паза';
    head.appendChild(hLbl);
    box.appendChild(head);

    box.appendChild(sectionEditor.element);

    /* параметры сечения */
    const row1 = document.createElement('div');
    row1.className = 'rcad-sk-row';
    const wLbl = document.createElement('span'); wLbl.textContent = 'Ширина (W)';
    const wVal = document.createElement('span'); wVal.className = 'rcad-sk-val rcad-sk-w'; wVal.textContent = '—';
    const dLbl = document.createElement('span'); dLbl.textContent = 'Глубина (D)';
    const dVal = document.createElement('span'); dVal.className = 'rcad-sk-val rcad-sk-d'; dVal.textContent = '—';
    row1.appendChild(wLbl); row1.appendChild(wVal); row1.appendChild(dLbl); row1.appendChild(dVal);
    box.appendChild(row1);

    /* смещение по X и грань */
    const row2 = document.createElement('div');
    row2.className = 'rcad-sk-row';
    const xLbl = document.createElement('span'); xLbl.textContent = 'Смещение по X';
    const xIn = document.createElement('input');
    xIn.type = 'number';
    xIn.className = 'rcad-cell-in';
    xIn.step = '0.5';
    xIn.value = '0';
    xIn.title = 'смещение сечения от линии траектории, мм';
    xIn.oninput = () => { if (sectionEditor) sectionEditor.setOffsetX(Number(xIn.value) || 0); };
    const fLbl = document.createElement('span'); fLbl.textContent = 'Грань';
    const fSel = document.createElement('select');
    fSel.className = 'rcad-sk-face';
    for (const [v, t2] of [['top', 'Лицевая (Z+)'], ['bottom', 'Обратная (Z−)']]) {
      const op = document.createElement('option');
      op.value = v; op.textContent = t2;
      fSel.appendChild(op);
    }
    fSel.value = sectionCtx && sectionCtx.front ? sectionCtx.front : 'bottom';
    fSel.onchange = () => {
      if (sectionCtx) sectionCtx.front = fSel.value;
      if (sectionCtx && sectionCtx.idx != null) applySectionToOp(sectionEditor ? sectionEditor.contour() : null);
    };
    row2.appendChild(xLbl); row2.appendChild(xIn); row2.appendChild(fLbl); row2.appendChild(fSel);
    box.appendChild(row2);

    /* кнопки */
    const acts = document.createElement('div');
    acts.className = 'rcad-sk-actions';
    const mk = (label, title, fn, dis) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rcad-tree-btn';
      b.textContent = label;
      b.title = title;
      b.disabled = !!dis;
      b.onclick = fn;
      acts.appendChild(b);
      return b;
    };
    mk('Из библиотеки…', 'Взять профиль из библиотеки профилей', () => pickSectionFromLibrary());
    mk('Сохранить в библиотеку…', 'Сохранить сечение в библиотеку профилей',
      () => {
        if (sectionCtx && sectionCtx.idx == null) { toast('Сначала примените сечение к операции', 'info'); return; }
        saveSectionToLibrary(sectionCtx.idx);
      });
    mk('Применить к операции', 'Записать сечение в операцию (в модель — по «Применить»)',
      () => sectionEditor && sectionEditor.apply(),
      !(sectionCtx && sectionCtx.own !== false));
    mk('Очистить', 'Очистить холст сечения', () => sectionEditor && sectionEditor.clear());
    box.appendChild(acts);
```

> Порядок: `sectionEditor.element` должен добавляться РОВНО ОДИН раз — при
> `refreshPanel` коробка очищается (`box.innerHTML = ''`), а элемент редактора
> переносится заново. Поэтому `box.appendChild(sectionEditor.element)` стоит
> внутри `buildSectionPanel` (он и вызывается при каждой пересборке), а поля и
> кнопки — после него.

- [ ] **Шаг 7: собрать и прогнать юниты**

Запуск: `npm run build` → код 0.
Запуск: `node --test 'tools/*.test.mjs'` → без новых FAIL.

- [ ] **Шаг 8: записать в леджер**

```powershell
node tools/_ledger.mjs $root '2026-11-06-sketch-section-editor-iterationB' "T7: открытие редактора сечения, запись в карту правок (applySectionEdit keep+final), автооткрытие при смене вида, pending-сечение для нового «паза с профилем», кнопки и поля панели"
```

---

## Задача 8: E2E-проверка

**Файлы:**
- Создать: `tools/sketch.section.e2e.mjs`

**Интерфейсы (потребляет):** `mode.section.*` (задача 4), `mode.applyEdits()`
(существующий), `window.__viewer.model` (существующий).

- [ ] **Шаг 1: написать e2e**

`tools/sketch.section.e2e.mjs` (шаблон — из `tools/sketch.profile.e2e.mjs`):

```js
/**
 * E2E-проверка подпроекта B — РЕДАКТОР СЕЧЕНИЯ (профиля) паза.
 *
 *   1. панель сечения открывается кнопкой «Сечение…»;
 *   2. в сечении рисуется прямоугольник ТЕМИ ЖЕ инструментами палитры;
 *   3. «Применить к операции» → в модели prof непустой, w/d = габарит, X сохранён;
 *   4. библиотека: профиль из библиотеки распознаётся по геометрии;
 *   5. цель переключается последним кликом, инструменты детали гасятся;
 *   6. правило стороны: для чужой стороны правка отклоняется.
 *
 * Запуск: node tools/sketch.section.e2e.mjs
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

/* панель сечения открыта? */
const sectionOpen = () => page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const s = m.section && m.section.state();
  return { open: !!(m.section && m.section.isOpen()), state: s };
});
/* экранная точка в СК сечения */
const secPoint = (x, y) => page.evaluate(([x, y]) => {
  const m = window.__viewer.sketchMode;
  const p = m.section.project({ x, y });
  if (!p) return null;
  const cv = document.querySelector('.rcad-sk-section-canvas');
  if (!cv) return null;
  const r = cv.getBoundingClientRect();
  return { x: r.left + p.x, y: r.top + p.y };
}, [x, y]);
/* модель: панель детали 577 */
const modelCut = idx => page.evaluate(i => {
  const walk = n => {
    if (!n) return null;
    if (String(n.uid) === '577') return n;
    for (const c of n.children || []) { const r = walk(c); if (r) return r; }
    return null;
  };
  const n = walk(window.__viewer.model.root);
  const cuts = (n && n.panel && n.panel.cuts) || [];
  return cuts[i] || null;
}, idx);

/* =============== 1. открытие панели =============== */
const opened = await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  return m.section.open(0);
});
await page.waitForTimeout(500);
let st = await sectionOpen();
check('панель сечения открывается по кнопке «Сечение…»', !!opened && st.open, JSON.stringify(st.state));

/* =============== 2. рисование в сечении =============== */
await page.click('.rcad-palette button[data-id="rect"]').catch(() => {});
await page.waitForTimeout(250);
const p1 = await secPoint(0, 0);
const p2 = await secPoint(10, 6);
if (p1 && p2) {
  await page.mouse.click(p1.x, p1.y);
  await page.waitForTimeout(200);
  await page.mouse.click(p2.x, p2.y);
  await page.waitForTimeout(350);
}
st = await sectionOpen();
check('в сечении рисуется прямоугольник (4 элемента)', st.state && st.state.count === 4,
  st.state ? 'элементов: ' + st.state.count : 'нет состояния');
const prof = await page.evaluate(() => window.__viewer.sketchMode.section.contour());
check('контур сечения непустой', !!(prof && prof.elems && prof.elems.length === 4),
  prof ? 'элементов: ' + prof.elems.length : 'нет');

/* =============== 3. применение к операции =============== */
const applied = await page.evaluate(() => window.__viewer.sketchMode.section.apply());
await page.waitForTimeout(400);
check('«Применить к операции» — принято', !!applied, String(applied));
await page.evaluate(() => window.__viewer.sketchMode.applyEdits());
await page.waitForTimeout(800);
const cut = await modelCut(0);
check('в модели: тип 1 (паз с профилем)', cut && String(cut.ptype) === '1', cut ? 'ptype=' + cut.ptype : 'нет записи');
check('в модели: сечение непустое (4 элемента)',
  cut && cut.prof && cut.prof.elems && cut.prof.elems.length === 4,
  cut && cut.prof ? 'элементов: ' + cut.prof.elems.length : 'нет профиля');
check('в модели: ширина/глубина — из габарита',
  cut && Math.abs(cut.w - 10) < 0.05 && Math.abs(cut.d - 6) < 0.05,
  cut ? 'w=' + cut.w + ' d=' + cut.d : '');
check('в модели: позиция по X сохранена (0…10)',
  cut && cut.prof && cut.prof.elems[0] && Math.abs(cut.prof.elems[0].p1.x) < 0.05,
  cut && cut.prof ? 'x0=' + cut.prof.elems[0].p1.x : '');

/* =============== 4. библиотека =============== */
const libId = await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const op = m.activeOp();
  return op && op.fields ? (op.fields.find(f => f.key === 'profile') || {}).value : null;
});
check('поле «Профиль» — по геометрии (профиль узнан)', !!libId, String(libId));

/* =============== 5. цель и гашение инструментов =============== */
const target = await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const before = document.querySelector('.rcad-palette button[data-id="gaps"]');
  return { gapsDisabled: before ? before.disabled : null, state: m.section.state() };
});
check('в цели «Сечение» инструменты детали гасятся', target.gapsDisabled === true,
  'gaps.disabled=' + target.gapsDisabled);

/* =============== 6. правило стороны =============== */
await page.evaluate(() => window.__viewer.sketchMode.setFace('bottom'));
await page.waitForTimeout(500);
const ownOnBottom = await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const s = m.section.state();
  return s ? s.own : null;
});
check('на чужой стороне сечение не правится', ownOnBottom === false, String(ownOnBottom));

check('без ошибок в консоли', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

console.log('\nИТОГО: ' + pass + ' ok, ' + fail + ' FAIL');
await browser.close();
process.exit(fail ? 1 : 0);
```

- [ ] **Шаг 2: собрать и прогнать**

Запуск: `npm run build` → код 0.
Запуск: `node tools/sketch.section.e2e.mjs` → ожидаемо `ИТОГО: N ok, 0 FAIL`.

Если падает — править e2e (не продукт) до зелёного состояния; расхождения
фиксировать в леджере.

- [ ] **Шаг 3: записать в леджер**

```powershell
node tools/_ledger.mjs $root '2026-11-06-sketch-section-editor-iterationB' "T8: e2e tools/sketch.section.e2e.mjs — открытие панели, рисование, применение (prof/w/d/X), библиотека, цель, правило стороны — 0 FAIL"
```

---

## Задача 9: мутационная проверка M1–M4

**Файлы:** временные скрипты `tools/_mutB*.mjs` (удаляются после проверки).

**Правило:** перед мутацией — снимок SHA-256 файла; после откат�� — сверка
хеша. Проверка обязательна: тест, который не падает при поломке, worthless.

| мутация | что ломаем | где ждём провала |
|---|---|---|
| M1 | не зеркалить сечение на верхней грани (`mirrorForFace`: `front ? mirror : prof` → всегда `prof`) | e2e |
| M2 | потерять позицию по X (в `resolveSection` ветка `keep` → привязка к началу) | e2e |
| M3 | разрешить «Применить» для чужой стороны (снять гейт в `applySectionToOp`) | e2e |
| M4 | не обновлять `w`/`d` из габарита (`applySectionTo`: не писать `rec.w`/`rec.d`) | юниты |

- [ ] **Шаг 1: M1 — не зеркалить**

Снимок SHA-256 `src/sketch/section-editor.js` → правка `mirrorForFace` →
`node tools/sketch.section.e2e.mjs` → ожидаемо FAIL (зеркало верхней грани) →
откат → сверка SHA-256.

- [ ] **Шаг 2: M2 — потеря позиции по X**

Правка в `src/sketch/opassign.js` (ветка `opts.keep` → `anchorProfile(src)`) →
`node tools/sketch.section.e2e.mjs` → ожидаемо FAIL (X не сохранён) → откат →
сверка SHA-256.

- [ ] **Шаг 3: M3 — применить для чужой стороны**

Убрать проверку `sideState(cutSide(cut, t), face).own` в `applySectionToOp`
(`src/sketch/ui.js`) → `node tools/sketch.section.e2e.mjs` → ожидаемо FAIL →
откат → сверка SHA-256.

- [ ] **Шаг 4: M4 — не обновлять w/d**

В `src/sketch/opassign.js` → `applySectionTo`: убрать `rec.w = r3(sec.bb.w); rec.d = r3(sec.bb.h);`
→ `node --test tools/sketch.section.test.mjs` → ожидаемо FAIL → откат →
сверка SHA-256.

- [ ] **Шаг 5: итог**

Все 4 мутации отбиты (4/4), откат побайтовый (SHA-256 совпал по всем файлам).
Удалить временные скрипты через `mavis-trash`.

- [ ] **Шаг 6: записать в леджер**

```powershell
node tools/_ledger.mjs $root '2026-11-06-sketch-section-editor-iterationB' "T9: мутационная проверка M1–M4 — 4/4 отбиты, откат побайтовый по SHA-256"
```

---

## Задача 10: документация и приёмка

**Файлы:**
- Изменить: `docs/agents/cuts.md` — раздел «Редактор сечения»
- Изменить: `AGENTS.md` — правило про сечение
- Изменить: `docs/superpowers/specs/2026-10-23-sketch-editor-rewrite-design.md` — §73
- Изменить: `.superpowers/sdd/2026-11-06-sketch-section-editor-iterationB/progress.md`

- [ ] **Шаг 1: `docs/agents/cuts.md`**

Добавить раздел «Редактор сечения (подпроект B)»:

```markdown
## Редактор сечения (подпроект B)

Сечение паза рисуется в **отдельной панели справа** (`sk-section`), а не на
детали: свой чертёж в СК **X — поперёк траектории** (`0` — линия траектории),
**Y — глубина от грани** (`0` — грань, вглубь материала; на экране Y вниз).
Полоса материала `0…thk` — фон; **точки вне полосы разрешены** (профиль
символичен, обрезки нет).

Перевод модель ↔ редактор — отражение `Y → thk − Y` (`mirrorProfileY`):
нижняя грань — без отражения, верхняя — с отражением (эталон Базиса:
`front="1" → prof ccw="0"`, `front="0" → ccw="1"`).

Запись: редактор кладёт правку в карту правок
`{profEdited, profElems, profCc, w, d, params.side, profFinal}`; в модель её
переносит `applyEdits` — вместе с гейтом стороны. `keep` (без привязки к
началу) сохраняет **позицию поперёк траектории**; `off` у профильных пазов
остаётся `0` (3D-сторона его не читает).

Сторона операции — по-прежнему `src/sketch/side.js → sideState`: для чужой
стороны кнопка «Сечение…» недоступна, «Применить к операции» отклоняется.

**Долг:** сечение, вышедшее за полосу материала, 3D трактует как **профиль
фрезы** (`brep-worker.js → cutterBBox`: верх профиля на грани, кончик вглубь).
```

- [ ] **Шаг 2: `AGENTS.md`**

В таблицу файлов добавить строку:

```
| `docs/agents/cuts.md` | пазы: сечение рисуется в панели сечения; точки вне материала допустимы; `off` у профильных пазов = 0 |
```

и в «КРИТИЧЕСКИЕ ПРАВИЛА» — строку:

```
**Сечение паза:** рисуется в панели сечения (СК: X поперёк траектории, Y — глубина от грани); точки вне полосы материала допустимы; позиция по X хранится в координатах `prof` (`off` = 0).
```

- [ ] **Шаг 3: §73 основной спеки**

В `docs/superpowers/specs/2026-10-23-sketch-editor-rewrite-design.md` добавить
раздел §73 со ссылкой на спеку подпроекта B, перечнем сделанного, числами
проверок и таблицей «Ожидание → Факт».

- [ ] **Шаг 4: приёмка**

Запуски (PowerShell):

```powershell
$root='E:\Работа\YandexDisk\Bazis8\Скрипты\Кабанизм\AGENTS\webviewer'
Set-Location -LiteralPath $root
& npm --prefix $root run build
node --test 'tools/*.test.mjs'
node tools/sketch.section.test.mjs
node tools/sketch.section.e2e.mjs
node tools/sketch.consts.e2e.mjs
node tools/sketch.side.e2e.mjs
node tools/sketch.profile.e2e.mjs
node tools/_e2e_all.mjs
```

Критерии приёмки:

- `npm run build` — код 0;
- `node --test 'tools/*.test.mjs'` — 0 FAIL;
- `node tools/_e2e_all.mjs` — `ИТОГО: N ok, 0 FAIL`;
- новый e2e — 0 FAIL;
- EOL: `src/sketch/ui.js` — CRLF; `src/sketch/section-editor.js`,
  `src/sketch/opassign.js`, `src/sketch/ui/*.js`, `src/ui/theme.css`,
  `tools/*.mjs`, спеки/планы/docs/AGENTS.md — LF; леджер — CRLF.

Проверка EOL (PowerShell):

```powershell
function Eol([string]$p) {
  $b=[IO.File]::ReadAllBytes($p); $crlf=0; $bare=0
  for($i=0;$i -lt $b.Length;$i++){ if($b[$i] -eq 10){ if($i -gt 0 -and $b[$i-1] -eq 13){$crlf++} else {$bare++} } }
  "{0}: CRLF={1} bareLF={2}" -f (Split-Path $p -Leaf), $crlf, $bare
}
Eol "$root\src\sketch\ui.js"
Eol "$root\src\sketch\section-editor.js"
Eol "$root\src\sketch\opassign.js"
Eol "$root\src\ui\theme.css"
Eol "$root\tools\sketch.section.test.mjs"
Eol "$root\tools\sketch.section.e2e.mjs"
Eol "$root\.superpowers\sdd\2026-11-06-sketch-section-editor-iterationB\progress.md"
```

- [ ] **Шаг 5: леджер — итог**

```powershell
node tools/_ledger.mjs $root '2026-11-06-sketch-section-editor-iterationB' "T10: документация (docs/agents/cuts.md, AGENTS.md, §73 основной спеки) + приёмка: сборка — код 0; юниты — 0 FAIL; сводный e2e — 0 FAIL; EOL — без нарушений"
```

---

## Сводка задач

| # | задача | поставляет |
|---|---|---|
| 1 | чистая геометрия сечения | `section-editor.js` (чистые функции), юниты 10/10 |
| 2 | путь записи (`keep`/`final`) | `opassign.js`, юниты 15/15 |
| 3 | интерактивный модуль | `createSectionEditor`, юниты 18/18 |
| 4 | док-панель `sk-section` | `ui.js`, `theme.css`, `mode.section` |
| 5 | кнопка «Сечение…», удаление мини-вида | `panels.js`, `entitiespanel.js`, `ui/section.js` удалён |
| 6 | цель и маршрутизация палитры | `ui.js` |
| 7 | открытие/запись/автооткрытие | `ui.js` |
| 8 | e2e | `tools/sketch.section.e2e.mjs` — 0 FAIL |
| 9 | мутации M1–M4 | 4/4 отбиты, откат по SHA-256 |
| 10 | документация и приёмка | docs, AGENTS.md, §73, леджер |

## Что НЕ входит в подпроект B

- «Сечение торца» рядом с чертежом лицевой пласти (долг итерации A).
- Библиотека профилей с превью в списке (долг, спека §9).
- Исправление давнего расхождения: **профиль из библиотеки на верхней грани**
  кладётся в запись каноном (грань при `Y=0`), хотя `front=1` — 3D режет по
  геометрии сечения и паз оказывается на нижней грани. Редактор сечения этот
  случай обходит (сечение всегда кладётся на грань через `placeSectionOnFace`),
  но общий путь `buildNewCut` с библиотечным профилем остаётся прежним.
- Пересборка BREP-тела в 3D на лету (открытый вопрос подпроекта C).
