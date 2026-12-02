/**
 * E2E Ф5б: сценарий правки кривых по Rhino —
 * «начертил контур → offset → trim → fillet → chamfer».
 *
 * Проверяет сессии команд (GetPoint): прямоугольник (rect 2pt), эквидистанта
 * (offset), обрезка по границе (trim, Shift — продление), скругление (fillet),
 * фаска (chamfer — новая команда Ф5б через сессию: объект → объект → число D).
 *
 * Запуск: SKETCH_URL="http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top"
 *         node tools/sketch.curveops.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const EXE = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean).find(p => existsSync(p));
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
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const pageErrors = [];
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 3).join(' | ')));

await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(800);
await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
await page.waitForTimeout(300);

const proj = (x, y) => page.evaluate(([x, y]) => {
  const q = window.__viewer.sketchMode.view.project({ x, y });
  return { x: q.x, y: q.y };
}, [x, y]);
const clickM = async (x, y) => {
  const p = await proj(x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(140);
};
const pickTool = async id => {
  await page.click(`.rcad-palette button[data-id="${id}"]`);
  await page.waitForTimeout(150);
};
const entCount = () => page.evaluate(() => window.__viewer.sketchMode.sketch.entities.length);
const linesInfo = () => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  return s.entities.filter(e => e.type === 'line').map(e => {
    const a = pts.get(e.p1), b = pts.get(e.p2);
    return a && b ? { id: e.id, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } } : null;
  }).filter(Boolean);
});
const arcsCount = () => page.evaluate(() =>
  window.__viewer.sketchMode.sketch.entities.filter(e => e.type === 'arc').length);
const fillParam = async (key, value) => {
  const inp = await page.$(`.rcad-cmd-field[data-key="${key}"] input.rcad-cmd-in`);
  if (!inp) return false;
  await inp.fill(value);
  await inp.press('Enter');
  await page.waitForTimeout(200);
  return true;
};

/* Полигон для сценария — правее-ниже габарита модели (как в consts e2e). */
const geo = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
  return { x0: Math.min(...xs), y0: Math.max(...ys),
    ymin: Math.min(...ys), ymax: Math.max(...ys) };
});
const FX = geo.x0 - 750, FY = geo.y0 - 350;

const scr = await proj(FX, FY);
check('полигон сценария виден на холсте', scr.x > 40 && scr.y > 40, 'экран: ' + JSON.stringify(scr));

/* ── 1. контур: прямоугольник 300×200 (сессия rect 2pt) ── */
const n0 = await entCount();
await pickTool('rect');
await clickM(FX, FY);
await clickM(FX + 300, FY + 200);
await page.waitForTimeout(250);
const rectLines = (await linesInfo()).filter(l =>
  [l.a, l.b].some(p => Math.abs(p.x - FX) < 0.5 && Math.abs(p.y - FY) < 0.5)
  || [l.a, l.b].some(p => Math.abs(p.x - (FX + 300)) < 0.5 && Math.abs(p.y - (FY + 200)) < 0.5));
check('прямоугольник построен (сессия rect)', rectLines.length >= 2 && (await entCount()) - n0 >= 4,
  'новых сущностей: ' + ((await entCount()) - n0));

/* ── 2. эквидистанта (offset): контур ДЕТАЛИ (free-геометрия offset'ом
   не обрабатывается — нужен meta.loop), клик по ребру, клик — сторона ── */
const n1 = await entCount();
const midY = geo.ymin + (geo.ymax - geo.ymin) * 0.5;
await pickTool('offset');
await clickM(geo.x0, midY);            // левое ребро контура детали
await page.waitForTimeout(200);
await clickM(geo.x0 - 40, midY);       // сторона смещения — наружу (влево)
await page.waitForTimeout(300);
const dEnt = (await entCount()) - n1;
check('эквидистанта построена (offset)', dEnt >= 4, 'новых сущностей: ' + dEnt);

/* ── 3. обрезка (trim): линия поперёк контура, граница — ребро контура ── */
await pickTool('line');
await clickM(FX - 60, FY + 100);
await clickM(FX + 360, FY + 100);      // линия насквозь через прямоугольник
const cross = (await linesInfo()).find(l =>
  Math.abs(l.a.y - (FY + 100)) < 0.5 && Math.abs(l.b.y - (FY + 100)) < 0.5
  && Math.abs(l.a.x - (FX - 60)) < 0.5);
check('пересекающая линия нарисована', !!cross);

await pickTool('trim');
await clickM(FX, FY + 150);            // граница — ЛЕВОЕ ребро (линия его пересекает)
await page.waitForTimeout(150);
await clickM(FX - 30, FY + 100);       // обрезаем часть СНАРУЖИ слева
await page.waitForTimeout(300);
const trimmed = await linesInfo();
const stillFull = trimmed.some(l => cross
  && [l.a, l.b].some(p => Math.abs(p.x - (FX - 60)) < 0.5 && Math.abs(p.y - (FY + 100)) < 0.5)
  && [l.a, l.b].some(p => Math.abs(p.x - (FX + 360)) < 0.5 && Math.abs(p.y - (FY + 100)) < 0.5));
check('trim: линия подрезана по границе', !stillFull, 'полная линия: ' + stillFull);

/* ── 4. скругление (fillet): клик у вершины угла, затем радиус курсором ── */
await pickTool('fillet');
const arcs0 = await arcsCount();
await clickM(FX, FY);                  // вершина угла — оба элемента сразу
await page.waitForTimeout(150);
await clickM(FX + 30, FY + 10);        // радиус курсором (~30)
await page.waitForTimeout(300);
check('fillet: дуга сопряжения построена', (await arcsCount()) > arcs0,
  'дуг: ' + arcs0 + ' → ' + (await arcsCount()));

/* ── 5. фаска (chamfer, новая команда Ф5б): L-угол, D=25 ── */
const LX = FX + 500, LY = FY;
await pickTool('line');
await clickM(LX, LY);                  // отрезок 1: начало
await clickM(LX + 150, LY);            // отрезок 1: конец (коммит, сессия перезапущена)
await clickM(LX + 150, LY);            // отрезок 2: начало — общий конец (osnap)
await clickM(LX + 150, LY + 100);      // отрезок 2: конец
await page.waitForTimeout(200);
const lLines = (await linesInfo()).filter(l =>
  [l.a, l.b].some(p => Math.abs(p.x - LX) < 0.5 && Math.abs(p.y - LY) < 0.5)
  || [l.a, l.b].some(p => Math.abs(p.x - (LX + 150)) < 0.5 && Math.abs(p.y - (LY + 100)) < 0.5));
check('L-угол нарисован', lLines.length >= 2, 'отрезков L: ' + lLines.length);

await pickTool('chamfer');
await clickM(LX + 60, LY);             // первый элемент
await page.waitForTimeout(150);
await clickM(LX + 150, LY + 60);       // второй элемент
await page.waitForTimeout(150);
const okD = await fillParam('d', '25'); // отступ фаски D=25
check('поле фаски D доступно', okD);
await page.waitForTimeout(300);
const chLines = (await linesInfo()).filter(l =>
  [l.a, l.b].some(p => Math.abs(p.x - (LX + 125)) < 0.6 && Math.abs(p.y - LY) < 0.6)
  || [l.a, l.b].some(p => Math.abs(p.x - (LX + 150)) < 0.6 && Math.abs(p.y - (LY + 25)) < 0.6));
const cornerGone = !(await linesInfo()).some(l =>
  [l.a, l.b].some(p => Math.abs(p.x - (LX + 150)) < 0.4 && Math.abs(p.y - LY) < 0.4));
check('chamfer: фаска 25 построена, угол срезан', chLines.length >= 1 && cornerGone,
  'сегментов фаски: ' + chLines.length + ', угол: ' + (cornerGone ? 'срезан' : 'на месте'));

/* ── итог ── */
check('страница без ошибок JS', pageErrors.length === 0, pageErrors.join(' ;; '));
console.log(`\nИТОГ: ${pass} ok, ${fail} FAIL`);
await browser.close();
process.exit(fail ? 1 : 0);
