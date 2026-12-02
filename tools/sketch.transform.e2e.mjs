/**
 * E2E Ф5в: трансформы выделения (Rhino Align/Distribute/SetPt) через сессии
 * команд: pre-select → инструмент → ENUM-шаги (ось/край) в панели параметров.
 *
 * Проверяет: выравнивание двух прямоугольников по левому краю (размеры
 * сохраняются), задание координаты (setpt), распределение (distribute).
 *
 * Запуск: SKETCH_URL="http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top"
 *         node tools/sketch.transform.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

let pass = 0, fail = 0;
function check(name, ok, info = '') {
  ok ? pass++ : fail++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? '   :: ' + info : ''));
}

const EXE = [
  process.env.SKETCH_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].filter(Boolean).find(p => existsSync(p));
const URL_ = process.env.SKETCH_URL
  || 'http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top';

const browser = await chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const EOL = String.fromCharCode(10);
const pageErrors = [];
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split(EOL).slice(0, 3).join(' | ')));
await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(800);
await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
await page.waitForTimeout(300);

const proj = (x, y) => page.evaluate(([x, y]) => {
  const q = window.__viewer.sketchMode.view.project({ x, y });
  return { x: q.x, y: q.y };
}, [x, y]);
const clickM = async (x, y) => { const p = await proj(x, y); await page.mouse.click(p.x, p.y); await page.waitForTimeout(140); };
const pickTool = async id => { await page.click(`.rcad-palette button[data-id="${id}"]`); await page.waitForTimeout(150); };
const linesInfo = () => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  return s.entities.filter(e => e.type === 'line' && e.loop == null).map(e => {
    const a = pts.get(e.p1), b = pts.get(e.p2);
    return a && b ? { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } } : null;
  }).filter(Boolean);
});
const fillParam = async (key, value) => {
  const inp = await page.$(`.rcad-cmd-field[data-key="${key}"] input.rcad-cmd-in`);
  if (!inp) return false;
  await inp.fill(value); await inp.press('Enter'); await page.waitForTimeout(200);
  return true;
};
const selParam = async (key, value) => {
  const sel = await page.$(`.rcad-cmd-field[data-key="${key}"] select`);
  if (!sel) return false;
  await sel.selectOption(value); await page.waitForTimeout(200);
  return true;
};
const selCount = () => page.evaluate(() => window.__viewer.sketchMode.selection.length);

const geo = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
  return { x0: Math.min(...xs), y0: Math.max(...ys) };
});
const FX = geo.x0 - 750, FY = geo.y0 - 350;

/* два прямоугольника вразнобой (в зоне чертежа — левее контура детали) */
await pickTool('rect');
await clickM(FX, FY); await clickM(FX + 300, FY + 200);
await page.waitForTimeout(400);
await clickM(FX + 350, FY + 40);
await page.waitForTimeout(400);
await clickM(FX + 470, FY + 160);
await page.waitForTimeout(500);

/* выбор: клик + Shift+клик */
await pickTool('select');
await page.waitForTimeout(300);
await clickM(FX + 150, FY);           // верхнее ребро первого прямоугольника
await page.keyboard.down('Shift');
await clickM(FX + 350, FY + 40);      // угол второго (Shift — добавить)
await page.keyboard.up('Shift');
await page.waitForTimeout(200);
check('выбор: клик + Shift+клик = 8 сущностей', await selCount() === 8,
  'выбрано ' + await selCount());

/* ── align: ось X, край min — второй прижат к левому краю первого ── */
await pickTool('align');
check('align: ENUM-шаг «Ось» в панели', !!(await page.$('.rcad-cmd-field[data-key="axis"] select')));
await selParam('axis', 'x');
check('align: ENUM-шаг «Край» в панели', !!(await page.$('.rcad-cmd-field[data-key="mode"] select')));
await selParam('mode', 'min');
await page.waitForTimeout(300);
{
  const ls = await linesInfo();
  const xs = [...new Set(ls.flatMap(l => [l.a.x, l.b.x])
    .filter(x => x < -100).map(x => x.toFixed(0)))].sort((a, b) => a - b);
  check('align: оба прижаты к x0 (рёбра -750/-630/-450)', xs.join(',') === '-750,-630,-450',
    'вертикали: ' + JSON.stringify(xs));
  const ys = [...new Set(ls.filter(l => l.a.x < -100 && l.b.x < -100)
    .flatMap(l => [l.a.y, l.b.y]).map(y => y.toFixed(0)))].sort((a, b) => a - b);
  check('align: размеры сохранены (низы 2258/2298, верхи 2418/2458)',
    ys.join(',') === '2258,2298,2418,2458', 'Y: ' + JSON.stringify(ys));
}

/* ── setpt: уплощение по Y — все точки на 2200 ── */
await page.keyboard.down('Shift');
await clickM(FX + 150, FY + 100);
await clickM(FX + 400, FY + 100);
await page.keyboard.up('Shift');
await pickTool('setpt');
await selParam('axis', 'y');
check('setpt: поле «Значение» в панели', !!(await page.$('.rcad-cmd-field[data-key="v"] input.rcad-cmd-in')));
check('setpt: координата введена', await fillParam('v', '2200'));
await page.waitForTimeout(300);
{
  const ls = await linesInfo();
  const ys2 = [...new Set(ls.filter(l => l.a.x < -100 && l.b.x < -100)
    .flatMap(l => [l.a.y, l.b.y]).map(y => y.toFixed(0)))].sort((a, b) => a - b);
  check('setpt: все Y выделения = 2200', ys2.join(',') === '2200',
    'Y: ' + JSON.stringify(ys2));
}

/* ── distribute: три отдельных прямоугольника ── */
/* каждый прямоугольник — через чистый пере-пик (рестарт сессии мерцает) */
for (const [x0, x1] of [[0, 60], [100, 160], [400, 460]]) {
  await pickTool('select');
  await page.waitForTimeout(150);
  await pickTool('rect');
  await page.waitForTimeout(150);
  await clickM(FX + x0, FY + 120);
  await page.waitForTimeout(300);
  await clickM(FX + x1, FY + 150);
  await page.waitForTimeout(300);
}
await pickTool('select');
{
  const p1 = await proj(FX - 50, FY + 100), p2 = await proj(FX + 500, FY + 170);
  await page.mouse.move(p1.x, p1.y); await page.mouse.down();
  await page.mouse.move(p2.x, p2.y, { steps: 12 }); await page.mouse.up();
  await page.waitForTimeout(300);
}
await pickTool('distribute');
await selParam('axis', 'x');
await page.waitForTimeout(300);
{
  const ls = await linesInfo();
  const inZone = ls.filter(l => l.a.y > 2350 && l.a.y < 2440 && l.b.y > 2350 && l.b.y < 2440);
  const xs = [...new Set(inZone.flatMap(l => [l.a.x, l.b.x])
    .map(x => Math.round(x + 750)))].sort((a, b) => a - b);
  // ширины 60, общий размах 460 → промежутки (460-180)/2 = 140
  check('distribute: равные промежутки (0/60/200/260/400/460)',
    xs.join(',') === '0,60,200,260,400,460', 'края: ' + JSON.stringify(xs));
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
console.log('ИТОГ: ' + pass + ' ok, ' + fail + ' FAIL');
await browser.close();
process.exit(fail ? 1 : 0);
