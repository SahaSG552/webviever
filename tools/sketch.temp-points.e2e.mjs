/**
 * Browser regression: временные опорные точки существуют только во время
 * редактуры/манипуляции и участвуют в привязках, но не переживают жест.
 * Запуск: node tools/sketch.temp-points.e2e.mjs
 */
import { chromium } from 'playwright-core';

const EXE = process.env.SKETCH_BROWSER || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const URL_ = process.env.SKETCH_URL
  || 'http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top';
let pass = 0, fail = 0;
const check = (name, ok, info = '') => {
  ok ? pass++ : fail++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? ' :: ' + info : ''));
};

const browser = await chromium.launch({
  executablePath: EXE,
  headless: !process.env.SKETCH_HEADFUL,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
try {
  await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__viewer?.sketchMode, null, { timeout: 90000 });
  await page.waitForTimeout(700);

  const lifecycle = await page.evaluate(() => {
    const m = window.__viewer.sketchMode;
    const outside = m.toggleTempPoint({ x: 100, y: 100 });
    const outsidePoints = m.tempPoints();
    m.setTool('line');
    const first = m.toggleTempPoint({ x: 120, y: 120 });
    const second = m.toggleTempPoint({ x: 180, y: 180 });
    const during = m.tempPoints();
    m.setTool('select');
    return { outside, outsidePoints, first, second, during, after: m.tempPoints() };
  });
  check('вне редактуры точка не создаётся', lifecycle.outside === false && lifecycle.outsidePoints.length === 0);
  check('во время построения можно поставить несколько опор', lifecycle.first && lifecycle.second && lifecycle.during.length === 2);
  check('после возврата к выбору опоры удаляются', lifecycle.after.length === 0);

  // Настраиваем реальный drag узла: ctrl-tap во время pointerdown должен
  // создать опору, а привязка к ней — иметь kind=reference.
  const info = await page.evaluate(() => {
    const m = window.__viewer.sketchMode;
    const e = m.sketch.entities.find(e => e.type === 'line');
    m.setSelection([e.id]);
    m.setTool('select');
    const g = m.grips()[0];
    return { point: m.view.project(g) };
  });
  const canvas = await page.locator('#skcanvas').boundingBox();
  const x = canvas.x + info.point.x, y = canvas.y + info.point.y;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 45, y + 35, { steps: 5 });
  await page.keyboard.down('Control');
  await page.keyboard.up('Control');
  await page.waitForTimeout(120);
  const duringDrag = await page.evaluate(() => window.__viewer.sketchMode.tempPoints());
  check('ctrl-tap во время drag создаёт опору', duringDrag.length === 1, JSON.stringify(duringDrag));
  if (duringDrag.length) {
    const q = await page.evaluate(t => window.__viewer.sketchMode.view.project(t), duringDrag[0]);
    await page.mouse.move(canvas.x + q.x + 2, canvas.y + q.y + 2);
    await page.waitForTimeout(80);
    const snap = await page.evaluate(() => window.__viewer.sketchMode.snap());
    check('временная опора работает как привязка', snap?.kind === 'reference' && snap?.id === 'temp:' + duringDrag[0].id,
      JSON.stringify(snap));
  }
  await page.mouse.up();
  await page.waitForTimeout(150);
  check('после pointerup все временные опоры удалены',
    (await page.evaluate(() => window.__viewer.sketchMode.tempPoints())).length === 0);
  check('нет JS-ошибок', errors.length === 0, errors.join(' | '));
} finally {
  await browser.close();
}
console.log(`итого: ${pass} ok, ${fail} FAIL`);
if (fail) process.exitCode = 1;
