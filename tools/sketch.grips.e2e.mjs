/**
 * E2E-проверка итерации 7: узловые точки (grips) выделенных элементов,
 * ЖИВОЙ предпросмотр перемещения/поворота (объект едет за курсором до клика)
 * и скругление на любых элементах (не только на контуре детали).
 *
 * Запуск:  node tools/sketch.grips.e2e.mjs
 * (адрес страницы — переменная SKETCH_URL, по умолчанию dev-сервер 5179)
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
void HERE;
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

/** Чистая страница со скетчем. */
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

const state = page => page.evaluate(() => {
  const m = window.__viewer.sketchMode, s = m.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  return {
    ents: s.entities.map(e => ({
      id: e.id, type: e.type,
      loop: e.meta && e.meta.loop != null ? e.meta.loop : null,
      p1: e.p1 != null ? pts.get(e.p1) : null,
      p2: e.p2 != null ? pts.get(e.p2) : null,
      c: e.c != null ? pts.get(e.c) : null,
      r: e.r
    })),
    sel: m.selection
  };
});
const proj = (page, x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);
const clickM = async (page, x, y) => {
  const p = await proj(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(90);
};
const moveM = async (page, x, y) => {
  const p = await proj(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(90);
};
const dragM = async (page, x0, y0, x1, y1) => {
  const a = await proj(page, x0, y0), b = await proj(page, x1, y1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(120);
};
const pickTool = async (page, id) => {
  await page.click(`.sk2d-tb button[data-id="${id}"]`);
  await page.waitForTimeout(90);
  return page.getAttribute(`.sk2d-tb button[data-id="${id}"]`, 'aria-pressed');
};
const setParam = async (page, v) => {
  await page.fill('.rcad-cmd-in', String(v));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(180);
};
/** Габарит контура детали — от него считаем свободную зону слева. */
const partBox = page => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const ids = new Set();
  for (const e of s.entities) if (e.meta && e.meta.loop === 0) for (const v of [e.p1, e.p2, e.c]) if (v != null) ids.add(v);
  const ps = s.points.filter(p => ids.has(p.id));
  const xs = ps.map(p => p.x), ys = ps.map(p => p.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
});
const byId = (st, id) => st.ents.find(e => e.id === id) || null;
/** Создать свободный отрезок (FX,FY)→(FX+200,FY) и вернуть его id. */
async function freeLine(page, FX, FY) {
  await pickTool(page, 'line');
  await clickM(page, FX, FY);
  await clickM(page, FX + 200, FY);
  return page.evaluate(([FX, FY]) => {
    const s = window.__viewer.sketchMode.sketch;
    const pts = new Map(s.points.map(p => [p.id, p]));
    let best = null, bd = Infinity;
    for (const e of s.entities) {
      if (e.type !== 'line') continue;
      const p = pts.get(e.p1);
      if (!p) continue;
      const d = Math.hypot(p.x - FX, p.y - FY);
      if (d < bd) { bd = d; best = e; }
    }
    return bd < 5 ? best.id : null;
  }, [FX, FY]);
}

/* ============ 1. узловые точки: набор, отрисовка, перетаскивание ============ */

async function scenarioGrips() {
  const page = await openSketch();
  const geo = await partBox(page);
  const FX = geo.x0 - 800, FY = geo.y0 + 100;
  // свободный отрезок (не контур детали)
  const lineId = await freeLine(page, FX, FY);
  await pickTool(page, 'select');
  await clickM(page, FX + 100, FY);                 // выделить отрезок

  const grips = await page.evaluate(() => window.__viewer.sketchMode.grips());
  check('узлы: у отрезка три узла (2 конца + середина)', grips.length === 3,
    `узлов: ${grips.length}`);
  const kinds = grips.map(g => g.kind).sort().join(',');
  check('узлы: семантические точки + середина', kinds === 'end,end,mid', kinds);

  // Узел рисуется полым по Plotter: в центре холст, accent — на обводке.
  // Смотрим окрестность, а не один центральный пиксель.
  const pixels = await page.evaluate(([x, y]) => {
    const cv = document.getElementById('skcanvas');
    const dpr = devicePixelRatio;
    const s = window.__viewer.sketchMode.view.project({ x, y });
    const d = cv.getContext('2d').getImageData(
      Math.round(s.x * dpr) - 5, Math.round(s.y * dpr) - 5, 11, 11).data;
    const out = [];
    for (let i = 0; i < d.length; i += 4) out.push([d[i], d[i + 1], d[i + 2]]);
    return out;
  }, [FX, FY]);
  check('узлы: узел нарисован на холсте', pixels.some(([r, g, b]) => b > 150 && b > r * 1.4 && g > 80),
    `accent pixels: ${pixels.filter(([r, g, b]) => b > 150 && b > r * 1.4 && g > 80).length}`);

  // перетаскивание узла (конца отрезка)
  await dragM(page, FX, FY, FX, FY + 250);
  let st = await state(page);
  const line = byId(st, lineId);
  check('узлы: перетаскивание узла двигает элемент',
    !!line && Math.abs(line.p1.y - (FY + 250)) < 3,
    line && line.p1 ? `p1 y=${line.p1.y.toFixed(1)} (ждали ${(FY + 250).toFixed(1)})` : 'нет');

  // отмена — один шаг (Ctrl+Z возвращает геометрию)
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  st = await state(page);
  const line2 = byId(st, lineId);
  check('узлы: перетаскивание — одна запись истории (Ctrl+Z откатил)',
    !!line2 && Math.abs(line2.p1.y - FY) < 3,
    line2 && line2.p1 ? `p1 y=${line2.p1.y.toFixed(1)}` : 'нет');
  await page.close();
}

/* ============ 2. живой предпросмотр перемещения ============ */

async function scenarioMovePreview() {
  const page = await openSketch();
  const geo = await partBox(page);
  const FX = geo.x0 - 800, FY = geo.y0 + 100;
  const lineId = await freeLine(page, FX, FY);
  await pickTool(page, 'select');
  await clickM(page, FX + 100, FY);                 // выделить
  await pickTool(page, 'move');
  await clickM(page, FX, FY);                       // базовая точка

  // Исходник виден пунктирным ghost'ом и остаётся целью object-snap.
  await moveM(page, FX + 200, FY);                  // исходный конец p2
  const ghostSnap = await page.evaluate(() => window.__viewer.sketchMode.snap());
  check('перемещение: привязка к исходному ghost, а не к живой копии',
    !!ghostSnap && (ghostSnap.kind === 'endpoint' || ghostSnap.kind === 'point')
      && Math.hypot(ghostSnap.x - (FX + 200), ghostSnap.y - FY) < 4,
    ghostSnap ? `${ghostSnap.kind} ${ghostSnap.x.toFixed(1)},${ghostSnap.y.toFixed(1)}` : 'нет привязки');

  // ДВИГАЕМ КУРСОР, НЕ КЛИКАЯ: объект должен поехать за курсором
  await moveM(page, FX + 300, FY + 200);
  let st = await state(page);
  const line = byId(st, lineId);
  check('перемещение: объект следует за курсором БЕЗ второго клика',
    !!line && Math.abs(line.p1.x - (FX + 300)) < 4 && Math.abs(line.p1.y - (FY + 200)) < 4,
    line && line.p1 ? `p1 ${line.p1.x.toFixed(1)},${line.p1.y.toFixed(1)}` : 'нет');

  const live = (await page.inputValue('.rcad-cmd-in').catch(() => '')) || '';
  check('перемещение: в панели параметров живые Dx, Dy', live.trim().length > 0, `поле: «${live}»`);

  // клик фиксирует
  await clickM(page, FX + 300, FY + 200);
  st = await state(page);
  const l2 = byId(st, lineId);
  check('перемещение: клик фиксирует результат',
    !!l2 && Math.abs(l2.p1.x - (FX + 300)) < 4 && Math.abs(l2.p1.y - (FY + 200)) < 4,
    l2 && l2.p1 ? `p1 ${l2.p1.x.toFixed(1)},${l2.p1.y.toFixed(1)}` : 'нет');

  // Ctrl+Z — один шаг на всё перемещение
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(250);
  st = await state(page);
  const l3 = byId(st, lineId);
  check('перемещение: вся операция — одна запись истории',
    !!l3 && Math.abs(l3.p1.x - FX) < 4 && Math.abs(l3.p1.y - FY) < 4,
    l3 && l3.p1 ? `p1 ${l3.p1.x.toFixed(1)},${l3.p1.y.toFixed(1)}` : 'нет');
  await page.close();
}

/* ============ 3. Esc откатывает предпросмотр ============ */

async function scenarioMoveEsc() {
  const page = await openSketch();
  const geo = await partBox(page);
  const FX = geo.x0 - 800, FY = geo.y0 + 100;
  const lineId = await freeLine(page, FX, FY);
  await pickTool(page, 'select');
  await clickM(page, FX + 100, FY);
  await pickTool(page, 'move');
  await clickM(page, FX, FY);                       // базовая точка
  await moveM(page, FX + 250, FY + 150);            // предпросмотр
  await page.keyboard.press('Escape');              // откат шага
  await page.waitForTimeout(250);
  const st = await state(page);
  const line = byId(st, lineId);
  check('перемещение: Esc откатывает предпросмотр (без записи в историю)',
    !!line && Math.abs(line.p1.x - FX) < 4 && Math.abs(line.p1.y - FY) < 4,
    line && line.p1 ? `p1 ${line.p1.x.toFixed(1)},${line.p1.y.toFixed(1)}` : 'нет');
  await page.close();
}

/* ============ 4. живой предпросмотр поворота + ввод Fi ============ */

async function scenarioRotatePreview() {
  const page = await openSketch();
  const geo = await partBox(page);
  const FX = geo.x0 - 800, FY = geo.y0 + 100;
  const lineId = await freeLine(page, FX, FY);
  await pickTool(page, 'select');
  await clickM(page, FX + 100, FY);
  await pickTool(page, 'rotate');
  await clickM(page, FX, FY);                       // базовая точка поворота
  await moveM(page, FX + 200, FY + 200);            // до вектора объект не вращается
  const beforeReference = byId(await state(page), lineId);
  check('поворот: до опорного вектора геометрия остаётся на месте',
    !!beforeReference && Math.abs(beforeReference.p1.x - FX) < 2
      && Math.abs(beforeReference.p1.y - FY) < 2
      && Math.abs(beforeReference.p2.x - (FX + 200)) < 2
      && Math.abs(beforeReference.p2.y - FY) < 2,
    beforeReference && beforeReference.p1
      ? `p1 ${beforeReference.p1.x.toFixed(1)},${beforeReference.p1.y.toFixed(1)}` : 'нет');
  await clickM(page, FX + 200, FY);                 // опорный вектор (Rhino Rotate)
  await moveM(page, FX + 200, FY + 200);            // предпросмотр на 45° относительно вектора
  let st = await state(page);
  const line = byId(st, lineId);
  // центр поворота — в точке p1, поэтому угол смотрим по второму концу
  const ang = line && line.p2
    ? Math.atan2(line.p2.y - FY, line.p2.x - FX) * 180 / Math.PI : null;
  check('поворот: объект поворачивается за курсором после опорного вектора',
    ang != null && Math.abs(Math.abs(ang) - 45) < 4,
    ang != null ? `угол ${ang.toFixed(1)}°` : 'нет');

  const live = (await page.inputValue('.rcad-cmd-in').catch(() => '')) || '';
  check('поворот: в панели параметров живой угол Fi', live.trim().length > 0, `поле: «${live}»`);

  // числовой ввод фиксирует результат
  await setParam(page, 30);
  st = await state(page);
  const l2 = byId(st, lineId);
  const a2 = l2 && l2.p2 ? Math.atan2(l2.p2.y - FY, l2.p2.x - FX) * 180 / Math.PI : null;
  check('поворот: ввод Fi = 30° поворачивает на 30°',
    a2 != null && Math.abs(Math.abs(a2) - 30) < 2,
    a2 != null ? `угол ${a2.toFixed(1)}°` : 'нет');
  await page.close();
}

/* ============ 4б. rotate без pre-select: единица контура целиком ============ */

async function scenarioRotateWholeContour() {
  const page = await openSketch();
  const pt = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const e = s.entities.find(x => x.meta && x.meta.loop === 0 && x.type === 'line');
    if (!e) return null;
    const a = s.points.find(p => p.id === e.p1), b = s.points.find(p => p.id === e.p2);
    return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
  });
  await pickTool(page, 'rotate');
  if (pt) await clickM(page, pt.x, pt.y);
  const selected = await page.evaluate(() => ({
    ids: window.__viewer.sketchMode.selection,
    units: window.__viewer.sketchMode.selUnits(),
  }));
  check('поворот без pre-select: клик по контуру выбирает всю единицу',
    selected.units.includes('contour:0') && selected.ids.length >= 4,
    `ids=${selected.ids.length}, units=${selected.units.join(',')}`);
  await page.close();
}

/* ============ 5. скругление на любых элементах (не контур детали) ============ */

async function scenarioFilletFree() {
  const page = await openSketch();
  const geo = await partBox(page);
  const FX = geo.x0 - 800, FY = geo.y0 + 100;
  // два свободных отрезка с общей вершиной (клик по концу — точка переиспользуется)
  const lineId = await freeLine(page, FX, FY);          // отрезок 1
  await clickM(page, FX + 200, FY);          // начало отрезка 2 — та же вершина
  await clickM(page, FX + 200, FY + 200);    // конец отрезка 2
  const before = (await state(page)).ents.filter(e => e.type === 'line' && e.loop == null).length;

  await pickTool(page, 'fillet');
  await clickM(page, FX + 200, FY);                 // вершина угла
  const prompt = (await page.textContent('.rcad-cmd-prompt').catch(() => '')) || '';
  check('скругление: вершина угла вне контура детали принимается',
    /радиус/i.test(prompt), `подсказка: «${prompt}»`);

  await setParam(page, 20);
  const st = await state(page);
  // дуга сопряжения: центр на расстоянии R от обеих прямых
  const arc = st.ents.find(e => e.type === 'arc' && e.c
    && Math.hypot(e.c.x - (FX + 180), e.c.y - (FY + 20)) < 2);
  check('скругление: дуга построена на свободных элементах',
    !!arc && Math.abs(arc.r - 20) < 0.5,
    arc ? `R=${arc.r}` : 'дуга не найдена');
  const lines = st.ents.filter(e => e.type === 'line' && e.loop == null).length;
  check('скругление: два отрезка заменены подрезанными + дугой', lines === before,
    `отрезков было ${before}, стало ${lines}`);
  await page.close();
}

async function run() {
  const scenarios = [
    ['узловые точки', scenarioGrips],
    ['живой предпросмотр перемещения', scenarioMovePreview],
    ['Esc откатывает предпросмотр', scenarioMoveEsc],
    ['живой предпросмотр поворота', scenarioRotatePreview],
    ['поворот без pre-select — весь контур', scenarioRotateWholeContour],
    ['скругление на любых элементах', scenarioFilletFree]
  ];
  for (const [name, fn] of scenarios) {
    console.log('--- ' + name + ' ---');
    try {
      await fn();
    } catch (e) {
      check(name + ': сценарий не упал', false, String(e && e.message || e).split('\n')[0]);
    }
  }
  if (pageErrors.length) {
    console.log('--- ошибки страницы ---');
    for (const e of pageErrors.slice(0, 6)) console.log('   ' + e);
  }
  console.log(`\nитого: ${pass} ok, ${fail} FAIL`);
  await browser.close();
  process.exit(fail ? 1 : 0);
}

await run();
