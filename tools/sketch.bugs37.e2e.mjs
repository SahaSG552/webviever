/**
 * E2E-проверка итерации 37 — баги скетч-редактора:
 *
 *   1. Перетаскивание ЗА СЕРЕДИНУ отрезка переносит элемент целиком
 *      (раньше оба конца уезжали в точку курсора — отрезок схлопывался).
 *   2. Объектная привязка перебивает орто (AutoCAD: osnap overrides ortho):
 *      точка, взятая на вершине другого объекта, попадает ТОЧНО в вершину
 *      (жалоба: окружность по трём точкам — привязаться не к чему).
 *   3. Скругление угла: результат не зависит от порядка выбора элементов.
 *
 * Запуск:  node tools/sketch.bugs37.e2e.mjs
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

async function openSketch() {
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 3).join(' | ')));
  await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
  await page.waitForTimeout(700);
  await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
  await page.waitForTimeout(250);
  return page;
}

const proj = (page, x, y) => page.evaluate(([x, y]) => {
  const q = window.__viewer.sketchMode.view.project({ x, y });
  return { x: q.x, y: q.y };
}, [x, y]);
const clickM = async (page, x, y) => {
  const p = await proj(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(140);
};
const moveM = async (page, x, y) => {
  const p = await proj(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(110);
};
const dragM = async (page, x0, y0, x1, y1) => {
  const a = await proj(page, x0, y0), b = await proj(page, x1, y1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(180);
};
const pickTool = async (page, id) => {
  await page.click(`.sk2d-tb button[data-id="${id}"]`);
  await page.waitForTimeout(150);
};

/** Свободные отрезки (не контур детали) с координатами концов. */
const freeLines = page => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  return s.entities
    .filter(e => e.type === 'line' && !(e.meta && e.meta.loop != null))
    .map(e => {
      const a = pts.get(e.p1), b = pts.get(e.p2);
      return a && b ? { id: e.id, p1: e.p1, p2: e.p2, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } } : null;
    })
    .filter(Boolean);
});

/* ---------------- 1. перенос отрезка за середину ---------------- */
async function caseMidpointDrag() {
  const page = await openSketch();
  const geo = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys) };
  });
  const FX = geo.x0 - 800, FY = geo.y0 + 400;

  await pickTool(page, 'line');
  await clickM(page, FX, FY);
  await clickM(page, FX + 200, FY + 80);
  let ls = await freeLines(page);
  const my = ls.find(l => Math.abs(l.a.x - FX) < 1 && Math.abs(l.a.y - FY) < 1);
  check('отрезок построен', !!my, 'свободных отрезков: ' + ls.length);
  if (!my) { await page.close(); return; }
  const len0 = Math.hypot(my.b.x - my.a.x, my.b.y - my.a.y);

  /* выделяем отрезок и тянем ЗА СЕРЕДИНУ */
  await pickTool(page, 'select');
  await clickM(page, FX + 100, FY + 40);
  const mid = { x: (my.a.x + my.b.x) / 2, y: (my.a.y + my.b.y) / 2 };
  await dragM(page, mid.x, mid.y, mid.x + 120, mid.y + 60);

  ls = await freeLines(page);
  const after = ls.find(l => l.id === my.id);
  const len1 = after ? Math.hypot(after.b.x - after.a.x, after.b.y - after.a.y) : 0;
  check('перенос за середину: длина отрезка сохранилась (не схлопнулся)',
    !!after && Math.abs(len1 - len0) < 0.5, `было ${len0.toFixed(1)}, стало ${len1.toFixed(1)}`);
  const moved = after ? Math.hypot(after.a.x - my.a.x, after.a.y - my.a.y) : 0;
  check('перенос за середину: отрезок сдвинулся', moved > 50, 'сдвиг ' + moved.toFixed(1) + ' мм');
  await page.close();
}

/* ---------------- 2. объектная привязка перебивает орто ---------------- */
async function caseSnapBeatsOrtho() {
  const page = await openSketch();
  const geo = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  });
  /* вершина контура детали (0; y0) — с ней горизонтально совмещена базовая точка */
  const vx = geo.x0, vy = geo.y0;

  await pickTool(page, 'line');
  await clickM(page, vx - 300, vy);          // база — ровно по горизонтали с вершиной
  await moveM(page, vx, vy);                 // курсор над вершиной
  const sn = await page.evaluate(() => window.__viewer.sketchMode.snap());
  check('привязка к вершине перебивает орто',
    sn && (sn.kind === 'point' || sn.kind === 'endpoint' || sn.kind === 'intersect'),
    'вид привязки: ' + (sn ? sn.kind : 'нет')); // в вершине контура допустимо и пересечение
  check('привязка к вершине: координата совпала с вершиной',
    sn && Math.abs(sn.x - vx) < 1e-6 && Math.abs(sn.y - vy) < 1e-6,
    sn ? `(${sn.x};${sn.y}) вместо (${vx};${vy})` : 'нет привязки');
  await page.close();
}

/* ---------------- 3. скругление: порядок выбора не важен ---------------- */
async function filletScenario(order) {
  const page = await openSketch();
  const V = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const pts = new Map(s.points.map(p => [p.id, p]));
    return s.entities.filter(e => e.meta && e.meta.loop === 0).map(e => ({
      id: e.id, a: pts.get(e.p1), b: pts.get(e.p2)
    }));
  });
  const minY = Math.min(...V.flatMap(e => [e.a.y, e.b.y]));
  const maxX = Math.max(...V.flatMap(e => [e.a.x, e.b.x]));
  const bottom = V.find(e => Math.abs(e.a.y - e.b.y) < 1e-6 && e.a.y === minY);
  const right = V.find(e => Math.abs(e.a.x - e.b.x) < 1e-6 && e.a.x === maxX);
  const mid = e => ({ x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 });
  const seq = order === 'BR' ? [mid(bottom), mid(right)] : [mid(right), mid(bottom)];

  await pickTool(page, 'fillet');
  for (const p of seq) await clickM(page, p.x, p.y);
  /* радиус числом: 20 (панель параметров) — поле R */
  const rIn = await page.$('.rcad-cmd-field[data-key="R"] input.rcad-cmd-in');
  if (rIn) {
    await rIn.click();
    await rIn.fill('20');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
  } else {
    /* иначе — радиус курсором: на 20 мм от угла */
    const corner = { x: maxX, y: minY };
    await clickM(page, corner.x + 14, corner.y - 14);
    await page.waitForTimeout(400);
  }
  const res = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const pts = new Map(s.points.map(p => [p.id, p]));
    const arcs = s.entities.filter(e => e.type === 'arc').map(e => {
      const c = pts.get(e.c);
      return c ? `${c.x.toFixed(2)},${c.y.toFixed(2)},r=${(e.r || 0).toFixed(2)}` : '';
    }).sort();
    const lines = s.entities.filter(e => e.type === 'line').map(e => {
      const a = pts.get(e.p1), b = pts.get(e.p2);
      return a && b ? `${a.x.toFixed(2)},${a.y.toFixed(2)}→${b.x.toFixed(2)},${b.y.toFixed(2)}` : '';
    }).sort();
    return { arcs, lines };
  });
  await page.close();
  return res;
}

async function caseFilletOrder() {
  const a = await filletScenario('BR');
  const b = await filletScenario('RB');
  check('скругление: результат не зависит от порядка выбора',
    JSON.stringify(a.arcs) === JSON.stringify(b.arcs) && a.arcs.length > 0,
    'A: ' + a.arcs.join(' | ') + '   B: ' + b.arcs.join(' | '));
  check('скругление: прямые результата одинаковые',
    JSON.stringify(a.lines) === JSON.stringify(b.lines),
    'A: ' + a.lines.join(' | '));
}

await caseMidpointDrag();
await caseSnapBeatsOrtho();
await caseFilletOrder();

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await browser.close();
console.log(`\nитого: ${pass} ok, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
