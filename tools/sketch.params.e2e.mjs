/**
 * E2E-проверка ввода параметров (итерация 35):
 *   * цифры с холста уходят В ПОЛЕ параметра, а не в командную строку и не в
 *     палитру команд 3D (AutoCAD: цифра задаёт текущий параметр);
 *   * введённое значение ЗАМЕНЯЕТ прежнее (а не дописывается в конец);
 *   * фокус в командной строке не мешает вводу параметра.
 *
 * Запуск:  node tools/sketch.params.e2e.mjs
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
/** Состояние панели: значение поля, командная строка, палитра 3D. */
const panel = (page, key) => page.evaluate(([key]) => {
  const inp = document.querySelector(`.rcad-cmd-field[data-key="${key}"] input`);
  const cmd = document.querySelector('.rcad-cmd-line');
  return {
    value: inp ? inp.value : null,
    focused: inp ? document.activeElement === inp : false,
    cmd: cmd ? cmd.value : null,
    palette: !!document.getElementById('cmdpal')
  };
}, [key]);

/** Середина первого ребра контура детали (loop 0). */
const edgeMid = page => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  for (const e of s.entities) {
    if (e.type !== 'line' || !e.meta || e.meta.loop !== 0) continue;
    const a = pts.get(e.p1), b = pts.get(e.p2);
    if (!a || !b) continue;
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  return null;
});

/* ============ 1. цифры с холста → в поле параметра ============ */
{
  const page = await openSketch();
  await page.click('.rcad-palette button[data-id="offset"]');
  await page.waitForTimeout(200);
  const e = await edgeMid(page);
  await clickM(page, e.x, e.y);                 // выбрать контур → панель Dl
  await page.keyboard.type('25');               // набрать значение, не трогая поле
  await page.waitForTimeout(250);
  const st = await panel(page, 'dist');
  check('цифры с холста попадают в поле параметра', st.value === '25', 'Dl = ' + JSON.stringify(st.value));
  check('поле параметра получает фокус', st.focused === true);
  check('командная строка остаётся пустой', st.cmd === '', JSON.stringify(st.cmd));
  check('палитра команд 3D не открывается', st.palette === false);
  await page.close();
}

/* ============ 2. введённое значение заменяет прежнее ============ */
{
  const page = await openSketch();
  await page.click('.rcad-palette button[data-id="offset"]');
  await page.waitForTimeout(200);
  const e = await edgeMid(page);
  await clickM(page, e.x, e.y);
  const inp = await page.$('.rcad-cmd-field[data-key="dist"] input');
  await inp.click();                             // клик по полю: значение выделяется
  await page.waitForTimeout(150);
  await page.keyboard.type('35');
  await page.waitForTimeout(200);
  const st = await panel(page, 'dist');
  check('ввод ЗАМЕНЯЕТ прежнее значение (а не дописывает)', st.value === '35', 'Dl = ' + JSON.stringify(st.value));
  await page.close();
}

/* ============ 3. фокус в командной строке не мешает ============ */
{
  const page = await openSketch();
  await page.click('.rcad-palette button[data-id="offset"]');
  await page.waitForTimeout(200);
  const e = await edgeMid(page);
  await clickM(page, e.x, e.y);
  await page.click('.rcad-cmd-line');            // фокус в командной строке
  await page.waitForTimeout(150);
  await page.keyboard.type('77');
  await page.waitForTimeout(200);
  const st = await panel(page, 'dist');
  check('цифры уходят в поле параметра даже из командной строки',
    st.value === '77' && st.cmd === '', 'Dl = ' + JSON.stringify(st.value) + ', строка = ' + JSON.stringify(st.cmd));
  await page.close();
}

/* ============ 4. ввод работает и для другого инструмента (сопряжение) ============ */
{
  const page = await openSketch();
  const geo = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys) };
  });
  const FX = geo.x0 - 800, FY = geo.y0 + 100;
  await page.click('.rcad-palette button[data-id="line"]');
  await page.waitForTimeout(150);
  await clickM(page, FX, FY);
  await clickM(page, FX + 200, FY);
  await page.click('.rcad-palette button[data-id="line"]');
  await page.waitForTimeout(150);
  await clickM(page, FX + 200, FY);
  await clickM(page, FX + 200, FY + 200);
  await page.click('.rcad-palette button[data-id="fillet"]');
  await page.waitForTimeout(150);
  await clickM(page, FX + 100, FY);
  await clickM(page, FX + 200, FY + 100);
  await page.keyboard.type('20');
  await page.waitForTimeout(250);
  const st = await panel(page, 'R');
  check('ввод параметра работает и для сопряжения (R = 20)', st.value === '20', 'R = ' + JSON.stringify(st.value));
  await page.close();
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await browser.close();
console.log(`\nитого: ${pass} ok, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
