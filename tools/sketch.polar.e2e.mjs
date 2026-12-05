/**
 * E2E-проверка итерации 20: полярное отслеживание (AutoCAD POLAR).
 *
 * Проверяется поведение по первоисточнику (AutoCAD):
 *  · орто и полярное отслеживание **взаимоисключающие** (F8/F10);
 *  · полярное отслеживание: угол кратен шагу 15°, длина свободна;
 *  · луч-подсказка рисуется от базовой точки (проверка по пикселям холста);
 *  · объектные привязки приоритетнее отслеживания (osnap > tracking).
 *
 * Запуск:  node tools/sketch.polar.e2e.mjs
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
      p2: e.p2 != null ? pts.get(e.p2) : null
    }))
  };
});
const proj = (x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);
const clickM = async (x, y) => { const p = await proj(x, y); await page.mouse.click(p.x, p.y); await page.waitForTimeout(110); };
const moveM = async (x, y) => { const p = await proj(x, y); await page.mouse.move(p.x, p.y); await page.waitForTimeout(110); };
/** Активная привязка курсора (режим, угол). */
const snapOf = () => page.evaluate(() => window.__viewer.sketchMode.snap ? window.__viewer.sketchMode.snap() : null);
/** Включён ли режим привязки (кнопка топбара). */
const topOn = title => page.evaluate(t => {
  const b = document.querySelector(`button[data-bid^="bv.sk2d.snaptb:${t}"]`);
  return b ? (b.classList.contains('on') || b.classList.contains('rcad-on')) : null;
}, title);
const areaOf = () => page.evaluate(() => window.__viewer.sketchMode.area());
/** Галочка режима в меню привязок (null — меню закрыто/нет строки). */
const menuBox = name => page.evaluate(n => {
  const rows = [...document.querySelectorAll('.rcad-snaprow')];
  const row = rows.find(r => (r.querySelector('span') || {}).textContent === n);
  if (!row) return null;
  const cb = row.querySelector('input');
  return cb ? cb.checked : null;
}, name);
const clickMenuBox = name => page.evaluate(n => {
  const rows = [...document.querySelectorAll('.rcad-snaprow')];
  const row = rows.find(r => (r.querySelector('span') || {}).textContent === n);
  if (!row) return false;
  row.querySelector('input').click();
  return true;
}, name);

/** Пунктирный луч-подсказка: доля «акцентных» пикселей (цвет #ffb020) на отрезке. */
const accentOn = (a, b) => page.evaluate(([a, b]) => {
  const cv = document.getElementById('skcanvas');
  if (!cv) return { n: 0, total: 0 };
  const dpr = cv.width / (cv.clientWidth || cv.width) || 1;
  const ctx = cv.getContext('2d');
  const img = ctx.getImageData(0, 0, cv.width, cv.height);
  const d = img.data;
  let n = 0, total = 0;
  const N = 48;
  for (let i = 0; i <= N; i++) {
    const t = 0.12 + 0.76 * (i / N);           // без краёв: там индикатор и подпись
    const x = Math.round((a.x + (b.x - a.x) * t) * dpr);
    const y = Math.round((a.y + (b.y - a.y) * t) * dpr);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const px = x + dx, py = y + dy;
      if (px < 0 || py < 0 || px >= cv.width || py >= cv.height) continue;
      const o = (py * cv.width + px) * 4;
      total++;
      const r = d[o], g = d[o + 1], b2 = d[o + 2];
      /* акцент — токен --bv-accent (#4a90d9, синий; ранее был оранжевый):
         луч рисуется с alpha 0.52, поэтому и чистый тон, и смесь с фоном
         (светлая бумага/тёмный холст) — синий доминирует по каналу b */
      if (b2 > r + 30 && b2 > g && b2 > 90) n++;
    }
  }
  return { n, total };
}, [a, b]);

/** Вписать точки в зону чертежа (отдалить план, если нужно). */
const ensureVisible = async (pts) => {
  for (let i = 0; i < 7; i++) {
    const a = await areaOf();
    const sp = [];
    for (const q of pts) sp.push(await proj(q.x, q.y));
    const inside = sp.every(p => p.x > a.x + 30 && p.x < a.x + a.w - 30 && p.y > a.y + 30 && p.y < a.y + a.h - 30);
    if (inside) return true;
    await page.evaluate(() => window.__viewer.sketchMode.view.zoom(1.35));   // 1.35 — отдаление
    await page.waitForTimeout(140);
  }
  return false;
};

await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(700);

const geo = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const ids = new Set();
  for (const e of s.entities) if (e.meta && e.meta.loop === 0) for (const v of [e.p1, e.p2, e.c]) if (v != null) ids.add(v);
  const ps = s.points.filter(p => ids.has(p.id));
  const xs = ps.map(p => p.x), ys = ps.map(p => p.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
});

/* ---------------- 1. орто и полярное взаимоисключающие (AutoCAD F8/F10) ------ */
{
  check('полярное: по умолчанию выключено, орто включено',
    (await topOn('Полярное отслеживание')) === false && (await topOn('Орто')) === true,
    `полярная=${await topOn('Полярное отслеживание')} орто=${await topOn('Орто')}`);

  await page.click("button[data-bid^='bv.sk2d.snaptb:Полярное']");
  await page.waitForTimeout(120);
  check('полярное: включение снимает орто (AutoCAD: F8/F10 взаимоисключающие)',
    (await topOn('Полярное отслеживание')) === true && (await topOn('Орто')) === false,
    `полярная=${await topOn('Полярное отслеживание')} орто=${await topOn('Орто')}`);

  await page.click("button[data-bid^='bv.sk2d.snaptb:Орто']");
  await page.waitForTimeout(120);
  check('полярное: включение орто снимает полярное',
    (await topOn('Орто')) === true && (await topOn('Полярное отслеживание')) === false,
    `полярная=${await topOn('Полярное отслеживание')} орто=${await topOn('Орто')}`);

  // то же в меню привязок
  await page.click("button[data-bid^='bv.sk2d.snaptb:Состав']");
  await page.waitForTimeout(150);
  check('полярное: в меню привязок есть режим «Полярная»',
    (await menuBox('Полярная')) !== null, JSON.stringify(await menuBox('Полярная')));
  await clickMenuBox('Полярная');
  await page.waitForTimeout(150);
  check('полярное: галочка «Полярная» снимает «Орто»',
    (await menuBox('Полярная')) === true && (await menuBox('Орто')) === false,
    `полярная=${await menuBox('Полярная')} орто=${await menuBox('Орто')}`);
  await clickMenuBox('Орто');
  await page.waitForTimeout(150);
  check('полярное: галочка «Орто» снимает «Полярная»',
    (await menuBox('Орто')) === true && (await menuBox('Полярная')) === false,
    `полярная=${await menuBox('Полярная')} орто=${await menuBox('Орто')}`);
  // закрыть меню повторным кликом по «Привязки» (Escape закрыл бы весь 2D-режим)
  await page.click("button[data-bid^='bv.sk2d.snaptb:Состав']");
  await page.waitForTimeout(150);
}

/* ---------------- 2. угол кратен 15°, длина свободна ---------------------- */
{
  // полярная включена, орто выключено
  await page.click("button[data-bid^='bv.sk2d.snaptb:Полярное']");
  await page.waitForTimeout(120);
  await page.evaluate(() => window.__viewer.sketchMode.setTool('line'));
  await page.waitForTimeout(150);

  const base = { x: geo.x0 - 220, y: geo.y0 - 160 };
  const ang = 37 * Math.PI / 180, L = 160;
  const target = { x: base.x + L * Math.cos(ang), y: base.y + L * Math.sin(ang) };
  const vis = await ensureVisible([base, target]);
  check('полярное: точки построения в зоне чертежа', vis, `base=(${base.x.toFixed(0)},${base.y.toFixed(0)})`);

  await clickM(base.x, base.y);
  await moveM(target.x, target.y);
  const s = await snapOf();
  check('полярное: курсор притянут к отслеживаемому лучу',
    !!s && s.kind === 'polar', JSON.stringify(s));
  const snapDeg = s && s.ang != null ? s.ang * 180 / Math.PI : NaN;
  check('полярное: угол кратен шагу 15°',
    Math.abs(snapDeg / 15 - Math.round(snapDeg / 15)) < 1e-6, 'угол=' + snapDeg.toFixed(3) + '°');

  // луч-подсказка: акцентные пиксели на луче база→привязанная точка
  const a0 = await proj(base.x, base.y);
  const a1 = s ? await proj(s.x, s.y) : a0;
  const withGuide = await accentOn(a0, a1);
  check('полярное: луч-подсказка нарисована от базовой точки',
    withGuide.n > 0, `акцентных пикселей ${withGuide.n} из ${withGuide.total}`);

  // клик строит отрезок под отслеживаемым углом
  await clickM(target.x, target.y);
  await page.waitForTimeout(200);
  const st = await model();
  const ln = st.ents.filter(e => e.type === 'line').pop();
  let lineDeg = NaN, lineLen = NaN;
  if (ln && ln.p1 && ln.p2) {
    lineDeg = Math.atan2(ln.p2.y - ln.p1.y, ln.p2.x - ln.p1.x) * 180 / Math.PI;
    lineLen = Math.hypot(ln.p2.x - ln.p1.x, ln.p2.y - ln.p1.y);
  }
  check('полярное: построенный отрезок под углом, кратным 15°',
    Math.abs(lineDeg / 15 - Math.round(lineDeg / 15)) < 1e-6, 'угол отрезка=' + lineDeg.toFixed(3) + '°');
  // длина не стеснена углом: отрезок равен расстоянию до привязанной точки
  const sLen = Math.hypot(s.x - base.x, s.y - base.y);
  check('полярное: длина свободна (не стеснена углом)',
    Math.abs(lineLen - sLen) < 0.01, 'длина=' + lineLen.toFixed(3) + ' мм, до курсора=' + sLen.toFixed(3));
}

/* ---------------- 3. без полярной линия идёт под произвольным углом ------- */
{
  await page.click("button[data-bid^='bv.sk2d.snaptb:Полярное']");   // выключить полярное
  await page.waitForTimeout(120);
  await page.evaluate(() => window.__viewer.sketchMode.setTool('line'));
  await page.waitForTimeout(150);
  // своя база — подальше от геометрии и от отрезка блока 2
  const base = { x: geo.x0 - 220, y: geo.y0 - 520 };
  const ang = 37 * Math.PI / 180, L = 160;
  const target = { x: base.x + L * Math.cos(ang), y: base.y + L * Math.sin(ang) };
  await ensureVisible([base, target]);
  await clickM(base.x, base.y);
  await moveM(target.x, target.y);
  const s = await snapOf();
  check('полярное: с выключенной полярной курсор свободен',
    !!s && s.kind === 'free', JSON.stringify(s));
  check('полярное: с выключенной полярной луч не рисуется',
    !s || s.kind !== 'polar', JSON.stringify(s));
  // ожидаемый угол — по фактическому положению курсора (экранная квантизация)
  const expect = s ? Math.atan2(s.y - base.y, s.x - base.x) * 180 / Math.PI : NaN;
  check('полярное: свободный угол не кратен 15°',
    Math.abs(expect / 15 - Math.round(expect / 15)) > 1e-3, 'угол=' + expect.toFixed(3) + '°');
  await clickM(target.x, target.y);
  await page.waitForTimeout(200);
  const st = await model();
  const ln = st.ents.filter(e => e.type === 'line').pop();
  const d = ln && ln.p1 && ln.p2
    ? Math.atan2(ln.p2.y - ln.p1.y, ln.p2.x - ln.p1.x) * 180 / Math.PI : NaN;
  check('полярное: без полярной отрезок идёт под свободным углом',
    Math.abs(d - expect) < 0.05, 'угол отрезка=' + d.toFixed(3) + '°, курсор=' + expect.toFixed(3) + '°');
}

/* ---------------- 4. объектные привязки приоритетнее отслеживания ---------- */
{
  await page.click("button[data-bid^='bv.sk2d.snaptb:Полярное']");   // включить полярное
  await page.waitForTimeout(120);
  await page.evaluate(() => window.__viewer.sketchMode.setTool('line'));
  await page.waitForTimeout(150);
  const st0 = await model();
  const v = st0.ents.find(e => e.type === 'line' && e.loop === 0);
  const vertex = v ? v.p1 : null;
  check('полярное: есть вершина для проверки приоритета', !!vertex, JSON.stringify(vertex));
  if (vertex) {
    const base = { x: geo.x0 - 220, y: geo.y0 - 160 };
    await ensureVisible([base, vertex]);
    await clickM(base.x, base.y);
    await moveM(vertex.x, vertex.y);
    const s = await snapOf();
    check('полярное: объектная привязка приоритетнее отслеживания (AutoCAD: osnap > tracking)',
      !!s && s.kind !== 'polar', JSON.stringify(s));
  }
}

check('полярное: без ошибок в консоли', pageErrors.length === 0, pageErrors.join(' || '));

await browser.close();
console.log(`\nИтог: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
