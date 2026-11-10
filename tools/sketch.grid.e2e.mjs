/**
 * E2E-проверка итерации 38 — сетка рисуется УЗОРОМ (паттерном), а не тысячами
 * отрезков: при включённой сетке кадр вставал (16.5 → 28 мс) и курсор
 * «дёргался» (жалоба пользователя).
 *
 * Проверяем:
 *   * линии сетки нарисованы;
 *   * узор совпадает с МИРОВОЙ сеткой (линии на x = k·шаг) — иначе видимая
 *     сетка врала бы относительно привязки;
 *   * с включённой сеткой кадр не проседает (запас на «медленный» CI).
 *
 * Запуск:  node tools/sketch.grid.e2e.mjs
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
await page.waitForTimeout(300);

/** Включить/выключить сетку кнопкой верхней панели. */
const setGrid = async on => {
  const st = await page.evaluate((want) => {
    const b = [...document.querySelectorAll('button')].find(x => (x.textContent || '').trim() === 'Сетка');
    if (!b) return null;
    const isOn = b.className.includes('rcad-on');
    if (isOn !== want) b.click();
    return isOn;
  }, on);
  await page.waitForTimeout(350);
  return st;
};

/** Пиксели оверлея: позиции линий узора в строке и шаг сетки. */
const gridPixels = () => page.evaluate(() => {
  let ov = null;
  for (const c of document.querySelectorAll('canvas')) {
    if (c.getContext('2d') && c.width > 800) { ov = c; break; }
  }
  if (!ov) return null;
  const ctx = ov.getContext('2d');
  const dpr = devicePixelRatio || 1;
  const row = Math.round(300 * dpr);
  const data = ctx.getImageData(0, row, ov.width, 1).data;
  const counts = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const k = `${data[i]},${data[i + 1]},${data[i + 2]}`;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  let bg = null, best = -1;
  for (const [k, v] of counts) if (v > best) { best = v; bg = k; }
  const [br, bg2, bb] = bg.split(',').map(Number);
  const found = [];
  for (let x = 0; x < ov.width; x++) {
    const i = x * 4;
    const d = Math.abs(data[i] - br) + Math.abs(data[i + 1] - bg2) + Math.abs(data[i + 2] - bb);
    if (d > 6) found.push(x / dpr);
  }
  const o = window.__viewer.sketchMode.view.project({ x: 0, y: 0 });
  const a = window.__viewer.sketchMode.view.project({ x: 0, y: 0 });
  const b = window.__viewer.sketchMode.view.project({ x: 10, y: 0 });
  const pxPer10 = Math.hypot(b.x - a.x, b.y - a.y);
  return { found, o, pxPer10 };
});

/** Замер кадра во время движения мыши. */
async function measureFrames() {
  const p0 = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
    const q = window.__viewer.sketchMode.view.project({ x: Math.min(...xs) - 600, y: Math.min(...ys) + 400 });
    return q;
  });
  await page.evaluate(() => {
    window.__fr = [];
    let last = performance.now();
    const tick = () => {
      const now = performance.now();
      window.__fr.push(now - last);
      last = now;
      window.__raf = requestAnimationFrame(tick);
    };
    window.__raf = requestAnimationFrame(tick);
  });
  for (let i = 0; i < 40; i++) {
    await page.mouse.move(p0.x + (i % 20) * 5, p0.y + Math.floor(i / 20) * 5);
    await page.waitForTimeout(8);
  }
  return page.evaluate(() => {
    cancelAnimationFrame(window.__raf);
    const f = window.__fr.slice(3).sort((x, y) => x - y);
    return { avg: f.reduce((a, b) => a + b, 0) / Math.max(1, f.length), p95: f[Math.floor(f.length * 0.95)] };
  });
}

/* --- сетка выключена: замер кадра --- */
await setGrid(false);
const framesOff = await measureFrames();

/* --- сетка включена: замер кадра (ДО чтения пикселей — getImageData
       тормозит программный рендеринг и портит замер) --- */
await setGrid(true);
const framesOn = await measureFrames();
check('с включённой сеткой кадр не проседает',
  framesOn.avg < framesOff.avg * 1.6,
  `без сетки ${framesOff.avg.toFixed(1)} мс, с сеткой ${framesOn.avg.toFixed(1)} мс (p95 ${framesOn.p95.toFixed(1)})`);

/* --- линии сетки и совпадение с мировой сеткой --- */
const on = await gridPixels();
const onLines = on ? on.found.length : 0;
check('сетка нарисована', onLines > 10, `линий в строке: ${onLines}`);

if (on && on.found.length > 3) {
  const g = await page.evaluate(() => window.__viewer.sketchMode.grid());
  const pxPerMm = on.pxPer10 / 10;
  const cellPx = g.shown * pxPerMm;              // фактический шаг в пикселях
  /* фаза: линии узора должны лежать на мировой сетке x = k·шаг */
  const phase = ((on.o.x % cellPx) + cellPx) % cellPx;
  const first = on.found[0];
  const err = Math.min(Math.abs(first - phase), Math.abs(first - phase - cellPx), Math.abs(first - phase + cellPx));
  check('узор совпадает с мировой сеткой (шаг и фаза)',
    err < 1.5 && g.shown > 0,
    `шаг ${g.shown} мм (${cellPx.toFixed(2)} px), фаза ${phase.toFixed(2)} px, первая линия ${first.toFixed(2)} px`);
} else {
  check('узор совпадает с мировой сеткой (шаг и фаза)', false, 'линий не найдено');
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await browser.close();
console.log(`\nитого: ${pass} ok, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
