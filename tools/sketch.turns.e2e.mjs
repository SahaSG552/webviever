/**
 * E2E-проверка итерации 19: «поворот угла» (solidcraft §4.18/§4.19).
 *
 *  1. Перенос свободного конца дуги так, что центр дуги уходит на другую
 *     сторону прямой, — скругление «сложилось»: расчёт отклоняется, геометрия
 *     остаётся прежней.
 *  2. Об этом сообщается в командной строке («Угол сложился»).
 *  3. Обычное перемещение прямой (без сложения) работает как прежде.
 *
 * Запуск:  node tools/sketch.turns.e2e.mjs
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

const cmdMsg = () => page.evaluate(() => {
  const m = document.querySelector('.rcad-cmd-msg');
  return m ? m.textContent : '';
});

const pointPos = id => page.evaluate(id => {
  const sk = window.__viewer.sketchMode.sketch;
  const p = sk.points.find(q => q.id === id);
  return p ? { x: p.x, y: p.y } : null;
}, id);

const selection = () => page.evaluate(() => [...window.__viewer.sketchMode.selection]);

/* ---- подготовка: дуга с касательной прямой ---- */
const prep = await page.evaluate(() => {
  const sk = window.__viewer.sketchMode.sketch;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of sk.points) {
    if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
  }
  const maxPid = Math.max(...sk.points.map(p => p.id));
  const maxEid = Math.max(...sk.entities.map(e => e.id));
  const cid = 'c' + (maxEid + 100);
  /* Скругление: прямая идёт слева, дуга огибает угол.
     стык (jx;jy), центр дуги (jx;jy+50), второй конец дуги (jx+50;jy+50). */
  const jx = x1 + 150, jy = y0 - 80;
  const ids = { c: maxPid + 1, j: maxPid + 2, far: maxPid + 3, a2: maxPid + 4 };
  sk.points.push({ id: ids.c, x: jx, y: jy + 50 });
  sk.points.push({ id: ids.j, x: jx, y: jy });
  sk.points.push({ id: ids.far, x: jx - 100, y: jy });
  sk.points.push({ id: ids.a2, x: jx + 50, y: jy + 50 });
  const lineId = maxEid + 1, arcId = maxEid + 2;
  sk.entities.push({ id: lineId, type: 'line', p1: ids.far, p2: ids.j });
  sk.entities.push({ id: arcId, type: 'arc', c: ids.c, p1: ids.j, p2: ids.a2, r: 50, dir: true });
  sk.constraints.push({ id: cid, type: 'tangentLineCircle', refs: ['e' + lineId, 'e' + arcId], driving: true });
  window.__viewer.sketchMode.view.fitAll();
  return { ids, lineId, arcId, cid, jx, jy };
});
check('скругление с касательной подготовлено', !!prep, JSON.stringify(prep));
await page.waitForTimeout(300);

if (prep) {
  /* 1. Выделяем дугу и тянем её свободный конец «за центр» — обход дуги
        перескакивает на другую сторону: скругление сложилось, перенос
        отменяется, геометрия остаётся прежней. */
  const midArc = await proj(prep.jx + 35.4, prep.jy + 14.6);
  await page.mouse.click(midArc.x, midArc.y);
  await page.waitForTimeout(200);
  const sel1 = await selection();
  check('дуга выбрана', sel1.includes(prep.arcId), 'выделено: ' + JSON.stringify(sel1));

  const from = await proj(prep.jx + 50, prep.jy + 50);
  const to = await proj(prep.jx - 60, prep.jy + 20);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 16 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(400);

  const a2 = await pointPos(prep.ids.a2);
  const c = await pointPos(prep.ids.c);
  const jP = await pointPos(prep.ids.j);
  const farP = await pointPos(prep.ids.far);
  /* solidcraft: у дуги нет собственного радиуса (CurveKind::Arc { c, a, b },
     r = |c − a|), схваченный конец ЗАКРЕПЛЁН на курсоре (pinned), а касание
     с прямой держится. Поэтому перенос конца не «запирает» дугу — конец
     доходит до курсора, а дуга подстраивается (старая модель с отдельной
     переменной радиуса перенос отменяла целиком). */
  const rEnd = (a2 && c) ? Math.hypot(a2.x - c.x, a2.y - c.y) : NaN;
  const rJoint = (jP && c) ? Math.hypot(jP.x - c.x, jP.y - c.y) : NaN;
  check('оба конца дуги на одной окружности (радиус выводится из точек)',
    isFinite(rEnd) && Math.abs(rEnd - rJoint) < 0.05,
    'радиусы: ' + rEnd.toFixed(3) + ' / ' + rJoint.toFixed(3));
  /* касание с прямой: расстояние от центра дуги до прямой = радиусу */
  const dist = (c && jP && farP)
    ? Math.abs((jP.x - c.x) * (jP.y - farP.y) - (jP.y - c.y) * (jP.x - farP.x)) / Math.hypot(jP.x - farP.x, jP.y - farP.y)
    : NaN;
  check('касание с прямой сохранено', isFinite(dist) && Math.abs(dist - rJoint) < 0.05,
    'расстояние до прямой: ' + dist.toFixed(3) + ', радиус: ' + rJoint.toFixed(3));
  const msg = await cmdMsg();
  check('о сложении сообщено в командной строке', /Угол сложился/i.test(msg), 'сообщение: ' + JSON.stringify(msg));
  /* Перенос останавливается на границе переворота: конец не доходит до курсора
     (solidcraft: «a step that would sweep an arc through its own start is
     undone and the drag ends there»), но дуга остаётся связной с прямой. */
  check('перенос остановлен на границе — конец не ушёл за курсор',
    a2 && Math.hypot(a2.x - (prep.jx - 60), a2.y - (prep.jy + 20)) > 5,
    'конец: ' + JSON.stringify(a2));

  /* 2. Обычное перемещение прямой работает как прежде. */
  const midLine = await proj(prep.jx - 50, prep.jy);
  await page.mouse.click(midLine.x, midLine.y);
  await page.waitForTimeout(200);
  const sel2 = await selection();
  check('прямая выбрана', sel2.includes(prep.lineId), 'выделено: ' + JSON.stringify(sel2));

  const from2 = await proj(prep.jx - 100, prep.jy);
  const to2 = await proj(prep.jx - 160, prep.jy + 30);
  await page.mouse.move(from2.x, from2.y);
  await page.mouse.down();
  await page.mouse.move(to2.x, to2.y, { steps: 16 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(400);
  const far = await pointPos(prep.ids.far);
  check('обычное перемещение прямой выполнено',
    far && Math.hypot(far.x - (prep.jx - 100), far.y - prep.jy) > 5,
    'дальний конец: ' + JSON.stringify(far));
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

await browser.close();
console.log(`\nИТОГ: ${pass} ok, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
