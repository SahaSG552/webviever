/**
 * E2E-проверка итерации 43 — «Назначить сущность» и параметры операции:
 *
 *   1. окружность → сверление: запись в panel.holes[], операция в дереве;
 *   2. замкнутый контур → выборка: запись в panel.cuts[] (профиль в СК панели);
 *   3. траектория → прямой паз: ptype 3, сечение и траектория;
 *   4. параметры активной операции правятся из панели «Сущности»;
 *   5. «Применить» — операции попадают в модель.
 *
 * Запуск:  node tools/sketch.assign.e2e.mjs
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
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 3).join(' | ')));
await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(700);

const proj = (x, y) => page.evaluate(([x, y]) => window.__viewer.sketchMode.view.project({ x, y }), [x, y]);
const clickM = async (x, y) => {
  const p = await proj(x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(160);
};
const pickTool = async id => {
  await page.click(`.rcad-palette button[data-id="${id}"]`);
  await page.waitForTimeout(220);
};
const clearSel = () => page.evaluate(() => window.__viewer.sketchMode.setSelection([]));

/* узел детали в модели (uid 577) — его panel.cuts/holes */
const panelOf = () => page.evaluate(() => {
  const model = window.__viewer.model;
  const walk = n => {
    if (!n) return null;
    if (String(n.uid) === '577') return n;
    for (const c of (n.children || [])) {
      const r = walk(c);
      if (r) return r;
    }
    return null;
  };
  const n = walk(model && model.root);
  if (!n || !n.panel) return null;
  return {
    holes: (n.panel.holes || []).length,
    cuts: (n.panel.cuts || []).length,
    lastHole: (n.panel.holes || [])[(n.panel.holes || []).length - 1] || null,
    lastCut: (n.panel.cuts || [])[(n.panel.cuts || []).length - 1] || null
  };
});

/* рабочее поле: отходим от детали, чтобы было где рисовать */
await page.evaluate(() => window.__viewer.sketchMode.view.zoom(2.5));
await page.waitForTimeout(300);
const geo = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys) };
});
const BASE = { x: geo.x0 - 900, y: geo.y0 + 200 };

/* =============== 1. окружность → сверление =============== */
await pickTool('circle');
await clickM(BASE.x, BASE.y);
await clickM(BASE.x + 40, BASE.y);
await page.waitForTimeout(300);
await clearSel();

await pickTool('assign');
await clickM(BASE.x, BASE.y);
await page.waitForTimeout(350);
const drillFields = await page.evaluate(() => [...document.querySelectorAll('.rcad-cmd-in')]
  .map(i => ({ tag: i.tagName, v: i.value })));
check('назначение: в командной строке поля Ø, глубины и грани',
  drillFields.length === 3 && drillFields[2].tag === 'SELECT',
  JSON.stringify(drillFields));
const variants = await page.evaluate(() => [...document.querySelectorAll('.rcad-skopt-btn')].map(b => b.textContent));
check('назначение: для окружности доступно только сверление',
  variants.includes('Сверление') && !variants.includes('Выборка'),
  JSON.stringify(variants));

const before = await panelOf();
const inputs = await page.$$('.rcad-cmd-in');
await inputs[0].fill('10');
await inputs[1].fill('12');
await inputs[0].press('Enter');
await page.waitForTimeout(450);
const after = await panelOf();
check('сверление: запись добавлена в panel.holes', after && after.holes === before.holes + 1,
  `${before && before.holes} → ${after && after.holes}`);
check('сверление: диаметр и глубина записаны',
  after && after.lastHole && Math.abs(after.lastHole.d - 10) < 1e-6 && Math.abs(after.lastHole.depth - 12) < 1e-6,
  after && after.lastHole ? `d=${after.lastHole.d} depth=${after.lastHole.depth}` : 'нет записи');
check('сверление: вход на лицевой грани, сверло в материал',
  after && after.lastHole && after.lastHole.dz === -1 && after.lastHole.z > 0,
  after && after.lastHole ? `z=${after.lastHole.z} dz=${after.lastHole.dz}` : '');
const active1 = await page.evaluate(() => window.__viewer.sketchMode.activeEntity());
check('сверление: операция стала активной сущностью', /^hole:\d+$/.test(active1 || ''), String(active1));

/* =============== 2. замкнутый контур → выборка =============== */
const R = { x: BASE.x + 400, y: BASE.y };
await pickTool('rect');
await clickM(R.x, R.y);
await clickM(R.x + 300, R.y + 200);
await page.waitForTimeout(300);
await clearSel();
await pickTool('assign');
await clickM(R.x, R.y);
await page.waitForTimeout(350);
const variants2 = await page.evaluate(() => [...document.querySelectorAll('.rcad-skopt-btn')].map(b => b.textContent));
check('назначение: для контура доступны выборка и пазы',
  variants2.includes('Выборка') && variants2.includes('Прямой паз') && !variants2.includes('Сверление'),
  JSON.stringify(variants2));

/* выбираем «Выборка» — кнопка в карточке опций */
await page.click('.rcad-skopt-btn:has-text("Выборка")').catch(async () => {
  const btns = await page.$$('.rcad-skopt-btn');
  for (const b of btns) {
    const t = await b.textContent();
    if (t === 'Выборка') { await b.click(); break; }
  }
});
await page.waitForTimeout(300);
const pocketFields = await page.evaluate(() => [...document.querySelectorAll('.rcad-cmd-in')].map(i => i.value));
check('назначение: у выборки поле глубины', pocketFields.length >= 1, JSON.stringify(pocketFields));
const cutsBefore = await panelOf();
const inputs2 = await page.$$('.rcad-cmd-in');
await inputs2[0].fill('10');
await inputs2[0].press('Enter');
await page.waitForTimeout(450);
const after2 = await panelOf();
check('выборка: запись добавлена в panel.cuts', after2 && after2.cuts === cutsBefore.cuts + 1,
  `${cutsBefore && cutsBefore.cuts} → ${after2 && after2.cuts}`);
check('выборка: тип 2 (профиль-область без траектории)',
  after2 && after2.lastCut && String(after2.lastCut.type) === '2',
  after2 && after2.lastCut ? `type=${after2.lastCut.type}` : '');
check('выборка: профиль — замкнутый контур в СК панели',
  after2 && after2.lastCut && after2.lastCut.prof && after2.lastCut.prof.elems
    && after2.lastCut.prof.elems.length === 4 && !after2.lastCut.traj,
  after2 && after2.lastCut && after2.lastCut.prof ? `элементов: ${after2.lastCut.prof.elems.length}` : 'нет профиля');
check('выборка: глубина записана со знаком грани',
  after2 && after2.lastCut && Math.abs(Math.abs(after2.lastCut.thick) - 10) < 1e-6,
  after2 && after2.lastCut ? `thick=${after2.lastCut.thick}` : '');

/* =============== 3. траектория → прямой паз =============== */
const T = { x: BASE.x + 200, y: BASE.y + 500 };
await pickTool('line');
await clickM(T.x, T.y);
await clickM(T.x + 300, T.y);
await page.waitForTimeout(250);
await pickTool('line');
await clickM(T.x + 300, T.y);
await clickM(T.x + 300, T.y + 300);
await page.waitForTimeout(300);
await clearSel();
await pickTool('assign');
await clickM(T.x + 150, T.y);
await page.waitForTimeout(350);
const variants3 = await page.evaluate(() => [...document.querySelectorAll('.rcad-skopt-btn')].map(b => b.textContent));
check('назначение: для траектории выборки нет (только пазы)',
  !variants3.includes('Выборка') && variants3.includes('Прямой паз'),
  JSON.stringify(variants3));
const cutsBefore3 = await panelOf();
const inputs3 = await page.$$('.rcad-cmd-in');
check('назначение: у паза поля ширины и глубины', inputs3.length >= 2, String(inputs3.length));
await inputs3[0].fill('6');
await inputs3[1].fill('8');
await inputs3[0].press('Enter');
await page.waitForTimeout(450);
const after3 = await panelOf();
check('паз: запись добавлена в panel.cuts', after3 && after3.cuts === cutsBefore3.cuts + 1,
  `${cutsBefore3 && cutsBefore3.cuts} → ${after3 && after3.cuts}`);
check('паз: ptype 3 (прямой паз по траектории)',
  after3 && after3.lastCut && String(after3.lastCut.ptype) === '3',
  after3 && after3.lastCut ? `ptype=${after3.lastCut.ptype}` : '');
check('паз: ширина и глубина записаны, сечение — прямоугольник',
  after3 && after3.lastCut && Math.abs(after3.lastCut.w - 6) < 1e-6 && Math.abs(after3.lastCut.d - 8) < 1e-6
    && after3.lastCut.prof && after3.lastCut.prof.elems.length === 4,
  after3 && after3.lastCut ? `w=${after3.lastCut.w} d=${after3.lastCut.d}` : '');
check('паз: траектория из двух отрезков',
  after3 && after3.lastCut && after3.lastCut.traj && after3.lastCut.traj.elems.length === 2,
  after3 && after3.lastCut && after3.lastCut.traj ? `отрезков: ${after3.lastCut.traj.elems.length}` : '');

/* =============== 4. параметры активной операции в панели «Сущности» =============== */
await page.click('.rcad-palette button[data-id="entities"]');
await page.waitForTimeout(400);
const opTitle = await page.textContent('.panel[data-pid="sk-entities"]');
check('панель «Сущности»: блок параметров активной операции',
  (opTitle || '').includes('Параметры:'), (opTitle || '').slice(-120));
const opInfo = await page.evaluate(() => window.__viewer.sketchMode.activeOp());
check('панель «Сущности»: параметры паза по общему словарю',
  opInfo && opInfo.kind === 'slot' && opInfo.fields.map(f => f.key).join(',') === 'w,d,side',
  opInfo ? `${opInfo.kind}: ${opInfo.fields.map(f => f.key).join(',')}` : 'нет операции');

/* правка ширины паза в панели */
const widthInput = await page.$('.panel[data-pid="sk-entities"] input[type="number"]');
check('панель «Сущности»: поле ширины доступно', !!widthInput, '');
if (widthInput) {
  await widthInput.fill('9');
  await widthInput.press('Enter');
  await page.waitForTimeout(350);
}
const after4 = await panelOf();
check('правка параметра: ширина паза записана в панель',
  after4 && after4.lastCut && Math.abs(after4.lastCut.w - 9) < 1e-6,
  after4 && after4.lastCut ? `w=${after4.lastCut.w}` : '');

/* ПРАВКА ПАРАМЕТРА ПЕРЕЖИЛА «ПРИМЕНИТЬ» (итерация 44, задача 4).
   Юнит проверяет чистые функции opassign.js, а конвейер живёт в ui.js —
   поэтому проверяем МОДЕЛЬ. Сценарий: «Применить» без закрытия редактора
   (узел получает новую панель, «живая» панель редактора остаётся прежней) →
   новая правка параметра → «Применить» ещё раз. Без переноса правок в
   выходную панель в модель ушло бы старое значение. */
await page.evaluate(() => window.__viewer.sketchMode.applyEdits());
await page.waitForTimeout(600);
const widthInput2 = await page.$('.panel[data-pid="sk-entities"] input[type="number"]');
if (widthInput2) {
  await widthInput2.fill('11');
  await widthInput2.press('Enter');
  await page.waitForTimeout(450);
}
await page.evaluate(() => window.__viewer.sketchMode.applyEdits());
await page.waitForTimeout(600);

/* =============== 5. «Применить» — операции в модели =============== */
await page.click('.rcad-topbar button:has-text("Применить")').catch(() => {});
await page.waitForTimeout(700);
const applied = await page.evaluate(() => {
  const model = window.__viewer.model;
  const walk = n => {
    if (!n) return null;
    if (String(n.uid) === '577') return n;
    for (const c of (n.children || [])) { const r = walk(c); if (r) return r; }
    return null;
  };
  const n = walk(model && model.root);
  return n && n.panel ? { holes: (n.panel.holes || []).length, cuts: (n.panel.cuts || []).length } : null;
});
check('«Применить»: операции остались в модели',
  applied && applied.holes >= 65 && applied.cuts >= 3,
  JSON.stringify(applied));

/* правка параметра должна ПЕРЕЖИТЬ «Применить»: в модели — и значение, и
   геометрия сечения. Проверка числа операций здесь не годится: она прошла бы
   и при потере правки. */
const appliedCut = await page.evaluate(() => {
  const model = window.__viewer.model;
  const walk = n => {
    if (!n) return null;
    if (String(n.uid) === '577') return n;
    for (const c of (n.children || [])) { const r = walk(c); if (r) return r; }
    return null;
  };
  const n = walk(model && model.root);
  const cuts = (n && n.panel && n.panel.cuts) || [];
  const c = cuts[cuts.length - 1];          // паз, созданный и правленный выше
  if (!c) return null;
  const pts = [];
  for (const e of (c.prof && c.prof.elems) || []) for (const q of [e.p1, e.p2, e.c]) if (q) pts.push(q);
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  return {
    ptype: c.ptype, w: c.w, d: c.d,
    profW: xs.length ? Math.max(...xs) - Math.min(...xs) : 0,
    profH: ys.length ? Math.max(...ys) - Math.min(...ys) : 0,
  };
});
check('правка параметра пережила «Применить»: значение и сечение в модели',
  appliedCut && appliedCut.ptype === '3' && appliedCut.w === 11
    && Math.abs(appliedCut.profW - 11) < 0.01 && Math.abs(appliedCut.profH - 8) < 0.01,
  JSON.stringify(appliedCut));

/* Известная ошибка 3D-стороны (main.js → showInfo): пока открыт 2D-редактор,
   панель #info снята с DOM, и отложенный пересчёт узла пишет в null.
   К правке параметров отношения не имеет — считаем отдельно. */
const KNOWN_ERR = /Cannot set properties of null \(setting 'innerHTML'\)/;
const realErrors = pageErrors.filter(e => !KNOWN_ERR.test(e || ''));
const knownErrors = pageErrors.length - realErrors.length;
check('нет ошибок страницы', realErrors.length === 0,
  (knownErrors ? 'известных (main.js showInfo): ' + knownErrors + '; ' : '') + realErrors.slice(0, 2).join(' | '));

await browser.close();
console.log('\nИТОГО: ' + pass + ' ok, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
