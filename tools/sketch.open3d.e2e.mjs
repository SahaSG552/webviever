/**
 * E2E: 2D-редактор открывается из 3D-дерева (интеграция с 3D-стороной).
 *
 * Итерация 45: пункт «Редактировать чертёж (2D)» в контекстном меню детали
 * 3D-дерева (3D-сторона) открывает наш 2D-редактор на ГРАНИ, видной по камере
 * (`partVisibleFace` → `openSketchFor(node, face)`).
 *
 * Что проверяем:
 *   1. в контекстном меню 3D-дерева есть пункт «Редактировать чертёж (2D)»;
 *   2. по нему открывается 2D-режим;
 *   3. грань выбрана по камере (сторона в кнопке топбара: Лицевая/Обратная);
 *   4. в 2D-режиме есть собственная камера (проекция 3D не наследуется — так
 *      и договорились: 2D рисует в локальных XY панели);
 *   5. правило сохранения: из 2D файл не пишется.
 *
 * Запуск:  node tools/sketch.open3d.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const EXE = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean).find(p => existsSync(p));
/* RAW_URL задаёт ОБРАЗЕЦ иuid детали (?sketch=<uid>), но сам deep-link в адрес
   не идёт: этот набор стартует в 3D (нужно 3D-дерево), а ?sketch=… сразу
   открывает 2D-режим (main.js → openSketchFromLink) — в сводном прогоне
   SKETCH_URL всегда содержит deep-link, и 3D-дерева тогда просто нет. */
const RAW_URL = process.env.SKETCH_URL
  || 'http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top';
const _u = new URL(RAW_URL);
const PANEL_UID = Number(_u.searchParams.get('sketch')) || 577;
_u.searchParams.delete('sketch');
_u.searchParams.delete('face');
const URL_ = _u.toString();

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
const page = await browser.newPage({ viewport: { width: 1600, height: 950 }, acceptDownloads: true });
const pageErrors = [];
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 3).join(' | ')));
const downloads = [];
page.on('download', d => downloads.push(d.suggestedFilename()));

await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.model, null, { timeout: 90000 });
await page.waitForTimeout(1500);

/* 1. раскрыть дерево до строки детали и найти её */
const row = await page.evaluate(async uid => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  for (let i = 0; i < 40; i++) {
    const li = document.querySelector('li.tnode[data-uid="' + uid + '"]');
    if (li) {
      const r = li.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        const label = li.querySelector('.tname, .tlabel, span:not(.ttoggle)') || li;
        const lr = label.getBoundingClientRect();
        return {
          x: lr.left + Math.min(20, lr.width / 2), y: lr.top + lr.height / 2,
          text: (li.textContent || '').trim().slice(0, 40)
        };
      }
    }
    // раскрываем первый свёрнутый узел
    const closed = document.querySelector('li.tnode.closed > .ttoggle')
      || document.querySelector('li.tnode.closed');
    if (!closed) break;
    const tg = closed.classList.contains('ttoggle') ? closed : closed.querySelector('.ttoggle');
    if (!tg) break;
    tg.click();
    await sleep(120);
  }
  return null;
}, PANEL_UID);
check('в 3D-дереве нашлась строка детали (дерево раскрыто)', !!row, row ? row.text : 'не найдена');

if (row) {
  await page.mouse.click(row.x, row.y, { button: 'right' });
  await page.waitForTimeout(400);
  const items = await page.evaluate(() =>
    [...document.querySelectorAll('.tmenu-item')].map(d => d.textContent.trim()));
  check('в контекстном меню 3D-дерева есть «Редактировать чертёж (2D)»',
    items.includes('Редактировать чертёж (2D)'), JSON.stringify(items));

  if (items.includes('Редактировать чертёж (2D)')) {
    await page.click('.tmenu-item:has-text("Редактировать чертёж (2D)")');
    await page.waitForTimeout(1800);

    /* 2. 2D-режим открылся */
    const inSketch = await page.evaluate(() => !!window.__viewer.sketchMode);
    check('2D-режим открылся из 3D-дерева', inSketch);

    if (inSketch) {
      /* 3. грань выбрана по камере */
      const side = await page.evaluate(() => {
        const b = [...document.querySelectorAll('.rcad-topbar button')].find(x => (x.textContent || '').startsWith('Сторона'));
        return b ? b.textContent.trim() : '';
      });
      check('сторона 2D-режима выбрана по камере (Лицевая/Обратная)',
        /Лицевая|Обратная/.test(side), '«' + side + '»');

      /* 4. у 2D-режима своя камера — проекция 3D не наследуется */
      const view = await page.evaluate(() => window.__viewer.sketchMode.view.state());
      check('2D-режим имеет собственный кадр (своя камера)', !!view && !!view.base,
        view ? JSON.stringify(view.base) : '');

      /* 5. из 2D файл не пишется */
      await page.evaluate(() => {
        const b = [...document.querySelectorAll('.rcad-topbar button')].find(x => x.textContent.trim() === 'Сохранить');
        if (b) b.click();
      });
      await page.waitForTimeout(1500);
      check('из 2D-режима файл НЕ выгружается (правило итерации 50)', downloads.length === 0,
        'скачиваний: ' + downloads.length + (downloads.length ? ' (' + downloads.join(',') + ')' : ''));
    }
  }
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

await browser.close();
console.log(`\nитого: ${pass} ok / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
