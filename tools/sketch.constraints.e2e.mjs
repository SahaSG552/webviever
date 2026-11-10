/**
 * E2E-проверка итерации 36: ограничения как настоящие ограничения
 * (solidcraft: constraints hold the sketch), а не обозначение.
 *
 *   * прямоугольник получает ограничения «горизонтально/вертикально»;
 *   * ограничения переживают операцию, вызывающую сброс вспомогательных
 *     ограничений (перенос) — раньше после неё они пропадали;
 *   * перетаскивание угла не ломает ограничения: прямые остаются осевыми,
 *     а угол доезжает до курсора (CAD: тянем угол — прямоугольник
 *     перестраивается, но остаётся прямоугольным).
 *
 * Запуск:  node tools/sketch.constraints.e2e.mjs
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
const clickM = async (page, x, y) => {
  const p = await proj(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(120);
};
const dragM = async (page, x0, y0, x1, y1) => {
  const a = await proj(page, x0, y0), b = await proj(page, x1, y1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(150);
};
const pickTool = async (page, id) => {
  await page.click(`.rcad-palette button[data-id="${id}"]`);
  await page.waitForTimeout(140);
};

/** Ограничения, прямые и точки свободных отрезков (не контура детали). */
const sketchInfo = page => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  const free = s.entities.filter(e => !(e.meta && e.meta.loop != null));
  return {
    cons: (s.constraints || []).map(c => ({ type: c.type, driving: c.driving })),
    points: s.points.map(p => ({ id: p.id, x: p.x, y: p.y })),
    lines: free.filter(e => e.type === 'line').map(e => {
      const a = pts.get(e.p1), b = pts.get(e.p2);
      return a && b ? { p1: e.p1, p2: e.p2, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } } : null;
    }).filter(Boolean)
  };
});

/** Все стороны осевые? */
function rectAxisAligned(lines) {
  if (lines.length !== 4) return false;
  return lines.every(l => Math.abs(l.a.y - l.b.y) < 1e-6 || Math.abs(l.a.x - l.b.x) < 1e-6);
}

async function scenarioConstraints() {
  const page = await openSketch();
  const geo = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys) };
  });
  const FX = geo.x0 - 800, FY = geo.y0 + 100;

  /* --- 1. прямоугольник: ограничения H/V созданы --- */
  await pickTool(page, 'rect');
  await clickM(page, FX, FY);
  await clickM(page, FX + 200, FY + 120);
  let info = await sketchInfo(page);
  const h = info.cons.filter(c => c.type === 'horizontal').length;
  const v = info.cons.filter(c => c.type === 'vertical').length;
  check('прямоугольник: ограничения «горизонтально/вертикально» созданы',
    h === 2 && v === 2, `H=${h} V=${v}`);
  check('прямоугольник: ограничения ведущие',
    info.cons.every(c => c.driving !== false), JSON.stringify(info.cons));

  /* --- 2. перенос прямоугольника (сброс вспомогательных) — ограничения живы --- */
  await pickTool(page, 'select');
  await clickM(page, FX + 100, FY);                 // выделить нижнее ребро
  await pickTool(page, 'move');
  await clickM(page, FX + 100, FY + 60);            // база
  await clickM(page, FX + 150, FY + 110);           // цель
  await page.waitForTimeout(200);
  info = await sketchInfo(page);
  const h2 = info.cons.filter(c => c.type === 'horizontal').length;
  const v2 = info.cons.filter(c => c.type === 'vertical').length;
  check('ограничения переживают перенос (clearNonDriving их не сносит)',
    h2 === 2 && v2 === 2, `H=${h2} V=${v2}`);

  /* --- 3. геометрия после переноса: прямые осевые, ограничения выполнены --- */
  const rectLines = info.lines.filter(l => l.a.x < 0 && l.b.x < 0);
  check('после переноса прямоугольник остался прямоугольным (4 осевые стороны)',
    rectLines.length === 4 && rectAxisAligned(rectLines),
    'линий: ' + rectLines.length + ' — ' + rectLines.map(l =>
      `${l.a.x.toFixed(0)},${l.a.y.toFixed(0)}→${l.b.x.toFixed(0)},${l.b.y.toFixed(0)}`).join(' '));

  /* --- 4. перетаскивание угла: ограничения выполняются, угол едет к курсору --- */
  const xs = rectLines.flatMap(l => [l.a.x, l.b.x]);
  const ys = rectLines.flatMap(l => [l.a.y, l.b.y]);
  const X1 = Math.max(...xs), Y0 = Math.min(...ys);
  const TX = X1 + 90, TY = Y0 - 60;

  await pickTool(page, 'select');
  await clickM(page, (Math.min(...xs) + X1) / 2, Y0);   // выделить ребро (нужны узлы)
  await page.waitForTimeout(150);
  await dragM(page, X1, Y0, TX, TY);                  // тянем правый нижний угол

  const after = await sketchInfo(page);
  const rectAfter = after.lines.filter(l => l.a.x < 0 && l.b.x < 0);
  check('перетаскивание угла: прямые остались осевыми (ограничения выполнены)',
    rectAfter.length === 4 && rectAxisAligned(rectAfter),
    'стороны: ' + rectAfter.map(l => `${l.a.x.toFixed(0)},${l.a.y.toFixed(0)}→${l.b.x.toFixed(0)},${l.b.y.toFixed(0)}`).join(' '));

  /* угол, который тянули, должен доехать до курсора */
  const corner = after.points
    .map(p => ({ p, d: Math.hypot(p.x - TX, p.y - TY) }))
    .sort((u, v) => u.d - v.d)[0];
  check('перетаскивание угла: угол доехал до курсора',
    corner && corner.d < 1,
    corner ? `курсор (${TX.toFixed(0)};${TY.toFixed(0)}), угол (${corner.p.x.toFixed(1)};${corner.p.y.toFixed(1)})` : 'нет точек');

  /* угол остался на горизонтальной и вертикальной грани (H и V выполнены) */
  const onH = rectAfter.some(l => Math.abs(l.a.y - corner.p.y) < 1e-6 && Math.abs(l.b.y - corner.p.y) < 1e-6);
  const onV = rectAfter.some(l => Math.abs(l.a.x - corner.p.x) < 1e-6 && Math.abs(l.b.x - corner.p.x) < 1e-6);
  check('перетаскивание угла: угол остался на горизонтальной и вертикальной грани',
    onH && onV, `H=${onH} V=${onV}`);

  await page.close();
}

await scenarioConstraints();

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await browser.close();
console.log(`\nитого: ${pass} ok, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
