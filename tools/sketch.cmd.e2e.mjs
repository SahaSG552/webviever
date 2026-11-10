/**
 * E2E-проверка итерации 10: командная строка и палитра команд, варианты
 * построения (arc2pt/arc3pt/arcC, circ2/circ3, recC), блок параметров у курсора,
 * выделение после удаления узла, магнитное притяжение узла к ближайшему узлу.
 *
 * Запуск:  node tools/sketch.cmd.e2e.mjs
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

const model = page => page.evaluate(() => {
  const m = window.__viewer.sketchMode, s = m.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  return {
    ents: s.entities.map(e => ({
      id: e.id, type: e.type,
      loop: e.meta && e.meta.loop != null ? e.meta.loop : null,
      p1: e.p1 != null ? pts.get(e.p1) : null,
      p2: e.p2 != null ? pts.get(e.p2) : null,
      c: e.c != null ? pts.get(e.c) : null,
      r: e.r
    })),
    sel: m.selection,
    nodeEdit: m.nodeEdit ? m.nodeEdit() : null
  };
});
const proj = (page, x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);
const clickM = async (page, x, y) => {
  const p = await proj(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(120);
};
/** Ввести команду в командную строку и выполнить. */
async function runCmd(page, text) {
  await page.click('.rcad-cmd-line');
  await page.fill('.rcad-cmd-line', text);
  await page.waitForTimeout(200);
  await page.press('.rcad-cmd-line', 'Enter');
  await page.waitForTimeout(250);
}
const tool = page => page.evaluate(() => {
  const b = document.querySelector('.rcad-cmd-tool');
  return b ? b.textContent : '';
});

/* ---------------- 1. палитра команд по набору текста ---------------- */
{
  const page = await openSketch();
  await page.click('.rcad-cmd-line');
  await page.fill('.rcad-cmd-line', 'arc');
  await page.waitForTimeout(300);
  const pal = await page.evaluate(() => {
    const p = document.querySelector('.rcad-cmd-palette');
    if (!p) return null;
    return { visible: getComputedStyle(p).display !== 'none', items: [...p.children].map(c => c.textContent) };
  });
  check('командная строка: палитра подсказывает команды по набору',
    !!(pal && pal.visible && pal.items.length >= 3), JSON.stringify(pal && pal.items));
  check('командная строка: в палитре есть варианты arc2pt/arc3pt',
    !!(pal && pal.items.some(t => /arc2pt/.test(t)) && pal.items.some(t => /arc3pt/.test(t))),
    JSON.stringify(pal && pal.items));
  await page.close();
}

/* ---------------- 2. запуск команды по имени варианта ---------------- */
{
  const page = await openSketch();
  await runCmd(page, 'arc3pt');
  const st = await page.evaluate(() => ({
    tool: document.querySelector('.rcad-cmd-tool').textContent,
    variant: document.querySelector('.rcad-cmd-variant') ? document.querySelector('.rcad-cmd-variant').value : null,
    options: document.querySelector('.rcad-cmd-variant')
      ? [...document.querySelector('.rcad-cmd-variant').options].map(o => o.value) : []
  }));
  check('командная строка: команда «arc3pt» запускает дугу по трём точкам',
    /Дуга/.test(st.tool) && st.variant === 'arc3pt', JSON.stringify(st));
  check('командная строка: список вариантов в панели (arc2pt/arc3pt/arcC)',
    st.options.includes('arc2pt') && st.options.includes('arc3pt') && st.options.includes('arcC'),
    JSON.stringify(st.options));
  // строим дугу по трём точкам
  const before = (await model(page)).ents.filter(e => e.type === 'arc').length;
  await clickM(page, 100, 100);
  await clickM(page, 200, 160);
  await clickM(page, 120, 220);
  await page.waitForTimeout(300);
  const after = (await model(page)).ents.filter(e => e.type === 'arc').length;
  check('дуга по трём точкам: построена', after === before + 1, 'дуг было ' + before + ', стало ' + after);
  await page.close();
}

/* ---------------- 3. окружность по двум точкам (диаметр) ---------------- */
{
  const page = await openSketch();
  await runCmd(page, 'circ2');
  const before = (await model(page)).ents.filter(e => e.type === 'circle').length;
  await clickM(page, 120, 120);
  await clickM(page, 320, 240);
  await page.waitForTimeout(300);
  const st = await model(page);
  const circ = st.ents.filter(e => e.type === 'circle').pop();
  const d = circ ? Math.hypot(circ.c.x - 120, circ.c.y - 120) * 2 : 0;
  const expect = Math.hypot(200, 120);
  check('окружность по двум точкам: диаметр = расстояние между точками',
    st.ents.filter(e => e.type === 'circle').length === before + 1 && Math.abs(d - expect) < 0.5,
    'D=' + d.toFixed(2) + ' ожидалось ' + expect.toFixed(2));
  await page.close();
}

/* ---------------- 4. блок параметров у курсора ---------------- */
{
  const page = await openSketch();
  await runCmd(page, 'line');
  await page.mouse.move(700, 500);
  await page.waitForTimeout(250);
  const dyn = await page.evaluate(() => {
    const d = document.querySelector('.rcad-cmd-dyn');
    if (!d) return null;
    const r = d.getBoundingClientRect();
    return { visible: getComputedStyle(d).display !== 'none', x: Math.round(r.x), y: Math.round(r.y), text: d.textContent.trim() };
  });
  check('параметры у курсора: блок показан и следует за мышью',
    !!(dyn && dyn.visible && dyn.y > 300 && dyn.y < 700), JSON.stringify(dyn));
  await page.close();
}

/* ---------------- 5. после удаления узла выделение кликом работает ---------------- */
{
  const page = await openSketch();
  const st0 = await model(page);
  const line = st0.ents.find(e => e.type === 'line' && e.loop === 0);
  const mid = { x: (line.p1.x + line.p2.x) / 2, y: (line.p1.y + line.p2.y) / 2 };
  // режим узлов
  const scr = await proj(page, mid.x, mid.y);
  await page.mouse.dblclick(scr.x, scr.y);
  await page.waitForTimeout(300);
  // рамка по узлам отрезка
  const M = 40;
  const p1 = await proj(page, Math.min(line.p1.x, line.p2.x) - M, Math.min(line.p1.y, line.p2.y) - M);
  const p2 = await proj(page, Math.max(line.p1.x, line.p2.x) + M, Math.max(line.p1.y, line.p2.y) + M);
  await page.mouse.move(p1.x, p1.y);
  await page.mouse.down();
  await page.mouse.move(p2.x, p2.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(250);
  const selNodes = await page.evaluate(() => window.__viewer.sketchMode.nodeEdit());
  check('узлы: рамка выбрала узлы', !!selNodes && selNodes.sel.length >= 3, JSON.stringify(selNodes));
  // удаляем узлы
  await page.keyboard.press('Delete');
  await page.waitForTimeout(350);
  const st1 = await model(page);
  check('узлы: после удаления режим узлов закрыт', !st1.nodeEdit, JSON.stringify(st1.nodeEdit));
  // теперь обычное выделение кликом должно работать
  // (итерация 44: клик выделяет ЕДИНИЦУ — контур детали целиком, а не ребро)
  const other = st1.ents.find(e => e.type === 'line' && e.loop === 0);
  const om = { x: (other.p1.x + other.p2.x) / 2, y: (other.p1.y + other.p2.y) / 2 };
  await clickM(page, om.x, om.y);
  await page.waitForTimeout(250);
  const st2 = await model(page);
  const contourIds = st1.ents.filter(e => e.loop === 0).map(e => e.id);
  check('узлы: после удаления узла выделение кликом снова работает',
    contourIds.length > 0 && st2.sel.length === contourIds.length
    && contourIds.every(id => st2.sel.includes(id)), JSON.stringify(st2.sel));
  await page.close();
}

/* ---------------- 6. узел притягивается к ближайшему узлу ---------------- */
{
  const page = await openSketch();
  const st0 = await model(page);
  const lines = st0.ents.filter(e => e.type === 'line' && e.loop === 0);
  const a = lines[0], b = lines[1];
  // тянем конец первого отрезка к концу второго
  const from = a.p1, to = b.p2;
  const scr = await proj(page, from.x, from.y);
  await page.mouse.dblclick(scr.x, scr.y);
  await page.waitForTimeout(300);
  const dst = await proj(page, to.x, to.y);
  await page.mouse.move(scr.x, scr.y);
  await page.mouse.down();
  await page.mouse.move(dst.x + 2, dst.y + 2, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const st1 = await model(page);
  const moved = st1.ents.find(e => e.id === a.id);
  const p = moved && (moved.p1.id === undefined ? null : null);
  const near = st1.ents.find(e => e.id === b.id);
  const d = moved && near ? Math.hypot(
    (moved.p1 ? moved.p1.x : 0) - (near.p2 ? near.p2.x : 0),
    (moved.p1 ? moved.p1.y : 0) - (near.p2 ? near.p2.y : 0)) : 999;
  check('узлы: перетаскиваемый узел примагничивается к ближайшему узлу',
    d < 0.5, 'Δ=' + d.toFixed(3));
  await page.close();
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

console.log(`\nитого: ${pass} ok, ${fail} FAIL`);
await browser.close();
process.exit(fail ? 1 : 0);
