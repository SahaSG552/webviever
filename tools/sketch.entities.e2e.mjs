/**
 * E2E-проверка итерации 42 — дерево сущностей, миры, цвета, активная сущность:
 *
 *   1. в палитре есть кнопка «Сущности», панель открывается и строит дерево
 *      детали (контур, вырезы, группы операций по общему словарю);
 *   2. активная сущность по умолчанию — контур детали; клик по элементу
 *      дерева переключает её; Escape возвращает к контуру детали;
 *   3. новая геометрия попадает в мир активной сущности;
 *   4. на холсте у видов операций СВОИ цвета (контур, сверление, торец, паз).
 *
 * Запуск:  node tools/sketch.entities.e2e.mjs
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

/* =============== 1. панель «Сущности» =============== */
const palTitle = await page.getAttribute('.rcad-palette button[data-id="entities"]', 'title').catch(() => null);
check('палитра: кнопка «Сущности» есть', !!palTitle && palTitle.includes('Сущности'), 'title=' + palTitle);

await pickTool('entities');
await page.waitForTimeout(350);
const txt = await page.textContent('.panel[data-pid="sk-entities"]').catch(() => '');
check('панель «Сущности»: корень и контур детали',
  (txt || '').includes('Деталь') && (txt || '').includes('Контур детали'), (txt || '').slice(0, 60));
check('панель «Сущности»: группа «Сверление»', (txt || '').includes('Сверление'), '');
check('панель «Сущности»: группа «Пазы»', (txt || '').includes('Пазы'), '');

const ids0 = await page.evaluate(() => [...document.querySelectorAll('.rcad-tree-item')]
  .map(r => r.dataset.entity).filter(Boolean));
check('дерево: контур детали виден сразу', ids0.includes('contour:0'), ids0.join(','));
check('дерево: категории свёрнуты по умолчанию', !ids0.includes('hole:0'), ids0.join(','));

/* раскрываем категории (как в дереве 3D) */
for (let i = 0; i < 8; i++) {
  const c = await page.$('.rcad-tree-cat[title="развернуть"]');
  if (!c) break;
  await c.click();
  await page.waitForTimeout(200);
}
const ids = await page.evaluate(() => [...document.querySelectorAll('.rcad-tree-item')]
  .map(r => r.dataset.entity).filter(Boolean));
check('дерево: контур детали', ids.includes('contour:0'), ids.slice(0, 4).join(','));
check('дерево: отверстия детали', ids.includes('hole:0'), '');
check('дерево: паз детали', ids.includes('cut:0'), '');

/* =============== 2. активная сущность =============== */
const active0 = await page.evaluate(() => window.__viewer.sketchMode.activeEntity());
check('активная сущность по умолчанию — контур детали', active0 === 'contour:0', String(active0));

await page.click('.rcad-tree-item[data-entity="hole:0"]');
await page.waitForTimeout(300);
const active1 = await page.evaluate(() => window.__viewer.sketchMode.activeEntity());
check('клик по отверстию в дереве → активная сущность hole:0', active1 === 'hole:0', String(active1));

const markActive = await page.evaluate(() => {
  const el = document.querySelector('.rcad-tree-item[data-entity="hole:0"]');
  return el ? el.className : '';
});
check('дерево: активная строка помечена', String(markActive).includes('active'), String(markActive));

/* =============== 3. новая геометрия — в мире активной сущности =============== */
/* уменьшаем масштаб, чтобы вокруг детали было пустое поле, и ищем
   экранную точку вне детали, но внутри холста */
await page.evaluate(() => window.__viewer.sketchMode.view.zoom(2.5));
await page.waitForTimeout(250);
const geo = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
});
const spot = await page.evaluate(([g]) => {
  const sm = window.__viewer.sketchMode;
  const c = document.querySelector('#skcanvas');
  const r = c.getBoundingClientRect();
  const det = [sm.view.project({ x: g.x0, y: g.y0 }), sm.view.project({ x: g.x1, y: g.y1 })];
  const bx0 = Math.min(det[0].x, det[1].x), bx1 = Math.max(det[0].x, det[1].x);
  const by0 = Math.min(det[0].y, det[1].y), by1 = Math.max(det[0].y, det[1].y);
  const cand = [];
  for (const dx of [-400, -900, -1600, 400, 900, 1600]) {
    for (const dy of [0, -300, 300, -700, 700]) cand.push({ x: g.x0 + dx, y: g.y0 + dy });
  }
  for (const q of cand) {
    const p = sm.view.project(q);
    if (p.x < r.left + 30 || p.x > r.right - 30 || p.y < r.top + 30 || p.y > r.bottom - 30) continue;
    if (p.x > bx0 - 25 && p.x < bx1 + 25 && p.y > by0 - 25 && p.y < by1 + 25) continue;
    return { ok: true, x: q.x, y: q.y, sx: p.x, sy: p.y };
  }
  return { ok: false };
}, [geo]);

if (spot.ok) {
  await pickTool('line');
  await clickM(spot.x, spot.y);
  await clickM(spot.x + 40, spot.y);
  await page.waitForTimeout(350);
  const owner = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const e = s.entities[s.entities.length - 1];
    return e && e.meta ? (e.meta.entityId || null) : null;
  });
  check('новая геометрия принадлежит активной сущности (hole:0)', owner === 'hole:0', 'entityId=' + owner);
} else {
  check('новая геометрия принадлежит активной сущности (hole:0)', false, 'не нашлось пустой точки на холсте');
}

/* Escape — снятие выделения возвращает к контуру детали */
await page.evaluate(() => window.__viewer.sketchMode.setTool('select'));
await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const hole = s.entities.find(e => e.meta && e.meta.role === 'hole');
  window.__viewer.sketchMode.setSelection(hole ? [hole.id] : []);
});
await page.waitForTimeout(200);
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
const active2 = await page.evaluate(() => window.__viewer.sketchMode.activeEntity());
check('Escape возвращает активную сущность к контуру детали', active2 === 'contour:0', String(active2));
const selSize = await page.evaluate(() => window.__viewer.sketchMode.sketch && document.querySelectorAll('.rcad-tree-item.active').length);
check('дерево: активной осталась строка контура детали', selSize === 1, 'активных строк=' + selSize);

/* =============== 4. цвета по видам на холсте =============== */
const sample = () => page.evaluate(() => {
  const c = document.querySelector('#skcanvas');
  const ctx = c.getContext('2d');
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const set = new Set();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 200) continue;
    set.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]);
  }
  return [...set];
});
const near = (px, hex, tol = 30) => {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  return px.some(s => {
    const p = s.split(',').map(Number);
    return Math.abs(p[0] - r) <= tol && Math.abs(p[1] - g) <= tol && Math.abs(p[2] - b) <= tol;
  });
};

/* цвета видов операций — на увеличенной детали */
await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
await page.waitForTimeout(300);
const colors = await page.evaluate(() => window.__viewer.sketchMode.entityColors());
const px1 = await sample();
check('холст: цвет сверления', near(px1, colors.drill), colors.drill);
check('холст: цвет торцевого отверстия', near(px1, colors.end), colors.end);
check('холст: цвет паза', near(px1, colors.groove), colors.groove);

/* цвет контура детали: линия, построенная в его мире (контур поверх кромки
   может быть перекрыт облицовкой — берём собственную линию) */
await page.evaluate(() => window.__viewer.sketchMode.view.zoom(2.5));
await page.waitForTimeout(250);
if (spot.ok) {
  await pickTool('line');
  await clickM(spot.x, spot.y + 80);
  await clickM(spot.x + 40, spot.y + 80);
  await page.waitForTimeout(350);
}
const px2 = await sample();
check('холст: цвет контура детали', near(px2, colors.ink), colors.ink);
check('холст: цвет геометрии в мире контура', near(px2, colors.ink), colors.ink);

check('нет ошибок страницы', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

await browser.close();
console.log('\nИТОГО: ' + pass + ' ok, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
