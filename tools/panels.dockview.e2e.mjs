/**
 * E2E: движок панелей v2 на dockview (флаг ?layout=dockview).
 *
 * Фиксирует поведение, которое нельзя ломать при миграции:
 *  - панели 3D на местах (дерево слева, свойства справа, скрипты floating);
 *  - скрытие панели сохраняется в bv.layout.v2 и переживает reload;
 *  - панель возвращается из меню ПКМ;
 *  - импорт старой раскладки bv.layout.v1;
 *  - 2D-режим временно прячет 3D-панели и возвращает их при выходе.
 *
 * Запуск (нужен dev-сервер):
 *   node tools/panels.dockview.e2e.mjs
 *   PANELS_URL=http://localhost:5173/ node tools/panels.dockview.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const BASE = (process.env.PANELS_URL || 'http://localhost:5173/').replace(/\/$/, '');
const BROWSERS = [
  process.env.PANELS_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));

let pass = 0, fail = 0;
const check = (ok, name, info = '') => {
  if (ok) { pass++; console.log('ok   ' + name + (info ? '   :: ' + info : '')); }
  else { fail++; console.log('FAIL ' + name + (info ? '   :: ' + info : '')); }
};

const browser = await chromium.launch({
  executablePath: EXE,
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});

const pageErrors = [];
async function makePage(url, setup) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n')[0]));
  page.on('console', m => { if (m.type() === 'error') pageErrors.push(m.text()); });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('__pv_init')) return;
    sessionStorage.setItem('__pv_init', '1');
    localStorage.removeItem('bv.layout.v1');
    localStorage.removeItem('bv.layout.v2');
    localStorage.setItem('bv.theme', 'dark');
  });
  if (setup) await page.addInitScript(setup);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => document.querySelector('#dockview .dv-tab'), null, { timeout: 90000 });
  await page.waitForTimeout(900);
  return page;
}

const tabs = page => page.evaluate(() => [...document.querySelectorAll('#dockview .dv-tab')].map(x => x.textContent.trim()));
const tabIds = page => page.evaluate(() => [...document.querySelectorAll('#dockview .dv-tab')].map(x => x.dataset.tabPanelId));
const v2 = page => page.evaluate(() => JSON.parse(localStorage.getItem('bv.layout.v2') || 'null'));
const panelBox = (page, id) => page.evaluate(id => {
  const t = document.querySelector(`#dockview .dv-tab[data-tab-panel-id="${id}"]`);
  return t ? t.closest('.dv-groupview').getBoundingClientRect().toJSON() : null;
}, id);
const openMenu = async page => {
  await page.evaluate(() => {
    const el = document.querySelector('.toolbar .thead');
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5,
    }));
  });
  await page.waitForTimeout(150);
};

try {
  /* 1. Базовая раскладка v2. */
  const p = await makePage(BASE + '/?sample=AR276-3.b3d&layout=dockview');
  const t0 = await tabs(p);
  check(['Структура модели', 'Свойства', 'История0/0', 'Агент', 'Быстрый запуск', 'Скрипты'].every(x => t0.includes(x)),
    'dockview: панели 3D на месте', t0.join(' | '));
  const canvas = await p.evaluate(() => !!document.querySelector('#dockview .bv-canvas-group'));
  check(canvas, 'dockview: прозрачный центральный «Холст»');
  const treeBox = await panelBox(p, 'tree');
  const canvasBox = await panelBox(p, '__canvas');
  const infoBox = await panelBox(p, 'info');
  check(treeBox && canvasBox && treeBox.right <= canvasBox.left + 2 && canvasBox.right <= infoBox.left + 2,
    'dockview: дерево слева, свойства справа', `${treeBox?.x}/${canvasBox?.x}/${infoBox?.x}`);
  const saved = await v2(p);
  check(saved?.version === 2 && saved?.rev === 2 && !!saved?.dockview?.grid,
    'dockview: раскладка сохранена как bv.layout.v2');

  /* 2. Скрытие и reload. */
  await p.evaluate(() => document.querySelector('#dockview .dv-tab[data-tab-panel-id="tree"] .bv-dv-close')?.click());
  await p.waitForTimeout(350);
  check(!(await tabIds(p)).includes('tree'), 'dockview: панель скрывается крестиком');
  check((await v2(p))?.hidden?.includes('tree'), 'dockview: скрытие пишется в v2');
  await p.reload({ waitUntil: 'commit', timeout: 90000 });
  await p.waitForFunction(() => document.querySelector('#dockview .dv-tab'), null, { timeout: 90000 });
  await p.waitForTimeout(900);
  check(!(await tabIds(p)).includes('tree'), 'dockview: скрытие переживает reload');

  /* 3. Возврат из меню панелей. */
  await openMenu(p);
  check(await p.locator('#tmenu .tmenu-item', { hasText: 'Структура модели' }).count() === 1,
    'dockview: скрытая панель есть в меню ПКМ');
  await p.locator('#tmenu .tmenu-item', { hasText: 'Структура модели' }).click();
  await p.waitForTimeout(700);
  const treeBack = await panelBox(p, 'tree');
  check(!!treeBack && treeBack.left < (await panelBox(p, '__canvas')).left,
    'dockview: панель возвращается на левую сторону');

  /* 4. Импорт старой v1. */
  const p1 = await makePage(BASE + '/?sample=AR276-3.b3d&layout=dockview', () => {
    localStorage.setItem('bv.layout.v1', JSON.stringify({
      left: { w: 500, items: [{ id: 'tree', h: 700, col: false }] },
      right: { w: 360, items: [
        { id: 'info', h: 300, col: false }, { id: 'hist', h: 220, col: false },
        { id: 'agent', h: 220, col: false }, { id: 'scripts-fav', h: 120, col: false },
      ] },
      floats: [{ id: 'scripts', x: 700, y: 80, w: 420, h: 500, col: false }],
      hidden: ['agent'],
    }));
  });
  check(!(await tabIds(p1)).includes('agent'), 'v1→v2: скрытая панель не появляется');
  check((await tabIds(p1)).includes('scripts'), 'v1→v2: floating «Скрипты» перенесены');
  check((await panelBox(p1, 'tree'))?.width === 500, 'v1→v2: ширина левой колонки сохранена');
  check((await v2(p1))?.rev === 2, 'v1→v2: сохранена схема v2');
  await p1.close();

  /* 5. 2D: временно прячет 3D и возвращает при выходе. */
  const p2 = await makePage(BASE + '/?sample=MEBCOM1245.model.xml&sketch=577&face=top&layout=dockview');
  await p2.waitForFunction(() => window.__viewer?.sketchMode, null, { timeout: 90000 });
  await p2.waitForTimeout(600);
  check(!(await tabIds(p2)).includes('tree'), '2D: панели 3D скрыты');
  check((await tabIds(p2)).includes('sk-edit'), '2D: панель редактирования открыта');
  await p2.evaluate(() => window.__viewer.sketchMode.dispose());
  await p2.waitForTimeout(900);
  const restored = await tabIds(p2);
  check(restored.includes('tree') && restored.includes('info'), '2D→3D: панели вернулись');
  const rt = await panelBox(p2, 'tree');
  const rc = await panelBox(p2, '__canvas');
  check(rt && rc && rt.right <= rc.left + 2, '2D→3D: дерево снова слева от холста');
  await p2.close();

  check(pageErrors.length === 0, 'страницы без ошибок JS', pageErrors.slice(0, 3).join(' | '));
} catch (e) {
  fail++;
  console.error('FAIL сценарий выполнен без исключений :: ' + (e.stack || e.message));
} finally {
  await browser.close();
}

console.log(`\nИТОГ: ${pass} ok, ${fail} FAIL`);
if (fail) process.exitCode = 1;
