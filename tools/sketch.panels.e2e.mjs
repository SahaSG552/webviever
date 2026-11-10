/**
 * E2E-проверка итерации 49, задача 2 — ПАНЕЛИ главного экрана.
 *
 * Жалоба: «если был открыт режим чертежа и страница перезагрузилась, то на
 * главном экране панели слетают, растягиваются на весь экран… я уже устал
 * перенастраивать панели».
 *
 * Проверяем:
 *   1. на главном экране панели стоят в своих колонках и не растянуты;
 *   2. открытый 2D-режим (режим чертежа) НЕ портит сохранённую раскладку —
 *      в bv.layout.v1 не появляется скрытых основных панелей;
 *   3. после перезагрузки страницы (с открытым 2D-режимом) панели на месте:
 *      в колонках, не растянуты, не перекрывают друг друга;
 *   4. выход из 2D-режима возвращает панели.
 *
 * Запуск:  node tools/sketch.panels.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
const BASE = 'http://localhost:5181/';
const URL_MAIN = `${BASE}?sample=Test.model.xml`;
const URL_SKETCH = `${BASE}?sample=Test.model.xml&sketch=3993&face=top`;
const MAIN_PANELS = ['tree', 'info', 'hist', 'agent'];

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

/** Геометрия панелей главного экрана + сохранённая раскладка. */
const snap = () => page.evaluate((ids) => {
  const out = { win: { w: innerWidth, h: innerHeight }, hidden: [], panels: [] };
  try { out.layout = JSON.parse(localStorage.getItem('bv.layout.v1') || 'null'); } catch (e) { out.layout = null; }
  out.hidden = (out.layout && out.layout.hidden) || [];
  for (const id of ids) {
    const el = document.querySelector('.panel[data-pid="' + id + '"]');
    if (!el) { out.panels.push({ id, missing: true }); continue; }
    const r = el.getBoundingClientRect();
    const parent = el.parentElement;
    out.panels.push({
      id,
      x: +r.left.toFixed(1), y: +r.top.toFixed(1),
      w: +r.width.toFixed(1), h: +r.height.toFixed(1),
      parent: parent ? (parent.id || parent.tagName) : '—',
      display: getComputedStyle(el).display
    });
  }
  return out;
}, MAIN_PANELS);

const inColumn = s => s.panels.filter(p => !p.missing);
const stretched = s => inColumn(s).filter(p => p.w >= s.win.w - 1);
const notInDock = s => inColumn(s).filter(p => p.parent !== 'dockL' && p.parent !== 'dockR');

/* ── 1. чистый главный экран ───────────────────────────────────────── */
await page.goto(URL_MAIN, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer, null, { timeout: 90000 });
await page.waitForTimeout(900);
const s1 = await snap();
check('1.1 все панели на месте', inColumn(s1).length === MAIN_PANELS.length,
  inColumn(s1).map(p => p.id).join(','));
check('1.2 панели в колонках', notInDock(s1).length === 0,
  notInDock(s1).map(p => p.id + '→' + p.parent).join(',') || '—');
check('1.3 панели не растянуты на весь экран', stretched(s1).length === 0,
  stretched(s1).map(p => p.id + '=' + p.w).join(',') || '—');

/* ── 2. открыт 2D-режим (режим чертежа) ───────────────────────────── */
await page.goto(URL_SKETCH, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(1000);
const s2 = await snap();
const hiddenMain = s2.hidden.filter(id => MAIN_PANELS.includes(id));
check('2.1 2D-режим не пишет скрытие основных панелей в раскладку',
  hiddenMain.length === 0, 'скрыты в bv.layout.v1: ' + (hiddenMain.join(',') || '—'));

/* ── 3. перезагрузка страницы → главный экран ─────────────────────── */
await page.goto(URL_MAIN, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer, null, { timeout: 90000 });
await page.waitForTimeout(1000);
const s3 = await snap();
check('3.1 после перезагрузки все панели на месте', inColumn(s3).length === MAIN_PANELS.length,
  inColumn(s3).map(p => p.id).join(','));
check('3.2 панели в своих колонках', notInDock(s3).length === 0,
  notInDock(s3).map(p => p.id + '→' + p.parent).join(',') || '—');
check('3.3 панели НЕ растянуты на весь экран', stretched(s3).length === 0,
  stretched(s3).map(p => p.id + '=' + p.w).join(',') || '—');
check('3.4 в раскладке нет скрытых основных панелей',
  s3.hidden.filter(id => MAIN_PANELS.includes(id)).length === 0,
  'скрыты: ' + (s3.hidden.join(',') || '—'));
// панели не перекрывают друг друга: в одной колонке — по возрастанию y
const overlap = [];
for (const side of ['dockL', 'dockR']) {
  const list = inColumn(s3).filter(p => p.parent === side).sort((a, b) => a.y - b.y);
  for (let i = 1; i < list.length; i++) {
    if (list[i].y < list[i - 1].y + list[i - 1].h - 1) overlap.push(list[i - 1].id + '/' + list[i].id);
  }
}
check('3.5 панели не перекрывают друг друга', overlap.length === 0, overlap.join(',') || '—');

/* ── 4. выход из 2D-режима возвращает панели ───────────────────────── */
await page.goto(URL_SKETCH, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(900);
await page.keyboard.press('Escape');
await page.waitForTimeout(1200);
const s4 = await snap();
const visibleAfter = inColumn(s4).filter(p => p.display !== 'none');
check('4.1 после выхода из 2D-режима панели вернулись', visibleAfter.length >= 3,
  'видимы: ' + visibleAfter.map(p => p.id).join(','));

check('5. без ошибок страницы', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

console.log(`\nитог: ${pass} ok / ${fail} FAIL`);
await browser.close();
if (fail) process.exit(1);
