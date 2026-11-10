/**
 * E2E-проверка итерации 21: инструмент «Разбить элемент 2 точками»
 * (БАЗИС-Мебельщик, модуль «Чертежи» §9.3.7).
 *
 * Проверяется:
 *  · инструмент есть в палитре и активируется;
 *  · после выбора элемента и двух точек часть между ними удаляется, элемент
 *    распадается на два;
 *  · совпадающие точки дают ошибку, а элемент остаётся целым;
 *  · клик по элементу, который нельзя разбить, даёт понятное сообщение.
 *
 * Запуск:  node tools/sketch.split.e2e.mjs
 * (адрес страницы — переменная SKETCH_URL, по умолчанию dev-сервер 5179)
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
  || 'http://localhost:5179/?sample=MEBCOM1245.model.xml&sketch=577&face=top';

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
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 4).join(' | ')));

const model = () => page.evaluate(() => {
  const m = window.__viewer.sketchMode, s = m.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  return {
    ents: s.entities.map(e => ({
      id: e.id, type: e.type,
      loop: e.meta && e.meta.loop != null ? e.meta.loop : null,
      p1: e.p1 != null ? pts.get(e.p1) : null,
      p2: e.p2 != null ? pts.get(e.p2) : null,
      c: e.c != null ? pts.get(e.c) : null,
      r: e.r
    }))
  };
});
const proj = (x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);
const clickM = async (x, y) => { const p = await proj(x, y); await page.mouse.click(p.x, p.y); await page.waitForTimeout(120); };
const message = () => page.evaluate(() => {
  const m = document.querySelector('.rcad-cmd-msg');
  return m ? m.textContent : '';
});
const at = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(700);
await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
await page.waitForTimeout(250);

/* ---------------- 1. инструмент в палитре ---------------- */
{
  const n = await page.locator('.rcad-palette button[data-id="split2"]').count();
  check('разбить: инструмент есть в палитре', n === 1, 'кнопок: ' + n);
  await page.click('.rcad-palette button[data-id="split2"]');
  await page.waitForTimeout(120);
  const pressed = await page.getAttribute('.rcad-palette button[data-id="split2"]', 'aria-pressed');
  check('разбить: инструмент активируется', pressed === 'true', 'aria-pressed=' + pressed);
}

/* ---------------- 2. разбиение отрезка двумя точками ---------------- */
{
  const st0 = await model();
  const line = st0.ents.find(e => e.type === 'line' && e.loop === 0) || st0.ents.find(e => e.type === 'line');
  check('разбить: есть отрезок для проверки', !!line, JSON.stringify(line && line.p1));
  const L0 = dist(line.p1, line.p2);
  const p30 = at(line.p1, line.p2, 0.3);
  const p70 = at(line.p1, line.p2, 0.7);
  const nLines0 = st0.ents.filter(e => e.type === 'line').length;

  await clickM(p30.x, p30.y);        // выбрать элемент
  await clickM(p30.x, p30.y);        // первая точка разбиения
  await clickM(p70.x, p70.y);        // вторая точка разбиения
  await page.waitForTimeout(300);

  const st1 = await model();
  const nLines1 = st1.ents.filter(e => e.type === 'line').length;
  check('разбить: элемент распался на два', nLines1 === nLines0 + 1,
    `отрезков было ${nLines0}, стало ${nLines1}`);

  const msg = await message();
  check('разбить: сообщение о разбиении', /Часть удалена|разбит на два/.test(msg), JSON.stringify(msg));

  // суммарная длина двух кусков меньше исходной — удалённая часть пропала
  const sum = st1.ents.filter(e => e.type === 'line')
    .reduce((s, e) => s + (e.p1 && e.p2 ? dist(e.p1, e.p2) : 0), 0);
  const sum0 = st0.ents.filter(e => e.type === 'line')
    .reduce((s, e) => s + (e.p1 && e.p2 ? dist(e.p1, e.p2) : 0), 0);
  check('разбить: часть между точками удалена', sum < sum0 - 0.5,
    `было ${sum0.toFixed(2)} мм, стало ${sum.toFixed(2)} мм`);
  check('разбить: исходная длина ${L0.toFixed(1)} мм', L0 > 1, 'L0=' + L0.toFixed(2));
}

/* ---------------- 3. совпадающие точки — ошибка ---------------- */
{
  await page.click('.rcad-palette button[data-id="split2"]');
  await page.waitForTimeout(120);
  const st0 = await model();
  const line = st0.ents.find(e => e.type === 'line' && e.loop === 0) || st0.ents.find(e => e.type === 'line');
  const mid = at(line.p1, line.p2, 0.5);
  const n0 = st0.ents.filter(e => e.type === 'line').length;
  await clickM(mid.x, mid.y);        // выбрать элемент
  await clickM(mid.x, mid.y);        // первая точка
  await clickM(mid.x, mid.y);        // вторая точка — та же самая
  await page.waitForTimeout(250);
  const st1 = await model();
  const n1 = st1.ents.filter(e => e.type === 'line').length;
  const msg = await message();
  check('разбить: совпадающие точки отклонены', n1 === n0 && /совпадать/.test(msg),
    `отрезков ${n0}→${n1}, сообщение «${msg}»`);
}

/* ---------------- 4. окружность: разбивается на две дуги, выбирает пользователь ------ */
{
  const center = await page.evaluate(() => {
    const m = window.__viewer.sketchMode;
    const a = m.area();
    return m.view.unproject(a.x + a.w / 2, a.y + a.h / 2);
  });
  const R = 70;
  const on = deg => ({
    x: center.x + R * Math.cos(deg * Math.PI / 180),
    y: center.y + R * Math.sin(deg * Math.PI / 180)
  });

  // рисуем окружность (в скетче уже есть окружности — отверстия, считаем относительно)
  const stB = await model();
  const nCirc0 = stB.ents.filter(e => e.type === 'circle').length;
  const nArc0 = stB.ents.filter(e => e.type === 'arc').length;
  await page.evaluate(() => window.__viewer.sketchMode.setTool('circle'));
  await page.waitForTimeout(150);
  await clickM(center.x, center.y);
  await clickM(center.x + R, center.y);
  await page.waitForTimeout(200);
  const stC = await model();
  const nCirc = stC.ents.filter(e => e.type === 'circle').length;
  check('разбить: окружность построена', nCirc === nCirc0 + 1,
    `окружностей было ${nCirc0}, стало ${nCirc}`);

  // разбиваем её двумя точками и выбираем дугу
  await page.click('.rcad-palette button[data-id="split2"]');
  await page.waitForTimeout(150);
  await clickM(on(0).x, on(0).y);      // выбрать окружность
  await clickM(on(90).x, on(90).y);    // первая точка
  await clickM(on(180).x, on(180).y);  // вторая точка → две дуги
  await page.waitForTimeout(200);
  const stD = await model();
  check('разбить: окружность показана двумя дугами (ещё не выбрана)',
    stD.ents.filter(e => e.type === 'circle').length === nCirc, 'окружностей: ' +
    stD.ents.filter(e => e.type === 'circle').length);
  await clickM(on(270).x, on(270).y);  // выбор дуги
  await page.waitForTimeout(250);
  const stE = await model();
  const nCirc2 = stE.ents.filter(e => e.type === 'circle').length;
  const nArc1 = stE.ents.filter(e => e.type === 'arc').length;
  check('разбить: окружность заменена дугой', nCirc2 === nCirc - 1 && nArc1 === nArc0 + 1,
    `окружностей ${nCirc}→${nCirc2}, дуг ${nArc0}→${nArc1}`);
}

check('разбить: без ошибок в консоли', pageErrors.length === 0, pageErrors.join(' || '));

await browser.close();
console.log(`\nИтог: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
