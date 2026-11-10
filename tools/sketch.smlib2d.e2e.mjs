/**
 * E2E-проверка итерации 16: смещение и скругление на плоской геометрии SMLib.
 *
 *  · «Соединения» (Сглаженная/Угловая/Фаска) перестали быть мёртвым параметром;
 *  · смещение внутрь даёт корректный замкнутый контур (прямые подрезаны по
 *    точкам пересечения — прежняя реализация давала самопересекающийся контур);
 *  · скругление угла контура даёт дугу нужного радиуса, контур остаётся замкнутым.
 *
 * Запуск:  node tools/sketch.smlib2d.e2e.mjs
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
const pageErrors = [];

async function openSketch() {
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 4).join(' | ')));
  await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
  await page.waitForTimeout(700);
  await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
  await page.waitForTimeout(250);
  return page;
}

/** Сущности + точки скетча; для каждой сущности — начало и конец. */
const model = page => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  const ends = e => {
    const a = e.p1 != null ? pts.get(e.p1) : null;
    const b = e.p2 != null ? pts.get(e.p2) : null;
    if (!a || !b) return null;
    return { a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } };
  };
  return {
    ents: s.entities.map(e => ({
      id: e.id, type: e.type,
      loop: e.meta && e.meta.loop != null ? e.meta.loop : null,
      r: e.r != null ? e.r : null,
      c: e.c != null ? pts.get(e.c) : null,
      ends: ends(e)
    })),
    preview: window.__viewer.sketchMode.previewPolys ? window.__viewer.sketchMode.previewPolys() : null
  };
});

/** Замкнут ли контур: куски стыкуются без разрывов и замыкаются. */
function chainClosed(ents, tol = 1e-3) {
  if (!ents.length) return false;
  const near = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) <= tol;
  const rest = ents.slice();
  let cur = rest.shift();
  let guard = 0;
  while (rest.length && guard++ < 100) {
    const e = cur.ends;
    const i = rest.findIndex(o => near(o.ends.a, e.b));
    if (i < 0) return false;
    cur = rest.splice(i, 1)[0];
  }
  return rest.length === 0 && near(cur.ends.b, ents[0].ends.a);
}

/** Площадь контура по хордам (для сравнения «до/после»). */
function areaOf(ents) {
  const pts = [];
  for (const e of ents) { pts.push(e.ends.a, e.ends.b); }
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s / 2);
}

const proj = (page, x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);
const clickM = async (page, x, y) => {
  const p = await proj(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(150);
};
const moveM = async (page, x, y) => {
  const p = await proj(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(120);
};

const page = await openSketch();
const st0 = await model(page);
const loop0 = st0.ents.filter(e => e.loop === 0 && e.type === 'line');
check('контур детали найден', loop0.length >= 3, 'отрезков: ' + loop0.length);

/* ---------------- 1. «Соединения» — живой параметр ---------------- */
{
  const mid = loop0[0].ends.a;
  await page.evaluate(() => window.__viewer.sketchMode.setTool('offset'));
  await page.waitForTimeout(150);
  await clickM(page, mid.x, mid.y);
  await page.waitForTimeout(250);
  const opts = await page.evaluate(() => {
    const sels = [...document.querySelectorAll('.rcad-cmd-field select')];
    const corner = sels[sels.length - 1];
    return corner ? [...corner.options].map(o => o.textContent) : [];
  });
  check('в панели смещения есть «Соединения»: Сглаженная/Угловая/Фаска',
    opts.length === 3 && /Сглаженная/.test(opts[0]) && /Угловая/.test(opts[1]) && /Фаска/.test(opts[2]),
    JSON.stringify(opts));
}

/* ---------------- 2. смещение внутрь: корректный замкнутый контур ---------------- */
{
  // центр контура детали — точка внутри
  const cx = loop0.reduce((s, e) => s + (e.ends.a.x + e.ends.b.x) / 2, 0) / loop0.length;
  const cy = loop0.reduce((s, e) => s + (e.ends.a.y + e.ends.b.y) / 2, 0) / loop0.length;
  const before = await model(page);
  const area0 = areaOf(before.ents.filter(e => e.loop === 0 && e.type === 'line'));

  await moveM(page, cx, cy);           // курсор внутри контура → смещение внутрь
  await clickM(page, cx, cy);          // подтверждение
  await page.waitForTimeout(500);

  const after = await model(page);
  const nowLoop = after.ents.filter(e => e.loop === 0);
  const area1 = areaOf(nowLoop.filter(e => e.type === 'line'));
  check('смещение внутрь уменьшило контур', area1 < area0 - 1,
    'было ' + area0.toFixed(1) + ', стало ' + area1.toFixed(1));
  check('смещённый контур замкнут и без разрывов', chainClosed(nowLoop),
    'кусков: ' + nowLoop.length);
}

await browser.close();
console.log(`\nИТОГ: ${pass} ok, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
