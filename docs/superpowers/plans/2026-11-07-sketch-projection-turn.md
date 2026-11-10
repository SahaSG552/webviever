# Переход 3D→2D поворотом проекции — план реализации

> **Для агентных исполнителей:** обязательный под-скилл: `superpowers:executing-plans`
> (пошагово, с контрольными точками) или `superpowers:subagent-driven-development`.
> Шаги отмечаются чекбоксами (`- [ ]`).

**Цель:** 2D-режим веб-вьюера становится **одним** и работает поверх 3D: даблклик по
грани детали разворачивает камеру 3D на эту грань, и 2D-слой (контур, отверстия, пазы,
размеры) ложится **поверх самой 3D-детали** — тем же поворотом и масштабом. Изоляция
детали, «крен текущий, без разворотов», переход на противоположную грань кнопкой с
разворотом камеры, правки видны и в 2D, и в 3D.

**Архитектура:** кадром владеет **камера 3D** (ортографическая). 2D-редактор
(`src/sketch/ui.js`) больше не имеет своей ортокамеры и модели вида `nav.js`:
`project`/`unproject` идут через камеру 3D, кадрирование/зум/панорама — через неё же.
Публичный контракт `mode.view.*` сохраняется. 3D-сторона (`src/main.js`) владеет
камерой и отдаёт её редактору через `deps.view3d`; чистая геометрия камеры — в
`src/part-drawing-mode.js`.

**Технологии:** ES-модули без сборки, Canvas 2D поверх WebGL, three.js
(`OrthographicCamera`), `node:test` (юниты), Playwright + локальный Chrome (e2e),
`npm run build` (Vite).

---

## Глобальные ограничения

- Язык кода, комментариев, документации — **русский**.
- **Репозиторий не под git.** «Коммит» = строка в леджере:
  `node tools/_ledger.mjs <root> '2026-11-07-sketch-projection-turn-iterationC' "<строка>"`.
- **EOL (перевод строки) — строго:**
  - `src/main.js`, `src/sketch/ui.js` — **CRLF**;
  - `src/part-drawing-mode.js`, `src/sketch/frames.js`, `src/sketch/ui/*.js`,
    `src/ui/theme.css`, `tools/*`, спеки/планы/docs/AGENTS.md — **LF**;
  - леджеры — **CRLF**.
  - Патч-скрипты для CRLF: чтение → нормализация `\r\n`→`\n` → замена → обратно
    в `\r\n`.
- **Удаление файлов — только через `mavis-trash`:**
  `& 'C:\Users\User\.minimax\bin\mavis-trash.cmd' -- "<абсолютный путь>"`.
  `Remove-Item` / `rm` / `Set-Content` заблокированы политикой.
- **Правки в `src/`** — точечные `edit` либо node-скрипты `tools/_patchC*.mjs`
  с обязательной проверкой `indexOf` до записи. Инлайн `node -e` с записью
  файлов запрещён.
- **Формат `.b3d` / `model.xml` не меняем.** Атрибут `layer` в `<butt>` не вводим.
- **Границы (решение 3а):** правим `src/main.js` и `src/part-drawing-mode.js`
  точечно; `src/brep-worker.js` и `src/tree.js` **не трогаем**.
- **Чужое не трогаем:** `src/scripts/panel.js` (чип «Скрипты»), чужие временные
  пробы в `tools/` (`_probe_overlay.mjs`, `_probe_panels.mjs`, `_probe_profile3d.mjs`).
- **Правило стороны (итерация A) не обходим:** чужая сторона — только просмотр,
  запись в модель не идёт (`src/sketch/side.js → sideState`).
- **Редактор сечения (подпроект B) не ломаем:** панель `sk-section`, цель
  «Деталь / Сечение», карта правок — работают как раньше.
- Параллельно в том же workspace работают другие сессии — их файлы не трогаем,
  счётчики юнитов в отчётах могут плавать.

## Спецификация

`docs/superpowers/specs/2026-11-07-sketch-projection-turn-design.md`
(решения пользователя — 1а / **2б** / 3а — приняты 2026-11-07). Ссылки ниже — на её
разделы.

---

## Карта файлов

| файл | действие | ответственность |
|---|---|---|
| `src/part-drawing-mode.js` | изменить | **чистая** геометрия камеры: `faceCamera`, `flipCamera`, `alignCameraToArea`, `fitCameraToBox`, `cameraState` |
| `src/main.js` | изменить | вход в режим C (даблклик / кнопка дерева / deep-link / MCP / `window.__openSketch`); ортокамера; изоляция детали; возврат вида; `deps.view3d` — мост управления камерой |
| `src/sketch/ui.js` | изменить | проекция через камеру 3D; кадрирование/зум/панорама по камере; прозрачный фон; кнопка «Противоположная грань»; удаление своей ортокамеры |
| `src/sketch/nav.js` | **удалить** | модель вида 2D больше не нужна (§4.6 спеки) |
| `src/sketch/frames.js` | не трогаем | `to3d/to2d/faceOfNormal` — как есть |
| `src/sketch/side.js` | не трогаем | правило стороны (A) |
| `src/brep-worker.js` | не трогаем | сборка геометрии |
| `src/tree.js` | не трогаем | пункты меню «Режим чертежа» / «Редактировать чертёж (2D)» остаются |
| `tools/sketch.projection.test.mjs` | **новый** | юниты чистой геометрии камеры |
| `tools/sketch.projection.e2e.mjs` | **новый** | e2e режима C |
| `tools/sketch.*.e2e.mjs` (35 наборов) | изменить | переводятся с изолированного редактора на режим C (T8) |
| `docs/agents/architecture.md` | изменить | режим поворота проекции: слой, входы, границы |
| `AGENTS.md` | изменить | правило «2D всегда поверх 3D; изолированного 2D-редактора нет» |
| `docs/superpowers/specs/2026-10-23-sketch-editor-rewrite-design.md` | изменить | §74 — итог подпроекта C |

### Ключевые решения (зафиксированы здесь, чтобы задачи не расходились)

1. **2D-режим один** (решение 2б): изолированного 2D-редактора не будет. Даблклик,
   пункт «Редактировать чертёж (2D)», deep-link `?sketch=`, MCP `openSketch` и
   `window.__openSketch` открывают **режим C**.
2. **Кадром владеет камера 3D.** Своя ортокамера 2D-редактора и модель вида
   `src/sketch/nav.js` удаляются; публичный контракт `mode.view.*` (`project`,
   `unproject`, `fitAll`, `zoom`, `pan`, `showBox`, `zoomToSelection`, `state`,
   `bounds`, `area`) **сохраняется** — меняется реализация.
3. **Проекция — через камеру 3D**, а не «посчитать аффинное преобразование»: одна и та
   же проекция для 3D-детали и 2D-слоя даёт совпадение до пикселя.
4. **Крен камеры сохраняется** — `camera.up` не трогаем (в отличие от
   `drawingView`, где крен округляется до кратного 90°).
5. **Камера — ортографическая**: при входе переключаемся на `orthoCam`; тип камеры и
   вид восстанавливаются при выходе.
6. **Вписывание габарита — по углам в camera-space** (угол среза произвольный), а не
   по осям панели.
7. **Зона чертежа `area`** остаётся зоной **взаимодействия** (правая колонка панелей и
   консоль параметров исключены), а проекция 2D-слоя идёт по **всему холсту**.
8. **«Режим чертежа» 3D** (`openPartDrawing`, пункт в меню дерева) **не трогаем** —
   он остаётся отдельной read-only возможностью; `src/tree.js` не правим.
9. **Торцы не редактируются**: даблклик по торцу → сообщение «редактируются только
   пласти A и B», режим не открывается.
10. **Запись — существующий путь** (решение 1а): `applyEdits` → `editNode` → `brepMesh`.
    Нового кода записи не пишем.
11. **Прозрачный фон**: заливка листа и «бумага» лица панели отключаются.
12. **`showInfo` при отсутствии панели `#info`** — известный долг; в C 2D-режим снимает
    панель, поэтому `showInfo` должен проверять наличие панели (мелкая правка в
    `src/main.js`, отдельным шагом T5).

---

## Задача 1: чистая геометрия камеры (без DOM)

**Файлы:**
- Изменить: `src/part-drawing-mode.js` (LF)
- Создать: `tools/sketch.projection.test.mjs` (LF)

**Интерфейсы (产出):**
- `faceCamera(basis, camera, controls, face)` → `{position, target, up, side}` —
  камера на нормаль грани, **крен текущий** (`camera.up` сохраняется), сторона — по
  знаку текущего взгляда.
- `flipCamera(camera, controls)` → `{position, target, up}` — разворот на
  противоположную сторону детали вокруг нормали, `up` тот же, `target` на месте.
- `alignCameraToArea(camera, controls, area, canvasW, canvasH)` → сдвиг цели так,
  чтобы деталь встала в центр зоны чертежа.
- `fitCameraToBox(camera, controls, corners, aspect, margin)` → вписать набор
  мировых точек в фрустум (по углам в camera-space), вернуть `{half, target}`.
- `cameraState(camera, controls)` → `{cx, cy, zoom, base}` — для `mode.view.state()`.

- [ ] **Шаг 1: написать падающие юниты**

`tools/sketch.projection.test.mjs`:

```js
// Юнит-тесты подпроекта C: геометрия камеры режима поворота проекции.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  partBasis, faceCamera, flipCamera, alignCameraToArea, fitCameraToBox, cameraState
} from '../src/part-drawing-mode.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
```

Проверки:
1. `faceCamera` — камера смотрит по нормали грани: `dot(normalize(position − target), n) ≈ 1`
   для `face='top'`; `camera.up` **не изменился** (крен сохранён); `target` — в
   плоскости детали.
2. `faceCamera` со стороны «снизу» (`side = −1`) — dot ≈ −1, up тот же.
3. `flipCamera` — после разворота dot ≈ −1 (относительно прежнего), `up` не изменился,
   `target` не сдвинулся.
4. `alignCameraToArea` — сдвиг цели компенсирует смещение зоны: центр детали после
   сдвига попадает в центр `area` (проверка через проекцию камеры).
5. `fitCameraToBox` — все углы попадают внутрь фрустума, `half` ≥ нужного.
6. `cameraState` — `cx/cy` — панельные координаты цели; `zoom` — отношение текущего
   масштаба к «вписанному».

- [ ] **Шаг 2: прогнать — должны упасть** (`node --test tools/sketch.projection.test.mjs`)

- [ ] **Шаг 3: реализовать в `src/part-drawing-mode.js`**

Ключевые формулы (свободный код, три.js):

```js
export function faceCamera(basis, camera, controls, face = 'top') {
  const n = basis.n.clone().normalize();
  const dir = new THREE.Vector3().subVectors(camera.position, controls.target);
  if (dir.lengthSq() < EPS) dir.copy(n);
  dir.normalize();
  const side = dir.dot(n) >= 0 ? 1 : -1;          // с какой стороны смотрим
  const out = n.clone().multiplyScalar(side);     // от детали к камере
  const target = basis.origin.clone();             // центр детали (уточняется вызывающим)
  const position = target.clone().addScaledVector(out, Math.max(basis.size || 100, 1) * 3);
  // up НЕ трогаем: крен текущий (спека §4.3, п.3)
  return { position, target, up: camera.up.clone(), side, out };
}
```

*Важно:* `up` не пересчитывается. three.js в `lookAt` ортогонализует `up` относительно
направления взгляда — этого достаточно, крен сохраняется с точностью до ортогонализации.

```js
export function flipCamera(camera, controls) {
  // разворот на противоположную сторону: направление взгляда меняется на обратное,
  // up сохраняется, target на месте
  const dir = new THREE.Vector3().subVectors(camera.position, controls.target).normalize();
  const target = controls.target.clone();
  const position = target.clone().addScaledVector(dir, -1);
  return { position, target, up: camera.up.clone() };
}
```

```js
export function alignCameraToArea(camera, controls, area, canvasW, canvasH) {
  const k = (camera.zoom || 1) * 2 * halfHeight(camera) / Math.max(1, canvasH); // мм на пиксель
  const dx = (area.x + area.w / 2) - canvasW / 2;
  const dy = (area.y + area.h / 2) - canvasH / 2;
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const shift = right.multiplyScalar(dx * k).add(up.multiplyScalar(dy * k));
  controls.target.add(shift);
  return controls.target.clone();
}
```

```js
export function fitCameraToBox(camera, controls, corners, aspect, margin = 1.12) {
  // 1. центр = середина bbox мировых точек → target
  // 2. углы в camera-space: camera.worldToLocal(p) → X, Y относительно оси камеры
  // 3. halfW = max|X|, halfH = max|Y| (относительно target в camera-space)
  // 4. half = max(halfH, halfW / aspect) * margin
  // 5. вернуть {half, target}
}
```

- [ ] **Шаг 4: прогнать юниты** — `node --test tools/sketch.projection.test.mjs` → PASS.

- [ ] **Шаг 5: леджер**

```
node tools/_ledger.mjs <root> '2026-11-07-sketch-projection-turn-iterationC' 'T1: чистая геометрия камеры (faceCamera/flipCamera/alignCameraToArea/fitCameraToBox/cameraState) + юниты'
```

---

## Задача 2: 2D-слой проецируется камерой 3D

**Файлы:**
- Изменить: `src/sketch/ui.js` (CRLF!)

**Контракт `deps`** (расширяется):

```js
openSketchMode(n, {
  renderer, editNode, face, toast, onDispose,
  camera3d,        // THREE.Camera — ортокамера 3D (владелец — main.js)
  view3d           // мост управления камерой: {fit, zoom, pan, flip, align, state, half, target}
})
```

- [ ] **Шаг 1: `project` через камеру 3D**

`ui.js:1705` — заменить тело:

```js
const project = p => {
  const q = to3d(F, p);                       // локальные координаты детали
  const w = localToWorld(q.x, q.y, q.z);      // мир
  const v = w.clone().project(deps.camera3d); // NDC камеры 3D
  return { x: (v.x + 1) / 2 * rw, y: (1 - v.y) / 2 * rh };
};
```

`rw/rh` — размер холста 2D в CSS-пикселях; он совпадает с холстом 3D
(`cv.style.left/top/width` = прямоугольник 3D-канваса), поэтому координаты
**клиентские** — контракт `mode.view.project` не меняется.

- [ ] **Шаг 2: `unproject` через камеру 3D**

`ui.js:1731` — NDC теперь от **всего холста** (не от `area`):

```js
const unproject = (px, py) => {
  const nx = (px - canvasLeft) / Math.max(1, canvasW) * 2 - 1;
  const ny = -((py - canvasTop) / Math.max(1, canvasH) * 2 - 1);
  ray.setFromCamera(new THREE.Vector2(nx, ny), deps.camera3d);
  const hit = new THREE.Vector3();
  if (!ray.ray.intersectPlane(plane, hit)) return null;
  hit.applyMatrix4(inv);
  return to2d(F, { x: hit.x, y: hit.y, z: hit.z });
};
```

`plane` — плоскость грани: нормаль `localDir(F.n)`, точка `world2({x: 0, y: 0})`
(начало кадра: `z = thk` для `top`, `z = 0` для `bottom`). Существующий `applyPlane()`
(`ui.js:1725`) подходит — пересчитывается при смене грани.

- [ ] **Шаг 3: `canvasLeft/Top/Width/Height`** — взять из `deps.renderer.domElement.getBoundingClientRect()`
  (уже есть в `resize()`, `ui.js:1648`).

- [ ] **Шаг 4: `applyCamera()`** — больше не позиционирует внутреннюю ортокамеру;
  в режиме C кадром владеет камера 3D. Функцию оставляем только для случая, когда
  `deps.camera3d` не передан (страховка; в C всегда передан).

- [ ] **Шаг 5: перерисовка при движении камеры** — `draw()` должен вызываться при
  изменении камеры 3D (зум/панорама/разворот). Подписаться на события камеры либо
  перерисовывать из обработчиков зума/панорамы (T3).

- [ ] **Шаг 6: сборка** — `npm run build` (код 0).

- [ ] **Шаг 7: леджер** — строка в леджер.

---

## Задача 3: кадрирование, зум, панорама — по камере 3D

**Файлы:**
- Изменить: `src/sketch/ui.js` (CRLF)
- Удалить: `src/sketch/nav.js` (через `mavis-trash`)

- [ ] **Шаг 1: мост `deps.view3d` в `src/main.js`**

В `main.js` собрать объект управления камерой (владелец камеры — 3D-сторона):

```js
const view3d = {
  camera: activeCam,
  controls,
  half: () => orthoHalf,
  setHalf(h) { orthoHalf = h; обновить left/right/top/bottom + updateProjectionMatrix(); },
  target: () => controls.target.clone(),
  setTarget(v) { controls.target.copy(v); activeCam.lookAt(controls.target); controls.update(); },
  align(area, w, h) { alignCameraToArea(activeCam, controls, area, w, h); },
  fit(corners, aspect) { const r = fitCameraToBox(activeCam, controls, corners, aspect); view3d.setHalf(r.half); view3d.setTarget(r.target); },
  zoomAt(px, py, factor) { /* точка под курсором остаётся на месте */ },
  pan(dx, dy) { /* сдвиг цели вдоль осей камеры */ },
  flip() { const v = flipCamera(activeCam, controls); activeCam.position.copy(v.position); activeCam.up.copy(v.up); activeCam.lookAt(v.target); controls.update(); },
  state: () => cameraState(activeCam, controls)
};
```

**Зум с сохранением точки под курсором** (как `zoomAt` в `nav.js`, но для камеры):

```
X0, Y0 — координаты точки под курсором в camera-space (camera.worldToLocal)
h0 → h1 = clamp(h0 * factor)
сдвиг цели вдоль right/up на (X0 * (1 − h1/h0), Y0 * (1 − h1/h0))
```

**Панорама** — сдвиг цели вдоль right/up на `(dx * ммНаПиксель, dy * ммНаПиксель)`,
где `ммНаПиксель = orthoHalf * 2 / canvasH`.

- [ ] **Шаг 2: `fitAll()`** — вписать габарит детали:

```js
function fitAll() {
  const corners = worldCornersOfExt(ext);        // 8 углов габарита в мире
  deps.view3d.fit(corners, aspect());
  draw();
}
```

- [ ] **Шаг 3: `showBox(box)`** — тот же габарит, но по прямоугольнику в мм панели
  (углы: `to3d(F, …)` → мир).

- [ ] **Шаг 4: `zoomToSelection()`** — bbox выделенных точек → `showBox`.

- [ ] **Шаг 5: `view.zoom / view.pan / view.zoomAtPixel`** — через `deps.view3d`
  (те же имена и смысл).

- [ ] **Шаг 6: `view.state()`** — `deps.view3d.state()`; `view.bounds()` — границы
  кадра в мм панели (из состояния камеры).

- [ ] **Шаг 7: колесо и панорама мышью** (`ui.js:6096` wheel, обработчик СКМ) — через
  `deps.view3d`.

- [ ] **Шаг 8: удалить внутреннюю ортокамеру и модель вида** — `ui.js:225`
  (`new THREE.OrthographicCamera`), `makeView`, `fitView`, `viewBounds`, `zoomAt`,
  `panPixels`, `zoomToBox`, `fitBase`, `pointsBox` — импорт из `nav.js` убрать
  (`ui.js:19`), сам `src/sketch/nav.js` удалить через `mavis-trash`.

  *Проверить перед удалением:* `pointsBox` может использоваться ещё где-то в `ui.js`
  (`zoomToSelection`) — переносим/переписываем на месте.

- [ ] **Шаг 9: `toView` / `fromView` / `extView`** (`ui.js:240–242`) — зеркалирование X
  для обратной грани больше не нужно: камера смотрит с той стороны, и зеркалирование
  происходит само. Удаляем (проверить использование).

- [ ] **Шаг 10: сборка + юниты** — `npm run build`; `node --test 'tools/*.test.mjs'`.

- [ ] **Шаг 11: леджер** — строка.

---

## Задача 4: прозрачный фон и «бумага»

**Файлы:**
- Изменить: `src/sketch/ui.js` (CRLF)

- [ ] **Шаг 1: убрать заливку листа** (`ui.js:2410–2413`) — `ctx.fillRect(0, 0, rw, rh)`
  цветом `THEME.canvas` в режиме C не выполняется.

- [ ] **Шаг 2: убрать «бумагу» лица панели** (`ui.js:2423–2435`) — заливка
  `THEME.panel` по сплошной цепи: в режиме C деталь под ней не видно.

- [ ] **Шаг 3: сетка** — рисуется поверх 3D; при необходимости снизить непрозрачность.

- [ ] **Шаг 4: проверка** — `npm run build`; в браузере: деталь видна под 2D-слоем.

- [ ] **Шаг 5: леджер** — строка.

---

## Задача 5: 3D-сторона — вход, ортокамера, изоляция, возврат вида

**Файлы:**
- Изменить: `src/main.js` (CRLF)

- [ ] **Шаг 1: `openSketchFor(n, fname)` → режим C**

```js
function openSketchFor(n, fname) {
  if (!n || !n.panel || sketchMode) return;
  const root = currentModel && currentModel.root;
  const face = (fname === 'bottom') ? 'bottom' : 'top';
  // 1. ортокамера: ensureOrtho(), activeCam = orthoCam, controls.object = orthoCam
  // 2. снимок вида и типа камеры — для возврата
  // 3. изоляция детали (как сейчас)
  // 4. faceCamera(...) — камера на грань, крен текущий
  // 5. controls.enabled = false
  // 6. openSketchMode(n, { renderer, editNode, face, camera3d: activeCam, view3d, toast, onDispose })
}
```

- [ ] **Шаг 2: даблклик по грани** (`main.js:2284`)

* рейкаст → узел + нормаль грани;
* `faceOfNormal` → `top`/`bottom` — открыть режим C; иначе (торец) —
  `setStats('редактируются только пласти A и B')` и **выход**;
* грань — та, по которой был даблклик (требование §2.5).

- [ ] **Шаг 3: пункт меню «Редактировать чертёж (2D)»** — `editSketchFor(node)` уже
  вызывает `openSketchFor(node, face)`; грань — по камере (`partVisibleFace`) — работает
  без изменений.

- [ ] **Шаг 4: deep-link** (`main.js:3589 openSketchFromLink`) — без изменений: ведёт в
  `openSketchFor`. Грань — из `?face=`.

- [ ] **Шаг 5: MCP `openSketch`** (`main.js:4128`) — без изменений по сигнатуре; ведёт в
  режим C.

- [ ] **Шаг 6: выравнивание кадра под зону чертежа** — зона известна только внутри
  2D-редактора. 2D-редактор после первого `resize()` и при каждой перестановке
  панелей (`onLayout`) вызывает `deps.view3d.align(area, canvasW, canvasH)`.

- [ ] **Шаг 7: выход из режима** — в `onDispose`:

* восстановить видимость мешей;
* восстановить вид (`restoreCamera`) и **тип камеры** (перспектива/орто);
* `controls.enabled = true`;
* `sketchMode = null`.

- [ ] **Шаг 8: `showInfo` при снятой панели** — долг: в 2D-режиме панель `#info` снята →
  `Cannot set properties of null (setting 'innerHTML')`. Добавить проверку наличия
  панели в `showInfo` (`src/main.js`) — иначе ошибка сыпется в каждом «Применить».

- [ ] **Шаг 9: `openPartDrawing` не трогаем** — read-only 3D-режим чертежа остаётся
  (пункт меню в `src/tree.js` не меняем).

- [ ] **Шаг 10: сборка** — `npm run build` (код 0).

- [ ] **Шаг 11: леджер** — строка.

---

## Задача 6: кнопка «Противоположная грань»

**Файлы:**
- Изменить: `src/sketch/ui.js` (CRLF)

- [ ] **Шаг 1: кнопка в топбаре** — рядом с существующей «Сторона: …» (`sideBtn`):
  «Противоположная грань». Показывается только для редактируемых граней (`top`/`bottom`).

- [ ] **Шаг 2: действие** — `deps.view3d.flip()` (разворот камеры, `up` сохраняется) →
  затем `setFace(face === 'top' ? 'bottom' : 'top')` (существующий переключатель кадра,
  `ui.js:7550`) → `draw()`.

  *Порядок важен:* сначала камера (она определяет, с какой стороны видно), затем кадр
  (он определяет, какую грань мы правим).

- [ ] **Шаг 3: после смены грани** — пересчитать плоскость (`applyPlane()`) и
  перерисовать.

- [ ] **Шаг 4: сборка** + **леджер**.

---

## Задача 7: e2e режима C

**Файлы:**
- Создать: `tools/sketch.projection.e2e.mjs` (LF)

- [ ] **Шаг 1: каркас** — как в `tools/sketch.section.e2e.mjs`: Playwright, локальный
  Chrome, `SKETCH_URL` из окружения, счётчики `ok/FAIL`, фильтр известной 3D-ошибки
  `KNOWN_ERR = /Cannot set properties of null \(setting 'innerHTML'\)/`.

- [ ] **Шаг 2: проверки**

| # | проверка | как |
|---|---|---|
| 1 | даблклик по пласти открывает режим C | `window.__viewer.sketchMode` не null, камера ортографическая |
| 2 | камера смотрит на грань | `dot(normalize(camPos − target), n) ≈ ±1` (n — нормаль детали) |
| 3 | крен сохранён | `camera.up` до и после входа совпадает (dot ≈ 1) |
| 4 | деталь изолирована | чужие меши `visible === false`, деталь видима |
| 5 | фон 2D прозрачный | пиксель холста 2D = пиксель 3D-канваса (по скриншоту) |
| 6 | 2D-слой совпадает с 3D-деталью | `mode.view.project({x,y})` для углов габарита ≈ проекция тех же точек в 3D (≤ 2 px) |
| 7 | клик попадает в точку | round-trip `project` → `unproject` (≤ 0.01 мм) |
| 8 | колесо меняет масштаб камеры | `orthoHalf` изменился |
| 9 | панорама двигает цель | `controls.target` изменился |
| 10 | «Противоположная грань» | грань `top → bottom`, dot сменил знак, `up` тот же |
| 11 | «Применить» обновляет модель и 3D | правка в модели + BREP пересобран (деталь изменилась) |
| 12 | даблклик по торцу не открывает режим | `sketchMode` остался null, показано сообщение |
| 13 | страница без ошибок JS | `pageErrors.length === 0` |

- [ ] **Шаг 3: прогон** — `node tools/sketch.projection.e2e.mjs` → 0 FAIL.

- [ ] **Шаг 4: леджер** — строка.

---

## Задача 8: перевод существующих e2e-наборов на режим C

**Файлы:**
- Изменить: 35 наборов `tools/sketch.*.e2e.mjs` + `tools/b3d-part-drawing.e2e.mjs` +
  `tools/sketch.open3d.e2e.mjs` + `tools/sketch.panels.e2e.mjs`

- [ ] **Шаг 1: базовый прогон** — `node tools/_e2e_all.mjs` → собрать список упавших
  наборов (ожидаемо: часть — из-за смены поведения входа/камеры).

- [ ] **Шаг 2: точечная правка наборов** — по пакетам, после каждого пакета прогон
  `_e2e_all.mjs`:

* `b3d-part-drawing.e2e.mjs` — пункт «Редактировать чертёж (2D)» открывает режим C:
  проверки про камеру/подсказку переписать под новое поведение (камера переехала на
  грань, `sketchMode` открыт).
* `sketch.open3d.e2e.mjs` — там же.
* `sketch.panels.e2e.mjs` — раскладка панелей не портится открытым 2D-режимом.
* Остальные — правятся только при фактическом падении; типовые причины:
  * `view.state()` — значения `cx/cy` теперь панельные координаты цели камеры;
  * клики по точкам, рассчитанным **вручную** (без `view.project`) — могут попасть
    мимо из-за иного кадрирования; такие места переводятся на `view.project`;
  * проверки, завязанные на непрозрачный фон или на собственную ортокамеру 2D.

- [ ] **Шаг 3: полный прогон** — `node tools/_e2e_all.mjs` → 42 набора, 0 FAIL.

- [ ] **Шаг 4: леджер** — строка со списком переведённых наборов.

---

## Задача 9: мутационная проверка M1–M4

**Файлы:**
- Создать: `tools/_mutC.mjs` (LF) — драйвер apply/restore + бэкап + сверка SHA-256

- [ ] **Шаг 1: драйвер** — по образцу `tools/_mutT9.mjs`: `apply`/`restore`, копия файла в
  `tools/_mutC_backup/`, SHA-256 до/после.

- [ ] **Шаг 2: мутации**

| мутация | где | ждём провала |
|---|---|---|
| M1 — сбросить крен камеры при входе (`up` = нормаль грани) | `part-drawing-mode.js → faceCamera` | юниты + e2e (проверка 3) |
| M2 — не выравнивать камеру под зону чертежа | `ui.js` (вызов `align`) | e2e (деталь под панелью) |
| M3 — зум 2D не ведёт камеру 3D | `ui.js` (wheel → `view3d.zoomAt`) | e2e (проверка 8) |
| M4 — не разворачивать камеру на противоположной грани | `ui.js` (кнопка → `view3d.flip`) | e2e (проверка 10) |

- [ ] **Шаг 3: прогон мутаций** — каждая: применить → пересобрать бандл → прогнать
  юниты + `tools/sketch.projection.e2e.mjs` → ожидаем FAIL → откатить → **пересобрать
  бандл** → SHA-256 совпал.

- [ ] **Шаг 4: леджер** — строка.

---

## Задача 10: документация, приёмка, леджер

**Файлы:**
- Изменить: `docs/agents/architecture.md`, `AGENTS.md`,
  `docs/superpowers/specs/2026-10-23-sketch-editor-rewrite-design.md` (§74)

- [ ] **Шаг 1: `docs/agents/architecture.md`** — раздел «Поворот проекции (3D→2D)»:
  входы, камера, проекция, зона взаимодействия, границы.

- [ ] **Шаг 2: `AGENTS.md`** — правило в «КРИТИЧЕСКИЕ ПРАВИЛА»: «2D-режим один и
  всегда поверх 3D: 2D-слой проецируется камерой 3D (ортокамера на грани, крен
  текущий); изолированного 2D-редактора нет»; строка в таблице файлов.

- [ ] **Шаг 3: основная спека §74** — итог подпроекта C: решения, что сделано,
  что оказалось иначе, долги.

- [ ] **Шаг 4: приёмка**

```
npm run build                                   # код 0
node --test 'tools/*.test.mjs'                  # юниты
node tools/sketch.projection.e2e.mjs            # 0 FAIL
node tools/_e2e_all.mjs                         # 42 набора, 0 FAIL
node tools/b3d-corpus.mjs                       # полнота 100 %
```

- [ ] **Шаг 5: EOL** — проверить переводы строк во всех изменённых файлах
  (скриптом, как в приёмке подпроекта B).

- [ ] **Шаг 6: леджер** — итоговая строка: «T10 … Подпроект C — ЗАКРЫТ».

- [ ] **Шаг 7: удалить временные файлы** (`tools/_patchC*.mjs`, `tools/_mutC_backup/`,
  пробы) через `mavis-trash`. Драйвер `tools/_mutC.mjs` оставить (упоминается в леджере).

---

## Порядок и контрольные точки

```
T1 (камера, чистая математика)
  → T2 (проекция) → T3 (кадрирование) → T4 (фон)
  → T5 (3D-вход) → T6 (противоположная грань)
  → T7 (e2e режима C)
  → T8 (перевод 35 наборов)   ← самая длинная задача
  → T9 (мутации) → T10 (документация и приёмка)
```

Контрольные точки: после T4 — ручная проверка в браузере (деталь видна под 2D-слоем,
зум ведёт камеру); после T6 — полный `node tools/_e2e_all.mjs` (ожидаем: часть наборов
падает — их правим в T8); после T8 — `_e2e_all.mjs` = 0 FAIL.
