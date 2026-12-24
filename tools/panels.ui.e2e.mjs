/**
 * E2E: управление панелями главного окна — крестик «×» в заголовке,
 * меню «Панели» в верхней панели инструментов и сброс раскладки.
 *
 * Запуск:  node tools/panels.ui.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
const URL_ = process.env.SKETCH_URL || 'http://localhost:5179/';

let pass = 0, fail = 0;
function check(name, ok, info = '') {
  ok ? pass++ : fail++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? '   :: ' + info : ''));
}

const browser = await chromium.launch({
  executablePath: EXE,
  headless: process.env.SKETCH_HEADFUL ? false : true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--no-sandbox']
});

async function open(layout) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
  page.on('pageerror', e => console.log('   pageerror:', e.message));
  await page.goto(URL_, { waitUntil: 'domcontentloaded' });
  if (layout) {
    await page.evaluate(l => localStorage.setItem('bv.layout.v1', JSON.stringify(l)), layout);
    await page.reload({ waitUntil: 'domcontentloaded' });
  }
  await page.waitForTimeout(2600);
  await page.waitForSelector('.panel[data-pid="info"] .pclose', { timeout: 15000 }).catch(() => {});
  return page;
}
const panelVisible = (page, pid) => page.evaluate(p => {
  const el = document.querySelector('.panel[data-pid="' + p + '"]');
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 4 && r.height > 4 && getComputedStyle(el).display !== 'none';
}, pid);

/* ---- 1. крестик в заголовке панели «Свойства» ---- */
{
  const page = await open();
  const has = await page.evaluate(() => {
    const el = document.querySelector('.panel[data-pid="info"] .pclose');
    return !!el && el.title === 'Скрыть панель' && !!el.querySelector('svg');
  });
  check('панель: в заголовке «Свойства» есть крестик «×»', has);

  await page.click('.panel[data-pid="info"] .pclose');
  await page.waitForTimeout(400);
  check('панель: крестик скрывает панель «Свойства»', !(await panelVisible(page, 'info')));
  check('панель: остальные панели на месте',
    (await panelVisible(page, 'tree')) && (await panelVisible(page, 'hist')));

  // вернуть через меню «Панели» в верхней панели инструментов
  await page.click('button[title^="Панели"]');
  await page.waitForTimeout(300);
  const menuTxt = await page.textContent('#tmenu').catch(() => '');
  check('панель: меню «Панели» открывается из верхнего тулбара', /Свойства/.test(menuTxt), menuTxt.replace(/\s+/g, ' ').trim().slice(0, 90));
  check('панель: в меню есть сброс раскладки', /Сбросить раскладку/.test(menuTxt));

  await page.evaluate(() => {
    const it = [...document.querySelectorAll('#tmenu .tmenu-item')].find(d => /Свойства/.test(d.textContent));
    if (it) it.click();
  });
  await page.waitForTimeout(400);
  check('панель: из меню панель возвращается', await panelVisible(page, 'info'));
  await page.close();
}

/* ---- 2. панель, растянутая на всё окно, убирается крестиком ---- */
{
  const layout = {
    left: { w: 560, items: [{ id: 'tree', h: 400, col: false }] },
    right: { w: 340, items: [{ id: 'hist', h: 240, col: false }, { id: 'agent', h: 260, col: false }] },
    floats: [{ id: 'info', x: 0, y: 0, w: 1400, h: 860, col: false }],
    hidden: []
  };
  const page = await open(layout);
  const covers = await page.evaluate(() => {
    const r = document.querySelector('.panel[data-pid="info"]').getBoundingClientRect();
    return r.width > innerWidth * 0.9 && r.height > innerHeight * 0.9;
  });
  check('панель: панель не может закрыть всё окно (свободна полоса холста)', !covers);

  await page.click('.panel[data-pid="info"] .pclose');
  await page.waitForTimeout(400);
  check('панель: развёрнутую на всё окно панель можно убрать крестиком', !(await panelVisible(page, 'info')));
  /* Плавающая по умолчанию панель «Скрипты» (инструмент скриптов) стоит в
   * свободной полосе холста — сама по себе она сцену не закрывает, но для этой
   * проверки полоса должна быть пустой. Закрываем её крестиком (заодно
   * проверяем, что крестик у плавающей панели работает; клик — через DOM,
   * чтобы растянутая панель не перехватила его). */
  const hasScripts = await page.$('.panel[data-pid="scripts"] .pclose');
  if (hasScripts) {
    await page.$eval('.panel[data-pid="scripts"] .pclose', el => el.click());
    await page.waitForTimeout(400);
  }
  check('панель: крестиком закрывается и плавающая панель «Скрипты»',
    !(await panelVisible(page, 'scripts')));
  /* Проверяем не «центр окна» (он может лежать над колонкой панелей — три
   * левые полосы тулбаров сдвигают колонку «Структура» за центр), а СВОБОДНУЮ
   * ПОЛОСУ между колонками: сцена должна быть видна именно там. */
  const canvasFree = await page.evaluate(() => {
    const dl = document.getElementById('dockL'), dr = document.getElementById('dockR');
    const l = dl ? dl.getBoundingClientRect().right : 0;
    const r = dr ? dr.getBoundingClientRect().left : innerWidth;
    if (r - l < 20) return false;
    const e = document.elementFromPoint((l + r) / 2, innerHeight / 2);
    return !!(e && e.closest && !e.closest('.panel'));
  });
  check('панель: после снятия панели видно сцену', canvasFree);
  await page.close();
}

/* ---- 3. сброс раскладки ---- */
{
  const layout = {
    left: { w: 1200, items: [{ id: 'tree', h: 400, col: false }] },
    right: { w: 340, items: [] },
    floats: [{ id: 'info', x: 0, y: 0, w: 1400, h: 860, col: false }],
    hidden: ['hist', 'agent']
  };
  const page = await open(layout);
  // сначала убираем плавающую панель (она перекрывает верхний тулбар)
  await page.click('.panel[data-pid="info"] .pclose');
  await page.waitForTimeout(400);
  await page.click('button[title^="Панели"]');
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const it = [...document.querySelectorAll('#tmenu .tmenu-item')].find(d => /Сбросить раскладку/.test(d.textContent));
    if (it) it.click();
  });
  await page.waitForTimeout(500);
  const ok = await page.evaluate(() => {
    const dockL = document.getElementById('dockL');
    const info = document.querySelector('.panel[data-pid="info"]');
    return {
      leftW: dockL ? Math.round(dockL.getBoundingClientRect().width) : 0,
      infoFloat: info ? info.classList.contains('is-float') : true,
      hist: !!document.querySelector('.panel[data-pid="hist"]'),
      agent: !!document.querySelector('.panel[data-pid="agent"]')
    };
  });
  check('сброс раскладки: панели вернулись в колонки, ширина колонки восстановлена',
    !ok.infoFloat && ok.leftW <= 600 && ok.hist && ok.agent, JSON.stringify(ok));
  await page.close();
}

/* ---- 4. сломанная раскладка из localStorage чинится сама ---- */
{
  const layout = {
    left: { w: 1900, items: [{ id: 'tree', h: 900, col: false }] },
    right: { w: 900, items: [{ id: 'hist', h: 800, col: false }] },
    floats: [{ id: 'info', x: -400, y: -300, w: 2600, h: 1700, col: false }],
    hidden: []
  };
  const page = await open(layout);
  const st = await page.evaluate(() => {
    const dl = document.getElementById('dockL'), dr = document.getElementById('dockR');
    const heads = [...document.querySelectorAll('.panel .phead')].map(h => h.getBoundingClientRect());
    const fl = document.querySelector('.panel[data-pid="info"]');
    const fr = fl ? fl.getBoundingClientRect() : null;
    return {
      cols: (dl ? dl.offsetWidth : 0) + (dr ? dr.offsetWidth : 0),
      vw: innerWidth, vh: innerHeight,
      headsInside: heads.every(r => r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth + 1),
      headCount: heads.length,
      float: fr ? { x: fr.x, y: fr.y, w: fr.width, h: fr.height } : null,
      closeVisible: (() => {
        const c = document.querySelector('.panel[data-pid="info"] .pclose');
        if (!c) return false;
        const r = c.getBoundingClientRect();
        if (r.top < 0 || r.left < 0 || r.width < 4) return false;
        const e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !!(e && e.closest && e.closest('.pclose'));
      })()
    };
  });
  check('панель: сломанная раскладка — колонки оставляют холст',
    st.cols <= st.vw - 380, `колонки ${st.cols} из ${st.vw}`);
  check('панель: сломанная раскладка — заголовки панелей в окне',
    st.headsInside && st.headCount >= 3, JSON.stringify(st));
  check('панель: плавающая панель не закрывает всё окно',
    st.float && st.float.w <= st.vw - 120 && st.float.h <= st.vh - 120, JSON.stringify(st.float));
  check('панель: крестик плавающей панели кликабелен (заголовок виден)', st.closeVisible);

  // и снимается
  await page.click('.panel[data-pid="info"] .pclose');
  await page.waitForTimeout(400);
  check('панель: плавающую панель во всё окно снимают крестиком', !(await panelVisible(page, 'info')));
  await page.close();
}

/* ---- 5. колонку нельзя растянуть так, чтобы съесть холст ---- */
{
  const page = await open();
  const edge = await page.$('#dockL .dedge');
  const b = await edge.boundingBox();
  await page.mouse.move(b.x + 2, b.y + 200);
  await page.mouse.down();
  await page.mouse.move(1390, b.y + 200, { steps: 15 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const st = await page.evaluate(() => {
    const dl = document.getElementById('dockL'), dr = document.getElementById('dockR');
    return { cols: (dl ? dl.offsetWidth : 0) + (dr ? dr.offsetWidth : 0), vw: innerWidth };
  });
  check('панель: колонки не накрывают холст (ресайз краем)', st.cols <= st.vw - 380, JSON.stringify(st));
  await page.close();
}

/* ---- 6. Ctrl+Shift+P — аварийный сброс раскладки ---- */
{
  const layout = {
    left: { w: 1500, items: [{ id: 'tree', h: 400, col: false }] },
    right: { w: 800, items: [] },
    floats: [{ id: 'info', x: 0, y: 0, w: 1400, h: 860, col: false }],
    hidden: []
  };
  const page = await open(layout);
  await page.keyboard.press('Control+Shift+KeyP');
  await page.waitForTimeout(500);
  const st = await page.evaluate(() => {
    const dl = document.getElementById('dockL');
    const info = document.querySelector('.panel[data-pid="info"]');
    return {
      leftW: dl ? Math.round(dl.getBoundingClientRect().width) : 0,
      float: info ? info.classList.contains('is-float') : true,
      hist: !!document.querySelector('.panel[data-pid="hist"]'),
      agent: !!document.querySelector('.panel[data-pid="agent"]')
    };
  });
  check('панель: Ctrl+Shift+P сбрасывает раскладку',
    !st.float && st.leftW <= 600 && st.hist && st.agent, JSON.stringify(st));
  await page.close();
}

/* ---- 7. в 2D-режиме сброс раскладки не выводит панели 3D поверх чертежа ---- */
{
  const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
  page.on('pageerror', e => console.log('   pageerror:', e.message));
  const url = URL_.replace('/?', '/?') + (URL_.includes('?') ? '&' : '?') + 'sample=MEBCOM1245.model.xml&sketch=577&face=top';
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3600);
  const in2d = await page.evaluate(() => document.body.classList.contains('sk2d'));
  check('панель: 2D-режим открыт', in2d);
  await page.keyboard.press('Control+Shift+KeyP');
  await page.waitForTimeout(600);
  const st = await page.evaluate(() => {
    const vis = id => { const e = document.querySelector('.panel[data-pid="' + id + '"]'); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4; };
    const c = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    return { tree: vis('tree'), info: vis('info'), agent: vis('agent'), canvasFree: !!(c && !c.closest('.panel')) };
  });
  check('панель: сброс в 2D-режиме не открывает панели 3D', !st.tree && !st.info && !st.agent, JSON.stringify(st));
  check('панель: чертёж в 2D-режиме остался свободным', st.canvasFree);
  await page.close();
}

console.log(`\nитого: ${pass} ok, ${fail} FAIL`);
await browser.close();
process.exit(fail ? 1 : 0);
