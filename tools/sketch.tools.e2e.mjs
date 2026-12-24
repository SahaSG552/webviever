/**
 * E2E-проверка новых CAD-инструментов 2D-редактора (итерация 6):
 * панель параметров (консоль инструмента), динамическое построение с вводом
 * параметров, скругление (сопряжение двух элементов), параметричные размеры
 * (постановка + правка значения → едет геометрия), перемещение и поворот,
 * обрезка по границе, вырез с размерами, пошаговая отмена по Esc.
 *
 * Запуск:  node tools/sketch.tools.e2e.mjs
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
function check(name, ok, info = '') {
  ok ? pass++ : fail++;
  const s = (ok ? 'ok   ' : 'FAIL ') + name + (info ? '   :: ' + info : '');
  console.log(s);
}

const browser = await chromium.launch({
  executablePath: EXE,
  headless: process.env.SKETCH_HEADFUL ? false : true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox']
});
let page = null;
const pageErrors = [];
/** Чистая страница на каждый сценарий: состояние прошлого прогона не влияет. */
async function newPage() {
  page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  pageErrors.length = 0;
  page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 4).join(' | ')));
  return page;
}

const state = () => page.evaluate(() => {
  const m = window.__viewer.sketchMode, s = m.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  return {
    ents: s.entities.map(e => ({
      id: e.id, type: e.type,
      loop: e.meta && e.meta.loop != null ? e.meta.loop : null,
      role: e.meta && e.meta.role ? e.meta.role : null,
      p1: e.p1 != null ? pts.get(e.p1) : null,
      p2: e.p2 != null ? pts.get(e.p2) : null,
      c: e.c != null ? pts.get(e.c) : null,
      r: e.r
    })),
    dims: (s.dims || []).map(d => ({ id: d.id, type: d.type, value: d.value, text: d.text, auto: !!d.auto })),
    cons: (s.constraints || []).map(c => ({ type: c.type, driving: !!c.driving })),
    sel: m.selection
  };
});
const proj = (x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);
const clickM = async (x, y) => {
  const p = await proj(x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(80);
};
const clickS = async (x, y) => { await page.mouse.click(x, y); await page.waitForTimeout(80); };
const moveM = async (x, y) => {
  const p = await proj(x, y);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(60);
};
const dragM = async (x0, y0, x1, y1, mods = []) => {
  const a = await proj(x0, y0), b = await proj(x1, y1);
  for (const m of mods) await page.keyboard.down(m);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
  for (const m of mods) await page.keyboard.up(m);
  await page.waitForTimeout(80);
};
const pickTool = async id => {
  await page.click(`.sk2d-tb button[data-id="${id}"]`);
  await page.waitForTimeout(70);
  return page.getAttribute(`.sk2d-tb button[data-id="${id}"]`, 'aria-pressed');
};
const cmdText = async sel => (await page.textContent(sel).catch(() => '')) || '';
/** Ввести значение в поле параметра панели параметров и подтвердить Enter. */
const setParam = async (v) => {
  await page.fill('.rcad-cmd-in', String(v));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(120);
};

/** Один прогон сценария. Повторяем, если страницу перезагрузил HMR. */
async function runAttempt() {
  await newPage();
  await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
  await page.waitForTimeout(600);
  // вид всегда с нуля: предыдущий прогон мог оставить приближение
  await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
  await page.waitForTimeout(200);

  const geo = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const ids = new Set();
    for (const e of s.entities) if (e.meta && e.meta.loop === 0) for (const v of [e.p1, e.p2, e.c]) if (v != null) ids.add(v);
    const ps = s.points.filter(p => ids.has(p.id));
    const xs = ps.map(p => p.x), ys = ps.map(p => p.y);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  // свободная зона слева от детали
  const FX = geo.x0 - 800;
  let st = await state();

  /* ---------- 1. панель параметров: инструмент, шаг, поле параметра ---------- */
  check('палитра: «Окружность» активируется', (await pickTool('circle')) === 'true');
  const toolName = await cmdText('.rcad-cmd-tool');
  const step0 = await cmdText('.rcad-cmd-prompt');
  check('консоль: имя инструмента и шаг показаны',
    /окруж/i.test(toolName) && step0.length > 5, `${toolName} / ${step0}`);

  /* ---------- 2. динамический круг: центр → живой радиус → ввод ---------- */
  await clickM(FX, geo.y0 + 400);
  await moveM(FX + 60, geo.y0 + 460);
  const live = await page.inputValue('.rcad-cmd-in').catch(() => '');
  check('круг: после центра радиус показывается живём', Number(live) > 1, `поле R = ${live}`);

  await setParam(25);
  st = await state();
  const circ = st.ents.filter(e => e.type === 'circle' && !e.loop && e.r === 25);
  check('круг: построен по введённому радиусу R25', circ.length === 1,
    `окружностей R25: ${circ.length}, всего кругов: ${st.ents.filter(e => e.type === 'circle' && !e.loop).length}`);

  /* ---------- 3. ошибка инструмента видна в консоли ---------- */
  await pickTool('rect');
  await clickM(FX + 200, geo.y0 + 300);
  await setParam('abc');
  const msg = await cmdText('.rcad-cmd-msg');
  const msgClass = await page.getAttribute('.rcad-cmd-msg', 'class').catch(() => '');
  check('консоль: ошибка инструмента показана красным', msg.length > 0 && /err/.test(msgClass), `${msg} [${msgClass}]`);

  /* ---------- 4. прямоугольник по размерам Ш*В ---------- */
  await setParam('300*120');
  st = await state();
  const rectLines = st.ents.filter(e => e.type === 'line' && !e.loop).length;
  check('прямоугольник: построен по «Ш*В» = 300*120', rectLines >= 4, `свободных отрезков: ${rectLines}`);

  /* ---------- 5. скругление: вершина контура → R ---------- */
  const arcs0 = st.ents.filter(e => e.type === 'arc').length;
  check('палитра: «Скругление» активируется', (await pickTool('fillet')) === 'true');
  await clickM(geo.x0, geo.y0);                       // вершина контура
  const fPrompt = await cmdText('.rcad-cmd-prompt');
  check('скругление: после вершины просят радиус', /R/i.test(fPrompt), fPrompt);
  await setParam(12);
  st = await state();
  const arcs1 = st.ents.filter(e => e.type === 'arc').length;
  check('скругление: в контуре появилась дуга', arcs1 > arcs0, `дуг ${arcs0} → ${arcs1}`);

  /* ---------- 6. параметричный размер: тип в панели параметров ---------- */
  check('палитра: «Размер» активируется', (await pickTool('dim')) === 'true');
  const dimOpts = await page.$$eval('.rcad-cmd-variant option', os => os.map(o => o.value));
  check('размер: тип выбирается в панели параметров',
    ['dimlinear', 'dimaligned', 'dimradius', 'dimdiameter', 'dimangle'].every(k => dimOpts.includes(k)), dimOpts.join(','));
  const dims0 = st.dims.length;
  const drv0 = st.cons.filter(c => c.driving).length;
  await clickM(geo.x0, geo.y0);                       // первая вершина
  await clickM(geo.x1, geo.y0);                       // вторая вершина
  await clickM((geo.x0 + geo.x1) / 2, geo.y0 - 120);  // положение размерной линии
  st = await state();
  const drv1 = st.cons.filter(c => c.driving).length;
  check('размер: линейный параметричный размер поставлен',
    st.dims.length === dims0 + 1 && drv1 > drv0,
    `размеров ${dims0} → ${st.dims.length}, управляющих ограничений ${drv0} → ${drv1}`);

  /* ---------- 7. правка значения размера двигает геометрию ---------- */
  await page.click('.sk2d-tb button[data-id="dims"]');   // ставим авторазмеры и открываем панель
  await page.waitForTimeout(200);
  const panelTitle = await page.textContent('.dockcol .panel[data-pid="sk-dims"] .phead .ptitle').catch(() => '');
  check('панель: «Параметричные размеры» открыта', /Параметричные размеры/.test(panelTitle || ''), panelTitle);

  const before = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const d = (s.dims || []).find(x => x && !x.auto && x.type);
    const ps = s.points.map(p => ({ id: p.id, x: p.x, y: p.y }));
    return { id: d && d.id, value: d && d.value, pts: ps };
  });
  const rows = await page.$$('.rcad-paramdims tbody tr');
  check('панель: таблица параметричных размеров с полем значения', rows.length >= 1, `строк: ${rows.length}`);
  if (rows.length) {
    const inp = await rows[0].$('input');
    await inp.fill(String(Math.round(Number(before.value) + 120)));
    await inp.press('Enter');
    await page.waitForTimeout(250);
  }
  const after = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const d = (s.dims || []).find(x => x && !x.auto && x.type);
    const ps = s.points.map(p => ({ id: p.id, x: p.x, y: p.y }));
    return { id: d && d.id, value: d && d.value, pts: ps };
  });
  const moved = before.pts.some(p => {
    const q = after.pts.find(z => z.id === p.id);
    return q && Math.hypot(q.x - p.x, q.y - p.y) > 1;
  });
  check('размер: изменение значения двигает связанную геометрию',
    moved && Math.abs(after.value - before.value) > 1,
    `${before.value} → ${after.value}, геометрия сдвинулась: ${moved}`);

  /* ---------- 8. перемещение ---------- */
  // Отдельный отрезок в свободной экранной зоне: у общей вершины контура
  // клик мог попадать в соседнюю сущность и тест проверял чужой объект.
  const beforeMove = new Set((await state()).ents.map(e => e.id));
  await pickTool('line');
  await clickS(250, 400); await clickS(400, 400);
  const freeLine = (await state()).ents.find(e => !beforeMove.has(e.id) && e.type === 'line');
  check('перемещение: изолированный отрезок создан', !!freeLine, `id=${freeLine?.id}`);
  await page.evaluate(() => window.__viewer.sketchMode.setSelection([]));
  check('палитра: «Перемещение» активируется', (await pickTool('move')) === 'true');
  await clickS(325, 400);                    // объект
  await clickS(325, 400);                    // базовая точка
  await clickS(425, 500);                    // конечная точка
  st = await state();
  const mv = st.ents.find(e => e.id === freeLine?.id);
  const movedLine = mv && mv.p1 && freeLine?.p1
    && Math.hypot(mv.p1.x - freeLine.p1.x, mv.p1.y - freeLine.p1.y) > 10;
  check('перемещение: объект сдвинулся', !!movedLine,
    mv && mv.p1 ? `p1 ${freeLine.p1.x.toFixed(0)},${freeLine.p1.y.toFixed(0)} → ${mv.p1.x.toFixed(0)},${mv.p1.y.toFixed(0)}` : 'нет');

  /* ---------- 9. поворот вокруг точки ---------- */
  const beforeRotate = new Set((await state()).ents.map(e => e.id));
  await pickTool('line');
  await clickS(250, 600); await clickS(400, 600);
  const rotLine = (await state()).ents.find(e => !beforeRotate.has(e.id) && e.type === 'line');
  check('поворот: изолированный отрезок создан', !!rotLine, `id=${rotLine?.id}`);
  await page.evaluate(() => window.__viewer.sketchMode.setSelection([]));
  check('палитра: «Поворот» активируется', (await pickTool('rotate')) === 'true');
  await clickS(325, 600);                    // объект
  await clickS(325, 600);                    // базовая точка поворота
  await clickS(400, 600);                    // опорный вектор (Rhino Rotate)
  await setParam(30);                          // Fi = 30° относительно вектора
  st = await state();
  const rl = st.ents.find(e => e.id === rotLine?.id);
  const rotated = rl && rl.p1 && rl.p2 && rotLine.p1 && rotLine.p2
    && (Math.hypot(rl.p1.x - rotLine.p1.x, rl.p1.y - rotLine.p1.y) > 1
      || Math.hypot(rl.p2.x - rotLine.p2.x, rl.p2.y - rotLine.p2.y) > 1);
  check('поворот: объект повёрнут вокруг точки', !!rotated,
    rl && rl.p1 ? `p1 ${rotLine.p1.x.toFixed(0)},${rotLine.p1.y.toFixed(0)} → ${rl.p1.x.toFixed(0)},${rl.p1.y.toFixed(0)}` : 'нет');

  /* ---------- 10. обрезка по границе (БАЗИС: граница → оставляемая часть) ---------- */
  await pickTool('circle');
  await clickM(FX + 500, geo.y0 + 900);
  await setParam(100);
  await pickTool('line');
  await clickM(FX + 300, geo.y0 + 900);
  await clickM(FX + 700, geo.y0 + 900);
  st = await state();
  const freeLens = () => st.ents
    .filter(e => e.type === 'line' && e.loop == null && e.p1 && e.p2)
    .map(e => Math.hypot(e.p2.x - e.p1.x, e.p2.y - e.p1.y));
  const had400 = freeLens().some(l => Math.abs(l - 400) < 1);

  check('палитра: «Обрезать» активируется', (await pickTool('trim')) === 'true');
  await clickM(FX + 500, geo.y0 + 1000);        // граница — окружность (по ободу)
  const tPrompt = await cmdText('.rcad-cmd-prompt');
  check('обрезка: после границы просят оставляемую часть', /остать/i.test(tPrompt), tPrompt);
  await clickM(FX + 350, geo.y0 + 900);        // обрезаемый отрезок
  await clickM(FX + 350, geo.y0 + 900);        // оставляем левую часть
  st = await state();
  const lens1 = freeLens();
  check('обрезка: отрезок обрезан по границе (осталась часть 100 мм от круга Ø200)',
    had400 && lens1.some(l => Math.abs(l - 100) < 2) && !lens1.some(l => Math.abs(l - 400) < 1),
    `отрезков: ${lens1.map(l => l.toFixed(0)).join('/')}`);

  /* ---------- 10б. кромка следует за контуром при обрезке ---------- */
  await pickTool('edges');
  const edgeLens = async () => page.$$eval('.dockcol .panel[data-pid="sk-edges"] .rcad-edges tbody tr',
    trs => trs.map(tr => Number((((tr.children[7] || {}).textContent) || '').replace(',', '.')) || 0));
  const lens0 = await edgeLens();
  check('панель «Кромки»: таблица облицовки заполнена', lens0.length >= 2 && lens0.some(l => l > 100),
    `длины: ${lens0.join('/')}`);

  // кромка совпадает с длиной элемента контура (после скругления сторона укоротилась)
  st = await state();
  const sideLens = st.ents.filter(e => e.loop === 0 && e.type === 'line' && e.p1 && e.p2)
    .map(e => Math.hypot(e.p2.x - e.p1.x, e.p2.y - e.p1.y));
  check('кромки: длина кромки совпадает с длиной стороны контура',
    lens0.every(l => sideLens.some(s => Math.abs(s - l) < 1)),
    `кромки ${lens0.join('/')} · стороны ${sideLens.map(l => l.toFixed(0)).join('/')}`);

  /* ---------- 11. вырез с размерами Ш*В ---------- */
  const loops0 = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    return new Set(s.entities.map(e => e.meta && e.meta.loop)).size;
  });
  check('палитра: «Вырез» активируется', (await pickTool('cutout')) === 'true');
  await clickM((geo.x0 + geo.x1) / 2 - 50, (geo.y0 + geo.y1) / 2);
  await setParam('100*60');
  st = await state();
  const inner = st.ents.filter(e => e.loop != null && e.loop !== 0).length;
  const loops1 = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    return new Set(s.entities.map(e => e.meta && e.meta.loop)).size;
  });
  check('вырез: внутренний контур добавлен по размерам 100*60', inner > 0 && loops1 > loops0,
    `контуров ${loops0} → ${loops1}, сегментов выреза: ${inner}`);

  /* ---------- 12. Esc: отмена шага и отмена команды ---------- */
  await pickTool('line');
  await clickM(FX - 200, geo.y0 + 200);
  const promptBefore = await cmdText('.rcad-cmd-prompt');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  const promptAfter = await cmdText('.rcad-cmd-prompt');
  check('Esc: отменён текущий шаг команды', promptBefore !== promptAfter,
    `${promptBefore} → ${promptAfter}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(120);
  const toolNow = await page.getAttribute('.sk2d-tb button[data-id="select"]', 'aria-pressed');
  check('Esc: команда отменена — активен инструмент выбора', toolNow === 'true', `select pressed=${toolNow}`);

  /* ---------- 12б. кромка следует за контуром (обрезка — в отдельном сценарии) ---------- */
  await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
  await page.waitForTimeout(120);

  /* ---------- 13. снимок и ошибки ---------- */
  const shot = join(ROOT, 'docs', 'superpowers', 'specs', 'assets', '2026-10-26-sketch-cad-tools.png');
  if (!existsSync(dirname(shot))) mkdirSync(dirname(shot), { recursive: true });
  await page.screenshot({ path: shot });
  console.log('снимок: ' + shot);

  check('страница без ошибок JS', pageErrors.length === 0, pageErrors.join(' | '));
}

/**
 * Отдельный сценарий на СВЕЖЕМ скетче: обрезка стороны детали окружностью-границей.
 * Кромка должна укоротиться вместе с контуром («обрезал контур кругом — кромка
 * осталась на месте»). Свежий скетч нужен, чтобы контур не был искажён
 * предыдущими правками сценария.
 */
async function runEdgeScenario() {
  await newPage();
  await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
  await page.waitForTimeout(200);
  const geo = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const ids = new Set();
    for (const e of s.entities) if (e.meta && e.meta.loop === 0) for (const v of [e.p1, e.p2, e.c]) if (v != null) ids.add(v);
    const ps = s.points.filter(p => ids.has(p.id));
    const xs = ps.map(p => p.x), ys = ps.map(p => p.y);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  });
  const edgeLens = async () => page.$$eval('.dockcol .panel[data-pid="sk-edges"] .rcad-edges tbody tr',
    trs => trs.map(tr => Number((((tr.children[7] || {}).textContent) || '').replace(',', '.')) || 0));
  await pickTool('edges');
  const lens0 = await edgeLens();
  // приближаем верхнюю сторону — иначе отверстия «перехватывают» выбор стороны
  await page.evaluate(([b]) => window.__viewer.sketchMode.view.showBox(b),
    [{ x0: geo.x0 - 40, y0: geo.y0 - 40, x1: geo.x1 + 40, y1: geo.y0 + 160 }]);
  await page.waitForTimeout(200);

  const bx = Math.round((geo.x0 + geo.x1) / 2);
  const RC = 40;
  /* БАЗИС §9.2.14: указываем ГРАНИЦУ, затем часть, которую оставляем.
     Клик по стороне = указание оставляемой части (содержит точку клика),
     поэтому оставляем часть ЗА кругом: от bx+RC до конца стороны. */
  const keepX = bx + RC + 30;
  const want = Math.round(geo.x1 - (bx + RC));
  await pickTool('circle');
  await clickM(bx, geo.y0);
  await setParam(RC);
  await pickTool('trim');
  await clickM(bx, geo.y0 + RC);                 // граница — окружность
  await clickM(keepX, geo.y0);                   // оставляем часть справа от круга
  await page.waitForTimeout(300);
  const lens1 = await edgeLens();
  // страница могла перезагрузиться (HMR) — таблица пуста ⇒ повторить сценарий
  if (!lens1.length) throw new Error('страница перезагрузилась: панель кромок пуста');
  check('кромки: обрезка стороны детали укоротила кромку (кромка следует за контуром)',
    lens1.some(l => Math.abs(l - want) < 2) && lens1.length === lens0.length,
    `длины кромок: ${lens0.join('/')} → ${lens1.join('/')} (ожидалось ${want})`);

  /* Повторная правка: кромка не должна «уезжать» на чужое ребро — сверка
     ведётся с ПРЕДЫДУЩЕГО кадра контура, а не с исходного контура модели. */
  await pickTool('select');
  await pickTool('trim');
  await clickM(bx, geo.y0 + RC);                 // граница — окружность
  await clickM(keepX, geo.y0);                   // та же оставляемая часть
  await page.waitForTimeout(300);
  const lens2 = await edgeLens();
  check('кромки: после повторной обрезки кромка осталась на своей стороне',
    lens2.some(l => Math.abs(l - want) < 2) && lens2.length === lens0.length,
    `длины кромок: ${lens2.join('/')} (ожидалось ${want})`);
  await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
  await page.waitForTimeout(120);
}

let attempt = 0;
for (;;) {
  attempt++;
  pass = 0; fail = 0;
  try {
    await runAttempt();
    // отдельный сценарий на свежей странице: обрезка стороны детали
    for (let i = 0; i < 3; i++) {
      try {
        await runEdgeScenario();
        break;
      } catch (e) {
        const m = String((e && e.message) || e);
        if (i < 2 && /sketchMode|Timeout .* exceeded|Target closed|панель кромок пуста/.test(m)) {
          console.log('сценарий кромок: страница перезагрузилась — повтор ' + (i + 1));
          await page.waitForTimeout(1200);
          continue;
        }
        fail++;
        console.log('FAIL сценарий кромок: ' + (e && e.stack ? e.stack.split('\n').slice(0, 4).join(' | ') : e));
        break;
      }
    }
    break;
  } catch (e) {
    const msg = String((e && e.message) || e);
    // страница потеряна/перезагрузилась — повторяем прогон
    if (attempt < 3 && /sketchMode|Timeout .* exceeded|Target closed/.test(msg)) {
      console.log('страница потеряна/перезагрузилась — повтор прогона ' + attempt);
      await page.waitForTimeout(1200);
      continue;
    }
    fail++;
    console.log('FAIL исключение: ' + (e && e.stack ? e.stack.split('\n').slice(0, 5).join(' | ') : e));
    break;
  }
}
await browser.close();

console.log(`\nИТОГ: ${pass} ok, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
