# План: режим чертежа по грани (2D-операции)

> Спека: `docs/superpowers/specs/2026-10-21-drawing-mode-design.md`. TDD: тест → код → прогон.

## Task 1. Кадры граней

**Файл:** `src/sketch/frames.js`, `tools/sketch.frames.test.mjs`

1. `frames(thk, box)` → `{top,bottom,left,right,front,back}`; поля `{o:{x,y,z}, u, v, n, editable}`.
2. `faceOfNormal(nLocal)` — максимум `|nx|,|ny|,|nz|` со знаком.
3. `to2d(frame, p3)` = `[(p−o)·u, (p−o)·v]`; `to3d(frame, p2)`.
4. Тест: round-trip 6 кадров; `faceOfNormal` на ±X/±Y/±Z; `bottom` = `u=+X, v=−Y`.

**Verify:** `node --test tools/sketch.frames.test.mjs`

## Task 2. Классификация и маппинг операций

**Файл:** `src/sketch/ops.js`, `tools/sketch.ops.test.mjs`

1. `opSide(op, thk)` для hole/cut: `front|back|both|side` по спеке §3.
2. `opsToSketch(panel, thk)` — добавляет в скетч: hole → circle + `meta{role:'hole',idx,side}`; cut ptype 3 → цепочка по `traj` + `meta{role:'cut',idx,side}`; cut ptype 8/type 2 → контур `prof`.
3. `sketchToOps(sk, panel, thk)` — обратно: hole `x,y,d` из круга; cut `traj` из цепочки; контурный `prof` из замкнутой; `w,d,side` не теряются.
4. Тест: панель с отверстием (front/back/edge) и прямым пазом → round-trip ≤1e-6; `w/d` сохраняются.

**Verify:** `node --test tools/sketch.ops.test.mjs`

## Task 3. UI: кадр вместо фиксированной плоскости

**Файл:** `src/sketch/ui.js`

1. `openSketchMode(node, {frame, ...})`, дефолт `top`.
2. Заменить `zPlane`/`plane` на `frame`: `project` = `to3d(frame,{x,y})` → world; `unproject` — луч по плоскости кадра, обратно `to2d`.
3. Камера из `frame`: `pos = o + n·dist`, `up = v`; `fit` по bbox кадра.
4. `draw()`: толщина 2.5 px и сплошная для `side === frame.face || both`; пунктир 1 px для остальных; операции рисуются после контура.
5. Торцевой кадр (`editable=false`): скетч строится из сечения (прямоугольник `w×t`) + торцевые отверстия, инструменты отключены, в статусе «торцевая проекция — просмотр».
6. Вход только по активным сущностям (пунктир не пикается).

**Verify:** build + smoke: верх/низ/торец.

## Task 4. Вход по грани и изоляция

**Файл:** `src/main.js`

1. dblclick: `hit.face.normal` → world→local (`mesh.matrixWorld`) → `faceOfNormal`; `frame = frames(...)[face]`.
2. Перед `openSketchMode` спрятать прочие узлы (`objByUid`, `visible=false`), вернуть в `onDispose`.
3. `openSketchMode(n, {renderer, editNode, frame, toast, onDispose})`.

**Verify:** smoke: клик по торцу с отверстием → торцевой кадр; изоляция.

## Task 5. Таблица операций и перенос операции

**Файл:** `src/sketch/ui.js`

1. Правая панель `#skops`: строки активной стороны (`Отверстие d10`, `Паз w×d`); input'ы → `editHole`/`resizeCut` → `draw()`.
2. Клик по строке — выделение сущности (`state.sel`), подсветка.
3. Drag внутри операции (не по точке) — перенос всех её точек; drag точки — как сейчас.
4. Apply: `sketchToOps` → `panel.holes/cuts`, `sketchToContour` для контура.

**Verify:** smoke: перетащить отверстие и паз, правка d/w, apply → 3D.

## Task 6. Круг замкнут

1. `node --test tools/*.test.mjs` — все зелёные (35 + новые).
2. `npm run build`.
3. Браузерный smoke: MEBCOM → верх/низ/торец, пунктир, drag, apply, undo/redo.
4. Ledger `.superpowers/sdd/2026-10-20-2d-sketching/progress.md` — записи Task 18–23, отклонения §8 спеки.

## Известные ограничения

Торцевые кадры read-only; ptypes ≠ 3/8 — пунктир без правки; изоляция = скрытие, не прозрачность; kernel-offset не подключён.
