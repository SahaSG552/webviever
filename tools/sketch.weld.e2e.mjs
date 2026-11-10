/**
 * E2E-проверка итерации 17: склейка совпадающих точек (FluidCAD §4.14).
 *
 *  1. Узел, опущенный на другой узел, становится с ним ОДНОЙ точкой —
 *     контур без «шва» (в модели точки сливаются, ссылки переносятся).
 *  2. Об этом сообщается в командной строке.
 *  3. Совпадение по значению тянет неконстрейнтную цепочку как одно
 *     (в решателе — строки склейки FluidCAD).
 *
 * Запуск:  node tools/sketch.weld.e2e.mjs
 * (адрес страницы — переменная SKETCH_URL, по умолчанию dev-сервер 5179)
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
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

const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 4).join(' | ')));
await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(700);

const proj = (x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);

const sketchState = () => page.evaluate(() => {
  const sk = window.__viewer.sketchMode.sketch;
  return {
    points: sk.points.map(p => ({ id: p.id, x: p.x, y: p.y })),
    entities: sk.entities.map(e => ({ id: e.id, type: e.type, p1: e.p1, p2: e.p2, c: e.c, r: e.r })),
    constraints: sk.constraints.map(c => ({ id: c.id, type: c.type, refs: c.refs }))
  };
});

const cmdMsg = () => page.evaluate(() => {
  const m = document.querySelector('.rcad-cmd-msg');
  return m ? m.textContent : '';
});

/* ---- подготовка: «шов» — отдельная точка Q рядом с вершиной V контура ---- */

const prep = await page.evaluate(() => {
  const sk = window.__viewer.sketchMode.sketch;
  const line = sk.entities.find(e => e.type === 'line');
  if (!line) return null;
  const V = sk.points.find(p => p.id === line.p2);
  if (!V) return null;
  // «шов» — отдельная точка Q и отрезок Q—R, уведённые от контура детали,
  // чтобы клик по отрезку не попадал в геометрию контура
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of sk.points) {
    if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
  }
  const maxPid = Math.max(...sk.points.map(p => p.id));
  const maxEid = Math.max(...sk.entities.map(e => e.id));
  const qx = x1 + 80, qy = y1 + 80;
  sk.points.push({ id: maxPid + 1, x: qx, y: qy });
  sk.points.push({ id: maxPid + 2, x: qx + 60, y: qy + 60 });
  sk.entities.push({ id: maxEid + 1, type: 'line', p1: maxPid + 1, p2: maxPid + 2 });
  window.__viewer.sketchMode.view.fitAll();
  return {
    v: V.id, vx: V.x, vy: V.y,
    q: maxPid + 1, r: maxPid + 2, seam: maxEid + 1,
    qx, qy, rx: qx + 60, ry: qy + 60,
    npoints: sk.points.length, nents: sk.entities.length
  };
});
check('«шов» подготовлен (точка Q и отрезок Q—R отдельно от вершины V)', !!prep, JSON.stringify(prep));
await page.waitForTimeout(400);

if (prep) {
  // 1. выделяем отрезок Q—R кликом по его середине
  const mid = await proj((prep.qx + prep.rx) / 2, (prep.qy + prep.ry) / 2);
  await page.mouse.click(mid.x, mid.y);
  await page.waitForTimeout(200);
  const sel = await page.evaluate(() => [...window.__viewer.sketchMode.selection]);
  check('отрезок Q—R выбран кликом', sel.includes(prep.seam), 'выделено: ' + JSON.stringify(sel));

  // 2. тянем узел Q на вершину V контура
  const from = await proj(prep.qx, prep.qy);
  const to = await proj(prep.vx, prep.vy);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 18 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(400);

  const st = await sketchState();
  const q = st.points.find(p => p.id === prep.q);
  const v = st.points.find(p => p.id === prep.v);
  const seam = st.entities.find(e => e.id === prep.seam);
  const dist = (q && v) ? Math.hypot(q.x - v.x, q.y - v.y) : null;

  check('узел Q после переноса слит с вершиной V (раздельных точек нет)',
    !q || (v && dist < 1e-6),
    q ? 'расстояние ' + dist + ' мм' : 'точка Q поглощена вершиной V');
  check('точка Q слита с вершиной V (одна точка вместо двух)',
    st.points.length === prep.npoints - 1,
    'точек было ' + prep.npoints + ', стало ' + st.points.length);
  check('у точки Q больше нет отдельной записи', !q, 'Q=' + JSON.stringify(q));
  check('отрезок Q—R перенаправлен на общую точку',
    !!seam && (seam.p1 === prep.v || seam.p2 === prep.v),
    'отрезок: ' + JSON.stringify(seam));
  check('склейка сообщена в командной строке', /Склеено/i.test(await cmdMsg()),
    'сообщение: ' + JSON.stringify(await cmdMsg()));

  // 3. после склейки шва нет: ни одной пары совпадающих точек В ОДНОМ МИРЕ.
  //    Миры (итерация 42): контур детали и операции изолированы, поэтому
  //    совпадение точек РАЗНЫХ миров законно (концы траектории паза лежат на
  //    углах контура, но принадлежат пазу — иначе правка контура тянула бы паз).
  const dup = await page.evaluate(() => {
    const m = window.__viewer.sketchMode;
    const sk = m.sketch;
    const w = m.pointWorlds();
    const ps = sk.points;
    const out = [];
    for (let i = 0; i < ps.length; i++) {
      for (let j = i + 1; j < ps.length; j++) {
        if (Math.abs(ps[i].x - ps[j].x) <= 1e-6 && Math.abs(ps[i].y - ps[j].y) <= 1e-6) {
          const wa = w[ps[i].id] || 'free', wb = w[ps[j].id] || 'free';
          if (wa === wb) out.push(ps[i].id + '/' + ps[j].id + ' (' + wa + ')');
        }
      }
    }
    return out;
  });
  check('совпадающих точек в одном мире не осталось', dup.length === 0, 'дубли: ' + JSON.stringify(dup));

  // 3a. контур детали и операция остались РАЗДЕЛЬНЫМИ: концы траектории паза
  //     совпадают с углами контура, но узлы разные (итерация 42)
  const sep = await page.evaluate(() => {
    const m = window.__viewer.sketchMode;
    const sk = m.sketch;
    const w = m.pointWorlds();
    const cut = sk.entities.find(e => e.meta && e.meta.role === 'cut');
    if (!cut) return null;
    const cp = sk.points.find(p => p.id === cut.p1);
    if (!cp) return null;
    const twin = sk.points.filter(p => Math.abs(p.x - cp.x) <= 1e-6 && Math.abs(p.y - cp.y) <= 1e-6);
    return twin.map(p => ({ id: p.id, world: w[p.id] || 'free' }));
  });
  check('узлы паза и контура разные (миры изолированы)',
    !!sep && sep.length === 2 && sep[0].world !== sep[1].world,
    JSON.stringify(sep));
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

await browser.close();
console.log(`\nИТОГ: ${pass} ok, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
