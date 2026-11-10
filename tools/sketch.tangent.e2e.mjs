/**
 * E2E-проверка итерации 14: инструмент «Касание» (junction-форма FluidCAD,
 * запертая сторона), горячие клавиши ограничений (объявлены в палитре, но не
 * работали) и единый радиус захвата.
 *
 * Запуск:  node tools/sketch.tangent.e2e.mjs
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
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 3).join(' | ')));
await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(700);
await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
await page.waitForTimeout(250);

const proj = (x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);
const clickM = async (x, y) => {
  const p = await proj(x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(110);
};
const pickTool = async id => {
  await page.click(`.rcad-palette button[data-id="${id}"]`);
  await page.waitForTimeout(110);
};
const state = () => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  return {
    constraints: s.constraints.map(c => ({ type: c.type, refs: c.refs, side: c.side })),
    ents: s.entities.map(e => ({
      id: e.id, type: e.type,
      p1: e.p1 != null ? pts.get(e.p1) : null,
      p2: e.p2 != null ? pts.get(e.p2) : null,
      c: e.c != null ? pts.get(e.c) : null,
      r: e.r
    })),
    sel: [...window.__viewer.sketchMode.selection]
  };
});

/* --- рисуем окружность и прямую в свободной зоне справа от детали --- */
const CEN = { x: 700, y: 500 }, R = 80;
await pickTool('circle');
await clickM(CEN.x, CEN.y);
await clickM(CEN.x + R, CEN.y);
await pickTool('line');
await clickM(700, 620);
await clickM(900, 620);
await pickTool('select');
await page.waitForTimeout(150);

let st = await state();
// окружность — по центру (в сцене уже есть отверстия-окружности!)
const circle = st.ents.find(e => e.type === 'circle' && e.c
  && Math.abs(e.c.x - CEN.x) < 1 && Math.abs(e.c.y - CEN.y) < 1);
const line = st.ents.find(e => e.type === 'line'
  && e.p1 && Math.abs(e.p1.y - 620) < 1 && Math.abs(e.p2.y - 620) < 1);
check('построены окружность и прямая', !!circle && !!line,
  'окружность id=' + (circle && circle.id) + ', прямая id=' + (line && line.id));

/* --- выделяем оба элемента и жмём «Касание» --- */
await clickM(800, 620);                       // прямая
await page.keyboard.down('Shift');
await clickM(CEN.x + R, CEN.y);              // окружность (край)
await page.keyboard.up('Shift');
st = await state();
check('выделены оба элемента', st.sel.includes(circle.id) && st.sel.includes(line.id),
  'выделено: ' + JSON.stringify(st.sel));

const before = st.constraints.length;
await page.click('.rcad-palette button[data-id="tangent"]');
await page.waitForTimeout(400);
st = await state();
const tan = st.constraints.find(c => c.type === 'tangentLineCircle');
check('«Касание» создало ограничение', !!tan, 'ограничений: ' + (st.constraints.length - before) +
  ', тип: ' + (tan && tan.type) + ', сторона: ' + (tan && tan.side));

// касание выполнено: расстояние от центра до прямой = радиусу
const ce = st.ents.find(e => e.id === circle.id);
const le = st.ents.find(e => e.id === line.id);
const dist = Math.abs((le.p2.x - le.p1.x) * (ce.c.y - le.p1.y) - (le.p2.y - le.p1.y) * (ce.c.x - le.p1.x))
  / Math.hypot(le.p2.x - le.p1.x, le.p2.y - le.p1.y);
check('прямая стала касательной к окружности', Math.abs(dist - ce.r) < 0.5,
  'расстояние ' + dist.toFixed(3) + ', радиус ' + ce.r);

/* --- горячие клавиши ограничений (объявлены в палитре) --- */
const nBefore = st.constraints.length;
await clickM(800, 620);                       // выделить прямую
st = await state();
await page.keyboard.press('h');
await page.waitForTimeout(300);
st = await state();
const horiz = st.constraints.find(c => c.type === 'horizontal');
check('горячая клавиша H ставит «Горизонталь»', !!horiz && st.constraints.length === nBefore + 1,
  'ограничений: ' + (st.constraints.length - nBefore) + ', типы: ' +
  st.constraints.slice(-2).map(c => c.type).join(','));

/* --- единый радиус захвата: клик у вершины берёт вершину, а не тело --- */
const vline = st.ents.find(e => e.type === 'line' && e.p1 && e.p1.x < 600);
check('в сцене есть отрезок для проверки захвата', !!vline);
if (vline) {
  await clickM(vline.p1.x, vline.p1.y);      // точно в вершину
  await page.waitForTimeout(200);
  st = await state();
  check('клик в вершину выбирает элемент (вершина приоритетнее тела)',
    st.sel.includes(vline.id), 'выделено: ' + JSON.stringify(st.sel));
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

await browser.close();
console.log(`\nИТОГ: ${pass} ok, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
