/**
 * E2E-проверка итерации 15: гигиена редактора.
 *
 *  1. Удаление вершины ломаной соединяет звенья (аудит A): раньше сборщик
 *     мусора точек съедал общую точку ДО соединения звеньев — ломаная
 *     разваливалась.
 *  2. Ограничения получают устойчивый id (аудит C): без id конфликтующее
 *     ограничение не подсвечивалось глифом и не называлось в статусе.
 *  3. Конфликт ограничений больше не «молчит»: сообщение с названием.
 *
 * Запуск:  node tools/sketch.hygiene.e2e.mjs
 * (адрес страницы — переменная SKETCH_URL, по умолчанию dev-сервер 5179)
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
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

const proj = (page, x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);

async function clickM(page, x, y) {
  const p = await proj(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(120);
}

async function dblM(page, x, y) {
  const p = await proj(page, x, y);
  await page.mouse.dblclick(p.x, p.y);
  await page.waitForTimeout(250);
}

async function dragBox(page, x0, y0, x1, y1) {
  const a = await proj(page, x0, y0), b = await proj(page, x1, y1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(180);
}

const ents = page => page.evaluate(() => window.__viewer.sketchMode.sketch.entities.map(e => ({
  id: e.id, type: e.type, loop: e.meta && e.meta.loop,
  p1: e.p1, p2: e.p2, c: e.c, r: e.r
})));
const points = page => page.evaluate(() => window.__viewer.sketchMode.sketch.points.map(p => ({
  id: p.id, x: p.x, y: p.y
})));
const constraints = page => page.evaluate(() => window.__viewer.sketchMode.sketch.constraints.map(c => ({
  id: c.id, type: c.type, driving: !!c.driving, refs: c.refs
})));
const hint = page => page.evaluate(() => {
  const h = document.getElementById('stHint');
  return h ? h.textContent : '';
});
const nodeEdit = page => page.evaluate(() => window.__viewer.sketchMode.nodeEdit());

const page = await openSketch();

/* ------------------- 2. ограничения получают id ------------------- */

let es = await ents(page);
let ps = await points(page);
const pMap = new Map(ps.map(p => [p.id, p]));

// горизонтальная сторона контура детали (loop 0) — к ней применим «Горизонталь»
const horiz = es.find(e => {
  if (e.type !== 'line' || e.loop !== 0) return false;
  const a = pMap.get(e.p1), b = pMap.get(e.p2);
  return a && b && Math.abs(a.y - b.y) < 0.01 && Math.abs(a.x - b.x) > 50;
});
check('найдена горизонтальная сторона контура детали', !!horiz, horiz ? 'id=' + horiz.id : 'нет');

if (horiz) {
  const a = pMap.get(horiz.p1), b = pMap.get(horiz.p2);
  await clickM(page, (a.x + b.x) / 2, a.y);            // выбрать отрезок
  const sel = await page.evaluate(() => [...window.__viewer.sketchMode.selection]);
  check('отрезок выбран кликом по телу', sel.includes(horiz.id), 'выделено: ' + JSON.stringify(sel));

  await page.keyboard.press('h');                       // «Горизонталь»
  await page.waitForTimeout(250);
  const cs = await constraints(page);
  const last = cs[cs.length - 1];
  check('ограничение получило устойчивый id (cN)',
    !!last && /^c\d+$/.test(String(last.id)), 'последнее ограничение: ' + JSON.stringify(last));
}

/* ------------------- 1. удаление вершины ломаной ------------------- */

// вершина контура, где сходятся ровно ДВА отрезка (вершина ломаной)
const ownersOf = (ptId) => es.filter(e => e.type === 'line' && (e.p1 === ptId || e.p2 === ptId));
let cornerInfo = null;
for (const e of es) {
  if (e.type !== 'line' || e.loop !== 0) continue;
  for (const end of ['p1', 'p2']) {
    const pid = e[end];
    const own = ownersOf(pid);
    if (own.length !== 2) continue;
    cornerInfo = { pid, own };
    break;
  }
  if (cornerInfo) break;
}
check('найдена вершина ломаной (два отрезка в одной точке)', !!cornerInfo,
  cornerInfo ? 'точка ' + cornerInfo.pid : 'нет');

if (cornerInfo) {
  const pid = cornerInfo.pid;
  const [L1, L2] = cornerInfo.own;
  const corner = pMap.get(pid);
  const farOf = (e) => pMap.get(e.p1 === pid ? e.p2 : e.p1);
  const far1 = farOf(L1), far2 = farOf(L2);

  // рамка вокруг вершины: перпендикуляр к L1 и вдоль L1 (квадрат 80×80 мм),
  // старт — не на самом L1 (иначе это была бы вставка вершины, а не рамка)
  const d = { x: far1.x - corner.x, y: far1.y - corner.y };
  const len = Math.hypot(d.x, d.y) || 1;
  const tang = { x: d.x / len, y: d.y / len };
  const perp = { x: -tang.y, y: tang.x };
  const R = 40;
  const start = { x: corner.x + perp.x * R - tang.x * R, y: corner.y + perp.y * R - tang.y * R };
  const end = { x: corner.x - perp.x * R + tang.x * R, y: corner.y - perp.y * R + tang.y * R };

  await dblM(page, (corner.x + far1.x) / 2, (corner.y + far1.y) / 2);   // режим узлов
  const ne = await nodeEdit(page);
  check('двойной клик включает режим редактирования узлов', !!ne, JSON.stringify(ne));

  await dragBox(page, start.x, start.y, end.x, end.y);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(300);

  const es2 = await ents(page);
  const ps2 = await points(page);
  const pMap2 = new Map(ps2.map(p => [p.id, p]));
  const has = (e, pa, pb) => e.type === 'line'
    && ((e.p1 === pa && e.p2 === pb) || (e.p1 === pb && e.p2 === pa));
  const joined = es2.find(e => has(e, far1.id, far2.id));

  check('вершина ломаной удалена: звенья соединены одним отрезком', !!joined,
    'ищем отрезок ' + far1.id + '–' + far2.id + '; сущности: ' + es2.length);
  check('удалённая вершина убрана из точек', !pMap2.has(pid), 'осталось точек: ' + ps2.length);
  check('старая пара отрезков исчезла', !es2.some(e => e.id === L1.id) && !es2.some(e => e.id === L2.id),
    'L1=' + L1.id + ', L2=' + L2.id);
  check('контур не развалился: число отрезков уменьшилось на один',
    es2.filter(e => e.type === 'line').length === es.filter(e => e.type === 'line').length - 1,
    'было ' + es.filter(e => e.type === 'line').length + ', стало ' + es2.filter(e => e.type === 'line').length);
}

/* ------------------- 3. конфликт ограничений не «молчит» ------------------- */

// два взаимоисключающих размера на одной паре точек — конфликт гарантирован
const injected = await page.evaluate(() => {
  const sk = window.__viewer.sketchMode.sketch;
  const e = sk.entities.find(x => x.type === 'line');
  if (!e) return null;
  const a = sk.points.find(p => p.id === e.p1), b = sk.points.find(p => p.id === e.p2);
  if (!a || !b) return null;
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  sk.constraints.push({ id: 'c900', type: 'distancePP', refs: ['p' + a.id, 'p' + b.id], value: d, driving: true });
  sk.constraints.push({ id: 'c901', type: 'distancePP', refs: ['p' + a.id, 'p' + b.id], value: d + 50, driving: true });
  return { a: a.id, b: b.id, d };
});
check('в скетч добавлены два взаимоисключающих размера', !!injected, JSON.stringify(injected));

if (injected) {
  // любое действие с расчётом (ограничение «Горизонталь») вскрывает конфликт
  const line = (await ents(page)).find(e => e.type === 'line');
  const la = pMap.get(line.p1), lb = pMap.get(line.p2);
  await clickM(page, (la.x + lb.x) / 2, (la.y + lb.y) / 2);
  await page.keyboard.press('h');
  await page.waitForTimeout(300);
  const msg = await hint(page);
  check('конфликт ограничений сообщён (не «молчит»',
    /Конфликт ограничений/i.test(msg), 'статус: ' + msg);
  check('в сообщении названо конфликтующее ограничение',
    /Расстояние/i.test(msg), 'статус: ' + msg);
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

await browser.close();
console.log(`\nИТОГ: ${pass} ok, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
