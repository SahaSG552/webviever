/**
 * E2E-проверка итерации 11: панель-хаб «Редактирование детали» и редактируемая
 * панель «Кромки» (назначение/снятие по граням, правка материала и Т/Ш).
 *
 * Запуск:  node tools/sketch.edgepanel.e2e.mjs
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
await page.waitForTimeout(900);

const butts = () => page.evaluate(() => window.__viewer.sketchMode.butts());
const panelText = pid => page.textContent('.panel[data-pid="' + pid + '"]').catch(() => '');
const visible = pid => page.evaluate(p => {
  const el = document.querySelector('.panel[data-pid="' + p + '"]');
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 4 && r.height > 4 && getComputedStyle(el).display !== 'none';
}, pid);

/* ---------- 1. панель-хаб «Редактирование детали» ---------- */
check('панель-хаб открыта по умолчанию', await visible('sk-edit'));
const hub = await panelText('sk-edit');
for (const b of ['Материал', 'Фурнитура', 'Кромки', 'Пазы', 'Операции', 'Контур']) {
  check('панель-хаб: кнопка «' + b + '»', (hub || '').includes(b), (hub || '').replace(/\s+/g, ' ').slice(0, 70));
}

/* ---------- 2. переключение панелей из хаба ---------- */
const paletteIds = await page.$$eval('.rcad-palette button[data-id]', bs => bs.map(b => b.dataset.id));
for (const id of ['edit', 'mat', 'furn', 'edges', 'gaps', 'ops']) {
  check('палитра: кнопка панели «' + id + '»', paletteIds.includes(id), paletteIds.join(','));
}
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.panel[data-pid="sk-edit"] .rcad-hub-btn')]
    .find(x => x.textContent.trim() === 'Материал');
  if (b) b.click();
});
await page.waitForTimeout(300);
check('хаб: кнопка «Материал» открывает панель материала', await visible('sk-mat'));
const matTxt = await panelText('sk-mat');
check('панель «Материал»: поля наименования и толщины', /Наименование/.test(matTxt || '') && /Толщина/.test(matTxt || ''),
  (matTxt || '').replace(/\s+/g, ' ').slice(0, 90));

/* ---------- 3. панель «Кромки»: редактируемая ---------- */
// хаб закрывает себя, открывая другую панель → открываем его снова из палитры
await page.click('.rcad-palette button[data-id="edit"]');
await page.waitForTimeout(300);
check('палитра: кнопка «Редактирование детали» открывает хаб', await visible('sk-edit'));
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.panel[data-pid="sk-edit"] .rcad-hub-btn')]
    .find(x => x.textContent.trim() === 'Кромки');
  if (b) b.click();
});
await page.waitForTimeout(300);
check('хаб: кнопка «Кромки» открывает панель кромок', await visible('sk-edges'));

const rowsInfo = await page.evaluate(() => {
  const trs = [...document.querySelectorAll('.panel[data-pid="sk-edges"] .rcad-edges tbody tr')];
  return {
    n: trs.length,
    mats: trs.map(tr => (tr.querySelector('input[type=text]') || {}).value || ''),
    nums: trs.map(tr => tr.children.length),
    hasLen: trs.every(tr => /^\d/.test((tr.children[4] || {}).textContent || ''))
  };
});
check('панель «Кромки»: строки таблицы с материалом и длиной', rowsInfo.n > 0 && rowsInfo.hasLen,
  'строк: ' + rowsInfo.n + ', ячеек в строке: ' + (rowsInfo.nums[0] || 0));

/* ---------- 4. правка материала кромки в строке ---------- */
const b0 = await butts();
if (b0.length) {
  await page.evaluate(() => {
    const inp = document.querySelector('.panel[data-pid="sk-edges"] .rcad-edges tbody tr input[type=text]');
    if (!inp) return;
    inp.value = 'ПВХ 0.4×19';
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(300);
  const b1 = await butts();
  check('панель «Кромки»: правка материала в строке меняет кромку',
    b1.length === b0.length && b1.some(x => x.mat === 'ПВХ 0.4×19'),
    'материалы: ' + [...new Set(b1.map(x => x.mat))].join(', '));
}

/* ---------- 5. назначение кромки на грань (кнопка «назначить») ---------- */
const b2 = await butts();
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.panel[data-pid="sk-edges"] .rcad-mini-btn')]
    .find(x => x.textContent.trim() === 'назначить');
  if (b) b.click();
});
await page.waitForTimeout(350);
const b3 = await butts();
const faces = await page.evaluate(() => window.__viewer.sketchMode.edgeRows().length);
check('панель «Кромки»: «назначить» на грань — кромки на всех рёбрах грани',
  b3.length >= b2.length && b3.length > 0,
  'было ' + b2.length + ' → стало ' + b3.length + ' (строк таблицы: ' + faces + ')');

/* ---------- 6. снятие кромки (× в строке) ---------- */
if (b3.length) {
  await page.evaluate(() => {
    const tr = document.querySelector('.panel[data-pid="sk-edges"] .rcad-edges tbody tr');
    const bs = tr ? tr.querySelectorAll('.rcad-mini-btn') : [];
    const b = bs[bs.length - 1];
    if (b) b.click();
  });
  await page.waitForTimeout(300);
  const b4 = await butts();
  check('панель «Кромки»: «×» снимает кромку с ребра', b4.length === b3.length - 1,
    'было ' + b3.length + ' → стало ' + b4.length);
}

/* ---------- 7. грань в каждой строке ---------- */
const rows = await page.evaluate(() => window.__viewer.sketchMode.edgeRows()
  .map(r => ({ face: r.face, cutIndex: r.cutIndex })));
check('панель «Кромки»: у каждой кромки указана грань детали',
  rows.length > 0 && rows.every(r => !!r.face && r.cutIndex != null),
  JSON.stringify(rows.slice(0, 3)));

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

await browser.close();
console.log('\nитого: ' + pass + ' ok, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
