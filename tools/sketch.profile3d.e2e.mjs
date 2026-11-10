/**
 * E2E-проверка итерации 52 — 3D-интеграция «паза с профилем»:
 * нарисованное сечение должно стать РЕАЛЬНОЙ геометрией, а не только записью
 * в модели.
 *
 *   1. объём панели ДО операции (panelDebug);
 *   2. траектория — одна прямая 150 мм → «Прямой паз»;
 *   3. нарисованное сечение — пятиугольник 48×12 (площадь 360 мм²) → «Паз с профилем»;
 *   4. «Применить» → cutDebug: площадь сечения, объём и габарит вырезаемого тела;
 *   5. объём панели уменьшился на объём паза — материал действительно вырезан;
 *   6. паз вырезан У ТОЙ ГРАНИ, которую правит пользователь (верхняя).
 *
 * Запуск:  node tools/sketch.profile3d.e2e.mjs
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
/* Сборка BREP панели идёт в том же воркере — дожидаемся её, иначе замер
   объёма встанет в очередь и упрётся в таймаут. */
await page.waitForFunction(() => window.__viewer.brepByUid && window.__viewer.brepByUid.has('577'), null, { timeout: 180000 });

const proj = (x, y) => page.evaluate(([x, y]) => window.__viewer.sketchMode.view.project({ x, y }), [x, y]);
/* клик должен попадать в холст: поверх него лежат служебные DOM-блоки */
const atPoint = (px, py) => page.evaluate(([px, py]) => {
  const el = document.elementFromPoint(px, py);
  return el ? el.tagName + '.' + (typeof el.className === 'string' ? el.className : '') : 'null';
}, [px, py]);
const clickM = async (x, y) => {
  const p = await proj(x, y);
  const tag = await atPoint(p.x, p.y);
  if (!/^CANVAS/.test(tag)) throw new Error(`клик (${x.toFixed(1)},${y.toFixed(1)}) перекрыт: ${tag}`);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(160);
};
const rightM = async (x, y) => {
  const p = await proj(x, y);
  const tag = await atPoint(p.x, p.y);
  if (!/^CANVAS/.test(tag)) throw new Error(`ПКМ (${x.toFixed(1)},${y.toFixed(1)}) перекрыт: ${tag}`);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForTimeout(350);
};
const pickTool = async id => {
  await page.click(`.rcad-palette button[data-id="${id}"]`);
  await page.waitForTimeout(220);
};
const clearSel = () => page.evaluate(() => window.__viewer.sketchMode.setSelection([]));
const activeEntity = () => page.evaluate(() => window.__viewer.sketchMode.activeEntity());

/* панель детали 577 (узел модели) — её запись с операциями */
const panel577 = () => page.evaluate(() => {
  const walk = n => {
    if (!n) return null;
    if (String(n.uid) === '577') return n;
    for (const c of (n.children || [])) { const r = walk(c); if (r) return r; }
    return null;
  };
  const n = walk(window.__viewer.model && window.__viewer.model.root);
  return n && n.panel ? n.panel : null;
});
const cutDebug = () => page.evaluate(async () => {
  const walk = n => {
    if (!n) return null;
    if (String(n.uid) === '577') return n;
    for (const c of (n.children || [])) { const r = walk(c); if (r) return r; }
    return null;
  };
  const n = walk(window.__viewer.model && window.__viewer.model.root);
  if (!n || !n.panel) return null;
  return await window.__viewer.brepDebug.cutDebug(n.panel);
});
const panelDebug = () => page.evaluate(async () => {
  const walk = n => {
    if (!n) return null;
    if (String(n.uid) === '577') return n;
    for (const c of (n.children || [])) { const r = walk(c); if (r) return r; }
    return null;
  };
  const n = walk(window.__viewer.model && window.__viewer.model.root);
  if (!n || !n.panel) return null;
  return await window.__viewer.brepDebug.panelDebug(n.panel);
});

/* ── базовая линия 3D ───────────────────────────────────────────────────────
   Объём панели ДО операции меряем на ЧИСТОЙ панели: нарисованное сечение
   сразу становится сечением операции (opassign.js → profileGroove), материал
   вырезается уже при рисовании, и «до» надо снять до траектории. */
const before = await panelDebug();
console.log('    [панель до] ' + JSON.stringify(before));
check('3D: панель до операции собрана (объём известен)',
  before && typeof before.volume === 'number' && before.volume > 0,
  before ? `volume=${Math.round(before.volume)}` : JSON.stringify(before));

/* ── кадр ────────────────────────────────────────────────────────────────────
   Нужен кусок ПАНЕЛИ (паз должен лечь на материал — иначе boolean ничего не
   вырежет) и пустое поле рядом (сечение рисуют свободной геометрией).
   Панель 577: контур 0…582 × 2…2608, отверстия по рядам y = 60 / 676 / 2600 —
   берём свободную полосу y ≈ 1300.

   Кадр считаем от ЭКРАННЫХ ограничений, а не от model-координат: холст
   перекрыт панелью инструментов (слева) и панелью свойств (справа), клик
   под ними не достанет до холста. Рабочая полоса экрана: x ∈ [110, 1250]. */
const pxPerMm = async () => {
  const a = await proj(0, 0);
  const b = await proj(100, 0);
  return Math.hypot(b.x - a.x, b.y - a.y) / 100;
};
const SCREEN = { x0: 110, x1: 1250, y0: 60, y1: 880 };

await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
await page.waitForTimeout(300);
/* масштаб: шаг сечения должен быть заметно больше радиуса привязки (8 px),
   иначе вершины сечения слипаются; но 370 мм (сечение + траектория) должны
   уместиться в рабочую полосу экрана ⇒ ≈2.9 px/мм */
const SCALE_TARGET = 2.9;
for (let i = 0; i < 8; i++) {
  const cur = await pxPerMm();
  if (!cur || Math.abs(cur - SCALE_TARGET) / SCALE_TARGET < 0.03) break;
  await page.evaluate(f => window.__viewer.sketchMode.view.zoom(f), cur / SCALE_TARGET);
  await page.waitForTimeout(120);
}
const SCALE = await pxPerMm();
check('кадр: масштаб достаточен для точного сечения', SCALE > 2.5, `px/мм=${SCALE.toFixed(2)}`);

/* траектория — на панели (x 120…270), сечение — в пустом поле слева (x −100…−52) */
const TR = { x: 120, y: 1300 };
const TR_LEN = 150;
const SEC = { x: -100, y: 1300 };

/* сдвигаем вид так, чтобы оба объекта попали в рабочую полосу экрана.
   Знак/масштаб панорамы калибруем по факту: сдвигаем на эталон и смотрим,
   на сколько пикселей сдвинулся мир (линейная карта — одного замера достаточно). */
const panBy = async (dx, dy) => {
  await page.evaluate(([a, b]) => window.__viewer.sketchMode.view.pan(a, b), [dx, dy]);
  await page.waitForTimeout(140);
};
const REF = { x: 0, y: 0 };
const p0 = await proj(REF.x, REF.y);
await panBy(60, 60);
const p1 = await proj(REF.x, REF.y);
const GX = (p1.x - p0.x) / 60, GY = (p1.y - p0.y) / 60;
await panBy(-60, -60);                       // вернуть как было

const WANT = { x: 143, y: 470 };             // экранная точка для SEC.x / TR.y
for (let i = 0; i < 3; i++) {
  const p = await proj(SEC.x, TR.y);
  const ex = WANT.x - p.x, ey = WANT.y - p.y;
  if (Math.abs(ex) < 1.5 && Math.abs(ey) < 1.5) break;
  await panBy(ex / GX, ey / GY);
}

const spots = [];
for (const p of [SEC, { x: SEC.x + 48, y: SEC.y + 12 }, TR, { x: TR.x + TR_LEN, y: TR.y }]) {
  const s = await proj(p.x, p.y);
  spots.push(s);
}
check('кадр: точки рисования не перекрыты панелями',
  spots.every(s => s.x > SCREEN.x0 && s.x < SCREEN.x1 && s.y > SCREEN.y0 && s.y < SCREEN.y1),
  spots.map(s => `${Math.round(s.x)},${Math.round(s.y)}`).join(' '));
/* сечение — пятиугольник 48×12: площадь 360 мм² (не квадрат ⇒ профиль
   нестандартный: прямоугольник у Базиса — обычный паз) */
const SEC_PTS = [
  { x: SEC.x, y: SEC.y },
  { x: SEC.x + 48, y: SEC.y },
  { x: SEC.x + 48, y: SEC.y + 12 },
  { x: SEC.x + 24, y: SEC.y + 12 },
  { x: SEC.x + 24, y: SEC.y + 6 }
];
const SEC_W = 48, SEC_D = 12, SEC_AREA = 360;
const THK = 16;

/* =============== 1. траектория → прямой паз =============== */
const cuts0 = (await panel577()).cuts.length;
await pickTool('line');
await clickM(TR.x, TR.y);
await clickM(TR.x + TR_LEN, TR.y);
await page.waitForTimeout(250);
await clearSel();

await pickTool('assign');
await clickM(TR.x + TR_LEN / 2, TR.y);
await page.waitForTimeout(400);
const variants = await page.evaluate(() => [...document.querySelectorAll('.rcad-skopt-btn')].map(b => b.textContent.trim()));
check('назначение: для траектории доступен прямой паз', variants.includes('Прямой паз'),
  `варианты: ${JSON.stringify(variants)}`);
await page.click('.rcad-skopt-btn:has-text("Прямой паз")').catch(async () => {
  const btns = await page.$$('.rcad-skopt-btn');
  for (const b of btns) {
    if ((await b.textContent()).trim() === 'Прямой паз') { await b.click(); break; }
  }
});
await page.waitForTimeout(350);
/* операция появляется в модели после подтверждения параметров */
const inputs = await page.$$('.rcad-cmd-in');
check('назначение: у паза поля ширины и глубины', inputs.length >= 2, `полей: ${inputs.length}`);
if (inputs.length >= 2) {
  await inputs[0].fill('6');
  await inputs[1].fill('8');
  await inputs[0].press('Enter');
}
await page.waitForTimeout(450);
const cuts1 = (await panel577()).cuts.length;
check('операция: паз по траектории создан', cuts1 === cuts0 + 1, `${cuts0} → ${cuts1}`);
const CUT = cuts1 - 1;
check('операция: паз стал активной сущностью', await activeEntity() === 'cut:' + CUT,
  await activeEntity());

/* =============== 3. нарисованное сечение → паз с профилем =============== */
await pickTool('line');
for (let i = 0; i < SEC_PTS.length; i++) {
  const a = SEC_PTS[i];
  const b = SEC_PTS[(i + 1) % SEC_PTS.length];
  await clickM(a.x, a.y);
  await clickM(b.x, b.y);
}
await page.waitForTimeout(300);
await clearSel();

await pickTool('select');
await clickM(SEC_PTS[0].x + 16, SEC_PTS[0].y);
await page.waitForTimeout(250);
const sel = await page.evaluate(() => window.__viewer.sketchMode.selection);
check('сечение: клик по отрезку выбрал весь замкнутый контур', sel.length === 5,
  `выбрано: ${sel.length}`);

await rightM(TR.x + TR_LEN / 2, TR.y);
const profItem = await page.evaluate(() => {
  const m = document.querySelector('.rcad-ctxmenu');
  if (!m) return null;
  return [...m.querySelectorAll('.rcad-ctxmenu-item')]
    .map(b => ({ text: b.textContent.trim(), disabled: !!b.disabled }))
    .find(i => i.text.includes('Паз с профилем')) || null;
});
check('контекстное меню: пункт «Паз с профилем» доступен', !!profItem && !profItem.disabled,
  JSON.stringify(profItem));
await page.click('.rcad-ctxmenu-item:has-text("Паз с профилем")').catch(async () => {
  const btns = await page.$$('.rcad-ctxmenu-item');
  for (const b of btns) {
    if ((await b.textContent()).includes('Паз с профилем')) { await b.click(); break; }
  }
});
await page.waitForTimeout(500);

/* =============== 4. «Применить» и замеры в 3D =============== */
await page.evaluate(() => window.__viewer.sketchMode.applyEdits());
await page.waitForTimeout(900);

const cut = (await panel577()).cuts[CUT];
check('«Применить»: тип 1 (паз с профилем)', cut && String(cut.ptype) === '1',
  cut ? `ptype=${cut.ptype}` : 'нет записи');
check('«Применить»: сечение операции — нарисованный пятиугольник',
  cut && cut.prof && cut.prof.elems.length === 5, cut && cut.prof ? `элементов: ${cut.prof.elems.length}` : '');

const dbg = await cutDebug();
const info = dbg && dbg.cuts ? dbg.cuts[CUT] : null;
console.log('    [замер] ' + JSON.stringify(info));
check('3D: операция разбирается движком (ошибок нет)', !!info && !info.err,
  info && info.err ? info.err : '');
check('3D: площадь сечения — как нарисовано (360 мм²)',
  info && Math.abs((info.profArea || 0) - SEC_AREA) < 1,
  info ? `profArea=${info.profArea}` : '');
check('3D: вырезаемое тело построено (объём > 0)', info && info.vol > 0,
  info ? `vol=${info.vol} solid=${info.solid || ''} err=${info.err || ''}` : '');
const expectVol = SEC_AREA * TR_LEN;
check('3D: объём паза = площадь сечения × длина траектории',
  info && info.vol && Math.abs(info.vol - expectVol) / expectVol < 0.02,
  info ? `vol=${info.vol} ожидалось≈${expectVol}` : '');
check('3D: ширина паза — из габарита сечения (48 мм)',
  info && info.bbox && Math.abs((info.bbox[4] - info.bbox[1]) - SEC_W) < 0.5,
  info && info.bbox ? `по Y: ${(info.bbox[4] - info.bbox[1]).toFixed(1)}` : '');

/* грань: у призмовых пазов сторону задаёт СЕЧЕНИЕ, а не флаг FrontSide
   (он врёт — probe8). Нарисованное сечение кладётся на грань операции:
   front="1" (верхняя) ⇒ зеркало относительно середины толщины ⇒
   Y[thk−d…thk] ⇒ вырез у ВЕРХНЕЙ грани (эталон Базиса:
   public/samples/Test.model.xml, front="1" → prof ccw="0" Y[15;19]). */
check('3D: паз вырезан у верхней грани (z = 4…16 мм)',
  info && info.bbox && Math.abs(info.bbox[2] - (THK - SEC_D)) < 0.5 && Math.abs(info.bbox[5] - THK) < 0.5,
  info && info.bbox ? `z: ${info.bbox[2]}…${info.bbox[5]}` : '');

/* =============== 5. объём панели ПОСЛЕ операции =============== */
/* Базовая линия снята на ЧИСТОЙ панели (до рисования): нарисованное сечение
   сразу становится сечением операции и материал вырезается уже при рисовании,
   поэтому «до» надо мерить до траектории, а не перед «Применить». */
const after = await panelDebug();
console.log('    [панель после] ' + JSON.stringify(after));
const delta = before && after ? before.volume - after.volume : 0;
check('3D: материал панели уменьшился на объём паза',
  before && after && Math.abs(delta - expectVol) / expectVol < 0.03,
  `было=${before ? Math.round(before.volume) : '?'} стало=${after ? Math.round(after.volume) : '?'} Δ=${Math.round(delta)} ожидалось≈${expectVol}`);
check('3D: панель после операции остаётся корректным телом',
  after && after.valid === true, after ? `valid=${after.valid}` : '');

/* Известная ошибка 3D-стороны (main.js → showInfo): пока открыт 2D-редактор,
   панель #info снята с DOM, и отложенный пересчёт узла пишет в null. */
const KNOWN_ERR = /Cannot set properties of null \(setting 'innerHTML'\)/;
const realErrors = pageErrors.filter(e => !KNOWN_ERR.test(e || ''));
check('страница: без ошибок JS', realErrors.length === 0, realErrors.slice(0, 2).join(' | '));

console.log(`\nИТОГ: ${pass} ok, ${fail} FAIL`);
await browser.close();
process.exit(fail ? 1 : 0);
