/**
 * E2E: файл model.xml пишется ТОЛЬКО из 3D-режима.
 *
 * Итерация 50 (жалоба пользователя): «кнопка сохранения чертежа триггерит
 * сохранение файла при возвращении в 3д режим». Теперь кнопка «Сохранить» в
 * 2D-режиме только применяет правки к детали и возвращает в 3D, а выгрузка
 * файла — отдельное действие в 3D (Ctrl+S / «Сохранить в файл»).
 *
 * Проверки:
 *   1. «Сохранить» в 2D-режиме: скачиваний НЕТ, редактор закрылся, правка
 *      применена к детали, подсказка зовёт сохранить файл в 3D;
 *   2. Ctrl+S в 3D-режиме: файл выгружается (скачивание есть).
 *
 * Запуск: node tools/sketch.savefile.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const EXE = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
].filter(Boolean).find(p => existsSync(p));
const URL_ = process.env.SKETCH_URL
  || 'http://localhost:5181/?sample=Test.model.xml&sketch=3993&face=top';
/* uid детали — из deep-link (?sketch=<uid>), иначе дефолт Test.model.xml.
   Набор должен работать и на общем прогоне, где SKETCH_URL указывает на
   другой образец (MEBCOM1245 / 577). */
const PANEL_UID = (() => {
  try { return new URL(URL_).searchParams.get('sketch') || '3993'; }
  catch (e) { return '3993'; }
})();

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
const downloads = [];
page.on('download', d => downloads.push(d.suggestedFilename()));
const pageErrors = [];
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 3).join(' | ')));

await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(900);

/** Траектория паза детали в МОДЕЛИ (не в скетче). */
const modelCuts = () => page.evaluate(uid => {
  const m = window.__viewer.model;
  let found = null;
  const walk = n => {
    if (!n || found) return;
    if (String(n.uid) === String(uid)) { found = n; return; }
    for (const c of (n.children || [])) walk(c);
  };
  walk(m.root);
  const p = found && found.panel;
  if (!p) return null;
  const round = v => (typeof v === 'number' ? +v.toFixed(4) : v);
  const pts = [];
  const walkEl = e => {
    if (!e) return;
    for (const k of ['p1', 'p2', 'c']) if (e[k] && typeof e[k].x === 'number') pts.push([round(e[k].x), round(e[k].y)]);
  };
  for (const cut of (p.cuts || [])) {
    for (const e of ((cut.traj && cut.traj.elems) || [])) walkEl(e);
  }
  return pts;
}, PANEL_UID);

const cutsBefore = await modelCuts();
check('траектория паза в модели читается', Array.isArray(cutsBefore) && cutsBefore.length > 0,
  'точек: ' + (cutsBefore ? cutsBefore.length : 0));

/* Правка геометрии в скетче: сдвигаем узел траектории паза (через API редактора). */
const moved = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const e = s.entities.find(x => x.type === 'arc' && x.meta && x.meta.role === 'cut')
    || s.entities.find(x => x.meta && x.meta.role === 'cut');
  if (!e) return null;
  const p = s.points.find(z => z.id === e.p1);
  if (!p) return null;
  const from = { x: p.x, y: p.y };
  p.x += 7.5; p.y -= 3.25;
  return { from, to: { x: p.x, y: p.y } };
});
check('узел траектории паза сдвинут в скетче', !!moved,
  moved ? `(${moved.from.x.toFixed(2)},${moved.from.y.toFixed(2)}) → (${moved.to.x.toFixed(2)},${moved.to.y.toFixed(2)})` : '');

/* Нажимаем «Сохранить» в топбаре 2D-режима. */
const clicked = await page.evaluate(() => {
  const b = [...document.querySelectorAll('button')].find(x => x.textContent === 'Сохранить');
  if (!b) return false;
  b.click();
  return true;
});
check('кнопка «Сохранить» в 2D-режиме нажата', clicked);
await page.waitForTimeout(2200);

const afterSketch = await page.evaluate(() => ({
  inSketch: !!window.__viewer.sketchMode,
  hint: (document.getElementById('stHint') || {}).textContent || ''
}));
check('из 2D-режима файл НЕ выгружается', downloads.length === 0,
  'скачиваний: ' + downloads.length + (downloads.length ? ' (' + downloads.join(',') + ')' : ''));
check('редактор закрылся — возврат в 3D-режим', afterSketch.inSketch === false);
check('подсказка зовёт сохранить файл в 3D', /3D|3д|3D-режим/i.test(afterSketch.hint),
  '«' + afterSketch.hint + '»');

const cutsAfter = await modelCuts();
check('правка ПРИМЕНЕНА к детали (модель обновилась)',
  JSON.stringify(cutsAfter) !== JSON.stringify(cutsBefore),
  'было ' + (cutsBefore ? cutsBefore.length : 0) + ' точек, стало ' + (cutsAfter ? cutsAfter.length : 0));
if (moved && cutsAfter) {
  const hit = cutsAfter.some(p => Math.abs(p[0] - moved.to.x) < 0.01 && Math.abs(p[1] - moved.to.y) < 0.01);
  check('координата сдвинутого узла попала в модель', hit,
    'ищем (' + moved.to.x.toFixed(2) + ',' + moved.to.y.toFixed(2) + ')');
}

/* Ctrl+S в 3D-режиме — здесь файл выгружается. */
await page.evaluate(() => { document.activeElement && document.activeElement.blur(); });
await page.keyboard.press('Control+s');
await page.waitForTimeout(1800);
check('Ctrl+S в 3D-режиме выгружает файл', downloads.length === 1,
  'скачиваний: ' + downloads.length + (downloads.length ? ' (' + downloads.join(',') + ')' : ''));

check('без ошибок страницы', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

await browser.close();
console.log('\nитого: ' + pass + ' ok / ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
