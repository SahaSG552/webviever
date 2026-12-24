/**
 * E2E-проверка 2D-редактора скетча в настоящем браузере.
 *
 * Встроенный браузер сессии не доставляет синтетический ввод (клики не меняют
 * состояние), поэтому проверка идёт через Playwright + локальный Chrome/Edge:
 * ввод настоящий (isTrusted), страница — та же, что у пользователя.
 *
 * Запуск:
 *   node tools/sketch.ui.e2e.mjs
 *   SKETCH_URL=... SKETCH_BROWSER=... node tools/sketch.ui.e2e.mjs
 *
 * Требуется запущенный dev-сервер (npm run dev) и playwright-core
 * (npm i -D playwright-core) + установленный Chrome или Edge.
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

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
const report = [];
function check(name, ok, info = '') {
  ok ? pass++ : fail++;
  const s = (ok ? 'ok   ' : 'FAIL ') + name + (info ? '   :: ' + info : '');
  report.push(s);
  console.log(s);
}

const browser = await chromium.launch({
  executablePath: EXE,
  headless: process.env.SKETCH_HEADFUL ? false : true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
const pageErrors = [];
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 4).join(' | ')));

const state = () => page.evaluate(() => {
  const m = window.__viewer.sketchMode, s = m.sketch;
  return {
    ents: s.entities.map(e => ({
      id: e.id, type: e.type, loop: e.meta && e.meta.loop, aux: !!(e.meta && e.meta.aux),
      p1: e.p1, p2: e.p2, c: e.c, x: e.x, y: e.y
    })),
    pts: s.points.map(p => ({ id: p.id, x: p.x, y: p.y })),
    sel: m.selection
  };
});
const proj = (x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);
const clickM = async (x, y) => { const p = await proj(x, y); await page.mouse.click(p.x, p.y); await page.waitForTimeout(70); };
const dragM = async (x0, y0, x1, y1, mods = []) => {
  const a = await proj(x0, y0), b = await proj(x1, y1);
  for (const m of mods) await page.keyboard.down(m);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
  for (const m of mods) await page.keyboard.up(m);
  await page.waitForTimeout(70);
};
// Экранные координаты для проверок, которые не должны зависеть от того,
// попала ли мировая точка под панель или статусную строку.
const clickS = async (x, y) => { await page.mouse.click(x, y); await page.waitForTimeout(70); };
const dragS = async (x0, y0, x1, y1, mods = []) => {
  for (const m of mods) await page.keyboard.down(m);
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x1, y1, { steps: 12 });
  await page.mouse.up();
  for (const m of mods) await page.keyboard.up(m);
  await page.waitForTimeout(70);
};
const pickTool = async id => {
  await page.click(`.sk2d-tb button[data-id="${id}"]`);
  await page.waitForTimeout(60);
  return page.getAttribute(`.sk2d-tb button[data-id="${id}"]`, 'aria-pressed');
};
const topClass = async title => page.evaluate(t => {
  // подсказка на время наведения снимает title (чтобы не было нативного
  // тултипа) и хранит текст в data-bv-tip — читаем оба канала
  const b = [...document.querySelectorAll('.tb-band .sk2d-tb')]
    .find(x => (x.getAttribute('title') || x.dataset.bvTip || '').startsWith(t));
  return b ? b.className : null;
}, title);
const pt = (st, id) => st.pts.find(p => p.id === id);
const auxOf = st => st.ents.filter(e => e.type === 'xline');
const screenBox = id => page.evaluate(id => {
  const m = window.__viewer.sketchMode, s = m.sketch;
  const e = s.entities.find(x => x.id === id);
  if (!e) return null;
  const ids = [e.p1, e.p2, e.c].filter(v => v != null);
  const ps = ids.map(pid => s.points.find(p => p.id === pid)).filter(Boolean).map(p => m.view.project(p));
  if (!ps.length) return null;
  return {
    x0: Math.min(...ps.map(p => p.x)), x1: Math.max(...ps.map(p => p.x)),
    y0: Math.min(...ps.map(p => p.y)), y1: Math.max(...ps.map(p => p.y))
  };
}, id);

try {
  await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
  await page.waitForTimeout(400);

  const geo = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const ids = new Set();
    for (const e of s.entities) if (e.meta && e.meta.loop === 0) for (const v of [e.p1, e.p2, e.c]) if (v != null) ids.add(v);
    const ps = s.points.filter(p => ids.has(p.id));
    const xs = ps.map(p => p.x), ys = ps.map(p => p.y);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  check('скетч открыт: наружный контур из 4 отрезков',
    (await state()).ents.filter(e => e.loop === 0).length === 4,
    `контур ${geo.x0}..${geo.x1} × ${geo.y0}..${geo.y1}`);

  const layout = await page.evaluate(() => {
    const rect = e => { const r = e.getBoundingClientRect(); return { x:r.x, y:r.y, w:r.width, h:r.height }; };
    const visible = e => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
    const options = document.querySelector('.rcad-skoptions');
    const or = options && visible(options) ? rect(options) : null;
    const bands = [...document.querySelectorAll('.tb-band')].filter(visible).map(rect);
    const overlaps = or && bands.some(b => !(or.x + or.w <= b.x || b.x + b.w <= or.x || or.y + or.h <= b.y || b.y + b.h <= or.y));
    const floatingPanels = [...document.querySelectorAll('.rcad-panel')].filter(e => visible(e) && !e.closest('.panel .pbody')).length;
    return { palette: document.querySelectorAll('.rcad-palette').length, options: or, overlaps, floatingPanels };
  });
  check('2D UI: плавающей палитры инструментов нет', layout.palette === 0, `rcad-palette=${layout.palette}`);
  check('2D UI: опции эскиза не перекрывают тулбары', !!layout.options && !layout.overlaps, JSON.stringify(layout.options));
  check('2D UI: панели содержатся в dock-контейнерах', layout.floatingPanels === 0, `floating=${layout.floatingPanels}`);

  // свободная зона слева от детали — под вспомогательные построения
  const FX0 = geo.x0 - 900, FX1 = geo.x0 - 100;
  const FY = geo.y0 + 300;

  /* ---------- 1. топбар: Орто / Сетка ---------- */
  const ortho0 = await topClass('Орто — привязка');
  await page.click('.tb-band .sk2d-tb[title^="Орто — привязка"], .tb-band .sk2d-tb[data-bv-tip^="Орто — привязка"]');
  await page.waitForTimeout(60);
  const ortho1 = await topClass('Орто — привязка');
  check('топбар: «Орто» переключается', ortho0 !== ortho1, `${ortho0} → ${ortho1}`);

  const grid0 = await topClass('Сетка: показать сетку');
  await page.click('.tb-band .sk2d-tb[title^="Сетка: показать сетку"], .tb-band .sk2d-tb[data-bv-tip^="Сетка: показать сетку"]');
  await page.waitForTimeout(80);
  const grid1 = await topClass('Сетка: показать сетку');
  check('топбар: «Сетка» переключается', grid0 !== grid1, `${grid0} → ${grid1}`);
  await page.click('.tb-band .sk2d-tb[title^="Сетка: показать сетку"], .tb-band .sk2d-tb[data-bv-tip^="Сетка: показать сетку"], .tb-band .sk2d-tb[data-bv-tip^="Сетка: показать сетку"]');   // вернуть как было
  await page.waitForTimeout(60);

  /* ---------- 2. бесконечная прямая ---------- */
  check('тулбар: инструмент «Прямая» активируется', (await pickTool('xline')) === 'true');
  let st = await state();
  const n0 = st.ents.length;
  await clickM(FX0, FY);
  await clickM(FX1, FY);
  st = await state();
  const xlines = auxOf(st);
  check('построение: бесконечная прямая добавлена',
    st.ents.length === n0 + 1 && xlines.length === 1 && xlines[0].aux === true,
    `сущностей ${n0} → ${st.ents.length}, xline=${xlines.length}`);
  const src = xlines[0];
  const srcDir = { x: src.x, y: src.y };

  /* ---------- 3. параллельная от вспомогательной прямой ---------- */
  check('тулбар: «Параллельная» активируется', (await pickTool('auxParallel')) === 'true');
  const before = (await state()).ents.length;
  await clickM((FX0 + FX1) / 2, FY);            // указать элемент (прямую)
  await clickM((FX0 + FX1) / 2, FY + 300);      // точка для параллельной
  st = await state();
  const par = auxOf(st).filter(e => e.id !== src.id);
  const parOk = par.length === 1 && Math.abs(par[0].x * srcDir.y - par[0].y * srcDir.x) < 1e-9;
  check('построение: параллельная строится от бесконечной прямой', parOk,
    `новых прямых ${par.length}, направление (${par[0] && par[0].x.toFixed(3)}, ${par[0] && par[0].y.toFixed(3)})`);

  /* ---------- 4. нормаль ---------- */
  check('тулбар: «Нормаль» активируется', (await pickTool('auxNormal')) === 'true');
  const beforeN = (await state()).ents.length;
  await clickM((FX0 + FX1) / 2, FY);
  await clickM((FX0 + FX1) / 2, FY + 300);
  st = await state();
  const nor = auxOf(st).filter(e => e.id !== src.id && e.id !== (par[0] || {}).id);
  const norOk = nor.length === 1 && Math.abs(nor[0].x * srcDir.x + nor[0].y * srcDir.y) < 1e-9;
  check('построение: нормаль перпендикулярна прямой', norOk,
    `новых прямых ${nor.length}, направление (${nor[0] && nor[0].x.toFixed(3)}, ${nor[0] && nor[0].y.toFixed(3)})`);

  /* ---------- 5. биссектриса: сперва обычный отрезок через прямые ---------- */
  check('тулбар: «Отрезок» активируется', (await pickTool('line')) === 'true');
  // Диагональ вне нормали: иначе второй клик попадает сразу в две коллинеарные
  // бесконечные прямые и bisector получает параллельные элементы.
  await clickM(FX0 + 100, FY - 200);
  await clickM(FX1 - 100, FY + 200);
  st = await state();
  const solidLine = st.ents.filter(e => e.type === 'line' && e.loop == null).pop();
  check('построение: отрезок создан', !!solidLine, `отрезков без контура: ${st.ents.filter(e => e.type === 'line' && e.loop == null).length}`);

  check('тулбар: «Биссектриса» активируется', (await pickTool('bisector')) === 'true');
  const beforeB = (await state()).ents.length;
  await clickM(FX0 + 200, FY);                  // первая прямая вне пересечения с нормалью
  await clickM(FX0 + 250, FY - 100);            // точка диагонали вне остальных прямых
  st = await state();
  const bis = auxOf(st).filter(e => e.id !== src.id && e.id !== (par[0] || {}).id && e.id !== (nor[0] || {}).id);
  const bisOk = bis.length === 2 && Math.abs(bis[0].x * bis[1].x + bis[0].y * bis[1].y) < 1e-9;
  check('построение: две взаимно перпендикулярные биссектрисы', bisOk, `биссектрис ${bis.length}`);

  /* ---------- 5б. снимок: вспомогательные построения на чертеже ---------- */
  const shotBuilds = join(ROOT, 'docs', 'superpowers', 'specs', 'assets', '2026-10-25-sketch-aux-builds.png');
  if (!existsSync(dirname(shotBuilds))) mkdirSync(dirname(shotBuilds), { recursive: true });
  await page.screenshot({ path: shotBuilds });
  console.log('снимок: ' + shotBuilds);

  /* ---------- 6. рамка выделения «в окне» ---------- */
  await pickTool('select');
  const lineBox = await screenBox(solidLine.id);
  const drawArea = await page.evaluate(() => window.__viewer.sketchMode.area());
  const margin = 15;
  const boxX0 = Math.max(drawArea.x + 4, lineBox.x0 - margin);
  const boxY0 = Math.max(drawArea.y + 4, lineBox.y0 - margin);
  const boxX1 = Math.min(drawArea.x + drawArea.w - 4, lineBox.x1 + margin);
  const boxY1 = Math.min(drawArea.y + drawArea.h - 4, lineBox.y1 + margin);
  await dragS(boxX0, boxY0, boxX1, boxY1);   // слева→справа = «в окне»
  st = await state();
  const winIds = st.sel;
  const winOk = winIds.length === 1 && winIds[0] === solidLine.id;
  check('выделение: рамка «в окне» (слева→справа) берёт только целиком внутри', winOk,
    `выбрано ${winIds.length}: ${winIds.join(',')} (ожидался отрезок ${solidLine.id})`);

  /* ---------- 7. рамка «через» (справа→лево) ---------- */
  const crossDrag = async (mods = []) => {
    const a = await page.evaluate(() => window.__viewer.sketchMode.area());
    const lineY = (await proj(FX0, FY)).y;
    const y = Math.max(a.y + 30, Math.min(a.y + a.h - 30, lineY));
    const y0 = Math.min(a.y + a.h - 10, y + 120);
    const y1 = Math.max(a.y + 10, y - 120);
    await dragS(a.x + a.w - 15, y0, a.x + 15, y1, mods);
  };
  await crossDrag();
  st = await state();
  const crossHasAux = st.sel.some(id => { const e = st.ents.find(x => x.id === id); return e && e.type === 'xline'; });
  check('выделение: рамка «через» (справа→лево) берёт пересекающие, включая вспомогательные прямые',
    st.sel.length > 0 && crossHasAux,
    `выбрано ${st.sel.length}, есть вспомогательная: ${crossHasAux}`);

  /* ---------- 8. Shift добавляет, Ctrl снимает ---------- */
  // Короткий отрезок в видимой свободной зоне экрана. Мировые координаты
  // рядом с нижним краем кадра попадали на статусную строку после docking.
  const beforeLine2 = new Set((await state()).ents.map(e => e.id));
  await pickTool('line');
  await clickS(300, 650);
  await clickS(450, 650);
  st = await state();
  const line2 = st.ents.find(e => !beforeLine2.has(e.id) && e.type === 'line');
  check('выделение: тестовый отрезок создан на холсте', !!line2, `новая сущность ${line2?.id}`);

  await pickTool('select');
  await crossDrag();   // базовое выделение «через»
  const selA = (await state()).sel.length;
  await dragS(250, 600, 500, 700, ['Shift']);   // окно вокруг тестового отрезка
  const selB = (await state()).sel.length;
  const selBIds = (await state()).sel;
  check('выделение: Shift добавляет к текущему', selB > selA && !!line2 && selBIds.includes(line2.id), `${selA} → ${selB}`);

  const selC0 = (await state()).sel.length;
  await crossDrag(['Control']);   // «через» по той же области
  const selC = (await state()).sel.length;
  check('выделение: Ctrl снимает из текущего', selC < selC0, `${selC0} → ${selC}`);

  /* ---------- 9. Esc снимает выделение ---------- */
  await crossDrag();
  const selBeforeEsc = (await state()).sel.length;
  await page.keyboard.press('Escape');
  await page.waitForTimeout(90);
  const afterEsc = await state().catch(() => null);
  check('выделение: Esc снимает выделение (редактор остаётся открытым)',
    !!afterEsc && afterEsc.sel.length === 0 && selBeforeEsc > 0,
    `было ${selBeforeEsc}, стало ${afterEsc ? afterEsc.sel.length : 'режим закрыт'}`);

  /* ---------- 10. история Ctrl+Z / Ctrl+Y ---------- */
  const cnt0 = (await state()).ents.length;
  await pickTool('xline');
  await clickM(FX0, FY + 600);
  await clickM(FX1, FY + 600);
  const cnt1 = (await state()).ents.length;
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(120);
  const cnt2 = (await state()).ents.length;
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(120);
  const cnt3 = (await state()).ents.length;
  check('история: Ctrl+Z отменяет построение, Ctrl+Y возвращает',
    cnt1 === cnt0 + 1 && cnt2 === cnt0 && cnt3 === cnt0 + 1,
    `${cnt0} → ${cnt1} → ${cnt2} → ${cnt3}`);

  /* ---------- 11. меню привязок + привязка к сетке ---------- */
  await page.click('.tb-band .sk2d-tb[title^="Состав активных привязок"], .tb-band .sk2d-tb[data-bv-tip^="Состав активных привязок"]');
  await page.waitForTimeout(120);
  const menu = await page.evaluate(() => {
    const m = document.querySelector('.rcad-snapmenu');
    if (!m) return null;
    return {
      rows: m.querySelectorAll('.rcad-snaprow').length,
      checks: [...m.querySelectorAll('input[type=checkbox]')].map(c => c.checked),
      labels: [...m.querySelectorAll('.rcad-snaprow span')].map(s => s.textContent)
    };
  });
  check('меню привязок открывается и перечисляет режимы',
    !!menu && menu.rows === 15 && menu.labels.includes('Сетка')
      && menu.labels.includes('Выравнивание') && menu.labels.includes('Осевые ограничения')
      && menu.labels.includes('Перпендикуляр') && menu.labels.includes('Касательная')
      && menu.labels.includes('Параллельно'),
    menu ? `${menu.rows} строк: ${menu.labels.join(', ')}` : 'меню не найдено');
  // включаем «Сетка» (по умолнию выключена)
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.rcad-snaprow')];
    const row = rows.find(r => r.textContent.trim() === 'Сетка');
    row.querySelector('input').click();
  });
  await page.waitForTimeout(80);
  const gridChecked = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('.rcad-snaprow')];
    const row = rows.find(r => r.textContent.trim() === 'Сетка');
    return row.querySelector('input').checked;
  });
  check('меню привязок: галочка «Сетка» ставится', gridChecked === true);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);

  // поведенческая проверка привязки к сетке: точка (123.4, 567.8) → узел (120, 570)
  await pickTool('line');
  await clickM(geo.x0 - 700, geo.y0 + 1200);
  await clickM(123.4, 567.8);
  st = await state();
  const lastLine = st.ents.filter(e => e.type === 'line' && e.loop == null).pop();
  const endPt = lastLine ? pt(st, lastLine.p2) : null;
  const snapped = endPt && Math.abs(endPt.x - 120) < 1e-6 && Math.abs(endPt.y - 570) < 1e-6;
  check('привязки: «Сетка» притягивает точку к узлу (120; 570)', !!snapped,
    endPt ? `получено (${endPt.x.toFixed(2)}; ${endPt.y.toFixed(2)})` : 'отрезок не найден');

  /* ---------- 12. резиновая нить ---------- */
  await pickTool('rubber');
  const contourPts = st0 => st0.ents.filter(e => e.loop === 0)
    .flatMap(e => [e.p1, e.p2]).filter(v => v != null)
    .map(id => { const p = st0.pts.find(q => q.id === id); return p ? `${p.x.toFixed(3)};${p.y.toFixed(3)}` : ''; })
    .sort().join('|');
  const beforeRub = contourPts(await state());
  // окно на левой кромке детали
  await clickM(geo.x0 - 50, geo.y0 + 200);
  await clickM(geo.x0 + 200, geo.y0 + 600);
  await clickM(geo.x0 + 100, geo.y0 + 400);     // базовая точка
  await clickM(geo.x0 + 300, geo.y0 + 400);     // вектор +200 мм по X
  st = await state();
  const afterRub = contourPts(st);
  check('резиновая нить: фрагмент контура смещён вектором', beforeRub !== afterRub,
    `контур изменился: ${beforeRub !== afterRub}`);

  /* ---------- 13. панель «Контур и вырезы»: удаление вспомогательных ---------- */
  await pickTool('contour');
  await page.waitForTimeout(250);
  const auxBefore = (await state()).ents.filter(e => e.aux).length;
  const delBtn = await page.$('button:text("Удалить вспомогательные")');
  if (!delBtn) {
    check('панель «Контур и вырезы»: кнопка «Удалить вспомогательные» есть', false, 'кнопка не найдена');
  } else {
    await delBtn.click();
    await page.waitForTimeout(200);
    const auxAfter = (await state()).ents.filter(e => e.aux).length;
    check('панель «Контур и вырезы»: «Удалить вспомогательные» чистит построения',
      auxBefore > 0 && auxAfter === 0, `вспомогательных ${auxBefore} → ${auxAfter}`);
  }

  /* ---------- 14. снимок редактора ---------- */
  const shot = join(ROOT, 'docs', 'superpowers', 'specs', 'assets', '2026-10-25-sketch-aux-tools-e2e.png');
  if (!existsSync(dirname(shot))) mkdirSync(dirname(shot), { recursive: true });
  await page.screenshot({ path: shot });
  console.log('снимок: ' + shot);

  /* ---------- 15. «Применить»: вспомогательные не попадают в контур детали ---------- */
  await pickTool('xline');
  await clickM(FX0, FY + 700);
  await clickM(FX1, FY + 700);
  const auxBuilt = (await state()).ents.filter(e => e.aux).length;
  await page.click('.tb-band .sk2d-tb[title^="Применить"], .tb-band .sk2d-tb[data-bv-tip^="Применить"]');      // «Применить»
  await page.waitForTimeout(400);
  const applied = await page.evaluate(() => {
    const m = window.__viewer.model;
    let node = null;
    const walk = n => {
      if (String(n.uid) === '577') { node = n; return; }
      for (const c of n.children || []) if (!node) walk(c);
    };
    if (m && m.root) walk(m.root);
    if (!node || !node.panel) return null;
    const p = node.panel;
    const flat = [];
    const walkElems = arr => {
      for (const e of arr || []) {
        if (e.t === 'list') walkElems(e.contour && e.contour.elems);
        else flat.push(e);
      }
    };
    walkElems(p.contour && p.contour.elems);
    const ents = (p.sketch && p.sketch.entities) || [];
    return {
      contourSegs: flat.length,
      contourTypes: [...new Set(flat.map(e => e.t))],
      sketchEnts: ents.length,
      sketchAux: ents.filter(e => e.meta && e.meta.aux).length,
      sketchTypes: [...new Set(ents.map(e => e.type))]
    };
  });
  check('«Применить»: вспомогательные прямые не попадают в контур детали',
    !!applied && applied.sketchAux === auxBuilt && applied.contourSegs > 0
      && !applied.contourTypes.includes('xline') && applied.sketchTypes.includes('xline'),
    applied ? `контур: ${applied.contourSegs} сегм. (${applied.contourTypes.join(',')}), скетч: ${applied.sketchEnts} сущ., вспомогательных ${applied.sketchAux} (было ${auxBuilt})` : 'панель не найдена');

  /* ---------- 16. снимок после «Применить» ---------- */
  const shot2 = join(ROOT, 'docs', 'superpowers', 'specs', 'assets', '2026-10-25-sketch-aux-tools-applied.png');
  await page.screenshot({ path: shot2 });
  console.log('снимок: ' + shot2);

  check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
} catch (e) {
  check('сценарий выполнен без исключений', false, e.message);
  console.log(e.stack);
} finally {
  console.log('\nИТОГ: ' + pass + ' ok, ' + fail + ' FAIL');
  await browser.close();
  process.exit(fail ? 1 : 0);
}
