/**
 * E2E-проверка итераций 24–26 — порт очереди solidcraft в 2D-редактор:
 *  · modify-операции (Mod): зеркало, копия, масштаб, массив;
 *  · семейства: слот, многоугольник, прямоугольник по трём точкам;
 *  · карточка «Sketch Options»: варианты семейства кнопками, тип линии,
 *    полоса степеней свободы;
 *  · подавление привязки F9 (AutoCAD SNAP OVERRIDE).
 *
 * Запуск:  node tools/sketch.solidcraft2.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const EXE = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean).find(p => existsSync(p));

const RAW = process.env.SKETCH_URL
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
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 4).join(' | ')));
await page.goto(RAW, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(700);
await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
await page.waitForTimeout(250);

const proj = (x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);
const clickM = async (x, y) => {
  const p = await proj(x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(160);
};
/** Клик с Ctrl+Shift — ПОСЕГМЕНТНОЕ выделение (итерация 44: без модификаторов
 *  клик выделяет ЕДИНИЦУ — контур детали целиком). */
const clickMGranular = async (x, y) => {
  const p = await proj(x, y);
  await page.keyboard.down('Control');
  await page.keyboard.down('Shift');
  await page.mouse.click(p.x, p.y);
  await page.keyboard.up('Shift');
  await page.keyboard.up('Control');
  await page.waitForTimeout(160);
};
const setTool = (t, v) => page.evaluate(([t, v]) => {
  window.__viewer.sketchMode.setTool(t, v || null);
}, [t, v]);
const count = () => page.evaluate(() => window.__viewer.sketchMode.sketch.entities.length);
const selection = () => page.evaluate(() => window.__viewer.sketchMode.selection);
const fillParam = async (value) => {
  const inp = await page.$('.rcad-cmd-in');
  if (!inp) return false;
  await inp.fill(value);
  await inp.press('Enter');
  await page.waitForTimeout(300);
  return true;
};

/* ============ 1. палитра: новые инструменты ============ */
{
  const ids = await page.evaluate(() => Array.from(document.querySelectorAll('.sk2d-tb [data-id]'))
    .map(el => el.getAttribute('data-id')));
  for (const id of ['mirror', 'copy', 'scale', 'pattern', 'slot', 'polygon']) {
    check('палитра: инструмент «' + id + '» есть', ids.includes(id), 'в палитре: ' + ids.length + ' кнопок');
  }
}

/* ============ 2. карточка «Sketch Options» ============ */
{
  const card = await page.$('.rcad-skoptions');
  check('карточка «Sketch Options» на месте', !!card);
  // варианты семейства кнопками: включаем прямоугольник — должны быть 4 варианта
  await setTool('rect');
  await page.waitForTimeout(250);
  const btns = await page.evaluate(() => Array.from(document.querySelectorAll('.rcad-skoptions .rcad-skopt-fam .rcad-skopt-btn'))
    .map(b => b.textContent.trim()));
  check('карточка: варианты семейства — кнопками', btns.length >= 4, btns.join(', '));
  // переключение варианта кнопкой карточки
  const idx = btns.findIndex(t => /тр[её]м/i.test(t));
  if (idx >= 0) {
    await page.evaluate(i => document.querySelectorAll('.rcad-skoptions .rcad-skopt-fam .rcad-skopt-btn')[i].click(), idx);
    await page.waitForTimeout(250);
    const on = await page.evaluate(() => {
      const b = document.querySelector('.rcad-skoptions .rcad-skopt-fam .rcad-skopt-btn.is-on');
      return b ? b.textContent.trim() : null;
    });
    check('карточка: кнопка варианта переключает инструмент', /тр[её]м/i.test(on || ''), 'активен: ' + on);
  }
  // тип линии: кнопки «Вспомогательная»
  const typeBtns = await page.evaluate(() => Array.from(document.querySelectorAll('.rcad-skoptions .rcad-skopt-type .rcad-skopt-btn'))
    .map(b => b.textContent.trim()));
  check('карточка: тип линии — обычная/вспомогательная/осевая/бесконечная',
    typeBtns.length === 4, typeBtns.join(', '));
  // полоса степеней свободы
  const dof = await page.evaluate(() => {
    const t = document.querySelector('.rcad-skoptions .rcad-skopt-dof b');
    const bar = document.querySelector('.rcad-skoptions .rcad-skopt-bar i');
    return { text: t ? t.textContent.trim() : null, w: bar ? bar.style.width : null };
  });
  check('карточка: полоса степеней свободы заполнена', dof.text != null && dof.text !== '', JSON.stringify(dof));
  await setTool('select');
}

/* ============ 3. F9 — подавление привязки ============ */
{
  await page.keyboard.down('F9');
  await page.waitForTimeout(220);
  const st = await page.evaluate(() => document.querySelector('.rcad-status').textContent);
  check('F9: в строке состояния — «привязки отключены»', /отключен/i.test(st), 'статус: ' + st.slice(0, 90));
  await page.keyboard.up('F9');
  await page.waitForTimeout(200);
  const st2 = await page.evaluate(() => document.querySelector('.rcad-status').textContent);
  check('F9: после отпускания привязки возвращаются', !/отключен/i.test(st2));
}

/* ============ 4. зеркало (solidcraft Mod) ============ */
{
  await clickMGranular(300, 2608);            // выделяем нижнее ребро (элемент, Ctrl+Shift)
  const sel = await selection();
  check('зеркало: ребро выбрано', sel.length === 1, 'выделено: ' + JSON.stringify(sel));
  const before = await count();
  await setTool('mirror');
  await page.waitForTimeout(200);
  await clickM(100, 2500);                    // базовая точка оси
  await clickM(100, 2700);                    // вторая точка оси
  await page.waitForTimeout(350);
  const after = await count();
  check('зеркало: появилась зеркальная копия', after === before + 1, 'элементов: ' + before + ' → ' + after);
  await setTool('select');
}

/* ============ 5. копия ============ */
{
  await clickMGranular(300, 2608);
  const before = await count();
  const originalPoint = await page.evaluate(() => {
    const m = window.__viewer.sketchMode, s = m.sketch;
    const e = s.entities.find(x => x.id === m.selection[0]);
    const p = e && s.points.find(x => x.id === e.p1);
    return p ? { x: p.x, y: p.y } : null;
  });
  await setTool('copy');
  await page.waitForTimeout(200);
  await clickM(100, 2500);
  if (originalPoint) {
    const gp = await proj(originalPoint.x, originalPoint.y);
    await page.mouse.move(gp.x, gp.y);
    await page.waitForTimeout(180);
    const ghostSnap = await page.evaluate(() => window.__viewer.sketchMode.snap());
    check('копия: привязка к пунктирному исходнику',
      !!ghostSnap && Math.hypot(ghostSnap.x - originalPoint.x, ghostSnap.y - originalPoint.y) < 4,
      ghostSnap ? `${ghostSnap.kind} ${ghostSnap.x.toFixed(1)},${ghostSnap.y.toFixed(1)}` : 'нет привязки');
  }
  await clickM(200, 2500);
  await page.waitForTimeout(350);
  const after = await count();
  check('копия: появилась копия со смещением', after === before + 1, 'элементов: ' + before + ' → ' + after);
  await setTool('select');
}

/* ============ 6. масштаб (на месте) ============ */
{
  await clickMGranular(300, 2608);
  const before = await count();
  await setTool('scale');
  await page.waitForTimeout(200);
  await clickM(100, 2500);                    // базовая точка
  const ok = await fillParam('2');            // коэффициент
  await page.waitForTimeout(300);
  const after = await count();
  check('масштаб: геометрия изменена на месте (число элементов то же)',
    ok && after === before, 'элементов: ' + before + ' → ' + after);
  await setTool('select');
}

/* ============ 7. массив (прямоугольный) ============ */
{
  await clickMGranular(300, 2608);
  const before = await count();
  await setTool('pattern', 'patternRect');
  await page.waitForTimeout(200);
  await clickM(100, 2500);                    // первая точка направления
  await clickM(100, 2700);                    // вторая точка направления
  await page.waitForTimeout(250);
  const ok = await fillParam('3');            // количество (включая исходник)
  await page.waitForTimeout(300);
  const after = await count();
  check('массив: создано N−1 копий', ok && after === before + 2, 'элементов: ' + before + ' → ' + after);
  await setTool('select');
}

/* ============ 8. слот (solidcraft slot.center_to_center) ============ */
{
  const before = await count();
  await setTool('slot', 'slotC2C');
  await page.waitForTimeout(200);
  await clickM(150, 2400);
  await clickM(350, 2400);
  await page.waitForTimeout(250);
  const ok = await fillParam('20');
  await page.waitForTimeout(350);
  const after = await count();
  const kinds = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const last = s.entities.slice(-4).map(e => e.type);
    return last;
  });
  check('слот: 2 прямые и 2 дуги', ok && after === before + 4 && kinds.filter(k => k === 'arc').length === 2,
    'элементов: ' + before + ' → ' + after + ', типы: ' + kinds.join(','));
  await setTool('select');
}

/* ============ 9. многоугольник (solidcraft polygon.inscribed) ============ */
{
  const before = await count();
  await setTool('polygon', 'polyInscribed');
  await page.waitForTimeout(200);
  await clickM(250, 2450);                    // центр
  await page.waitForTimeout(200);
  const ok = await fillParam('40*6');         // радиус и число сторон
  await page.waitForTimeout(350);
  const after = await count();
  check('многоугольник: 6 сторон', ok && after === before + 6, 'элементов: ' + before + ' → ' + after);
  await setTool('select');
}

/* ============ 10. прямоугольник по трём точкам ============ */
{
  const before = await count();
  await setTool('rect', 'rect3pt');
  await page.waitForTimeout(200);
  await clickM(150, 2500);
  await clickM(350, 2500);
  await clickM(350, 2400);
  await page.waitForTimeout(350);
  const after = await count();
  check('прямоугольник по трём точкам: 4 стороны', after === before + 4, 'элементов: ' + before + ' → ' + after);
  await setTool('select');
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

await browser.close();
console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
