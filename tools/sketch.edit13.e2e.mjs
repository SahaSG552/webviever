/**
 * E2E-проверка итерации 13: рамка выделения («в окне» / «через»), клик по
 * торцевому сверлению (по контуру-прямоугольнику) и узловое редактирование
 * (клик по вершине контура тянет ВЕРШИНУ, а не весь отрезок).
 *
 * Запуск:  node tools/sketch.edit13.e2e.mjs
 * (адрес страницы — переменная SKETCH_URL, по умолчанию dev-сервер 5179)
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
const URL_ = process.env.SKETCH_URL
  || 'http://localhost:5179/?sample=MEBCOM1245.model.xml&sketch=577&face=top';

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

async function openSketch() {
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 4).join(' | ')));
  await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
  await page.waitForTimeout(700);
  await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
  await page.waitForTimeout(250);
  return page;
}

const proj = (page, x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);

/** Клик в мировых координатах. */
async function clickM(page, x, y) {
  const p = await proj(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(120);
}

/** Перетащить рамку выделения от (x0,y0) к (x1,y1) в мировых координатах.
 *  granular — Ctrl+Shift: рамка по элементам. Итерация 44: без модификаторов
 *  рамка выделяет ЕДИНИЦУ (контур/операцию/цепочку) целиком. */
async function dragBox(page, x0, y0, x1, y1, granular) {
  const a = await proj(page, x0, y0), b = await proj(page, x1, y1);
  if (granular) { await page.keyboard.down('Control'); await page.keyboard.down('Shift'); }
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
  if (granular) { await page.keyboard.up('Shift'); await page.keyboard.up('Control'); }
  await page.waitForTimeout(150);
}

const sel = page => page.evaluate(() => [...window.__viewer.sketchMode.selection]);

/** Точки скетча по id. */
const points = page => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  return s.points.map(p => ({ id: p.id, x: p.x, y: p.y }));
});

/** Сущности скетча (без геометрии). */
const ents = page => page.evaluate(() => window.__viewer.sketchMode.sketch.entities.map(e => ({
  id: e.id, type: e.type,
  role: e.meta && e.meta.role, kind: e.meta && e.meta.kind,
  loop: e.meta && e.meta.loop,
  p1: e.p1, p2: e.p2, c: e.c, r: e.r,
  dir: e.meta && e.meta.dir, depth: e.meta && e.meta.depth
})));

const page = await openSketch();

/* ------------------------- 1. рамка выделения ------------------------- */

const es = await ents(page);
// нижняя кромка контура детали (loop 0) — первый отрезок
const bottom = es.find(e => e.type === 'line' && e.loop === 0);
const ps = await points(page);
const pMap = new Map(ps.map(p => [p.id, p]));
const b1 = pMap.get(bottom.p1), b2 = pMap.get(bottom.p2);
const midY = (b1.y + b2.y) / 2;

// рамка, ЦЕЛИКОМ накрывающая нижнюю кромку (по горизонтали шире отрезка).
// отступы — 60 мм: при масштабе обзора это ~20 px, заведомо дальше зоны
// захвата элемента (иначе рамка схватила бы сам отрезок)
const M = 60;
const inside = { x0: b1.x - M, y0: b1.y - M, x1: b2.x + M, y1: b1.y + M };
// рамка, ЧАСТИЧНО перекрывающая (левый край отрезка внутри, правый снаружи)
const partial = { x0: b1.x - M, y0: b1.y - M, x1: b1.x + (b2.x - b1.x) * 0.4, y1: b1.y + M };

/* Итерация 44: рамка без модификаторов выделяет ЕДИНИЦУ (контур/операцию/
   цепочку) целиком, Ctrl+Shift — отдельные элементы. Проверяем оба режима. */
const contourIds = es.filter(e => e.loop === 0).map(e => e.id);

/* — режим «элементы» (Ctrl+Shift) — */
await dragBox(page, inside.x0, inside.y0, inside.x1, inside.y1, true);       // слева направо
let s = await sel(page);
check('рамка «в окне» слева направо: отрезок целиком внутри — выбран',
  s.includes(bottom.id), 'выделено: ' + JSON.stringify(s));

await dragBox(page, inside.x1, inside.y0, inside.x0, inside.y1, true);       // справа налево
s = await sel(page);
check('рамка «через» справа налево: отрезок целиком внутри — выбран',
  s.includes(bottom.id), 'выделено: ' + JSON.stringify(s));

await dragBox(page, partial.x0, partial.y0, partial.x1, partial.y1, true);   // слева направо
s = await sel(page);
check('рамка «в окне» слева направо: отрезок пересечён частично — НЕ выбран',
  !s.includes(bottom.id), 'выделено: ' + JSON.stringify(s));

await dragBox(page, partial.x1, partial.y0, partial.x0, partial.y1, true);   // справа налево
s = await sel(page);
check('рамка «через» справа налево: отрезок пересечён частично — выбран',
  s.includes(bottom.id), 'выделено: ' + JSON.stringify(s));

/* — режим по умолчанию: единицы — */
await dragBox(page, inside.x0, inside.y0, inside.x1, inside.y1);       // слева направо, «в окне»
s = await sel(page);
check('рамка «в окне» без Ctrl+Shift: контур (единица) не выбран — он не в окне целиком',
  !s.includes(bottom.id), 'выделено: ' + JSON.stringify(s));

await dragBox(page, inside.x1, inside.y0, inside.x0, inside.y1);       // справа налево, «через»
s = await sel(page);
check('рамка «через» без Ctrl+Shift: выбрана единица (контур целиком)',
  contourIds.length > 0 && contourIds.every(id => s.includes(id)),
  'выделено: ' + JSON.stringify(s));

/* ------------------- 2. клик по торцевому сверлению ------------------- */

/** Клик по пустому месту — снять выделение (иначе клик попадёт в grip
 *  уже выделенного элемента: узел приоритетнее тела — как в CAD). */
async function clearSel(page) {
  await clickM(page, -250, 1300);
  await page.waitForTimeout(120);
}

// торцевое сверление рисуется ПРЯМОУГОЛЬНИКОМ следа: от (x,y) на (x, y+depth)
const endHole = es.find(e => e.kind === 'end' && e.role === 'hole');
const eh = pMap.get(endHole.c);
const holeMid = { x: eh.x, y: eh.y + (endHole.depth || 0) / 2 };

await clearSel(page);
await clickM(page, holeMid.x, holeMid.y);
s = await sel(page);
check('клик по торцевому сверлению срабатывает по прямоугольнику следа',
  s.length === 1 && s[0] === endHole.id, 'выделено: ' + JSON.stringify(s) + ', отверстие id=' + endHole.id);

// точка заметно вне следа (прямоугольник шириной 2r) отверстием не считается
await clearSel(page);
const outside = { x: eh.x + 40, y: eh.y };
await clickM(page, outside.x, outside.y);
s = await sel(page);
check('клик рядом с торцевым сверлением не выбирает его',
  !s.includes(endHole.id), 'выделено: ' + JSON.stringify(s));

/* ------------- 3. клик по вершине контура тянет вершину, не отрезок ------------- */

await clearSel(page);
const before = new Map((await points(page)).map(p => [p.id, p]));
const corner = before.get(bottom.p1);           // общий угол нижней кромки и левой
const neighbour = before.get(bottom.p2);        // второй конец той же кромки
const D = { x: -60, y: 60 };                    // влево-вверх: там пусто

await dragBox(page, corner.x, corner.y, corner.x + D.x, corner.y + D.y);
const after = new Map((await points(page)).map(p => [p.id, p]));
const moved = after.get(corner.id);
const stayed = after.get(neighbour.id);
const movedOk = moved && Math.hypot(moved.x - (corner.x + D.x), moved.y - (corner.y + D.y)) < 5;
const stayedOk = stayed
  && Math.hypot(stayed.x - neighbour.x, stayed.y - neighbour.y) < 1e-6;
check('клик по вершине контура двигает вершину', movedOk,
  'вершина: ' + (moved ? `${moved.x.toFixed(1)};${moved.y.toFixed(1)}` : 'нет') +
  ', ожидалась ' + (corner.x + D.x) + ';' + (corner.y + D.y));
check('соседний конец отрезка при этом НИКУДА не уехал', stayedOk,
  'сосед: ' + (stayed ? `${stayed.x.toFixed(1)};${stayed.y.toFixed(1)}` : 'нет') +
  ', был ' + neighbour.x + ';' + neighbour.y);

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

await browser.close();
console.log(`\nИТОГ: ${pass} ok, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
