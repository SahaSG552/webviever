/**
 * 3D-регрессия профиля паза на public/samples/Test.b3d.
 *
 * Нестандартный призмовый профиль у края панели ранее падал в OCCT:
 * CUT_TRIES не передавал nudge в призмовую ветку cutSolid. Здесь проверяем
 * полный путь редактор сечения → cut.prof → buildPanel без cutFails.
 *
 * Запуск: node tools/sketch.profile3d.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const EXE = [
  process.env.SKETCH_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean).find(p => existsSync(p));
const URL_ = process.env.SKETCH_URL
  || 'http://localhost:5181/?sample=Test.b3d&sketch=3985&face=top';

let pass = 0, fail = 0;
const check = (name, ok, info = '') => {
  ok ? pass++ : fail++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? '   :: ' + info : ''));
};

const browser = await chromium.launch({
  executablePath: EXE,
  headless: !process.env.SKETCH_HEADFUL,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const pageErrors = [], consoleErrors = [];
page.on('pageerror', e => pageErrors.push(e.message));
page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForFunction(() => window.__viewer.brepByUid && window.__viewer.brepByUid.has('3985'), null, { timeout: 180000 });
await page.waitForTimeout(500);

const panelNode = () => page.evaluate(() => {
  const walk = n => {
    if (!n) return null;
    if (String(n.uid) === '3985') return n;
    for (const c of (n.children || [])) { const r = walk(c); if (r) return r; }
    return null;
  };
  return walk(window.__viewer.model.root);
});
const panelDebug = () => page.evaluate(async () => {
  const walk = n => {
    if (!n) return null;
    if (String(n.uid) === '3985') return n;
    for (const c of (n.children || [])) { const r = walk(c); if (r) return r; }
    return null;
  };
  return window.__viewer.brepDebug.panelDebug(walk(window.__viewer.model.root).panel);
});
const clickSec = async (x, y) => {
  const p = await page.evaluate(([x, y]) => {
    const m = window.__viewer.sketchMode;
    const q = m.section.project({ x, y });
    const cv = document.querySelector('.rcad-sk-section-canvas');
    if (!cv || !q) return null;
    const r = cv.getBoundingClientRect();
    return { x: r.left + q.x, y: r.top + q.y };
  }, [x, y]);
  if (!p) throw new Error('нет холста сечения');
  const tag = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.tagName || 'null', [p.x, p.y]);
  if (tag !== 'CANVAS') throw new Error(`точка (${x},${y}) перекрыта: ${tag}`);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(120);
};

const beforePanel = await panelNode();
const beforeCut = JSON.parse(JSON.stringify(beforePanel.panel.cuts[0]));
const beforeDebug = await panelDebug();
check('Test.b3d: исходная панель собрана', beforeDebug && beforeDebug.volume > 0,
  beforeDebug ? `volume=${Math.round(beforeDebug.volume)}` : JSON.stringify(beforeDebug));

await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  m.section.open(0);
  m.section.clear();
});
await page.click('.sk2d-tb button[data-id="line"]');
const pts = [[0, 0], [10, 0], [10, 6], [5, 6], [0, 3], [0, 0]];
for (let i = 0; i < pts.length - 1; i++) {
  await clickSec(...pts[i]);
  await clickSec(...pts[i + 1]);
}
const contour = await page.evaluate(() => window.__viewer.sketchMode.section.contour());
check('редактор: нестандартный профиль построен (5 линий)',
  contour && contour.closed && contour.elems.length === 5 && contour.elems.every(e => e.t === 'line'),
  contour ? `closed=${contour.closed} elems=${contour.elems.length}` : 'нет контура');
await page.click('.panel[data-pid="sk-section"] button.rcad-tree-btn:has-text("Применить к операции")');
await page.waitForTimeout(350);
await page.evaluate(() => window.__viewer.sketchMode.applyEdits());
await page.waitForTimeout(2500);

const afterPanel = await panelNode();
const afterCut = afterPanel.panel.cuts[0];
check('модель: cut.prof сохранён как 5-линейный профиль',
  String(afterCut.ptype) === '1' && afterCut.prof?.elems?.length === 5,
  `ptype=${afterCut.ptype} prof=${afterCut.prof?.elems?.length}`);
check('модель: траектория не изменилась при правке профиля',
  JSON.stringify(afterCut.traj) === JSON.stringify(beforeCut.traj),
  `before=${beforeCut.traj?.elems?.length} after=${afterCut.traj?.elems?.length}`);
const roles = await page.evaluate(() => window.__viewer.sketchMode.sketch.entities
  .filter(e => e.meta && e.meta.role === 'profile').length);
check('канвас: профиль не попал в сущности детали', roles === 0, `role=profile count=${roles}`);

const afterDebug = await panelDebug();
check('3D: все пазы построены без cutFails', afterDebug && Array.isArray(afterDebug.cutFails) && afterDebug.cutFails.length === 0,
  afterDebug ? JSON.stringify(afterDebug.cutFails) : JSON.stringify(afterDebug));
check('3D: панель валидна после нестандартного паза', afterDebug && afterDebug.valid === true,
  afterDebug ? `valid=${afterDebug.valid}` : '');
check('3D: материал действительно удалён', afterDebug && beforeDebug && afterDebug.volume < beforeDebug.volume,
  afterDebug && beforeDebug ? `${Math.round(beforeDebug.volume)} → ${Math.round(afterDebug.volume)}` : '');
check('консоль: нет SM_ERR/cut failed', !consoleErrors.some(e => /SM_ERR|cut failed/i.test(e)),
  consoleErrors.filter(e => /SM_ERR|cut failed/i.test(e)).slice(0, 2).join(' | '));
check('без JS pageerror', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

console.log('\nИТОГО: ' + pass + ' ok, ' + fail + ' FAIL');
await browser.close();
process.exit(fail ? 1 : 0);
