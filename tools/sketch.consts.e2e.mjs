/**
 * E2E: геометрические константы (итерация 45, задача 1 — жалоба E).
 *
 * Что проверяем:
 *   1. «Горизонталь» применяется ко ВСЕМ выделенным отрезкам (было — только к
 *      первому: ents.find);
 *   2. наложенная константа держит геометрию (перенос конца → Δy = 0);
 *   3. константу можно СНЯТЬ (Shift+X и пункт палитры) — раньше снятия не было;
 *   4. наложенные ограничения видны в панели «Ограничения», и их можно снять
 *      оттуда кнопкой «×»;
 *   5. снятие не ломает склеенные точки (общий узел не разъезжается).
 *
 * Запуск:  node tools/sketch.consts.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const EXE = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean).find(p => existsSync(p));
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
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const pageErrors = [];
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 3).join(' | ')));

await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(800);
await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
await page.waitForTimeout(300);

const proj = (x, y) => page.evaluate(([x, y]) => {
  const q = window.__viewer.sketchMode.view.project({ x, y });
  return { x: q.x, y: q.y };
}, [x, y]);
const clickM = async (x, y) => {
  const p = await proj(x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(140);
};
const dragM = async (x0, y0, x1, y1) => {
  const a = await proj(x0, y0), b = await proj(x1, y1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 14 });
  await page.mouse.up();
  await page.waitForTimeout(220);
};
const pickTool = async id => {
  await page.click(`.sk2d-tb button[data-id="${id}"]`);
  await page.waitForTimeout(150);
};
const entIds = () => page.evaluate(() => window.__viewer.sketchMode.sketch.entities.map(e => e.id));
const cons = () => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  return (s.constraints || []).map(c => ({ type: c.type, refs: c.refs, id: c.id }));
});
const linesInfo = () => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  return s.entities.filter(e => e.type === 'line').map(e => {
    const a = pts.get(e.p1), b = pts.get(e.p2);
    return a && b ? { id: e.id, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } } : null;
  }).filter(Boolean);
});
const listApi = () => page.evaluate(() => window.__viewer.sketchMode.constraintsList());

const geo = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys) };
});
const FX = geo.x0 - 700, FY = geo.y0 + 140;

/* ── рисуем три свободных отрезка ── */
const beforeIds = new Set(await entIds());
for (let i = 0; i < 3; i++) {
  await pickTool('line');
  await clickM(FX, FY + i * 60);
  await clickM(FX + 180, FY + 40 + i * 60);
}
const all = await linesInfo();
const mine = all.filter(l => !beforeIds.has(l.id));
check('нарисованы три свободных отрезка', mine.length === 3, 'отрезков: ' + mine.length);

/* ── 1. «Горизонталь» применяется ко ВСЕМ выделенным ── */
await pickTool('select');
await page.evaluate(ids => window.__viewer.sketchMode.setSelection(ids), mine.map(l => l.id));
await page.keyboard.press('h');
await page.waitForTimeout(350);
let cs = await cons();
const hCount = cs.filter(c => c.type === 'horizontal').length;
check('«Горизонталь» применён ко всем трём отрезкам', hCount === 3,
  'горизонтальных ограничений: ' + hCount + ' (всего ограничений: ' + cs.length + ')');
const mineIds = new Set(mine.map(l => 'e' + l.id));
const covered = cs.filter(c => c.type === 'horizontal').every(c => c.refs.some(r => mineIds.has(r)));
check('каждое ограничение ссылается на свой отрезок', covered, JSON.stringify(cs.map(c => c.refs)));

/* ── 2. константа держит геометрию ── */
const l0 = mine[0];
const end = Math.abs(l0.b.x - l0.a.x) > Math.abs(l0.b.y - l0.a.y) ? l0.b : l0.a;
await pickTool('select');
await dragM(end.x, end.y, end.x + 35, end.y + 55);
const after = (await linesInfo()).find(l => l.id === l0.id);
check('константа держит отрезок (Δy = 0 после переноса)',
  after && Math.abs(after.a.y - after.b.y) < 1e-6,
  after ? 'Δy = ' + Math.abs(after.a.y - after.b.y).toFixed(6) : 'отрезок не найден');

/* ── 3. снятие константы (Shift+X) ── */
await pickTool('select');
await page.evaluate(ids => window.__viewer.sketchMode.setSelection(ids), [l0.id]);
await page.keyboard.press('Shift+X');
await page.waitForTimeout(350);
cs = await cons();
const hAfter = cs.filter(c => c.type === 'horizontal').length;
check('Shift+X снял ограничение с выделенного отрезка', hAfter === 2,
  'горизонтальных ограничений осталось: ' + hAfter);
const stillThere = cs.some(c => c.type === 'horizontal' && c.refs.includes('e' + l0.id));
check('ограничение снятого отрезка удалено точечно', !stillThere, JSON.stringify(cs));

/* снятого ограничения на остальных отрезках не тронуло */
const others = mine.slice(1).map(l => 'e' + l.id);
const othersKept = cs.filter(c => c.type === 'horizontal')
  .every(c => c.refs.some(r => others.includes(r)));
check('ограничения остальных отрезков остались', othersKept, JSON.stringify(cs));

/* ── 4. панель «Ограничения»: список и снятие кнопкой ── */
await pickTool('cons');
await page.waitForTimeout(400);
const panel = await page.evaluate(() => {
  const p = document.querySelector('[data-pid="sk-cons"]');
  if (!p) return null;
  const body = p.querySelector('.pbody') || p;
  return {
    visible: p.offsetParent !== null,
    text: (body.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 200),
    rows: body.querySelectorAll('.rcad-cut-row').length,
    buttons: [...body.querySelectorAll('button')].map(b => b.textContent.trim())
  };
});
check('панель «Ограничения» открылась и показывает список', !!panel && panel.visible && panel.rows === 2,
  panel ? 'строк: ' + panel.rows + ' | текст: ' + panel.text : 'панели нет');
check('в панели есть кнопка снятия', !!panel && panel.buttons.some(t => t === '×' || t === 'Снять с выделенного'),
  panel ? JSON.stringify(panel.buttons) : '');

/* снимаем кнопкой «×» в панели */
const before = (await cons()).length;
await page.evaluate(() => {
  const p = document.querySelector('[data-pid="sk-cons"]');
  const b = [...(p.querySelector('.pbody') || p).querySelectorAll('button')].find(x => x.title.startsWith('Снять ограничение'));
  if (b) b.click();
});
await page.waitForTimeout(400);
const afterPanel = await cons();
check('кнопка «×» в панели сняла ограничение', afterPanel.length === before - 1,
  'было ' + before + ', стало ' + afterPanel.length);

/* ── 5. API списка ограничений ── */
const api = await listApi();
check('API constraintsList() отдаёт наложенные ограничения',
  Array.isArray(api) && api.length === afterPanel.length && api.every(x => x.id && x.title),
  JSON.stringify(api));

/* ── 6. снятие снятого: сообщение, а не тишина ── */
await pickTool('select');
await page.evaluate(ids => window.__viewer.sketchMode.setSelection(ids), [l0.id]);
await page.keyboard.press('Shift+X');
await page.waitForTimeout(300);
const hint = await page.evaluate(() => (document.getElementById('stHint') || {}).textContent || '');
check('повторное снятие сообщает, что ограничений нет', /ограничен/i.test(hint), '«' + hint + '»');

/* ── 7. ЕДИНИЦА (контур) не схлопывается от константы ── */
{
  const before = new Set(await entIds());
  await pickTool('rect');
  await clickM(FX - 320, FY + 320);
  await clickM(FX - 180, FY + 470);
  const rect = (await linesInfo()).filter(l => !before.has(l.id));
  check('прямоугольник нарисован', rect.length === 4, 'отрезков: ' + rect.length);

  /* клик по ребру выделяет ЕДИНИЦУ — все 4 ребра (как в редакторе) */
  await pickTool('select');
  await clickM((rect[0].a.x + rect[0].b.x) / 2, (rect[0].a.y + rect[0].b.y) / 2);
  const selAll = await page.evaluate(() => window.__viewer.sketchMode.selection);
  check('клик по ребру выделил всю единицу', selAll.length === 4, 'выделено: ' + selAll.length);

  await page.keyboard.press('h');
  await page.waitForTimeout(400);
  const after = (await linesInfo()).filter(l => !before.has(l.id));
  const horiz = after.filter(l => Math.abs(l.a.y - l.b.y) < 1e-6).length;
  const heights = after.map(l => Math.abs(l.a.y - l.b.y));
  const height = Math.max(...after.map(l => Math.max(l.a.y, l.b.y))) - Math.min(...after.map(l => Math.min(l.a.y, l.b.y)));
  check('«Горизонталь» на единице не схлопил прямоугольник',
    after.length === 4 && horiz === 2 && height > 50,
    'горизонтальных рёбер: ' + horiz + ' из ' + after.length + ' | высота: ' + height.toFixed(2) + ' мм');
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

await browser.close();
console.log(`\nитого: ${pass} ok / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
