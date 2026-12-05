/**
 * E2E: привязки — только при манипуляции (правило §2d-refactor-plan Ф4,
 * жалоба «линии привязок при простом ведении курсора»).
 *
 *   node tools/sketch.snapgate.e2e.mjs
 *   SKETCH_URL=http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top ...
 *
 * Проверяет snap() (window.__viewer.sketchMode.snap):
 *   1. ховер инструментом «Выбор» — snap null (даже над вершиной контура);
 *   2. активная команда (line) — snap НЕ null (объектная привязка работает);
 *   3. перетаскивание узла — snap НЕ null во время драга;
 *   4. после отпускания/отмены — snap снова null на ховере.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(p => existsSync(p));
const EXE = BROWSERS[0];
const URL_ = process.env.SKETCH_URL || 'http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top';

const browser = await chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e).split('\n')[0]));

await page.goto(URL_, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode && window.__viewer.sketchMode.sketch, { timeout: 60000 });
await page.waitForTimeout(800);

const model = () => page.evaluate(() => {
  const m = window.__viewer.sketchMode, s = m.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  const line = s.entities.find(e => e.type === 'line' && e.p1 != null && e.p2 != null);
  return line ? { a: pts.get(line.p1), b: pts.get(line.p2) } : null;
});
const proj = (x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);
const snapOf = () => page.evaluate(() => window.__viewer.sketchMode.snap ? window.__viewer.sketchMode.snap() : null);
const moveM = async (x, y) => { const p = await proj(x, y); await page.mouse.move(p.x, p.y); await page.waitForTimeout(120); };
const clickM = async (x, y) => { const p = await proj(x, y); await page.mouse.click(p.x, p.y); await page.waitForTimeout(120); };

let pass = 0, failN = 0;
const check = (name, ok, info = '') => { ok ? pass++ : failN++; console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? '   :: ' + info : '')); };

const seg = await model();
if (!seg) { console.log('FAIL нет линии в скетче'); await browser.close(); process.exit(1); }

// 1. ховер «Выбор» над вершиной A — привязки не должно быть
await moveM(seg.a.x, seg.a.y);
let s = await snapOf();
check('1. ховер «Выбор» над вершиной: snap === null', s == null, JSON.stringify(s));

// точка вдали от геометрии
await moveM(seg.a.x + 300, seg.a.y + 300);
s = await snapOf();
check('1b. ховер «Выбор» в пустоте: snap === null', s == null, JSON.stringify(s));

// 2. активная команда line — привязка работает
await page.evaluate(() => window.__viewer.sketchMode.setTool('line'));
await page.waitForTimeout(150);
await moveM(seg.a.x, seg.a.y);
s = await snapOf();
check('2. команда line над вершиной: snap !== null (любая объектная привязка)',
  s != null && s.kind !== 'free' && s.kind !== 'align', JSON.stringify(s));

// отмена команды
await page.keyboard.press('Escape');
await page.waitForTimeout(150);

// 3. перетаскивание узла — привязка во время драга
await page.evaluate(() => window.__viewer.sketchMode.setTool('select'));
await page.waitForTimeout(150);
const pa = await proj(seg.a.x, seg.a.y);
await page.mouse.move(pa.x, pa.y);
await page.waitForTimeout(100);
await page.mouse.down();
await page.mouse.move(pa.x + 40, pa.y + 10, { steps: 5 });
await page.waitForTimeout(120);
s = await snapOf();
check('3. драг узла: snap !== null (манипуляция)', s != null, JSON.stringify(s));
await page.mouse.up();
await page.waitForTimeout(200);

// откат возможного сдвига узла — Ctrl+Z (история)
await page.keyboard.press('Control+z');
await page.waitForTimeout(200);

// 4. ховер после драга — снова нет привязки
await moveM(seg.a.x, seg.a.y);
s = await snapOf();
check('4. ховер после драга: snap === null', s == null, JSON.stringify(s));

/* ── 5. Режимы Rhino (Perp/Tan/Parallel) — тумблеры в меню привязок ── */
await page.click("button[data-bid^='bv.sk2d.snaptb:Состав']");
await page.waitForTimeout(200);
const modeRows = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.rcad-snaprow')];
  return {
    perp: rows.some(r => (r.querySelector('span') || {}).textContent === 'Перпендикуляр'),
    tan: rows.some(r => (r.querySelector('span') || {}).textContent === 'Касательная'),
    par: rows.some(r => (r.querySelector('span') || {}).textContent === 'Параллельно'),
  };
});
check('5. в меню привязок есть Перпендикуляр/Касательная/Параллельно',
  modeRows.perp && modeRows.tan && modeRows.par, JSON.stringify(modeRows));
await page.keyboard.press('Escape');
await page.waitForTimeout(150);

/* ── 6. Перпендикуляр функционально: линия из точки — основание на ребре ── */
const cont = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  const e = s.entities.find(e => e.type === 'line' && e.meta && e.meta.loop === 0 &&
    Math.abs(pts.get(e.p1).y - pts.get(e.p2).y) < 1e-6);
  if (!e) return null;
  const a = pts.get(e.p1), b = pts.get(e.p2);
  return { x1: Math.min(a.x, b.x), x2: Math.max(a.x, b.x), y: a.y };
});
if (cont) {
  // база — над точкой в 1/3 ребра: основание не совпадает с концами
  // и серединой (иначе обычный оснап — endpoint/midpoint — сильнее perp)
  const bx = cont.x1 + (cont.x2 - cont.x1) / 3, by = cont.y + 120;
  const foot = { x: bx, y: cont.y };
  await page.evaluate(() => window.__viewer.sketchMode.setTool('line'));
  await page.waitForTimeout(150);
  await moveM(bx + 60, by);                       // в стороне — нет кандидатов
  await clickM(bx, by);                           // базовая точка
  await moveM(foot.x, foot.y);                    // курсор на основании
  const sp = await snapOf();
  check('6. перпендикуляр от базы к ребру: kind=perp', sp != null && sp.kind === 'perp', JSON.stringify(sp));
  await page.keyboard.press('Escape');            // отмена сессии без построения
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
} else {
  check('6. перпендикуляр: в контуре нет горизонтального ребра', false);
}

console.log('ошибки страницы:', errors.length ? errors.slice(0, 4) : 'нет');
console.log(`ИТОГ: ${pass} ok, ${failN} FAIL`);
await browser.close();
process.exitCode = failN ? 1 : 0;
