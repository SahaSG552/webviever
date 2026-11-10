/**
 * E2E-проверка итерации 39 — контур как замкнутый объект, JOIN и EXPLODE:
 *
 *   1. «Соединить» сшивает выбранные элементы в ОДИН контур (у них появляется
 *      общий номер контура);
 *   2. «Разорвать» распадает контур на отдельные элементы;
 *   3. «Обрезать» по контуру: клик по ребру контура задаёт границей ВЕСЬ
 *      контур — остаётся часть, содержащая точку клика.
 *
 * Запуск:  node tools/sketch.contour.e2e.mjs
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

async function openSketch() {
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 3).join(' | ')));
  await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
  await page.waitForTimeout(700);
  await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
  await page.waitForTimeout(250);
  return page;
}

const proj = (page, x, y) => page.evaluate(([x, y]) => {
  const q = window.__viewer.sketchMode.view.project({ x, y });
  return { x: q.x, y: q.y };
}, [x, y]);
const clickM = async (page, x, y, opts = {}) => {
  const p = await proj(page, x, y);
  await page.mouse.click(p.x, p.y, opts);
  await page.waitForTimeout(140);
};
const pickTool = async (page, id) => {
  await page.click(`.rcad-palette button[data-id="${id}"]`);
  await page.waitForTimeout(160);
};

/** Состояние наших элементов (левее X0 — рабочая зона теста). */
const myState = (page, X0) => page.evaluate((X0) => {
  const s = window.__viewer.sketchMode.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  const mine = s.entities.filter(e => {
    if (e.type !== 'line') return false;
    const a = pts.get(e.p1), b = pts.get(e.p2);
    return a && b && a.x < X0 && b.x < X0;
  });
  const inLoop = mine.filter(e => e.meta && e.meta.loop != null);
  const free = mine.filter(e => !(e.meta && e.meta.loop != null));
  return {
    total: mine.length,
    inLoop: inLoop.length,
    free: free.length,
    loops: [...new Set(inLoop.map(e => e.meta.loop))],
    segs: mine.map(e => {
      const a = pts.get(e.p1), b = pts.get(e.p2);
      return { len: +Math.hypot(b.x - a.x, b.y - a.y).toFixed(2), x1: +a.x.toFixed(1), x2: +b.x.toFixed(1) };
    })
  };
}, X0);

async function caseJoinExplode() {
  const page = await openSketch();
  const geo = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys) };
  });
  const FX = geo.x0 - 800, FY = geo.y0 + 300;
  const X0 = geo.x0 - 500;      // рабочая зона (левее детали)

  /* прямоугольник — инструментом «Прямоугольник» (4 отдельных отрезка) */
  await pickTool(page, 'rect');
  await clickM(page, FX, FY);
  await clickM(page, FX + 200, FY + 120);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  const before = await myState(page, X0);
  check('прямоугольник — 4 отдельных отрезка (без контура)',
    before.total === 4 && before.free === 4 && before.inLoop === 0,
    JSON.stringify(before));

  /* «Соединить»: выбираем четыре отрезка (Shift — добавить) и жмём Enter */
  await pickTool(page, 'join');
  const edges = [[FX + 100, FY], [FX + 200, FY + 60], [FX + 100, FY + 120], [FX, FY + 60]];
  for (let i = 0; i < edges.length; i++) {
    if (i) await page.keyboard.down('Shift');
    await clickM(page, edges[i][0], edges[i][1]);
    if (i) await page.keyboard.up('Shift');
  }
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);

  const joined = await myState(page, X0);
  check('«Соединить»: отрезки сшиты в один контур',
    joined.inLoop === 4 && joined.loops.length === 1,
    JSON.stringify(joined));

  /* «Разорвать»: клик по ребру контура */
  await pickTool(page, 'explode');
  await clickM(page, FX + 100, FY);
  await page.waitForTimeout(400);
  const exploded = await myState(page, X0);
  check('«Разорвать»: контур распался на отдельные элементы',
    exploded.inLoop === 0 && exploded.free === 4,
    JSON.stringify(exploded));

  await page.close();
}

async function caseTrimByContour() {
  const page = await openSketch();
  const geo = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys) };
  });
  const FX = geo.x0 - 800, FY = geo.y0 + 300;
  const X0 = geo.x0 - 500;

  /* контур — прямоугольник, сшитый в один контур (иначе это просто рёбра) */
  await pickTool(page, 'rect');
  await clickM(page, FX, FY);
  await clickM(page, FX + 200, FY + 120);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  await pickTool(page, 'join');
  const edges = [[FX + 100, FY], [FX + 200, FY + 60], [FX + 100, FY + 120], [FX, FY + 60]];
  for (let i = 0; i < edges.length; i++) {
    if (i) await page.keyboard.down('Shift');
    await clickM(page, edges[i][0], edges[i][1]);
    if (i) await page.keyboard.up('Shift');
  }
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const st = await myState(page, X0);
  check('прямоугольник сшит в контур (готовим границу для обрезки)',
    st.inLoop === 4, JSON.stringify(st));

  /* отрезок, пересекающий контур насквозь */
  await pickTool(page, 'line');
  await clickM(page, FX - 50, FY + 60);
  await clickM(page, FX + 250, FY + 60);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  /* обрезка: граница — клик по ребру контура (задаёт ВЕСЬ контур),
     затем указываем часть, которая должна остаться (внутри контура) */
  await pickTool(page, 'trim');
  await clickM(page, FX + 100, FY);            // ребро контура → граница
  await page.waitForTimeout(250);
  await clickM(page, FX + 100, FY + 60);       // часть внутри контура
  await page.waitForTimeout(400);

  const res = await myState(page, X0);
  const inside = res.segs.find(sg => Math.abs(sg.len - 200) < 1);
  check('«Обрезать» по контуру: осталась часть внутри контура (200 мм)',
    !!inside, JSON.stringify(res.segs));
  const long = res.segs.filter(sg => sg.len > 250);
  check('«Обрезать» по контуру: внешние части отброшены',
    long.length === 0, JSON.stringify(res.segs));

  await page.close();
}

/**
 * Контур как объект в БУЛЕВОЙ операции: два прямоугольника (каждый сшит в
 * контур) объединяются кликом по ребру каждого (жалоба пользователя: «не могу
 * использовать в булевых операциях»).
 */
async function caseBooleanByContour() {
  const page = await openSketch();
  const geo = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys) };
  });
  const FX = geo.x0 - 800, FY = geo.y0 + 300;
  const X0 = geo.x0 - 100;

  /* два ПЕРЕКРЫВАЮЩИХСЯ прямоугольника, каждый — отдельный контур.
     Точки выборки — на тех рёбрах, где рядом нет рёбер второго
     прямоугольника (иначе клик выбрал бы чужое ребро). */
  const rects = [
    { x0: FX, y0: FY, pick: [[FX + 100, FY], [FX + 200, FY + 60], [FX + 100, FY + 120], [FX, FY + 60]] },
    { x0: FX + 100, y0: FY + 60, pick: [[FX + 280, FY + 60], [FX + 300, FY + 120], [FX + 200, FY + 180], [FX + 100, FY + 150]] }
  ];
  for (const r of rects) {
    await pickTool(page, 'rect');
    await clickM(page, r.x0, r.y0);
    await clickM(page, r.x0 + 200, r.y0 + 120);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);

    await pickTool(page, 'join');
    for (let i = 0; i < r.pick.length; i++) {
      if (i) await page.keyboard.down('Shift');
      await clickM(page, r.pick[i][0], r.pick[i][1]);
      if (i) await page.keyboard.up('Shift');
    }
    await page.keyboard.press('Enter');
    await page.waitForTimeout(250);
  }
  const two = await myState(page, X0);
  check('два прямоугольника — два отдельных контура',
    two.inLoop === 8 && two.loops.length === 2, JSON.stringify(two));

  /* «Объединить»: клик по ребру первого контура, затем по ребру второго */
  await pickTool(page, 'union');
  await clickM(page, FX + 100, FY);
  await page.waitForTimeout(200);
  await clickM(page, FX + 200, FY + 180);
  await page.waitForTimeout(500);

  const merged = await myState(page, X0);
  check('«Объединить» контуров: получился один контур',
    merged.loops.length === 1 && merged.inLoop === 8,
    JSON.stringify(merged));
  const span = merged.segs.reduce((a, s) => ({
    x0: Math.min(a.x0, s.x1), x1: Math.max(a.x1, s.x2)
  }), { x0: Infinity, x1: -Infinity });
  check('«Объединить» контуров: результат — объединение двух прямоугольников',
    Math.abs((span.x1 - span.x0) - 300) < 2, `ширина результата ${(span.x1 - span.x0).toFixed(1)}`);

  await page.close();
}

await caseJoinExplode();
await caseTrimByContour();
await caseBooleanByContour();

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await browser.close();
console.log(`\nитого: ${pass} ok, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
