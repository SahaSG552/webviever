/**
 * E2E-проверка итерации 46 — дуга по ТРЁМ точкам (начало, вершина, конец).
 *
 *   1. дуга строится инструментом «Дуга», вариант arc3pt;
 *   2. ручка «центр» стала ручкой ВЕРШИНЫ (на дуге, а не в центре);
 *   3. перетаскивание вершины: концы дуги остаются на месте, вершина идёт за
 *      курсором, центр и радиус пересчитываются, вершина лежит на дуге;
 *   4. перетаскивание вершины ЗА хорду: дуга переходит в противоположную
 *      четверть (знак обхода меняется, дуга — по другую сторону хорды);
 *   5. ручка радиуса («середина дуги») меняет радиус, но вершину с дуги не
 *      уводит (она едет по своему лучу от центра).
 *
 * Запуск:  node tools/sketch.arc3.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { arcMidPoint, arcThrough3 } from '../src/sketch/arc3.js';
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

const proj = (x, y) => page.evaluate(([x, y]) => window.__viewer.sketchMode.view.project({ x, y }), [x, y]);
const clickM = async (x, y) => {
  const p = await proj(x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(160);
};
const setTool = (t, v) => page.evaluate(([t, v]) => window.__viewer.sketchMode.setTool(t, v || null), [t, v]);
/** Состояние дуги (id) из скетча. */
const arcOf = async id => {
  const raw = await page.evaluate(id => {
    const s = window.__viewer.sketchMode.sketch;
    const e = s.entities.find(x => x.id === id);
    if (!e) return null;
    const p = q => s.points.find(z => z.id === q);
    const c = p(e.c), a = p(e.p1), b = p(e.p2), ap = e.meta && e.meta.apex != null ? p(e.meta.apex) : null;
    return {
      c: c ? { x: c.x, y: c.y } : null,
      p1: a ? { x: a.x, y: a.y } : null,
      p2: b ? { x: b.x, y: b.y } : null,
      apex: ap ? { x: ap.x, y: ap.y } : null,
      apexId: e.meta && e.meta.apex != null ? e.meta.apex : null,
      r: e.r, dir: e.dir,
    };
  }, id);
  if (!raw) return null;
  /* Середина НАРИСОВАННОЙ дуги — ПРОИЗВОДСТВОМУЩИЙ модуль arc3.js
     (не копия логики: «эталон» проверяет сам себя — замечание ревью). */
  const mid = (raw.c && raw.p1 && raw.p2) ? arcMidPoint(raw.c, raw.p1, raw.p2, raw.dir) : null;
  return { ...raw, mid };
};
/** Ручки выделенного элемента. */
const grips = () => page.evaluate(() => window.__viewer.sketchMode.grips().map(g => ({
  kind: g.kind, key: g.key, x: g.x, y: g.y, ptId: g.ptId
})));
const dragTo = async (from, to) => {
  const a = await proj(from.x, from.y);
  const b = await proj(to.x, to.y);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  /* Точное приземление: браузер схлопывает pointermove, и последняя точка
     пути не доезжала (обрабатывался 11-й шаг из 12). Добиваем её и
     ждём — иначе привязка не «поймает» цель. */
  await page.waitForTimeout(120);
  await page.mouse.move(b.x, b.y);
  await page.waitForTimeout(80);
  await page.mouse.up();
  await page.waitForTimeout(320);
};
/** Перетаскивание ОДНИМ шагом: единственная позиция — конечная (нужно для
    проверки вырожденности: иначе drag проходит через промежуточные
    невырожденные позиции и дуга пересчитывается по дороге). */
const dragToOnce = async (from, to) => {
  const a = await proj(from.x, from.y);
  const b = await proj(to.x, to.y);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y);
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(320);
};
/** Габарит набора мировых точек (мм). */
const boxOf = pts => {
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
};
/** Показать габарит (мм): ручки и цели перетаскивания должны быть в кадре —
    иначе мышь промахивается мимо ручки или обрывает drag краем окна. */
const showBox = box => page.evaluate(b => window.__viewer.sketchMode.view.showBox(b), box);

/* --- рабочее поле: отходим от детали, чтобы было где рисовать --- */
await page.evaluate(() => window.__viewer.sketchMode.view.zoom(2.5));
await page.waitForTimeout(300);
const geo = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys) };
});
const BASE = { x: geo.x0 - 900, y: geo.y0 + 200 };

/* ============ 1. дуга по трём точкам ============ */
await setTool('arc', 'arc3pt');
await page.waitForTimeout(250);
await clickM(BASE.x, BASE.y);                 // начало
await clickM(BASE.x + 100, BASE.y + 100);     // вершина
await clickM(BASE.x + 200, BASE.y);           // конец
await page.waitForTimeout(300);

const arcId = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const arcs = s.entities.filter(e => e.type === 'arc');
  return arcs.length ? arcs[arcs.length - 1].id : null;
});
check('дуга по трём точкам построена', arcId != null, 'id=' + arcId);

const a0 = await arcOf(arcId);
check('у дуги есть точка-вершина', !!a0 && a0.apexId != null, JSON.stringify(a0 && a0.apex));
check('вершина лежит на дуге', !!a0 && Math.abs(Math.hypot(a0.apex.x - a0.c.x, a0.apex.y - a0.c.y) - a0.r) < 1e-6,
  a0 ? `|apex-c|=${Math.hypot(a0.apex.x - a0.c.x, a0.apex.y - a0.c.y).toFixed(3)} r=${a0.r}` : '');

/* ============ 2. ручка «центр» стала ручкой вершины ============ */
await setTool('select');
await page.evaluate(id => window.__viewer.sketchMode.setSelection([id]), arcId);
await page.waitForTimeout(250);
let gs = await grips();
const gApex = gs.find(g => g.kind === 'apex');
const gCenter = gs.find(g => g.kind === 'center');
check('у дуги есть ручка вершины', !!gApex, gs.map(g => g.kind).join(','));
check('ручки центра у дуги больше нет', !gCenter, gs.map(g => g.kind).join(','));
check('ручка вершины стоит на дуге (в вершине, а не в центре)',
  !!gApex && Math.abs(gApex.x - a0.apex.x) < 1e-6 && Math.abs(gApex.y - a0.apex.y) < 1e-6,
  gApex ? `${gApex.x.toFixed(2)},${gApex.y.toFixed(2)}` : '');

/* ============ 3. перетаскивание вершины ============ */
const upTarget = { x: BASE.x + 100, y: BASE.y + 160 };
await dragTo(gApex, upTarget);
const a1 = await arcOf(arcId);
check('концы дуги остались на месте',
  !!a1 && Math.abs(a1.p1.x - a0.p1.x) < 1e-6 && Math.abs(a1.p1.y - a0.p1.y) < 1e-6
  && Math.abs(a1.p2.x - a0.p2.x) < 1e-6 && Math.abs(a1.p2.y - a0.p2.y) < 1e-6,
  a1 ? `p1 ${a1.p1.x.toFixed(2)},${a1.p1.y.toFixed(2)} / p2 ${a1.p2.x.toFixed(2)},${a1.p2.y.toFixed(2)}` : '');
check('вершина переехала на новое место',
  !!a1 && Math.abs(a1.apex.x - upTarget.x) < 2 && Math.abs(a1.apex.y - upTarget.y) < 2,
  a1 ? `apex ${a1.apex.x.toFixed(2)},${a1.apex.y.toFixed(2)}` : '');
check('центр и радиус пересчитаны',
  !!a1 && (Math.abs(a1.c.x - a0.c.x) > 0.5 || Math.abs(a1.c.y - a0.c.y) > 0.5),
  a1 ? `c ${a0.c.x.toFixed(2)},${a0.c.y.toFixed(2)} → ${a1.c.x.toFixed(2)},${a1.c.y.toFixed(2)}` : '');
check('вершина по-прежнему на дуге',
  !!a1 && Math.abs(Math.hypot(a1.apex.x - a1.c.x, a1.apex.y - a1.c.y) - a1.r) < 1e-6,
  a1 ? `|apex-c|=${Math.hypot(a1.apex.x - a1.c.x, a1.apex.y - a1.c.y).toFixed(3)} r=${a1.r}` : '');
/* Производные дуги (c/r/dir) = arcThrough3 от трёх точек (production-модуль). */
const g3 = a1 ? arcThrough3(a1.p1, a1.apex, a1.p2) : null;
check('центр/радиус/направление — производные от трёх точек',
  !!g3 && Math.abs(g3.c.x - a1.c.x) < 1e-6 && Math.abs(g3.c.y - a1.c.y) < 1e-6
  && Math.abs(g3.r - a1.r) < 1e-6 && g3.dir === a1.dir,
  g3 ? `c ${g3.c.x.toFixed(2)},${g3.c.y.toFixed(2)} r=${g3.r.toFixed(2)} dir=${g3.dir}` : '');

/* ============ 4. инверсия: вершина за хордой ============ */
gs = await grips();
const gApex2 = gs.find(g => g.kind === 'apex');
const downTarget = { x: BASE.x + 100, y: BASE.y - 120 };
await dragTo(gApex2, downTarget);
const a2 = await arcOf(arcId);
check('после перехода за хорду обход перевернулся',
  !!a2 && a2.dir !== a1.dir,
  a2 ? `dir ${a1.dir} → ${a2.dir}` : '');
check('дуга перешла в противоположную четверть (по другую сторону хорды)',
  !!a2 && a2.mid && a2.mid.y < BASE.y - 1,
  a2 ? `середина дуги y=${a2.mid.y.toFixed(2)} (хорда y=${BASE.y.toFixed(2)})` : '');
check('концы дуги по-прежнему на месте',
  !!a2 && Math.abs(a2.p1.x - a0.p1.x) < 1e-6 && Math.abs(a2.p1.y - a0.p1.y) < 1e-6
  && Math.abs(a2.p2.x - a0.p2.x) < 1e-6 && Math.abs(a2.p2.y - a0.p2.y) < 1e-6,
  a2 ? `p1 ${a2.p1.x.toFixed(2)},${a2.p1.y.toFixed(2)}` : '');
check('вершина на дуге после инверсии',
  !!a2 && Math.abs(Math.hypot(a2.apex.x - a2.c.x, a2.apex.y - a2.c.y) - a2.r) < 1e-6,
  a2 ? `|apex-c|=${Math.hypot(a2.apex.x - a2.c.x, a2.apex.y - a2.c.y).toFixed(3)} r=${a2.r}` : '');

/* ============ 5. ручка радиуса не уводит вершину с дуги ============ */
gs = await grips();
const gMid = gs.find(g => g.kind === 'mid');
check('у дуги есть ручка радиуса', !!gMid, gs.map(g => g.kind).join(','));
if (gMid) {
  const c = a2.c;
  const dx = gMid.x - c.x, dy = gMid.y - c.y, len = Math.hypot(dx, dy) || 1;
  const target = { x: c.x + dx / len * (len + 40), y: c.y + dy / len * (len + 40) };
  const angBefore = Math.atan2(a2.p1.y - c.y, a2.p1.x - c.x);
  await dragTo(gMid, target);
  const a3 = await arcOf(arcId);
  check('ручка радиуса увеличила радиус',
    !!a3 && a3.r > a2.r + 20, a3 ? `r ${a2.r.toFixed(2)} → ${a3.r.toFixed(2)}` : '');
  check('центр дуги на месте', !!a3 && Math.abs(a3.c.x - c.x) < 1e-6 && Math.abs(a3.c.y - c.y) < 1e-6,
    a3 ? `c ${a3.c.x.toFixed(2)},${a3.c.y.toFixed(2)}` : '');
  check('угол конца дуги сохранился (solidcraft ArcRadius)',
    !!a3 && Math.abs(Math.atan2(a3.p1.y - a3.c.y, a3.p1.x - a3.c.x) - angBefore) < 1e-4, '');
  check('вершина осталась на дуге после смены радиуса',
    !!a3 && Math.abs(Math.hypot(a3.apex.x - a3.c.x, a3.apex.y - a3.c.y) - a3.r) < 1e-6,
    a3 ? `|apex-c|=${Math.hypot(a3.apex.x - a3.c.x, a3.apex.y - a3.c.y).toFixed(3)} r=${a3.r}` : '');
}

/* ============ 5б. ПЕРЕНОС КОНЦА: второй конец не едет (жалоба G) ============ */
/* Жалоба: «Арки редактируются неверно. Например двигаем одну точку, другая
   не должна двигаться зависимо от неё». У дуги с вершиной строки решателя нет:
   её параметры — начало, вершина, конец, а центр/радиус/направление выводятся
   из трёх точек. Поэтому перенос конца не тянет за собой второй конец. */
await page.evaluate(id => window.__viewer.sketchMode.setSelection([id]), arcId);
await page.waitForTimeout(250);
const gsEnd = await grips();
const p2Id = await page.evaluate(id => {
  const s = window.__viewer.sketchMode.sketch;
  const e = s.entities.find(x => x.id === id);
  return e ? e.p2 : null;
}, arcId);
const gEnd = gsEnd.find(g => g.kind === 'end' && g.ptId === p2Id);
check('у дуги есть ручка конца', !!gEnd, gsEnd.map(g => g.kind + ':' + g.ptId).join(','));
if (gEnd) {
  const a4 = await arcOf(arcId);
  const endTarget = { x: a4.p2.x + 90, y: a4.p2.y - 60 };
  await showBox(boxOf([a4.p1, a4.p2, a4.apex, a4.c, endTarget]));
  await page.waitForTimeout(250);
  await dragTo(gEnd, endTarget);
  const a5 = await arcOf(arcId);
  check('перенос конца: второй конец на месте',
    !!a5 && Math.abs(a5.p1.x - a4.p1.x) < 0.01 && Math.abs(a5.p1.y - a4.p1.y) < 0.01,
    a5 ? `p1 ${a4.p1.x.toFixed(2)},${a4.p1.y.toFixed(2)} → ${a5.p1.x.toFixed(2)},${a5.p1.y.toFixed(2)}` : '');
  check('перенос конца: вершина на месте',
    !!a5 && Math.abs(a5.apex.x - a4.apex.x) < 0.01 && Math.abs(a5.apex.y - a4.apex.y) < 0.01,
    a5 ? `apex ${a4.apex.x.toFixed(2)},${a4.apex.y.toFixed(2)} → ${a5.apex.x.toFixed(2)},${a5.apex.y.toFixed(2)}` : '');
  check('перенос конца: конец дошёл до цели',
    !!a5 && Math.abs(a5.p2.x - endTarget.x) < 2 && Math.abs(a5.p2.y - endTarget.y) < 2,
    a5 ? `p2 ${a5.p2.x.toFixed(2)},${a5.p2.y.toFixed(2)}` : '');
  const g5 = a5 ? arcThrough3(a5.p1, a5.apex, a5.p2) : null;
  check('перенос конца: центр/радиус/направление — производные от трёх точек',
    !!g5 && Math.abs(g5.c.x - a5.c.x) < 1e-6 && Math.abs(g5.c.y - a5.c.y) < 1e-6
    && Math.abs(g5.r - a5.r) < 1e-6 && g5.dir === a5.dir,
    g5 ? `c ${g5.c.x.toFixed(2)},${g5.c.y.toFixed(2)} r=${g5.r.toFixed(2)} dir=${g5.dir}` : '');
  check('перенос конца: вершина на дуге',
    !!a5 && Math.abs(Math.hypot(a5.apex.x - a5.c.x, a5.apex.y - a5.c.y) - a5.r) < 1e-6,
    a5 ? `|apex-c|=${Math.hypot(a5.apex.x - a5.c.x, a5.apex.y - a5.c.y).toFixed(3)} r=${a5.r}` : '');
}

check('нет ошибок страницы', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

/* ============ 6. ВЫРОЖДЕННОСТЬ: вершина на хорде (F2) ============ */
/* Вершина на хорде — дуга не определена (arcThrough3 → null). Точка двигаться
   НЕ должна (иначе она окажется вне дуги), дуга — остаться прежней, а
   пользователь должен получить сообщение. Вырожденность достигается
   перетаскиванием вершины на КОНЕЦ дуги: конец лежит на хорде, а мышь
   (шаг — пиксель) в «точную» хорду не попадёт, но конец притягивается
   привязкой. */
await setTool('arc', 'arc3pt');
await page.waitForTimeout(250);
await clickM(BASE.x - 400, BASE.y + 300);        // начало
await clickM(BASE.x - 300, BASE.y + 400);        // вершина
await clickM(BASE.x - 200, BASE.y + 300);        // конец
await page.waitForTimeout(300);
const arcIdDeg = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const arcs = s.entities.filter(e => e.type === 'arc');
  return arcs.length ? arcs[arcs.length - 1].id : null;
});
const d0 = await arcOf(arcIdDeg);
await setTool('select');
await page.evaluate(id => window.__viewer.sketchMode.setSelection([id]), arcIdDeg);
await page.waitForTimeout(250);
const gsDeg = await grips();
const gDeg = gsDeg.find(g => g.kind === 'apex');
check('дуга для проверки вырожденности: ручка вершины есть', !!gDeg, gsDeg.map(g => g.kind).join(','));
await showBox(boxOf([d0.p1, d0.p2, d0.apex, d0.c]));
await page.waitForTimeout(250);
await dragToOnce(gDeg, d0.p1);                // вершина на конец дуги (он на хорде)
const d1 = await arcOf(arcIdDeg);
check('вершина на хорде: дуга не изменилась',
  !!d1 && Math.abs(d1.c.x - d0.c.x) < 1e-9 && Math.abs(d1.c.y - d0.c.y) < 1e-9
  && Math.abs(d1.r - d0.r) < 1e-9 && d1.dir === d0.dir,
  d1 ? `c ${d0.c.x.toFixed(2)},${d0.c.y.toFixed(2)} → ${d1.c.x.toFixed(2)},${d1.c.y.toFixed(2)}, r ${d0.r.toFixed(2)} → ${d1.r.toFixed(2)}` : '');
check('вершина на хорде: вершина не уехала на хорду',
  !!d1 && Math.abs(d1.apex.x - d0.apex.x) < 1e-9 && Math.abs(d1.apex.y - d0.apex.y) < 1e-9,
  d1 ? `apex ${d0.apex.x.toFixed(2)},${d0.apex.y.toFixed(2)} → ${d1.apex.x.toFixed(2)},${d1.apex.y.toFixed(2)}` : '');
const msgDeg = await page.evaluate(() => {
  const el = document.querySelector('.rcad-cmd-msg');
  return el ? (el.textContent || '') : '';
});
check('вершина на хорде: сообщение пользователю', /хорд/i.test(msgDeg), 'в канале: «' + msgDeg + '»');

/* ============ 7. ВЕРШИНА ПОСЛЕ РАСЧЁТА С КАСАТЕЛЬНЫМИ (F3) ============ */
/* Скруглённый прямоугольник: у его дуг есть касательные ограничения
   (tangentLineCircle × 8), контур замкнут — при правке решатель сдвигает
   САМИ дуги. Тогда вершины (их решатель не знает) «стареют» — инвариант
   «вершина на дуге» ломается. Проверяем его после перетаскивания вершины. */
const idsBeforeRR = await page.evaluate(() => window.__viewer.sketchMode.sketch.entities.map(e => e.id));
/* Кадр после предыдущих разделов сдвинут — вернём обзор, иначе клики
   (мировые координаты) уйдут за холст и прямоугольник не создастся. */
await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
await page.waitForTimeout(300);
await setTool('rect', 'rectRounded');
await page.waitForTimeout(300);
await clickM(BASE.x + 300, BASE.y + 300);
await clickM(BASE.x + 700, BASE.y + 600);
await page.waitForTimeout(300);
const inpR = await page.$('.rcad-cmd-in');
if (inpR) { await inpR.fill('30'); await inpR.press('Enter'); }
await page.waitForTimeout(600);
/* Дуги, созданные прямоугольником (новые сущности). */
const rrArcs = await page.evaluate(before => {
  const s = window.__viewer.sketchMode.sketch;
  const p = q => s.points.find(z => z.id === q);
  const set = new Set(before);
  return s.entities.filter(e => !set.has(e.id) && e.type === 'arc').map(e => {
    const c = p(e.c);
    const ap = e.meta && e.meta.apex != null ? p(e.meta.apex) : null;
    return {
      id: e.id,
      hasApex: !!(e.meta && e.meta.apex != null),
      d: c && ap ? Math.hypot(ap.x - c.x, ap.y - c.y) : null,
      r: e.r
    };
  });
}, idsBeforeRR);
check('скруглённый прямоугольник: 4 дуги с точкой-вершиной',
  rrArcs.length === 4 && rrArcs.every(a => a.hasApex),
  'дуг: ' + rrArcs.length + ', с вершиной: ' + rrArcs.filter(a => a.hasApex).length);
const rrArcId = rrArcs.length ? rrArcs[rrArcs.length - 1].id : null;
if (rrArcId != null) {
  const s0 = await arcOf(rrArcId);
  await setTool('select');
  await page.evaluate(id => window.__viewer.sketchMode.setSelection([id]), rrArcId);
  await page.waitForTimeout(250);
  const gsRR = await grips();
  const gRR = gsRR.find(g => g.kind === 'apex');
  check('скруглённый прямоугольник: у дуги есть ручка вершины', !!gRR, gsRR.map(g => g.kind).join(','));
  const awayRR = {
    x: s0.c.x + (s0.apex.x - s0.c.x) * 1.5,
    y: s0.c.y + (s0.apex.y - s0.c.y) * 1.5
  };
  await showBox(boxOf([s0.p1, s0.p2, s0.apex, s0.c, awayRR]));
  await page.waitForTimeout(250);
  await dragTo(gRR, awayRR);
}
/* Инвариант «вершина на дуге» — у ВСЕХ дуг прямоугольника: решатель после
   правки сдвигает не только перетаскиваемую дугу, но и соседние
   (касательные ограничения) — их вершины тоже «стареют». */
const rrArcs2 = await page.evaluate(before => {
  const s = window.__viewer.sketchMode.sketch;
  const p = q => s.points.find(z => z.id === q);
  const set = new Set(before);
  return s.entities.filter(e => !set.has(e.id) && e.type === 'arc').map(e => {
    const c = p(e.c);
    const ap = e.meta && e.meta.apex != null ? p(e.meta.apex) : null;
    return {
      id: e.id,
      d: c && ap ? Math.hypot(ap.x - c.x, ap.y - c.y) : null,
      r: e.r
    };
  });
}, idsBeforeRR);
check('после расчёта вершина осталась на дуге',
  rrArcs2.length === 4 && rrArcs2.every(a => a.d != null && Math.abs(a.d - a.r) < 1e-6),
  rrArcs2.map(a => `d=${a.d == null ? '—' : a.d.toFixed(6)} r=${a.r.toFixed(6)}`).join(' | '));

/* ============ 8. дуга КОНТУРА детали (читается из Базиса) ============ */
/* Панель MEBCOM1221 (uid 1076): в контуре детали две дуги (четверти R20).
   Это те дуги, которые пользователь видит и правит в модели. */
const URL2 = URL_.split('?')[0] + '?sample=MEBCOM1221.model.xml&sketch=1076&face=top';
const page2 = await browser.newPage({ viewport: { width: 1600, height: 950 } });
page2.on('pageerror', e => pageErrors.push('контур: ' + (e.stack || e.message).split('\n')[0]));
await page2.goto(URL2, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page2.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page2.waitForTimeout(800);

const proj2 = (x, y) => page2.evaluate(([x, y]) => window.__viewer.sketchMode.view.project({ x, y }), [x, y]);
const grips2 = () => page2.evaluate(() => window.__viewer.sketchMode.grips().map(g => ({
  kind: g.kind, key: g.key, x: g.x, y: g.y, ptId: g.ptId
})));
const arcOf2 = async id => {
  const raw = await page2.evaluate(id => {
    const s = window.__viewer.sketchMode.sketch;
    const e = s.entities.find(x => x.id === id);
    if (!e) return null;
    const p = q => s.points.find(z => z.id === q);
    const c = p(e.c), a = p(e.p1), b = p(e.p2), ap = e.meta && e.meta.apex != null ? p(e.meta.apex) : null;
    return {
      c: c ? { x: c.x, y: c.y } : null,
      p1: a ? { x: a.x, y: a.y } : null,
      p2: b ? { x: b.x, y: b.y } : null,
      apex: ap ? { x: ap.x, y: ap.y } : null,
      apexId: e.meta && e.meta.apex != null ? e.meta.apex : null,
      loop: e.meta && e.meta.loop, r: e.r, dir: e.dir,
    };
  }, id);
  if (!raw) return null;
  const mid = (raw.c && raw.p1 && raw.p2) ? arcMidPoint(raw.c, raw.p1, raw.p2, raw.dir) : null;
  return { ...raw, mid };
};
const drag2 = async (from, to) => {
  const a = await proj2(from.x, from.y);
  const b = await proj2(to.x, to.y);
  await page2.mouse.move(a.x, a.y);
  await page2.mouse.down();
  await page2.mouse.move(b.x, b.y, { steps: 12 });
  await page2.waitForTimeout(120);
  await page2.mouse.move(b.x, b.y);
  await page2.waitForTimeout(80);
  await page2.mouse.up();
  await page2.waitForTimeout(320);
};
/** Показать габарит (мм) — страница 2. */
const showBox2 = box => page2.evaluate(b => window.__viewer.sketchMode.view.showBox(b), box);

const arcId2 = await page2.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const a = s.entities.find(e => e.type === 'arc' && e.meta && e.meta.loop === 0 && e.meta.apex != null);
  return a ? a.id : null;
});
check('дуга контура детали получила точку-вершину', arcId2 != null, 'id=' + arcId2);

if (arcId2 != null) {
  const b0 = await arcOf2(arcId2);
  check('вершина дуги контура лежит на дуге',
    !!b0 && Math.abs(Math.hypot(b0.apex.x - b0.c.x, b0.apex.y - b0.c.y) - b0.r) < 1e-6,
    b0 ? `|apex-c|=${Math.hypot(b0.apex.x - b0.c.x, b0.apex.y - b0.c.y).toFixed(3)} r=${b0.r}` : '');

  await page2.evaluate(() => window.__viewer.sketchMode.setTool('select'));
  await page2.evaluate(id => window.__viewer.sketchMode.setSelection([id]), arcId2);
  await page2.waitForTimeout(250);
  const gs2 = await grips2();
  const gA = gs2.find(g => g.kind === 'apex');
  check('у дуги контура ручка «центр» стала ручкой вершины',
    !!gA && !gs2.find(g => g.kind === 'center'), gs2.map(g => g.kind).join(','));
  check('ручка вершины стоит в вершине дуги',
    !!gA && Math.abs(gA.x - b0.apex.x) < 1e-6 && Math.abs(gA.y - b0.apex.y) < 1e-6,
    gA ? `${gA.x.toFixed(2)},${gA.y.toFixed(2)}` : '');

  /* РУЧКА РАДИУСА у свежей дуги контура: вершина = середина дуги, поэтому ручка
     радиуса уехала на противоположную точку окружности (иначе ручки
     перекрывались бы). Тянем её: радиус растёт, центр стоит, вершина остаётся
     на дуге. */
  const gs3 = await grips2();
  const gMid2 = gs3.find(g => g.kind === 'mid');
  check('у дуги контура есть ручка радиуса', !!gMid2, gs3.map(g => g.kind).join(','));
  check('ручка радиуса у дуги контура не совпадает с вершиной',
    !!gMid2 && !!gA && Math.hypot(gMid2.x - gA.x, gMid2.y - gA.y) > 1e-6,
    gMid2 && gA ? `mid ${gMid2.x.toFixed(2)},${gMid2.y.toFixed(2)} / apex ${gA.x.toFixed(2)},${gA.y.toFixed(2)}` : '');
  if (gMid2) {
    const cc = b0.c;
    const dx = gMid2.x - cc.x, dy = gMid2.y - cc.y, len = Math.hypot(dx, dy) || 1;
    const target = { x: cc.x + dx / len * (len + 10), y: cc.y + dy / len * (len + 10) };
    /* Ручка радиуса стоит на противоположной точке окружности — она ВНЕ габарита
       выделения, а цель перетаскивания — тем более. Кадрируем вручную (showBox). */
    await showBox2(boxOf([b0.p1, b0.p2, b0.apex, gMid2, target]));
    await page2.waitForTimeout(250);
    await drag2(gMid2, target);
    const bR = await arcOf2(arcId2);
    check('ручка радиуса у дуги контура: радиус вырос',
      !!bR && bR.r > b0.r + 5, bR ? `r ${b0.r.toFixed(2)} → ${bR.r.toFixed(2)}` : '');
    check('ручка радиуса у дуги контура: центр на месте',
      !!bR && Math.abs(bR.c.x - cc.x) < 1e-6 && Math.abs(bR.c.y - cc.y) < 1e-6,
      bR ? `c ${bR.c.x.toFixed(2)},${bR.c.y.toFixed(2)}` : '');
    check('ручка радиуса у дуги контура: вершина осталась на дуге',
      !!bR && Math.abs(Math.hypot(bR.apex.x - bR.c.x, bR.apex.y - bR.c.y) - bR.r) < 1e-6,
      bR ? `|apex-c|=${Math.hypot(bR.apex.x - bR.c.x, bR.apex.y - bR.c.y).toFixed(3)} r=${bR.r}` : '');
  }

  const gA2 = (await grips2()).find(g => g.kind === 'apex');
  const b0b = await arcOf2(arcId2);
  // тянем вершину наружу (от центра) — концы должны остаться на месте
  const away = { x: b0b.c.x + (b0b.apex.x - b0b.c.x) * 1.8, y: b0b.c.y + (b0b.apex.y - b0b.c.y) * 1.8 };
  await showBox2(boxOf([b0b.p1, b0b.p2, b0b.apex, gA2, away]));
  await page2.waitForTimeout(250);
  await drag2(gA2, away);
  const b1 = await arcOf2(arcId2);
  check('перетаскивание вершины у дуги контура: концы на месте',
    !!b1 && Math.abs(b1.p1.x - b0b.p1.x) < 1e-6 && Math.abs(b1.p1.y - b0b.p1.y) < 1e-6
    && Math.abs(b1.p2.x - b0b.p2.x) < 1e-6 && Math.abs(b1.p2.y - b0b.p2.y) < 1e-6,
    b1 ? `p1 ${b1.p1.x.toFixed(2)},${b1.p1.y.toFixed(2)} / p2 ${b1.p2.x.toFixed(2)},${b1.p2.y.toFixed(2)}` : '');
  check('перетаскивание вершины у дуги контура: центр и радиус пересчитаны',
    !!b1 && (Math.abs(b1.c.x - b0b.c.x) > 0.01 || Math.abs(b1.c.y - b0b.c.y) > 0.01),
    b1 ? `c ${b0b.c.x.toFixed(2)},${b0b.c.y.toFixed(2)} → ${b1.c.x.toFixed(2)},${b1.c.y.toFixed(2)}` : '');
  check('перетаскивание вершины у дуги контура: вершина на дуге',
    !!b1 && Math.abs(Math.hypot(b1.apex.x - b1.c.x, b1.apex.y - b1.c.y) - b1.r) < 1e-6,
    b1 ? `|apex-c|=${Math.hypot(b1.apex.x - b1.c.x, b1.apex.y - b1.c.y).toFixed(3)} r=${b1.r} apex ${b1.apex.x.toFixed(2)},${b1.apex.y.toFixed(2)}` : '');

  // инверсия: тянем вершину ЗА хорду (на другую сторону от центра)
  const gA3 = (await grips2()).find(g => g.kind === 'apex');
  const chordMid = { x: (b1.p1.x + b1.p2.x) / 2, y: (b1.p1.y + b1.p2.y) / 2 };
  /* Точка ЗА хордой — строго ПЕРПЕНДИКУЛЯРНО хорде. По направлению хорды
     тройка вырождается (точка попадает на прямую p1–p2) — окружности нет. */
  const cdx = b1.p2.x - b1.p1.x, cdy = b1.p2.y - b1.p1.y;
  const cl = Math.hypot(cdx, cdy) || 1;
  let nx = -cdy / cl, ny = cdx / cl;
  const side = (b1.c.x - chordMid.x) * nx + (b1.c.y - chordMid.y) * ny;
  if (side > 0) { nx = -nx; ny = -ny; }        // перпендикуляр — ОТ центра
  const dChord = Math.abs(side) || 1;
  const flip = { x: chordMid.x + nx * dChord * 1.5, y: chordMid.y + ny * dChord * 1.5 };
  await showBox2(boxOf([b1.p1, b1.p2, b1.apex, gA3, flip]));
  await page2.waitForTimeout(250);
  await drag2(gA3, flip);
  const b2 = await arcOf2(arcId2);
  check('инверсия у дуги контура: обход перевернулся', !!b2 && b2.dir !== b1.dir,
    b2 ? `dir ${b1.dir} → ${b2.dir}` : '');
  check('инверсия у дуги контура: дуга перешла за хорду',
    !!b2 && b2.mid && (b2.mid.y - chordMid.y) * (b1.mid.y - chordMid.y) < 0,
    b2 ? `середина дуги y=${b2.mid.y.toFixed(2)} (хорда y=${chordMid.y.toFixed(2)})` : '');
}
await page2.close();

/* ============ 9. ТИП ЛИНИИ → МЕТА ДУГИ (связка curveMeta() → arcMeta) ============ */
/* Тип линии («вспомогательная») и вершина — НЕЗАВИСИМЫЕ свойства дуги:
   обычная дуга — без aux, но с вершиной; дуга типа «вспомогательная» —
   с aux И с вершиной. Если в ui.js перестать подмешивать тип линии
   (M.arcMeta(null, apex)), проверка обязана упасть. */
const P9 = { x: BASE.x - 1800, y: BASE.y };
await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
await page.waitForTimeout(300);
/* Кадрируем поле под дуги — после showBox клики (мировые координаты) не уходят
   за холст. */
await showBox({ x0: P9.x - 300, y0: P9.y - 300, x1: P9.x + 900, y1: P9.y + 400 });
await page.waitForTimeout(300);
const typeTexts = await page.evaluate(() => Array.from(
  document.querySelectorAll('.rcad-skoptions .rcad-skopt-type .rcad-skopt-btn')
).map(b => (b.textContent || '').trim()));
const auxIdx = typeTexts.findIndex(t => /вспомогат/i.test(t));
check('карточка: есть кнопка типа линии «вспомогательная»', auxIdx >= 0, typeTexts.join(', '));
/** Мета сущности: тип линии (aux) и вершина (apex). */
const metaOf = async id => page.evaluate(id => {
  const s = window.__viewer.sketchMode.sketch;
  const e = s.entities.find(x => x.id === id);
  return e ? { aux: e.meta ? e.meta.aux : undefined, apex: e.meta ? e.meta.apex : null } : null;
}, id);
/** id последней дуги скетча. */
const lastArcId = () => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const arcs = s.entities.filter(e => e.type === 'arc');
  return arcs.length ? arcs[arcs.length - 1].id : null;
});
/* 1) обычная дуга: тип линии обычный → aux нет, вершина есть. */
await setTool('arc', 'arc3pt');
await page.waitForTimeout(250);
await clickM(P9.x, P9.y);                  // начало
await clickM(P9.x + 100, P9.y + 100);      // вершина
await clickM(P9.x + 200, P9.y);            // конец
await page.waitForTimeout(300);
const idOrd = await lastArcId();
const mOrd = await metaOf(idOrd);
check('обычная дуга: тип линии не подмешан (aux нет), вершина задана',
  !!mOrd && mOrd.aux === undefined && mOrd.apex != null, JSON.stringify(mOrd));
/* 2) переключаем тип линии на «вспомогательная» (инструмент при этом НЕ
   сбрасывается) и рисуем вторую дугу. */
if (auxIdx >= 0) {
  await page.evaluate(i => document.querySelectorAll(
    '.rcad-skoptions .rcad-skopt-type .rcad-skopt-btn')[i].click(), auxIdx);
  await page.waitForTimeout(300);
  await clickM(P9.x + 400, P9.y);            // начало
  await clickM(P9.x + 500, P9.y + 100);      // вершина
  await clickM(P9.x + 600, P9.y);            // конец
  await page.waitForTimeout(300);
  const idAux = await lastArcId();
  const mAux = await metaOf(idAux);
  check('дуга типа «вспомогательная»: meta.aux === true И вершина задана',
    !!mAux && mAux.aux === true && mAux.apex != null, JSON.stringify(mAux));
  /* Возврат типа линии — дальше тесты не должны зависеть от него. */
  const normIdx = typeTexts.findIndex(t => /обычн/i.test(t));
  if (normIdx >= 0) {
    await page.evaluate(i => document.querySelectorAll(
      '.rcad-skoptions .rcad-skopt-type .rcad-skopt-btn')[i].click(), normIdx);
    await page.waitForTimeout(200);
  }
}
await setTool('select');

check('нет ошибок страницы (в т.ч. контура)', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

await browser.close();
console.log('\nИТОГО: ' + pass + ' ok, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
