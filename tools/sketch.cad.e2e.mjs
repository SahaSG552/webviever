/**
 * E2E-проверка итерации 9: правила CAD-систем в 2D-редакторе —
 *  · режим редактирования узлов (рамка по узлам, удаление узла, вставка вершины);
 *  · «Смещение контура»: панель параметров Dl + Направление (Свободное/По X/По Y)
 *    + Соединения (Сглаженная/Угловая), фантом результата;
 *  · орто по угловой зоне (БАЗИС «Зона ортогональности»);
 *  · горячие привязки (F8 — середина);
 *  · «выделить всё» (Ctrl+A).
 *
 * Запуск:  node tools/sketch.cad.e2e.mjs
 * (адрес страницы — переменная SKETCH_URL, по умолчанию dev-сервер 5179)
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
      role: e.meta && e.meta.role ? e.meta.role : null,
      p1: e.p1 != null ? pts.get(e.p1) : null,
      p2: e.p2 != null ? pts.get(e.p2) : null
    })),
    sel: m.selection,
    nodeEdit: m.nodeEdit ? m.nodeEdit() : null,
    preview: m.previewPolys ? m.previewPolys() : null
  };
});
const proj = (page, x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);
const clickM = async (page, x, y, opts = {}) => {
  const p = await proj(page, x, y);
  await page.mouse.click(p.x, p.y, opts);
  await page.waitForTimeout(120);
};
const moveM = async (page, x, y) => {
  const p = await proj(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(90);
};
const dblM = async (page, x, y) => {
  const p = await proj(page, x, y);
  await page.mouse.dblclick(p.x, p.y);
  await page.waitForTimeout(250);
};
/** Отрезок контура детали — первая линия внешнего контура. */
const firstContourLine = st => st.ents.find(e => e.type === 'line' && e.loop === 0) || st.ents.find(e => e.type === 'line');
const midOf = e => ({ x: (e.p1.x + e.p2.x) / 2, y: (e.p1.y + e.p2.y) / 2 });

/* ---------------- 1. орто по угловой зоне ---------------- */
{
  const page = await openSketch();
  await page.evaluate(() => {
    const m = window.__viewer.sketchMode;
    m.setTool('line');
  });
  await page.waitForTimeout(150);
  // включаем орто
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.rcad-pal-btn, .rcad-pal-item')]
      .find(b => /Орто/i.test(b.textContent || ''));
    if (btn) btn.click();
  });
  await page.waitForTimeout(150);
  const base = { x: 100, y: 100 };
  await clickM(page, base.x, base.y);
  // курсор под углом ~3° к горизонтали → должен притянуться к горизонтали
  await moveM(page, base.x + 200, base.y + 10);
  await clickM(page, base.x + 200, base.y + 10);
  const st = await model(page);
  const ln = st.ents.filter(e => e.type === 'line').pop();
  const dy = ln ? Math.abs(ln.p2.y - ln.p1.y) : 999;
  check('орто: угловая зона притягивает к горизонтали', dy < 0.01, 'Δy=' + dy.toFixed(3));
  await page.close();
}

/* ---------------- 2. горячая привязка F8 — середина ---------------- */
{
  const page = await openSketch();
  const st0 = await model(page);
  const line = firstContourLine(st0);
  await page.evaluate(() => window.__viewer.sketchMode.setTool('line'));
  await page.waitForTimeout(150);
  const mid = midOf(line);
  await clickM(page, 60, 60);                     // базовая точка
  await page.keyboard.down('F8');
  await moveM(page, mid.x, mid.y);
  await clickM(page, mid.x, mid.y);
  await page.keyboard.up('F8');
  await page.waitForTimeout(150);
  const st = await model(page);
  const ln = st.ents.filter(e => e.type === 'line').pop();
  const d = ln ? Math.hypot(ln.p2.x - mid.x, ln.p2.y - mid.y) : 999;
  check('привязка F8: середина элемента (горячая клавиша)', d < 0.01, 'Δ=' + d.toFixed(3));
  await page.close();
}

/* ---------------- 3. режим узлов: рамка по узлам и удаление ---------------- */
{
  const page = await openSketch();
  const st0 = await model(page);
  const line = firstContourLine(st0);
  const mid = midOf(line);
  // двойной клик по отрезку — режим узлов
  await dblM(page, mid.x, mid.y);
  let st = await model(page);
  check('узлы: двойной клик включает режим редактирования узлов',
    !!st.nodeEdit && st.nodeEdit.ids.length === 1, JSON.stringify(st.nodeEdit));
  // рамка вокруг отрезка выбирает узлы
  const M = 40;   // отступ рамки (мм) — заведомо дальше зоны захвата узла
  const p1 = await proj(page, Math.min(line.p1.x, line.p2.x) - M, Math.min(line.p1.y, line.p2.y) - M);
  const p2 = await proj(page, Math.max(line.p1.x, line.p2.x) + M, Math.max(line.p1.y, line.p2.y) + M);
  await page.mouse.move(p1.x, p1.y);
  await page.mouse.down();
  await page.mouse.move(p2.x, p2.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  st = await model(page);
  const nSel = st.nodeEdit ? st.nodeEdit.sel.length : 0;
  check('узлы: рамка выбирает узлы элемента', nSel >= 3, 'выбрано узлов: ' + nSel);
  // Delete — удалить выбранные узлы
  const before = st.ents.filter(e => e.type === 'line').length;
  await page.keyboard.press('Delete');
  await page.waitForTimeout(300);
  st = await model(page);
  const after = st.ents.filter(e => e.type === 'line').length;
  check('узлы: Delete удаляет выбранные узлы (отрезок делится/исчезает)',
    after !== before, 'отрезков было ' + before + ', стало ' + after);
  await page.close();
}

/* ---------------- 4. вставка вершины кликом по ребру ---------------- */
{
  const page = await openSketch();
  const st0 = await model(page);
  const line = firstContourLine(st0);
  const mid = midOf(line);
  await dblM(page, mid.x, mid.y);
  const st1 = await model(page);
  if (!st1.nodeEdit) check('узлы: режим узлов включён', false, 'режим не включился');
  const before = (await model(page)).ents.filter(e => e.type === 'line').length;
  // клик по ребру (не по узлу) — вставить вершину
  const q = await page.evaluate(([a, b]) => {
    const t = 0.35;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }, [line.p1, line.p2]);
  await clickM(page, q.x, q.y);
  await page.waitForTimeout(250);
  const after = (await model(page)).ents.filter(e => e.type === 'line').length;
  check('узлы: клик по ребру вставляет вершину (разрез элемента)',
    after === before + 1, 'отрезков было ' + before + ', стало ' + after);
  await page.close();
}

/* ---------------- 5. смещение: панель параметров и режим «По X» ---------------- */
{
  const page = await openSketch();
  const st0 = await model(page);
  const line = firstContourLine(st0);
  const mid = midOf(line);
  await page.evaluate(() => window.__viewer.sketchMode.setTool('offset'));
  await page.waitForTimeout(150);
  await clickM(page, mid.x, mid.y);
  await page.waitForTimeout(250);
  const fields = await page.evaluate(() => [...document.querySelectorAll('.rcad-cmd-field')].map(f => ({
    label: (f.querySelector('.rcad-cmd-plabel') || {}).textContent || '',
    type: f.querySelector('select') ? 'select' : 'text',
    value: f.querySelector('select') ? f.querySelector('select').value : (f.querySelector('input') || {}).value
  })));
  check('смещение: в панели параметров есть Dl и Направление',
    fields.length >= 3 && /Dl/i.test(fields[0].label) && /Направление/i.test(fields[1].label),
    JSON.stringify(fields));
  // режим «По X» и расстояние 150
  await page.evaluate(() => {
    const sel = document.querySelectorAll('.rcad-cmd-field select')[0];
    sel.value = 'x';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    const inp = document.querySelector('.rcad-cmd-field input');
    inp.value = '150';
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  await page.waitForTimeout(200);
  // фантом появился
  const prev = (await model(page)).preview;
  check('смещение: фантом результата показан до подтверждения',
    !!(prev && prev.length), 'ломаных фантома: ' + (prev ? prev.length : 0));
  const before = await model(page);
  const x0 = before.ents.filter(e => e.type === 'line' && e.loop === 0)
    .map(e => e.p1.x).sort((a, b) => a - b)[0];
  await clickM(page, mid.x, mid.y);        // подтверждение
  await page.waitForTimeout(400);
  const after = await model(page);
  const x1 = after.ents.filter(e => e.type === 'line' && e.loop === 0)
    .map(e => e.p1.x).sort((a, b) => a - b)[0];
  check('смещение «По X» сдвигает контур на 150 мм',
    x0 != null && x1 != null && Math.abs((x1 - x0) - 150) < 0.5,
    'Δx=' + (x0 != null && x1 != null ? (x1 - x0).toFixed(2) : '—'));
  await page.close();
}

/* ---------------- 6. «выделить всё» (Ctrl+A) ---------------- */
{
  const page = await openSketch();
  await page.keyboard.press('Control+KeyA');
  await page.waitForTimeout(250);
  const st = await model(page);
  check('выделение: Ctrl+A выделяет всё', st.sel.length > 0, 'выбрано: ' + st.sel.length);
  await page.close();
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

console.log(`\nитого: ${pass} ok, ${fail} FAIL`);
await browser.close();
process.exit(fail ? 1 : 0);
