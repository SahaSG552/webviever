/**
 * E2E-проверка итерации 40 — TAB / SHIFT+TAB: переход по опциям команды
 * (жалоба: «когда выполняется команда я хочу перемещаться по её опциям с
 * помощью кнопки TAB или SHIFT + TAB»).
 *
 * Проверяем:
 *   * TAB на холсте ставит фокус в первое поле параметра;
 *   * следующий TAB переходит на следующую опцию (в т.ч. списки);
 *   * SHIFT+TAB идёт назад;
 *   * переход циклический (с последней опции — на первую).
 *
 * Запуск:  node tools/sketch.tab.e2e.mjs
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
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 3).join(' | ')));
await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(700);
await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
await page.waitForTimeout(250);

/** Активный элемент командной строки: ключ поля и его тип. */
const active = () => page.evaluate(() => {
  const a = document.activeElement;
  if (!a) return null;
  const wrap = a.closest ? a.closest('.rcad-cmd-field') : null;
  return {
    tag: a.tagName,
    cls: a.className,
    key: wrap ? wrap.dataset.key : null,
    inCmd: !!a.closest && !!a.closest('.rcad-cmdbar, .rcad-cmd-dyn')
  };
});

/* включаем «Сопряжение» — у команды есть параметры (R, сторона, режим) */
await page.click('.rcad-palette button[data-id="fillet"]');
await page.waitForTimeout(400);

const fields = await page.evaluate(() => [...document.querySelectorAll('.rcad-cmd-field')].map(f => ({
  key: f.dataset.key,
  type: f.querySelector('select') ? 'select' : 'text'
})));
check('у команды «Сопряжение» есть поля параметров', fields.length >= 2, JSON.stringify(fields));

/* TAB на холсте */
await page.evaluate(() => document.querySelector('.rcad-cmd-dyn input, .rcad-cmd-dyn select')?.blur());
await page.keyboard.press('Tab');
await page.waitForTimeout(200);
const a1 = await active();
check('TAB на холсте: фокус в первом поле параметра',
  !!a1 && a1.inCmd && a1.key === fields[0].key, JSON.stringify(a1) + ' поля: ' + JSON.stringify(fields));

await page.keyboard.press('Tab');
await page.waitForTimeout(200);
const a2 = await active();
check('TAB: переход на следующую опцию',
  !!a2 && a2.key === fields[1].key, JSON.stringify(a2));

await page.keyboard.press('Shift+Tab');
await page.waitForTimeout(200);
const a3 = await active();
check('SHIFT+TAB: возврат на предыдущую опцию',
  !!a3 && a3.key === fields[0].key, JSON.stringify(a3));

/* цикличность: с последней опции — на первую */
for (let i = 0; i < fields.length; i++) {
  await page.keyboard.press('Tab');
  await page.waitForTimeout(90);
}
const wrap = await active();
check('TAB перебирает опции по кругу (с последней — на первую)',
  !!wrap && wrap.key === fields[0].key, JSON.stringify(wrap) + ' полей: ' + fields.length);

/* список (вариант построения) — тоже опция: проверим, что он достижим */
const types = fields.map(f => f.type);
check('в списке опций есть и списки (не только текстовые поля)',
  types.includes('select'), JSON.stringify(fields));

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await browser.close();
console.log(`\nитого: ${pass} ok, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
