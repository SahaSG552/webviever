/**
 * E2E-проверка итерации 44 — ЕДИНИЦА выделения:
 *
 *   1. клик по звену нарисованной цепочки выделяет ВСЮ цепочку
 *      (по умолчанию выделяется сущность, а не отдельный элемент);
 *   2. Ctrl+Shift — посегментно: выделяется только этот элемент;
 *   3. mode.selUnits(): выделена ВСЯ единица — ключ единицы есть;
 *   4. mode.selUnits(): выделена ЧАСТЬ единицы — ключа нет;
 *   5. перетаскивание тела единицы двигает всю единицу;
 *   6. без ошибок страницы;
 *   7. при посегментном выделении (Ctrl+Shift) подсказки инструмента по
 *      рёбрам НЕТ — рёбра уже выбраны;
 *   8. при выделенной ЕДИНИЦЕ (контур детали) подсказка ЕСТЬ: «Ctrl+Shift».
 *
 * Запуск:  node tools/sketch.entityunit.e2e.mjs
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
  /* публичный API итерации 44: mode.selUnits() — функция */
  units: window.__viewer.sketchMode.selUnits ? [...window.__viewer.sketchMode.selUnits()] : []
}));

/* рабочее поле: отходим от детали, чтобы было где рисовать
   (как в tools/sketch.assign.e2e.mjs — zoom 2.5 + отход на 900 мм влево) */
await page.evaluate(() => window.__viewer.sketchMode.view.zoom(2.5));
await page.waitForTimeout(300);
const geo = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys) };
});
const BASE = { x: geo.x0 - 900, y: geo.y0 + 200 };

/* рисуем цепочку из двух отрезков */
await pickTool('line');
await clickM(BASE.x, BASE.y);
await clickM(BASE.x + 300, BASE.y);
await pickTool('line');
await clickM(BASE.x + 300, BASE.y);
await clickM(BASE.x + 300, BASE.y + 300);
await page.waitForTimeout(300);

/* элементы нарисованной цепочки (для проверок ниже): операция создаётся из неё */
const chainIds = await page.evaluate(() => window.__viewer.sketchMode.sketch.entities
  .filter(e => e.type === 'line' && !(e.meta && e.meta.role) && !(e.meta && e.meta.loop))
  .slice(-2).map(e => e.id));

/* клик по среднему звену — вся цепочка */
await pickTool('select');
await clickM(BASE.x + 150, BASE.y);
const s1 = await sel();
check('клик по звену выделяет всю цепочку', s1.ids.length === 2, 'выделено: ' + s1.ids.length);

/* Ctrl+Shift — отдельный элемент */
await page.keyboard.down('Control');
await page.keyboard.down('Shift');
const p2 = await proj(BASE.x + 150, BASE.y);
await page.mouse.click(p2.x, p2.y);
await page.keyboard.up('Shift');
await page.keyboard.up('Control');
await page.waitForTimeout(250);
const s2 = await sel();
check('Ctrl+Shift выделяет отдельный элемент', s2.ids.length === 1, 'выделено: ' + s2.ids.length);

/* 7) ПОСЕГМЕНТНОЕ выделение — подсказки нет (сначала: сообщение не должно
      содержать старую подсказку от предыдущих шагов) */
await page.keyboard.down('Control');
await page.keyboard.down('Shift');
const pg = await proj(BASE.x + 150, BASE.y);
await page.mouse.click(pg.x, pg.y);
await page.keyboard.up('Shift');
await page.keyboard.up('Control');
await page.waitForTimeout(250);
const msgBefore = await page.textContent('.rcad-cmd-msg').catch(() => '');
await page.click('.rcad-palette button[data-id="trim"]');
await page.waitForTimeout(300);
const msgAfter = await page.textContent('.rcad-cmd-msg').catch(() => '');
check('при посегментном выделении подсказки нет',
  !(msgBefore || '').includes('Ctrl+Shift') && !(msgAfter || '').includes('Ctrl+Shift'),
  (msgAfter || '').slice(0, 80));

/* 8) выделена ЕДИНИЦА (контур детали) — подсказка есть.
      Сообщение должно ИЗМЕНИТЬСЯ и содержать 'Ctrl+Shift'. */
await page.click('.rcad-palette button[data-id="select"]');
await page.waitForTimeout(200);
await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const s = m.sketch;
  const ids = s.entities.filter(e => e.meta && e.meta.loop === 0).map(e => e.id);
  m.setSelection(ids);
});
const msgB2 = await page.textContent('.rcad-cmd-msg').catch(() => '');
await page.click('.rcad-palette button[data-id="trim"]');
await page.waitForTimeout(300);
const msgA2 = await page.textContent('.rcad-cmd-msg').catch(() => '');
check('инструмент по рёбрам подсказывает посегментный выбор',
  (msgA2 || '').includes('Ctrl+Shift') && msgA2 !== msgB2,
  'стало: ' + (msgA2 || '').slice(0, 60));
await page.click('.rcad-palette button[data-id="select"]');
await page.waitForTimeout(200);

/* публичный API: вся единица выделена — ключ есть */
const unitAll = await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const s = m.sketch;
  const ids = s.entities.filter(e => e.meta && e.meta.loop === 0).map(e => e.id);
  if (!ids.length) return null;
  m.setSelection(ids);
  return { n: m.selection.length, units: m.selUnits() };
});
check('mode.selUnits(): выделена вся единица — ключ есть',
  unitAll && unitAll.units.indexOf('contour:0') >= 0, JSON.stringify(unitAll));

/* публичный API: выделена часть единицы — ключа нет */
const unitPart = await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const s = m.sketch;
  const one = s.entities.find(e => e.meta && e.meta.loop === 0);
  if (!one) return null;
  m.setSelection([one.id]);
  return { n: m.selection.length, units: m.selUnits() };
});
check('mode.selUnits(): выделена часть единицы — ключа нет',
  unitPart && unitPart.units.length === 0, JSON.stringify(unitPart));


/* ПЕРЕТАСКИВАНИЕ ТЕЛА ЕДИНИЦЫ: тянем звено цепочки — едет ВСЯ цепочка */
const farId = await page.evaluate(([x, y]) => {
  const s = window.__viewer.sketchMode.sketch;
  const p = s.points.find(q => Math.abs(q.x - x) < 0.5 && Math.abs(q.y - y) < 0.5);
  return p ? p.id : null;
}, [BASE.x + 300, BASE.y + 300]);
const farBefore = await page.evaluate(id => {
  const s = window.__viewer.sketchMode.sketch;
  const p = s.points.find(q => q.id === id);
  return p ? { x: p.x, y: p.y } : null;
}, farId);
const mid2 = await proj(BASE.x + 150, BASE.y);
await page.mouse.move(mid2.x, mid2.y);
await page.mouse.down();
await page.mouse.move(mid2.x + 30, mid2.y + 18, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(300);
const farAfter = await page.evaluate(id => {
  const s = window.__viewer.sketchMode.sketch;
  const p = s.points.find(q => q.id === id);
  return p ? { x: p.x, y: p.y } : null;
}, farId);
check('перетаскивание тела единицы двигает всю единицу',
  farId != null && farBefore && farAfter
    && (Math.abs(farAfter.x - farBefore.x) > 0.5 || Math.abs(farAfter.y - farBefore.y) > 0.5),
  'дальняя точка цепочки: ' + JSON.stringify(farAfter));

/* ============ ДОРИСОВКА СЕГМЕНТОВ В ОПЕРАЦИЮ (итерация 44, задача 5) ============
   Операция-паз создаётся из нарисованной цепочки; при активной операции
   дорисовывается сегмент: примыкающий к СВОБОДНОМУ КОНЦУ траектории —
   становится частью операции, не примыкающий — остаётся свободной геометрией.
   Координаты берём из самого скетча: цепочка уже сдвинута перетаскиванием. */
const chainInfo = await page.evaluate(ids => {
  const sk = window.__viewer.sketchMode.sketch;
  const es = ids.map(id => sk.entities.find(e => e.id === id)).filter(Boolean);
  const P = pid => sk.points.find(p => p.id === pid);
  const use = new Map();
  for (const e of es) for (const pid of [e.p1, e.p2]) use.set(pid, (use.get(pid) || 0) + 1);
  const ends = [];
  for (const [pid, n] of use) if (n === 1) { const p = P(pid); if (p) ends.push({ x: p.x, y: p.y }); }
  const e0 = es[0];
  const a = P(e0.p1), b = P(e0.p2);
  return { ends, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
}, chainIds);
const chainEnd = chainInfo.ends.slice().sort((p, q) => q.y - p.y)[0];

const cutUnit = () => page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const sk = m.sketch;
  const mm = /^cut:(\d+)$/.exec(m.activeEntity() || '');
  if (!mm) return { active: m.activeEntity(), n: 0, segs: [] };
  const idx = +mm[1];
  const ents = sk.entities.filter(e => e.meta && e.meta.role === 'cut' && e.meta.idx === idx);
  return { active: m.activeEntity(), idx, n: ents.length, segs: ents.map(e => e.meta.seg) };
});
/* свободная геометрия: ни роли операции, ни мира операции */
const freeLines = () => page.evaluate(() => {
  const sk = window.__viewer.sketchMode.sketch;
  return sk.entities.filter(e => e.type === 'line'
    && !(e.meta && e.meta.role) && !(e.meta && e.meta.entityId)).length;
});

/* назначаем нарисованную цепочку прямой пазом — операция становится активной */
await page.evaluate(() => window.__viewer.sketchMode.setSelection([]));
await page.waitForTimeout(200);
await pickTool('assign');
await clickM(chainInfo.mid.x, chainInfo.mid.y);
await page.waitForTimeout(450);
const slotBtn = await page.$('.rcad-skopt-btn:has-text("Прямой паз")');
if (slotBtn) await slotBtn.click();
await page.waitForTimeout(250);
const opInputs = await page.$$('.rcad-cmd-in');
if (opInputs.length) { await opInputs[0].fill('6'); await opInputs[0].press('Enter'); }
await page.waitForTimeout(700);
const op0 = await cutUnit();
check('назначение: операция-паз создана и стала активной',
  /^cut:\d+$/.test(op0.active || ''), String(op0.active));
check('операция собрана из двух отрезков цепочки', op0.n === 2, 'элементов: ' + op0.n);

/* дорисовка: сегмент ПРИМЫКАЕТ к свободному концу траектории */
await pickTool('line');
await clickM(chainEnd.x, chainEnd.y);
await clickM(chainEnd.x, chainEnd.y + 300);
await page.waitForTimeout(450);
const op1 = await cutUnit();
check('дорисованный сегмент стал частью операции', op1.n === op0.n + 1,
  `было ${op0.n}, стало ${op1.n}`);
check('у дорисованного сегмента есть порядковый номер (meta.seg)',
  op1.segs.indexOf(op1.n - 1) >= 0, JSON.stringify(op1.segs));

/* не примыкает — свободная геометрия + сообщение */
const freeBefore = await freeLines();
await pickTool('line');
await clickM(chainEnd.x - 500, chainEnd.y + 400);
await clickM(chainEnd.x - 400, chainEnd.y + 400);
await page.waitForTimeout(450);
const op2 = await cutUnit();
const freeAfter = await freeLines();
check('непримыкающий сегмент остался свободной геометрией',
  op2.n === op1.n && freeAfter === freeBefore + 1,
  `элементов операции: ${op2.n}, свободных линий: ${freeBefore} → ${freeAfter}`);
const msgAttach = await page.textContent('.rcad-cmd-msg').catch(() => '');
check('сообщение о непримыкании к траектории',
  (msgAttach || '').includes('не примыкает'), (msgAttach || '').slice(0, 70));

/* ============ ПРЕВЬЮ СЕЧЕНИЯ ОПЕРАЦИИ (итерация 44, задача 6) ============
   В панели «Сущности» под параметрами активной операции — маленький холст с
   сечением (локальная СК: X поперёк, Y по толщине). Правка параметра должна
   менять картинку сразу. */
await page.click('.rcad-palette button[data-id="entities"]');
await page.waitForTimeout(700);
const readSection = () => page.evaluate(() => {
  const cv = document.querySelector('.panel[data-pid="sk-entities"] canvas.rcad-tree-section');
  if (!cv) return null;
  const c = cv.getContext('2d');
  const d = c.getImageData(0, 0, cv.width, cv.height).data;
  let light = 0, sum = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i] > 120 && d[i + 1] > 120) light++;
    sum += d[i];
  }
  return { light, sum, w: cv.width, h: cv.height };
});
const secBefore = await readSection();
check('панель «Сущности»: превью сечения отрисовано',
  secBefore != null && secBefore.light > 20, JSON.stringify(secBefore));

const widthInp = await page.$('.panel[data-pid="sk-entities"] input[type="number"]');
if (widthInp) {
  await widthInp.fill('14');
  await widthInp.press('Enter');
  await page.waitForTimeout(800);
}
const secAfter = await readSection();
check('правка параметра меняет превью сечения',
  secAfter != null && secBefore != null && secAfter.sum !== secBefore.sum,
  `было ${secBefore && secBefore.sum}, стало ${secAfter && secAfter.sum}`);

/* ============ ПОДСВЕТКА ЕДИНИЦЫ (итерация 44, задача 7) =====================
   Выделение единицы по ключу (API) выбирает все её элементы; строка
   выделенной единицы подсвечена в дереве; единицы считаются КЭШЕМ. */
const selUnit = await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const s = m.sketch;
  const e = s.entities.find(x => x.meta && x.meta.role === 'cut');
  if (!e) return null;
  const n = m.selectUnitByKey('cut:' + e.meta.idx);
  return { n, units: m.selUnits(), sel: m.selection.length };
});
check('выделение единицы по ключу выбирает все её элементы',
  selUnit && selUnit.n >= 1 && selUnit.units.length === 1
    && String(selUnit.units[0]).indexOf('cut:') === 0,
  JSON.stringify(selUnit));

/* строка дерева: контур детали виден всегда (категории операций свёрнуты) */
await page.evaluate(() => window.__viewer.sketchMode.selectUnitByKey('contour:0'));
await page.waitForTimeout(500);
const treeSel = await page.evaluate(() => [...document.querySelectorAll(
  '.panel[data-pid="sk-entities"] .rcad-tree-item.sel')].map(r => r.dataset.entity || ''));
check('панель «Сущности»: строка выделенной единицы подсвечена',
  treeSel.indexOf('contour:0') >= 0, JSON.stringify(treeSel));

/* ПРОИЗВОДИТЕЛЬНОСТЬ: единицы считаются ОДИН раз на кадр (кэш).
   Без кэша 100 вызовов selUnits() на 10 500 сущностях — это ~6 с. */
const perf = await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) m.selUnits();
  return performance.now() - t0;
});
check('единицы выделения считаются кэшем (100 вызовов < 200 мс)',
  perf < 200, 'мс: ' + perf.toFixed(1));

check('нет ошибок страницы', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

await browser.close();
console.log('\nИТОГО: ' + pass + ' ok, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
