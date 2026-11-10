/**
 * E2E-проверка итерации 11: пакетное редактирование кромок в 3D-режиме —
 * кнопка «Кромки (все детали)…)» в свойствах изделия, окно редактора,
 * назначение кромки на рёбра наружного периметра.
 *
 * Запуск:  node tools/edge.editor.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const EXE = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
].filter(Boolean).find(p => existsSync(p));
const URL_ = process.env.SKETCH_URL || 'http://localhost:5181/?sample=MEBCOM1245.model.xml';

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
await page.waitForFunction(() => window.__viewer && window.__viewer.model, null, { timeout: 90000 });
await page.waitForTimeout(1500);

const countButts = () => page.evaluate(() => {
  const walk = n => {
    let c = (n.panel && n.panel.butts) ? n.panel.butts.length : 0;
    for (const ch of (n.children || [])) c += walk(ch);
    return c;
  };
  const m = window.__viewer.model;
  return walk(m.root);
});

/* ---------- 1. кнопка в свойствах изделия ---------- */
const infoTxt = await page.textContent('.panel[data-pid="info"]').catch(() => '');
check('свойства изделия: есть раздел «Кромки» с кнопкой «все детали»',
  /Кромки/.test(infoTxt || '') && /все детали/.test(infoTxt || ''),
  (infoTxt || '').replace(/\s+/g, ' ').slice(-120));

/* ---------- 2. окно редактора кромок ---------- */
await page.click('#edgeAllBtn');
await page.waitForTimeout(500);
const modalVisible = await page.evaluate(() => {
  const m = document.querySelector('#matmodal');
  if (!m) return false;
  const r = m.getBoundingClientRect();
  return r.width > 50 && r.height > 50;
});
check('окно пакетного редактора кромок открывается', modalVisible);

const modalTxt = await page.textContent('#matmodal').catch(() => '');
check('окно: заголовок «Кромки (N пн.)»', /Кромки \(\d+ пн\.\)/.test(modalTxt || ''),
  (modalTxt || '').replace(/\s+/g, ' ').slice(0, 90));
check('окно: список деталей с числом кромок', /кромок \d+/.test(modalTxt || ''));
check('окно: поля материала, толщины и ширины',
  /Материал/.test(modalTxt || '') && /Толщина/.test(modalTxt || '') && /Ширина/.test(modalTxt || ''));

/* ---------- 3. режим «заменить облицовку» ---------- */
await page.evaluate(() => {
  const sels = [...document.querySelectorAll('#matmodal .matlist select')];
  const s = sels[0];
  if (s) {
    s.value = 'replace';
    s.dispatchEvent(new Event('change', { bubbles: true }));
  }
});
await page.waitForTimeout(300);
const replaceTxt = await page.textContent('#matmodal').catch(() => '');
check('окно: режим «Заменить облицовку» — фильтр по материалу',
  /У кромок с материалом/.test(replaceTxt || ''), (replaceTxt || '').replace(/\s+/g, ' ').slice(0, 120));

/* ---------- 4. назначение кромки на рёбра периметра ---------- */
await page.evaluate(() => {
  const sels = [...document.querySelectorAll('#matmodal .matlist select')];
  const s = sels[0];
  if (s) {
    s.value = 'assign';
    s.dispatchEvent(new Event('change', { bubbles: true }));
  }
});
await page.waitForTimeout(250);
await page.evaluate(() => {
  const sels = [...document.querySelectorAll('#matmodal .matlist select')];
  const s = sels[1];                       // область: грани
  if (s) {
    s.value = 'outer';
    s.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const inp = document.querySelector('#matmodal .matlist input[type=text]');
  if (inp) {
    inp.value = 'ПВХ 1×19 (тест)';
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  }
});
await page.waitForTimeout(250);

const before = await countButts();
await page.click('#matmodal .matapply');
await page.waitForTimeout(1200);
const after = await countButts();
check('применение: кромки назначены на рёбра деталей', after > before,
  'кромок в модели: ' + before + ' → ' + after);

const hasMat = await page.evaluate(() => {
  const walk = n => {
    let c = (n.panel && n.panel.butts || []).some(b => (b.mat || '').indexOf('тест') >= 0);
    for (const ch of (n.children || [])) c = c || walk(ch);
    return c;
  };
  return walk(window.__viewer.model.root);
});
check('применение: материал кромки записан в модель', hasMat);

/* ---------- 5. снятие кромок ---------- */
await page.click('#edgeAllBtn').catch(() => {});
await page.waitForTimeout(400);
await page.evaluate(() => {
  const sels = [...document.querySelectorAll('#matmodal .matlist select')];
  const s = sels[0];
  if (s) {
    s.value = 'clear';
    s.dispatchEvent(new Event('change', { bubbles: true }));
  }
});
await page.waitForTimeout(250);
await page.click('#matmodal .matapply');
await page.waitForTimeout(1200);
const afterClear = await countButts();
check('снятие кромок у всех деталей', afterClear < after,
  'кромок: ' + after + ' → ' + afterClear);

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

await browser.close();
console.log('\nитого: ' + pass + ' ok, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
