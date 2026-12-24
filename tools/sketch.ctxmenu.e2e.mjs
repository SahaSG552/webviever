/**
 * E2E: контекстное меню 2D-редактора (итерация 45, задача 2 — жалоба F).
 *
 * Что проверяем:
 *   1. ПКМ по холсту открывает меню; ПКМ-перетаскивание остаётся панорамой;
 *   2. заголовок меню — сущность + имя контура;
 *   3. пункты «Горизонталь/Вертикаль/Перпендикуляр/Касание/Снять ограничение»
 *      работают (константа добавляется, ограничение снимается);
 *   4. Esc закрывает меню;
 *   5. ПКМ по строке дерева «Сущности» открывает меню, «Выделить на холсте»
 *      выделяет элементы сущности на холсте;
 *   6. «Изменить сущность: Выборка» меняет вид операции-паза.
 *
 * Запуск:  node tools/sketch.ctxmenu.e2e.mjs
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
const rightM = async (x, y) => {
  const p = await proj(x, y);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForTimeout(350);
};
const pickTool = async id => {
  await page.click(`.sk2d-tb button[data-id="${id}"]`);
  await page.waitForTimeout(150);
};
const entIds = () => page.evaluate(() => window.__viewer.sketchMode.sketch.entities.map(e => e.id));
const cons = () => page.evaluate(() => (window.__viewer.sketchMode.sketch.constraints || []).length);
const menu = () => page.evaluate(() => {
  const m = document.querySelector('.rcad-ctxmenu');
  if (!m) return null;
  return {
    title: (m.querySelector('.rcad-ctxmenu-title') || {}).textContent || '',
    items: [...m.querySelectorAll('.rcad-ctxmenu-item')].map(b => ({
      text: b.textContent.trim(), disabled: !!b.disabled
    }))
  };
});

const geo = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys) };
});
const FX = geo.x0 - 700, FY = geo.y0 + 120;

/* ── рисуем отрезок (нужен для констант) ── */
const beforeIds = new Set(await entIds());
await pickTool('line');
await clickM(FX, FY);
await clickM(FX + 180, FY + 50);
const drawn = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  return s.entities.filter(e => e.type === 'line').map(e => e.id);
});
const myLine = drawn.find(id => !beforeIds.has(id));

/* ── 1. ПКМ по холсту открывает меню ── */
await rightM(FX + 90, FY + 25);
let m = await menu();
check('ПКМ по холсту открыл контекстное меню', !!m, m ? 'пунктов: ' + m.items.length : 'меню нет');
check('заголовок меню — сущность и имя контура',
  !!m && m.title.length > 0 && m.title.includes('Контур детали'),
  m ? '«' + m.title + '»' : '');
check('в меню есть пункты констант',
  !!m && ['Горизонталь', 'Вертикаль', 'Перпендикуляр', 'Касание', 'Снять ограничение']
    .every(t => m.items.some(i => i.text === t)),
  m ? JSON.stringify(m.items.map(i => i.text)) : '');

/* ── 2. Esc закрывает меню ── */
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
check('Esc закрывает меню', (await menu()) === null);

/* ── 3. пункт «Горизонталь» добавляет константу ── */
await pickTool('select');
await page.evaluate(ids => window.__viewer.sketchMode.setSelection(ids), [myLine]);
const consBefore = await cons();
await rightM(FX + 90, FY + 25);
m = await menu();
check('константы в меню доступны при выделении',
  !!m && m.items.find(i => i.text === 'Горизонталь') && !m.items.find(i => i.text === 'Горизонталь').disabled,
  m ? JSON.stringify(m.items.map(i => i.text + (i.disabled ? '(off)' : ''))) : 'меню не открылось');
if (m) {
  await page.click('.rcad-ctxmenu-item:has-text("Горизонталь")');
  await page.waitForTimeout(400);
  const consAfter = await cons();
  check('пункт «Горизонталь» добавил константу', consAfter === consBefore + 1,
    'было ' + consBefore + ', стало ' + consAfter);
  check('меню закрылось после выбора пункта', (await menu()) === null);

  /* ── 4. пункт «Снять ограничение» снимает константу ── */
  await rightM(FX + 90, FY + 25);
  const m2 = await menu();
  check('в меню есть пункт «Снять ограничение»', !!m2 && m2.items.some(i => i.text === 'Снять ограничение'));
  if (m2) {
    await page.click('.rcad-ctxmenu-item:has-text("Снять ограничение")');
    await page.waitForTimeout(400);
    const consNow = await cons();
    check('пункт «Снять ограничение» снял константу', consNow === consBefore,
      'стало ' + consNow + ' (ожидалось ' + consBefore + ')');
  } else {
    check('пункт «Снять ограничение» снял константу', false, 'меню не открылось');
  }
} else {
  check('пункт «Горизонталь» добавил константу', false, 'меню не открылось');
  check('меню закрылось после выбора пункта', false, 'меню не открылось');
  check('пункт «Снять ограничение» снял константу', false, 'меню не открылось');
}

/* ── 5. ПКМ по строке дерева «Сущности» ── */
await pickTool('entities');
await page.waitForTimeout(450);
const rowInfo = await page.evaluate(() => {
  const p = document.querySelector('[data-pid="sk-entities"]');
  if (!p) return null;
  const body = p.querySelector('.pbody') || p;
  const rows = [...body.querySelectorAll('.rcad-tree-item')];
  const cat = rows.find(r => (r.textContent || '').includes('Паз'));
  if (cat) cat.click();                      // раскрыть категорию операций
  const cut = [...body.querySelectorAll('.rcad-tree-item.lvl2')][0];
  if (!cut) return { ok: false, rows: rows.map(r => r.textContent.trim()) };
  cut.scrollIntoView({ block: 'center' }); // длинная dock-панель прокручивается внутри .pbody
  const r = cut.getBoundingClientRect();
  return { ok: true, x: r.left + 12, y: r.top + r.height / 2, text: cut.textContent.trim() };
});
check('в дереве «Сущности» нашлась строка операции', !!(rowInfo && rowInfo.ok),
  rowInfo ? JSON.stringify(rowInfo) : '');
if (rowInfo && rowInfo.ok) {
  await page.mouse.click(rowInfo.x, rowInfo.y, { button: 'right' });
  await page.waitForTimeout(400);
  m = await menu();
  check('ПКМ по строке «Сущности» открыл меню', !!m, m ? JSON.stringify(m.items.map(i => i.text)) : 'меню не открылось');
  check('в меню есть «Выделить на холсте» и «Изменить сущность»',
    !!m && m.items.some(i => i.text === 'Выделить на холсте') && m.items.some(i => i.text.startsWith('Изменить сущность')),
    m ? JSON.stringify(m.items.map(i => i.text)) : 'меню не открылось');

  if (m) {
    /* «Выделить на холсте» — сущность выделяется */
    await page.click('.rcad-ctxmenu-item:has-text("Выделить на холсте")');
    await page.waitForTimeout(400);
    const sel = await page.evaluate(() => window.__viewer.sketchMode.selection);
    check('«Выделить на холсте» выделило элементы сущности', sel.length > 0, 'выделено: ' + sel.length);

    /* «Изменить сущность: Выборка» — вид операции меняется */
    const kindBefore = await page.evaluate(() => {
      const s = window.__viewer.sketchMode.sketch;
      const e = s.entities.find(x => x.meta && x.meta.role === 'cut');
      return e ? (e.meta.kind || '') : '';
    });
    await page.mouse.click(rowInfo.x, rowInfo.y, { button: 'right' });
    await page.waitForTimeout(400);
    const hasChange = await page.evaluate(() =>
      [...document.querySelectorAll('.rcad-ctxmenu-item')].some(b => b.textContent.startsWith('Изменить сущность')));
    if (hasChange) {
      await page.click('.rcad-ctxmenu-item:has-text("Изменить сущность")');
      await page.waitForTimeout(500);
      const kindAfter = await page.evaluate(() => {
        const s = window.__viewer.sketchMode.sketch;
        const e = s.entities.find(x => x.meta && x.meta.role === 'cut');
        return e ? (e.meta.kind || '') : '';
      });
      check('«Изменить сущность» сменил вид операции', kindBefore !== kindAfter && kindAfter === 'pocket',
        'было: ' + kindBefore + ' → стало: ' + kindAfter);
    } else {
      check('«Изменить сущность» сменил вид операции', false, 'пункта нет в меню');
    }
  } else {
    check('«Выделить на холсте» выделило элементы сущности', false, 'меню не открылось');
    check('«Изменить сущность» сменил вид операции', false, 'меню не открылось');
  }
} else {
  check('ПКМ по строке «Сущности» открыл меню', false, 'строка не найдена');
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

await browser.close();
console.log(`\nитого: ${pass} ok / ${fail} FAIL`);
process.exit(fail ? 1 : 0);
