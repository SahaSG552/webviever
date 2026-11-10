# Таблицы свойств обработок Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Панель «Свойства» показывает пазы и отверстия сворачиваемыми таблицами с динамическими колонками по типам, даблклик-редактированием, добавлением/удалением строк и двусторонней подсветкой с 3D-сценой.

**Architecture:** Чистая логика (группировка, flip, add) — в `panelops.js` (без DOM, проверяется node-скриптом). Рендер и биндинги — в `showInfo`/`bindPropEdit` (main.js). Подсветка конкретной обработки — временный overlay-меш (сфера у отверстия / рамка bbox паза) с `userData.op`, плюс существующий `selectByUids([node.uid])` для панели.

**Tech Stack:** Vite + three.js + smlibwasm; тесты — `node --test` (Node 24, без vitest); валидация в браузере через chrome-devtools evaluate + `npm run build`.

**Spec:** `docs/superpowers/specs/2026-10-19-property-tables-design.md`

## Global Constraints

- Ponytail full: без новых зависимостей, без новых файлов кроме `tools/panelops.test.mjs`; комментарии `ponytail:` только для осознанных упрощений.
- Кодировка: все новые строки UI — UTF-8 (в JS-файлах это уже так через Vite); model.xml читается как cp1251 (не трогать).
- Каждое изменение модели — через `editNode(n, label, mutate)` (история + rebuild + reshow); никаких мутаций мимо него.
- Группы пазов: `ptype 3` → Прямые, `5,6` → Скосы, `7` → Скругления, `1,2,4` → Прочие, `type=2 || ptype=8` → Контурные/фигурные; неизвестный ptype → Прочие.
- Вертикальное отв.: `|dz|/hypot(dx,dy,dz) > 0.9`; иначе торцевое. Кламп глубины по толщине — только для вертикальных (не регрессировать баг 34/8×8).
- Сборка: `docker compose run --rm webviewer npm run build` → ожидать `✓ built`.

## Review Focus

- **Flip стороны 1|2:** меняет знак dz и симметрично z относительно толщины; отверстие уходит на противоположную пласть, а не просто меняет знак направления (иначе вылетит из детали). Тест: hole z=8, dz=+1, thk=16 → после flip dz=-1, z=8 (вход снизу, тело 8..0), либо z=16-8=8 — инвариант: точка входа лежит на другой пласти.
- **Даблклик на контурных пазах (нет w/d):** не должно падать resizeCut (metrics null) — якорь «контур» вместо инпутов.
- **Del/«+» при групповом выборе:** showInfo получает массив — секции обработок не рендерить (showMulti без изменений).
- **Undo после «+»/Del:** histOp revert возвращает JSON-снапшот панели — новый элемент исчезает/возвращается, BREP пересобирается, overlay не остаётся висеть.
- **Overlay-подсветка:** после rebuild/reshow/undo маркер должен пересоздаться по новым данным, а не остаться по старым координатам; при смене выбора — сняться.

---

### Task 1: чистая логика в panelops.js + node-тест

**Files:**
- Modify: `src/panelops.js` (дописать в конец)
- Create: `tools/panelops.test.mjs`

**Interfaces:**
- Consumes: `holeMetrics(h)`, `cutMetrics(cut, thk)`, `editHole(...)` (уже есть)
- Produces (точные сигнатуры, используются в Task 2):
  - `groupCuts(cuts) -> [{ title, kind:'straight'|'bevel'|'round'|'other'|'contour', indices:[number] }]`
  - `groupHoles(holes) -> [{ title:'Вертикальные'|'Торцевые', kind:'vert'|'edge', indices:[number] }]`
  - `flipHoleSide(h, thk) -> boolean` (false если не flip)
  - `addHole(panel) -> number` (индекс нового; Ø10, вертикальное dz=+1, mode='0', x/y — центр bbox контура, z=thk/2, depth=thk)
  - `addCut(panel) -> number` (прямой ptype=3, 12×8×10 через rect prof по центру bbox контура; prof X=длина, Y=толщина, см. resizeCut/rectContour)

- [x] **Step 1: Написать падающий тест `tools/panelops.test.mjs`** (node:test + assert):

```
groupCuts: cuts [{ptype:'3'},{ptype:'5'},{ptype:'7'},{ptype:'2'}] → 4 группы с indices [[0],[1],[2],[3]]; kind'ы straight/bevel/round/contour.
groupHoles: {dx:0,dy:0,dz:1} → vert; {dx:1,dy:0,dz:0} → edge.
flipHoleSide: h={x:10,y:20,z:8,dx:0,dy:0,dz:1,depth:8}, thk=16 → true, dz=-1, z симметрично (8), depth>0.
flipHoleSide уже-флипнутое: dz=-1,z=8 → true, dz=1.
flipHoleSide некорректное (нулевой вектор) → false, данные не тронуты.
addHole: пустая panel {contour:rect 0..400 x 0..200, thickness:16, holes:[]} → holes.length=1, d=10, |dz|=1, mode='0', x≈200, y≈100, вертикальное.
addCut: пустая panel → cuts.length=1, ptype='3', w=12, d=8 (после cutMetrics), prof есть, 4 line-elem.
```

- [x] **Step 2: Запустить — упасть**

Run: `node --test tools/panelops.test.mjs`
Expected: FAIL (import error / нет функций)

- [x] **Step 3: Реализовать 5 функций в `src/panelops.js`**

`groupCuts` — switch по `String(c.type)==='2' || String(c.ptype)==='8'` → contour; иначе по ptype (3→straight, 5|6→bevel, 7→round, 1|2|4→other, прочее→other). Порядок групп: straight, bevel, round, other, contour. Пустые группы не включать.
`groupHoles` — через `Math.hypot(dx,dy,dz)`, порог 0.9.
`flipHoleSide` — если вертикаль: `dz=-dz`; если вход на плоскости z или z=thk/2-подобное — не трогать z (точка входа вращается через знак dz). Кламп depth не нужен (глубина не меняется). Невертикальное/нулевое — false.
`addHole`/`addCut` — bbox контура `panel.contour` elems (только line/arc точки p1/p2/c; circle — c±r); центр = середина bbox; без контура — (0,0). prof для addCut: rectContour уже в файле (приватный — переиспользовать внутри модуля).

- [x] **Step 4: Тест проходит**

Run: `node --test tools/panelops.test.mjs`
Expected: PASS, 0 fail

- [x] **Step 5: Commit**

```bash
git add src/panelops.js tools/panelops.test.mjs
git commit -m "feat(panelops): groupCuts/groupHoles, flipHoleSide, addHole/addCut + tests"
```
(Если репо нет git — пропустить commit, отметить в отчёте.)

---

### Task 2: таблицы в showInfo + редактирование/+/удаление

**Files:**
- Modify: `src/main.js` (showInfo ~1175–1201, bindPropEdit ~1224–1272, импорт panelops — добавить новые имена)
- Modify: `index.html` (CSS — Task 4, можно и здесь)

**Interfaces:**
- Consumes: `groupCuts, groupHoles, flipHoleSide, addHole, addCut, cutMetrics, holeMetrics, resizeCut, editHole` из Task 1/существующих; `editNode`, `esc/escA` (есть в main.js)
- Produces: HTML-секции `#opCuts` / `#opHoles` в `#info`; обработчики `dblclick` на `td.opval`, клик на `td.opside`, `button.opadd`, `button.opdel`; data-атрибуты: `data-oi`, `data-hi`, `data-f` (поле)

- [x] **Step 1: Переписать блоки cuts/holes в showInfo**

Заменить строки 1182–1201 на:
- `secRow('Пазы (N)')` + `<button class="opadd" data-kind="cut">+</button>` + для каждой группы из `groupCuts`: `<tr class="opgroup"><td colspan>title (k)</td></tr>` + `<tr class="ophdr">` колонки: Прямые `[Имя, Ш, ГЛ, Смещение]`, Скосы `[Имя, Угол, Гл]`, Скругления `[Имя, R]`, Прочие `[Имя]+все числовые (w,d,ang,r,off,off2)`, Контурные `[Имя, sign, контур]`.
- Ячейки чисел — `td.opval` c `data-oi`/`data-f`; двойной клик → заменить на `<input class="nin nin-num">` с тем же `data-*`, blur/Enter → commit (см. Step 3), Escape → showInfo(n).
- Контурные: якорь `<a class="opcontour" data-oi>` → `alert('Редактор контуров — в разработке')` + `markOp(n,'cut',i)`.
- Каждая строка — `<td class="opdel-wrap"><button class="opdel" data-oi>` × и в конце строки.
- `secRow('Отверстия (N)')` + `+` для holes; группы `groupHoles`; колонки вертикальные `[X, Y, Ø, Гл, Режим, Сторона]`, торцевые `[X, Y, Z, Ось, Ø, Гл, Смещ. от лица]`.
- Ячейка «Сторона» — `td.opside` с `data-hi`, текст `1|2` (1 если dz>0 у вертикального), клик → flip.
- «Смещ. от лица» — только чтение: `round(z)` или `по центру` при `|z - thk/2| < 0.5` для торцевых по оси Z; для оси X/Y аналогично от соответствующего размера. Понятная эвристика — от торца 0..min(bbox), центр — середина.
- Если `p.cuts.length===0 && p.holes.length===0` — секции не рендерить.
- Порядок в панели: Материал, Облицовка кромки/пласти (как сейчас), **Пазы, Отверстия**.

- [x] **Step 2: bindPropEdit — расширить обработчики**

Сохранить существующие `.nin/.cutw/.cutd/.hold`. Добавить (после `el.innerHTML` готов, вызов bindPropEdit уже есть):
- `dblclick` на `td.opval[data-f]` — inline-инпут (п. выше). Commit: для cuts вызвать `editNode` c `resizeCut` (для w/d) или прямой записью поля (`ang,r,off` — mutate `nn.panel.cuts[i][f]=v`); для holes — существующий путь `editHole(..., {dia|depth|x|y})`. Новые поля mode: mutate `nn.panel.holes[i].mode=String(v)`.
- `click` на `td.opside` — `editNode(n, 'Отв. #i: сторона → '+(1-side), nn => flipHoleSide(nn.panel.holes[i], nn.panel.thickness))`.
- `click` на `.opdel` — `editNode(n, 'Удалить паз/отв. #i', nn => { nn.panel.cuts.splice(i,1) / holes.splice(i,1) })`.
- `click` на `.opadd` — `editNode(n, 'Добавить отверстие/паз', nn => { const j = addHole(nn.panel)/addCut(nn.panel); markOp(nn, kind, j) })`.

- [x] **Step 3: Сборка + smoke в браузере**

Run: `docker compose run --rm webviewer npm run build` → `✓ built`
Открыть dev, MEBCOM1169, панель 66108: секции видны, группы по типам, даблклик Ш паза меняет, «+» отверстие появилось, Del удаляет, undo (Ctrl+Z) возвращает.

- [x] **Step 4: Commit**

```bash
git add src/main.js && git commit -m "feat(info): cut/hole tables with inline edit, add, delete"
```

---

### Task 3: двусторонняя подсветка (overlay + selectByUids)

**Files:**
- Modify: `src/main.js` (новая функция `markOp(n, kind, idx)` рядом с selectByUids ~525; hook в showInfo/Task 2; снятие в selectByUids/clearSel)

**Interfaces:**
- Consumes: `selectByUids(uids)` (есть), `modelGroup`, `THREE`, `holeMetrics`, `cutMetrics`
- Produces: `markOp(n, kind:'hole'|'cut', idx:number): void` — снимает старый overlay, создаёт новый child `modelGroup`: для hole — `THREE.Mesh(SphereGeometry(3), mat)` в точке входа (`h.x,h.y,h.z`, точка входа = позиция из holeMetrics/editHole-логики: для вертикального — x,y,z); для cut — `LineSegments(EdgesGeometry(BoxGeometry(w,h,d)))` по `cutMetrics` (центрируя по bbox) в системе координат панели (панель mesh лежит в позиции node.pos — overlay child того же parent что и mesh, либо world с matrix — simplest: child mesh-объекта панели `objByUid.get(uid)`). `overlay.userData.op = { kind, idx, node: n }`. `markOp(null)` — снять.

- [x] **Step 1: markOp + raycast reverse**

`markOp`: удалить предыдущий `opOverlay` (глобальная переменная), создать новый, позиционировать в локальных координатах mesh-панели (для holes z уже локальный). Material: красный, `depthTest:false`.
Reverse: в raycast-хендлере выбора (п. 1080–1097) — сначала искать `o.userData.op` среди hits; если найден — `markOp` + подсветить строку (вызвать showInfo и подсветить `tr[data-oi|data-hi]` классом `.sel`), иначе существующий выбор панели. Клик мимо — markOp(null).

- [x] **Step 2: строка → 3D**

В bindPropEdit/Task 2: `click` на строке (не на инпуте/кнопке) → `markOp(n, kind, idx)` + `selectByUids([String(n.uid)])` (панель подсвечена, overlay точит операцию). `.sel` строка.

- [x] **Step 3: снятие при смене выбора**

В `selectByUids` и `clearSel` (~417, 1024): `markOp(null)`.
В editNode `reshow` — markOp по текущей строке, если `.sel` остался (или null — проще: markOp(null), пользователь кликнет снова).

- [x] **Step 4: Сборка + проверка в браузере**

Build ✓. Проверить: клик строка отв. → сфера на канвасе у отверстия; клик по сфере в 3D → строка подсвечена; клик мимо → снялось; undo → overlay не висит.

- [x] **Step 5: Commit**

```bash
git add src/main.js && git commit -m "feat(info): op overlay highlight, row<->3D selection sync"
```

---

### Task 4: CSS таблиц

**Files:**
- Modify: `index.html`

- [x] **Step 1: Добавить стили**

`.opgroup` (жирный подзаголовок, фон), `.ophdr` (серый фон, мелкий шрифт), `#info table.ptable td.opval` (курсор text, hover подсветка), `.opval input.nin` (width 100%), `tr.sel` (акцентный фон), `.opside` (cursor pointer, monospace), `.opcontour` (ссылка), `.opdel` (как toolbar-кнопки), `.opadd`. Мобильная прокрутка: `#info .ptable` — `display:block; overflow-x:auto` у секций.

- [x] **Step 2: Build + визуально**

Build ✓; скрин/осмотр: группы читаются, `.sel` видна, инпуты не ломают ширину колонки.

- [x] **Step 3: Commit**

```bash
git add index.html && git commit -m "style(info): operation table CSS"
```

---

### Task 5: приёмка на MEBCOM1169

**Files:** без изменений (валидация)

- [x] **Step 1: Прогнать чек-лист спеки**

Открыть `public/samples/MEBCOM1169.model.xml`, панель MEBCOM1169.32.03 (uid 66108, 30 отв., 32 паза), evaluate/DOM:
1. Секции сворачиваются; группы Прямые/Скосы/Скругления/Прочие/Контурные и Вертикальные/Торцевые на месте.
2. Даблклик Ш паза 4→6 → cut.w=6, rebuild, undo→4.
3. Сторона 1→2 у вертикального → dz знак сменился, отв. на противоположной пласти (raycast/сфера).
4. «+» отверстие → holes.length+1, visible Ø в 3D; Del → −1; undo работает.
5. Клик строка ↔ клик по overlay/отверстию — синхронная подсветка.
6. Якорь «контур» у контурного паза → alert + markOp.
7. Шапка/толщина/материал — без регрессий (толщина 16 правится, migratePanelThickness не ломает торцевые).
- [x] **Step 2: Финальная сборка**

Run: `docker compose run --rm webviewer npm run build` → `✓ built`

- [x] **Step 3: Итог**

Краткий отчёт: что сделано, что упрощено (`ponytail:`), что не вошло (создание мышью, редактор контуров — задачи 2/3/5 линейки).
