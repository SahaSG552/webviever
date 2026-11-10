/**
 * E2E-проверка итерации 41 — панель «Скетч» и свойства элемента:
 *
 *   1. панель «Детали» переименована в «Скетч»;
 *   2. при выделении элемента панель показывает его свойства (у дуги — радиус,
 *      диаметр, длину дуги, угол, высоту, хорду, центр);
 *   3. правка радиуса ЧИСЛОМ меняет геометрию на холсте: центр дуги остаётся
 *      на месте, концы едут по своим лучам (solidcraft: Path::ArcRadius);
 *   4. то же для окружности.
 *
 * Запуск:  node tools/sketch.props.e2e.mjs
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
await page.waitForTimeout(250);

const proj = (x, y) => page.evaluate(([x, y]) => {
  const q = window.__viewer.sketchMode.view.project({ x, y });
  return { x: q.x, y: q.y };
}, [x, y]);
const clickM = async (x, y) => {
  const p = await proj(x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(140);
};
const pickTool = async id => {
  await page.click(`.rcad-palette button[data-id="${id}"]`);
  await page.waitForTimeout(160);
};
const setParam = async v => {
  await page.fill('.rcad-cmd-in', String(v));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(160);
};

/* --- рабочая зона: левее детали --- */
const geo = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys) };
});
const FX = geo.x0 - 600, FY = geo.y0 + 200;

/* =============== 1. панель называется «Скетч» =============== */
const palTitle = await page.getAttribute('.rcad-palette button[data-id="details"]', 'title');
check('палитра: панель «Детали» переименована в «Скетч»', (palTitle || '').includes('Скетч'), 'title=' + palTitle);

await pickTool('details');
await page.waitForTimeout(200);
const panelTitle = await page.textContent('.panel[data-pid="sk-details"] h4').catch(() => '');
check('панель: заголовок «Скетч»', (panelTitle || '').trim() === 'Скетч', 'заголовок=' + panelTitle);

/* =============== 2. создаём дугу =============== */
await pickTool('arc');
await clickM(FX, FY);                 // начальная точка
await setParam(50);                   // радиус R
await clickM(FX, FY + 50);            // конечная точка
await page.waitForTimeout(250);

const arcId = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const arcs = s.entities.filter(e => e.type === 'arc');
  return arcs.length ? arcs[arcs.length - 1].id : null;
});
check('дуга создана', arcId != null, 'id=' + arcId);

const arcBefore = await page.evaluate(id => {
  const m = window.__viewer.sketchMode, s = m.sketch;
  const e = s.entities.find(x => x.id === id);
  const pts = new Map(s.points.map(p => [p.id, p]));
  const c = pts.get(e.c), a = pts.get(e.p1), b = pts.get(e.p2);
  return {
    r: m.elementProps(id).r,
    c: { x: +c.x.toFixed(3), y: +c.y.toFixed(3) },
    a: { x: +a.x.toFixed(3), y: +a.y.toFixed(3) },
    b: { x: +b.x.toFixed(3), y: +b.y.toFixed(3) }
  };
}, arcId);
check('дуга: радиус 50 мм', Math.abs(arcBefore.r - 50) < 0.01, 'r=' + arcBefore.r);

/* =============== 3. свойства элемента в панели «Скетч» =============== */
await page.evaluate(id => window.__viewer.sketchMode.setSelection([id]), arcId);
await page.waitForTimeout(250);

const panelText = await page.textContent('.panel[data-pid="sk-details"]');
for (const w of ['Радиус', 'Диаметр', 'Длина дуги', 'Угол дуги', 'Высота', 'Хорда', 'Центр X']) {
  check('панель «Скетч»: у дуги показано «' + w + '»', (panelText || '').includes(w), '');
}

/* поле радиуса — редактируемое */
const radInput = await page.$('.panel[data-pid="sk-details"] input[type="number"]');
check('панель «Скетч»: радиус вводится числом', !!radInput, radInput ? '' : 'нет числового поля');
const radValue = radInput ? await radInput.inputValue() : '';
check('панель «Скетч»: в поле радиуса значение 50', Math.abs(Number(radValue) - 50) < 0.01, 'поле=' + radValue);

/* =============== 4. правка радиуса числом =============== */
if (radInput) {
  await radInput.fill('80');
  await radInput.press('Enter');
  await page.waitForTimeout(400);
}
const arcAfter = await page.evaluate(id => {
  const m = window.__viewer.sketchMode, s = m.sketch;
  const e = s.entities.find(x => x.id === id);
  const pts = new Map(s.points.map(p => [p.id, p]));
  const c = pts.get(e.c), a = pts.get(e.p1), b = pts.get(e.p2);
  return {
    r: m.elementProps(id).r,
    c: { x: +c.x.toFixed(3), y: +c.y.toFixed(3) },
    a: { x: +a.x.toFixed(3), y: +a.y.toFixed(3) },
    b: { x: +b.x.toFixed(3), y: +b.y.toFixed(3) }
  };
}, arcId);

check('правка радиуса: на холсте стало 80 мм', Math.abs(arcAfter.r - 80) < 0.01, 'r=' + arcAfter.r);
check('правка радиуса: центр дуги остался на месте',
  Math.abs(arcAfter.c.x - arcBefore.c.x) < 1e-6 && Math.abs(arcAfter.c.y - arcBefore.c.y) < 1e-6,
  `${arcBefore.c.x},${arcBefore.c.y} → ${arcAfter.c.x},${arcAfter.c.y}`);
const angBefore = Math.atan2(arcBefore.a.y - arcBefore.c.y, arcBefore.a.x - arcBefore.c.x);
const angAfter = Math.atan2(arcAfter.a.y - arcAfter.c.y, arcAfter.a.x - arcAfter.c.x);
check('правка радиуса: угол конца дуги сохранился (solidcraft ArcRadius)',
  Math.abs(angBefore - angAfter) < 1e-4, `${angBefore} → ${angAfter}`);
check('правка радиуса: конец дуги сместился по лучу',
  Math.abs(arcAfter.a.x - arcBefore.a.x) > 1, `${arcBefore.a.x} → ${arcAfter.a.x}`);

/* поле в панели показывает новое значение */
const radValue2 = await page.$eval('.panel[data-pid="sk-details"] input[type="number"]', i => i.value).catch(() => '');
check('панель «Скетч»: поле радиуса обновилось', Math.abs(Number(radValue2) - 80) < 0.01, 'поле=' + radValue2);

/* =============== 5. правка радиуса дуги НА ХОЛСТЕ (ручка середины дуги) =============== */
await pickTool('select');
await page.evaluate(id => window.__viewer.sketchMode.setSelection([id]), arcId);
await page.waitForTimeout(250);
const grips = await page.evaluate(() => window.__viewer.sketchMode.grips().map(g => ({ kind: g.kind, x: g.x, y: g.y })));
const mid = grips.find(g => g.kind === 'mid');
check('у дуги есть ручка середины — ручка радиуса (solidcraft ArcRadius)', !!mid,
  grips.map(g => g.kind).join(','));

if (mid) {
  const c = arcAfter.c;
  const dx = mid.x - c.x, dy = mid.y - c.y, len = Math.hypot(dx, dy) || 1;
  const target = { x: c.x + dx / len * (len + 30), y: c.y + dy / len * (len + 30) };
  const p0 = await proj(mid.x, mid.y), p1 = await proj(target.x, target.y);
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  await page.mouse.move(p1.x, p1.y, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(350);
}
const rDrag = await page.evaluate(id => window.__viewer.sketchMode.elementProps(id).r, arcId);
const cDrag = await page.evaluate(id => {
  const m = window.__viewer.sketchMode, s = m.sketch;
  const e = s.entities.find(x => x.id === id);
  const c = s.points.find(p => p.id === e.c);
  return { x: +c.x.toFixed(3), y: +c.y.toFixed(3) };
}, arcId);
check('правка радиуса на холсте: радиус вырос примерно на 30 мм',
  Math.abs(rDrag - (arcAfter.r + 30)) < 2, `r=${rDrag}`);
check('правка радиуса на холсте: центр дуги остался на месте',
  Math.abs(cDrag.x - arcBefore.c.x) < 1e-3 && Math.abs(cDrag.y - arcBefore.c.y) < 1e-3,
  `${cDrag.x},${cDrag.y}`);

/* =============== 6. окружность: радиус числом =============== */
await pickTool('circle');
await clickM(FX + 200, FY);
await setParam(30);
await page.waitForTimeout(250);
const cirId = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const cs = s.entities.filter(e => e.type === 'circle');
  return cs.length ? cs[cs.length - 1].id : null;
});
check('окружность создана', cirId != null, 'id=' + cirId);
await page.evaluate(id => window.__viewer.sketchMode.setSelection([id]), cirId);
await page.waitForTimeout(250);
const cirInput = await page.$('.panel[data-pid="sk-details"] input[type="number"]');
if (cirInput) {
  await cirInput.fill('45');
  await cirInput.press('Enter');
  await page.waitForTimeout(350);
}
const cirR = await page.evaluate(id => window.__viewer.sketchMode.elementProps(id).r, cirId);
check('правка радиуса окружности числом: стало 45 мм', Math.abs(cirR - 45) < 0.01, 'r=' + cirR);

/* =============== 6. отрезок: длина и угол =============== */
await pickTool('line');
await clickM(FX + 400, FY);
await clickM(FX + 500, FY);
await page.waitForTimeout(250);
const lineId = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const ls = s.entities.filter(e => e.type === 'line' && !(e.meta && e.meta.loop != null));
  return ls.length ? ls[ls.length - 1].id : null;
});
check('отрезок создан', lineId != null, 'id=' + lineId);
await page.evaluate(id => window.__viewer.sketchMode.setSelection([id]), lineId);
await page.waitForTimeout(250);
const lineText = await page.textContent('.panel[data-pid="sk-details"]');
check('панель «Скетч»: у отрезка показаны длина и угол',
  (lineText || '').includes('Длина') && (lineText || '').includes('Угол'), '');

/* =============== итог =============== */
check('нет ошибок в консоли', pageErrors.length === 0, pageErrors.slice(0, 2).join(' ; '));
console.log(`\nИТОГО: ${pass} ok, ${fail} FAIL`);
await browser.close();
process.exit(fail ? 1 : 0);
