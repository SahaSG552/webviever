/**
 * E2E-проверка итерации 49, задача 3 — ПОСЕГМЕНТНОЕ выделение (Ctrl+Shift)
 * и перенос выбранных элементов курсором.
 *
 * Жалобы:
 *   «выделение элементов CTRL+SHIFT на чертеже может быть множественное, а
 *    сейчас я могу только один элемент выделить»;
 *   «после выделения элементов я хочу их переместить курсором, но выделяется
 *    и двигается вся единица».
 *
 * Проверяем:
 *   1. первый Ctrl+Shift-клик выделяет ОДИН элемент;
 *   2. второй Ctrl+Shift-клик по другому звену — ДВА (выбор множественный);
 *   3. повторный Ctrl+Shift по уже выбранному — снимает его;
 *   4. перенос курсором двигает ВЫБРАННЫЕ элементы, а не всю единицу
 *      (свободный конец невыбранного звена остаётся на месте);
 *   5. обычный клик по невыбранному элементу снова выделяет единицу;
 *   6. без ошибок страницы.
 *
 * Запуск:  node tools/sketch.selmulti.e2e.mjs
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

const proj = (x, y) => page.evaluate(([x, y]) => window.__viewer.sketchMode.view.project({ x, y }), [x, y]);
const clickM = async (x, y) => {
  const p = await proj(x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(160);
};
const pickTool = async id => {
  await page.click(`.rcad-palette button[data-id="${id}"]`);
  await page.waitForTimeout(220);
};
const sel = () => page.evaluate(() => ({
  ids: [...window.__viewer.sketchMode.selection],
  granular: !!window.__viewer.sketchMode.selGranular()
}));
/** Клик с Ctrl+Shift (модификаторы — через keyboard.down/up). */
const clickGranular = async (x, y) => {
  const p = await proj(x, y);
  await page.keyboard.down('Control');
  await page.keyboard.down('Shift');
  await page.mouse.click(p.x, p.y);
  await page.keyboard.up('Shift');
  await page.keyboard.up('Control');
  await page.waitForTimeout(220);
};
/** Три только что нарисованных звена (последние сущности скетча). */
const links = () => page.evaluate(() => {
  const sk = window.__viewer.sketchMode.sketch;
  return sk.entities.slice(-3).map(e => ({ id: e.id, type: e.type, p1: e.p1, p2: e.p2 }));
});
/** Точка звена: t=0 — начало, t=1 — конец (в model-координатах). */
const at = (l, t) => page.evaluate(([l, t]) => {
  const sk = window.__viewer.sketchMode.sketch;
  const a = sk.points.find(p => p.id === l.p1), b = sk.points.find(p => p.id === l.p2);
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}, [l, t]);
/** Координаты точек скетча по id. */
const pointsOf = ids => page.evaluate((ids) => {
  const sk = window.__viewer.sketchMode.sketch;
  const out = {};
  for (const id of ids) {
    const p = sk.points.find(q => q.id === id);
    if (p) out[id] = { x: +p.x.toFixed(3), y: +p.y.toFixed(3) };
  }
  return out;
}, ids);

/* ── рисуем цепочку из трёх крупных звеньев (свободная геометрия) ───── */
await page.evaluate(() => window.__viewer.sketchMode.view.zoom(2.0));
await page.waitForTimeout(300);
const geo = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys) };
});
const B = { x: geo.x0 - 1200, y: geo.y0 + 200 };
const L = 2500;                                   // крупное звено: 25 % — далеко от ручек
await pickTool('line');
await clickM(B.x, B.y);
await clickM(B.x + L, B.y);
await pickTool('line');
await clickM(B.x + L, B.y);
await clickM(B.x + L, B.y + L);
await pickTool('line');
await clickM(B.x + L, B.y + L);
await clickM(B.x + 2 * L, B.y + L);
await page.waitForTimeout(300);

const lk = await links();
check('нарисованы три звена', lk.length === 3 && lk.every(l => l.type === 'line'), JSON.stringify(lk));
if (lk.length !== 3) { console.log('итог: ' + pass + ' ok / ' + fail + ' FAIL'); await browser.close(); process.exit(1); }
const [A1, A2, A3] = lk;

await pickTool('select');

/* 1. первый Ctrl+Shift — один элемент */
await clickGranular((await at(A1, 0.25)).x, (await at(A1, 0.25)).y);
const s1 = await sel();
check('1. первый Ctrl+Shift выделяет один элемент', s1.ids.length === 1, 'выделено: ' + s1.ids.length);

/* 2. второй Ctrl+Shift по другому звену — два элемента */
await clickGranular((await at(A2, 0.25)).x, (await at(A2, 0.25)).y);
const s2 = await sel();
check('2. второй Ctrl+Shift добавляет элемент (выбор множественный)', s2.ids.length === 2,
  'выделено: ' + s2.ids.length + ' [' + s2.ids.join(',') + ']');

/* 3. перенос курсором двигает ВЫБРАННЫЕ элементы (сразу после выбора —
      иначе два клика подряд в одной точке мешают жесту) */
const idsSel = s2.ids;
await page.evaluate(() => { window.__viewer.sketchMode.sketch.__mark = 'исходный'; });
const ptBefore = await pointsOf([...new Set(lk.flatMap(l => [l.p1, l.p2]))]);
const body = await at(A1, 0.25);
const p0 = await proj(body.x, body.y);
await page.mouse.move(p0.x, p0.y);
await page.mouse.down();
await page.waitForTimeout(150);
await page.mouse.move(p0.x + 90, p0.y + 60, { steps: 10 });
await page.waitForTimeout(150);
await page.mouse.up();
await page.waitForTimeout(400);
const ptAfter = await pointsOf(Object.keys(ptBefore).map(Number));
const moved = id => {
  const a = ptBefore[String(id)], b = ptAfter[String(id)];
  return !!(a && b && (Math.abs(a.x - b.x) > 0.5 || Math.abs(a.y - b.y) > 0.5));
};
const selPts = lk.filter(l => idsSel.includes(l.id)).flatMap(l => [l.p1, l.p2]);
const unselFree = lk.filter(l => !idsSel.includes(l.id)).flatMap(l => {
  const shared = lk.filter(x => idsSel.includes(x.id)).flatMap(x => [x.p1, x.p2]);
  return [l.p1, l.p2].filter(id => !shared.includes(id));
});
check('3.1 перенос сдвинул точки выбранных элементов', selPts.some(moved),
  'сдвинуто: ' + selPts.filter(moved).length + ' из ' + selPts.length);
check('3.2 свободный конец невыбранного звена остался на месте', unselFree.length > 0 && !unselFree.some(moved),
  'сдвинуто: ' + unselFree.filter(moved).length + ' из ' + unselFree.length);

/* 4. Ctrl+Shift по элементу — выбор снова один (вход в режим элементов) */
await clickGranular((await at(A1, 0.25)).x, (await at(A1, 0.25)).y);
const s3 = await sel();
check('4. Ctrl+Shift по элементу оставляет один элемент', s3.ids.length === 1, 'выделено: ' + s3.ids.length);

/* 5. следующий Ctrl+Shift по ДРУГОМУ элементу — снова два */
await clickGranular((await at(A2, 0.25)).x, (await at(A2, 0.25)).y);
const s4 = await sel();
check('5. следующий Ctrl+Shift по другому элементу даёт два', s4.ids.length === 2,
  'выделено: ' + s4.ids.length + ' [' + s4.ids.join(',') + ']');

/* 6. обычный клик по невыбранному элементу — снова единица */
await clickM((await at(A3, 0.75)).x, (await at(A3, 0.75)).y);
const s6 = await sel();
check('6. обычный клик выделяет единицу целиком', s6.ids.length === 3 && !s6.granular,
  'выделено: ' + s6.ids.length + ', посегментно: ' + s6.granular);

check('7. без ошибок страницы', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

console.log(`\nитог: ${pass} ok / ${fail} FAIL`);
await browser.close();
if (fail) process.exit(1);
