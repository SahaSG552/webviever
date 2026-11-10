/**
 * E2E-проверка итерации 23 — порт флоу скетчинга solidcraft в 2D-редактор:
 *  · привязка «выравнивание» с пунктирной направляющей (solidcraft drag_snap.rs);
 *  · авто-вывод ограничения «горизонтально» для отрезка, лёгшего по оси
 *    (solidcraft: engine cmd/sketch.rs — draw_line с "infer");
 *  · кнопка семейства: шеврон со списком вариантов + запоминание последнего
 *    (solidcraft sketch_families.rs: Choices).
 *
 * Запуск:  node tools/sketch.solidcraft.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const EXE = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean).find(p => existsSync(p));

const RAW = process.env.SKETCH_URL
  || 'http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top';
const URL_ = RAW;   // deep-link со скетчем нужен: 2D-режим открывается сам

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
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 4).join(' | ')));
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
  await page.waitForTimeout(140);
};
const dragM = async (x0, y0, x1, y1) => {
  const a = await proj(x0, y0), b = await proj(x1, y1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 16 });
  await page.mouse.up();
  await page.waitForTimeout(250);
};
/** Точка эскича с указанными координатами. */
const pointAt = (x, y) => page.evaluate(([x, y]) => {
  const s = window.__viewer.sketchMode.sketch;
  const p = s.points.find(p => Math.abs(p.x - x) < 0.01 && Math.abs(p.y - y) < 0.01);
  return p ? { id: p.id, x: p.x, y: p.y } : null;
}, [x, y]);

/* ============ 1. выравнивание по уровню другой точки ============ */
{
  // узел (582;2608) тянем в пустое место справа от детали, на 3 мм выше уровня
  // верхнего ребра (y=2): объектные привязки там не срабатывают, срабатывает
  // выравнивание (solidcraft: ближайшая по горизонтали точка)
  await clickM(300, 2608);                       // выделяем нижнее ребро
  const grips = await page.evaluate(() => window.__viewer.sketchMode.grips());
  const g = grips.find(x => x.kind === 'end' && Math.abs(x.x - 582) < 0.01 && Math.abs(x.y - 2608) < 0.01);
  check('ручка узла найдена', !!g, JSON.stringify(grips.map(x => ({ k: x.kind, x: x.x, y: x.y }))));
  await dragM(582, 2608, 700, 5);
  const snap = await page.evaluate(() => window.__viewer.sketchMode.snap());
  check('привязка — «выравнивание»', !!snap && snap.kind === 'align', JSON.stringify(snap));
  check('направляющая построена', !!snap && Array.isArray(snap.guides) && snap.guides.length > 0,
    JSON.stringify(snap && snap.guides));
  const p = await pointAt(700, 2);
  check('выравнивание: узел притянут к уровню другой точки', !!p,
    p ? `y=${p.y}` : 'узел не на уровне 2 мм — выравнивание не сработало');
  if (p) check('выравнивание: уровень точный (2 мм)', Math.abs(p.y - 2) < 0.01, 'y=' + p.y);
}

/* ============ 2. авто-вывод H/V для отрезка по оси (опция solidcraft) ============ */
{
  await page.evaluate(() => window.__viewer.sketchMode.setTool('select'));
  await page.waitForTimeout(150);
  // включаем опцию «Осевые ограничения» в меню привязок
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('.rcad-topbar button')].find(x => x.textContent.includes('Привязки'));
    if (b) b.click();
  });
  await page.waitForTimeout(250);
  const hasOpt = await page.evaluate(() =>
    [...document.querySelectorAll('.rcad-snaprow')].some(r => r.textContent.includes('Осевые')));
  check('в меню привязок есть опция «Осевые ограничения»', hasOpt);
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.rcad-snaprow')].find(r => r.textContent.includes('Осевые'));
    if (row) row.querySelector('input').click();
  });
  await page.waitForTimeout(150);
  // закрываем меню повторным кликом по кнопке (Escape закрыл бы сам 2D-режим)
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('.rcad-topbar button')].find(x => x.textContent.includes('Привязки'));
    if (b) b.click();
  });
  await page.waitForTimeout(200);

  await page.evaluate(() => window.__viewer.sketchMode.setTool('line'));
  await page.waitForTimeout(150);
  await clickM(120, 900);
  await clickM(420, 900);                       // отрезок строго по горизонтали
  const cons = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    return (s.constraints || []).map(c => c.type);
  });
  check('отрезок по оси получает ограничение «горизонтально»',
    cons.includes('horizontal'), 'ограничения: ' + JSON.stringify(cons));
}

/* ============ 3. кнопка семейства: шеврон + запоминание варианта ============ */
{
  await page.evaluate(() => window.__viewer.sketchMode.setTool('select'));
  await page.waitForTimeout(150);
  const hasCaret = await page.evaluate(() => {
    const b = document.querySelector('.rcad-tool[data-id="rect"]');
    const wrap = b && b.closest('.rcad-tool-wrap');
    return !!(wrap && wrap.querySelector('.rcad-tool-caret-btn'));
  });
  check('у кнопки «Прямоугольник» есть шеврон семейства', hasCaret);

  await page.click('.rcad-tool[data-id="rect"] .rcad-tool-caret-btn, .rcad-tool-caret-btn');
  await page.waitForTimeout(200);
  const menu = await page.evaluate(() => {
    const m = document.querySelector('.rcad-variant-menu');
    return m ? [...m.querySelectorAll('button')].map(b => b.textContent) : null;
  });
  check('шеврон открывает список вариантов', !!menu && menu.length >= 2, JSON.stringify(menu));

  if (menu && menu.length >= 2) {
    await page.evaluate(() => {
      const m = document.querySelector('.rcad-variant-menu');
      m.querySelectorAll('button')[1].click();
    });
    await page.waitForTimeout(250);
    const cur = await page.evaluate(() => {
      const s = document.querySelector('.rcad-cmd-variant');
      return s ? s.value : null;
    });
    check('выбор варианта применяется', cur && cur !== 'rect2pt', 'вариант: ' + cur);
    const remembered = await page.evaluate(() => {
      try { return JSON.parse(localStorage.getItem('rcad.sketch.variants.v1') || '{}'); }
      catch (e) { return null; }
    });
    check('последний вариант запомнен (solidcraft: Choices)',
      !!remembered && remembered.rect === cur, JSON.stringify(remembered));
    // вернуть первый вариант, чтобы не влиять на следующие проверки
    await page.click('.rcad-tool[data-id="rect"] .rcad-tool-caret-btn, .rcad-tool-caret-btn');
    await page.waitForTimeout(150);
    await page.evaluate(() => {
      const m = document.querySelector('.rcad-variant-menu');
      if (m) m.querySelectorAll('button')[0].click();
    });
    await page.waitForTimeout(150);
  }
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

await browser.close();
console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
