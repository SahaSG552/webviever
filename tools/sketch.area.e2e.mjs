/**
 * E2E-проверка: зона чертежа не должна «мёртвой» оставаться под скрытыми
 * панелями. Когда все панели справа скрыты, чертёж должен занимать всю ширину
 * окна, и в этой зоне должны работать рамка выделения и панорамирование.
 *
 * Запуск:  node tools/sketch.area.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const EXE = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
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
await page.waitForTimeout(1000);

const geom = () => page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const cv = document.getElementById('skcanvas').getBoundingClientRect();
  const a = m.area();
  const visible = e => {
    const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
  };
  const panel = [...document.querySelectorAll('.panel[data-pid^="sk-"]')].find(visible);
  const pr = panel && panel.getBoundingClientRect();
  // Не фиксируем y=150: после четырёхрядного тулбара это уже его полоса.
  const x = Math.round(pr ? pr.left + pr.width / 2 : cv.right - 100);
  const y = Math.round(pr ? pr.top + 50 : a.y + Math.min(100, a.h / 2));
  const el = document.elementFromPoint(x, y);
  return {
    areaW: Math.round(a.w), areaY: Math.round(a.y), areaH: Math.round(a.h),
    canvasW: Math.round(cv.width),
    canvasLeft: Math.round(cv.left),
    canvasTop: Math.round(cv.top),
    at: el ? (el.id || el.className || el.tagName) : null
  };
});

/* ---------- 1. панель видима — её место из чертежа исключено ---------- */
const g1 = await geom();
check('панель открыта: зона чертежа уже окна', g1.areaW < g1.canvasW - 100,
  'зона ' + g1.areaW + ' px, окно ' + g1.canvasW + ' px');
check('панель открыта: место панели — это панель, а не холст',
  /panel|rcad/i.test(String(g1.at || '')), String(g1.at));

/* ---------- 2. панели скрыты — зона чертежа занимает всё окно ---------- */
await page.evaluate(() => {
  for (const b of document.querySelectorAll('.panel[data-pid^="sk-"] .pclose')) b.click();
});
await page.waitForTimeout(600);
const g2 = await geom();
check('панели скрыты: зона чертежа = ширина окна', Math.abs(g2.areaW - g2.canvasW) <= 2,
  'зона ' + g2.areaW + ' px, окно ' + g2.canvasW + ' px');
check('панели скрыты: под правой зоной — холст', /CANVAS|canvas/i.test(String(g2.at || '')),
  String(g2.at));

/* ---------- 3. рамка выделения в зоне, где были панели ---------- */
const zoneX = g2.canvasLeft + g2.canvasW - 160;
const zoneY = g2.areaY + Math.min(120, g2.areaH / 2);
await page.mouse.move(zoneX, zoneY);
await page.mouse.down();
await page.mouse.move(g2.canvasLeft + 300, g2.canvasTop + 700, { steps: 12 });
await page.mouse.up();
await page.waitForTimeout(400);
const sel = await page.evaluate(() => window.__viewer.sketchMode.selection);
check('рамка выделения в зоне скрытых панелей выделяет геометрию', sel.length > 0,
  'выбрано: ' + sel.length);

/* ---------- 4. панорамирование в той же зоне ---------- */
const before = await page.evaluate(() => window.__viewer.sketchMode.view.state());
await page.mouse.move(zoneX, zoneY);
await page.mouse.down({ button: 'middle' });
await page.mouse.move(zoneX - 220, zoneY + 60, { steps: 10 });
await page.mouse.up({ button: 'middle' });
await page.waitForTimeout(300);
const after = await page.evaluate(() => window.__viewer.sketchMode.view.state());
check('панорамирование в зоне скрытых панелей работает',
  Math.abs(after.cx - before.cx) > 1 || Math.abs(after.cy - before.cy) > 1,
  `cx ${before.cx.toFixed(1)}→${after.cx.toFixed(1)}, cy ${before.cy.toFixed(1)}→${after.cy.toFixed(1)}`);

/* ---------- 5. открытие панели снова сужает зону ---------- */
await page.click('.sk2d-tb button[data-id="edit"]');
await page.waitForTimeout(500);
const g3 = await geom();
check('панель открыта снова: зона чертежа снова урезана', g3.areaW < g3.canvasW - 100,
  'зона ' + g3.areaW + ' px, окно ' + g3.canvasW + ' px');

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

await browser.close();
console.log('\nитого: ' + pass + ' ok, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
