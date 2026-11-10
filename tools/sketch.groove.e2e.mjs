/**
 * E2E-проверка итерации 22: «паз следует за гранью» + «сохранение применяет
 * правки 2D-режима».
 *
 * Сценарии на реальном файле MEBCOM1245 (деталь 577, паз «Четверть 4х10»):
 *  1. паз, заданный относительно грани, едет за гранью при её правке;
 *  2. траекторию, которую правили руками, не перепривязываем;
 *  3. Ctrl+S применяет правки к детали и закрывает 2D-режим; ФАЙЛ из 2D-режима
 *     НЕ выгружается (итерация 50) — выгрузка отдельным действием в 3D-режиме;
 *  4. в топбаре 2D-режима есть кнопка «Сохранить».
 *
 * Запуск:  node tools/sketch.groove.e2e.mjs
 * (адрес страницы — SKETCH_URL; deep-link со скетчем убирается — открываем
 *  2D-режим сами, чтобы подготовить панель)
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
const URL_ = RAW.replace(/[?&](sketch|face)=[^&]*/g, '').replace(/[?&]$/, '');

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

/** Страница с моделью; паз подготовлен как «часть грани» (не на всю грань). */
async function openPanel(partial) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 4).join(' | ')));
  await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__viewer && window.__viewer.model, null, { timeout: 90000 });
  await page.waitForTimeout(700);
  if (partial) {
    // паз на ЧАСТИ левой грани: его точки не совпадают с узлами контура,
    // поэтому паз должен переехать сам (как в БАЗИС — по привязке к грани)
    await page.evaluate(() => {
      const find = (n, uid) => {
        if (String(n.uid) === uid) return n;
        for (const c of n.children || []) { const r = find(c, uid); if (r) return r; }
        return null;
      };
      const n = find(window.__viewer.model.root, '577');
      const cut = n.panel.cuts[0];
      cut.traj.elems = [{ t: 'line', p1: { x: 0, y: 2000 }, p2: { x: 0, y: 600 } }];
    });
  }
  await page.evaluate(() => window.__openSketch('577', 'top'));
  await page.waitForFunction(() => window.__viewer.sketchMode, null, { timeout: 90000 });
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
  await page.waitForTimeout(250);
  return page;
}

const proj = (page, x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);
const clickM = async (page, x, y) => {
  const p = await proj(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(120);
};
const dragM = async (page, x0, y0, x1, y1) => {
  const a = await proj(page, x0, y0), b = await proj(page, x1, y1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 14 });
  await page.mouse.up();
  await page.waitForTimeout(200);
};
/** Траектория паза и контур детали в модели (после применения правок). */
const modelTraj = page => page.evaluate(() => {
  const find = (n, uid) => {
    if (String(n.uid) === uid) return n;
    for (const c of n.children || []) { const r = find(c, uid); if (r) return r; }
    return null;
  };
  const n = find(window.__viewer.model.root, '577');
  const t = n.panel.cuts[0].traj.elems[0];
  return {
    p1: { x: t.p1.x, y: t.p1.y }, p2: { x: t.p2.x, y: t.p2.y },
    contour: (n.panel.contour.elems || []).filter(e => e.t === 'line')
      .map(e => ({ p1: { x: e.p1.x, y: e.p1.y }, p2: { x: e.p2.x, y: e.p2.y } }))
  };
});
/** Расстояние от точки до отрезка. */
function distToSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L2 = dx * dx + dy * dy;
  let t = L2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/* ============ 1. паз едет за гранью ============ */
{
  const page = await openPanel(true);
  // выделяем левое ребро контура (часть, не занятая пазом) и тянем его конец
  await clickM(page, 0, 2350);
  const grips = await page.evaluate(() => window.__viewer.sketchMode.grips());
  check('узлы грани доступны для правки', grips.length > 0, 'узлов: ' + grips.length);
  // тянем узел (0;2608) — общий конец левого и нижнего рёбер
  await dragM(page, 0, 2608, 30, 2608);
  const applied = await page.evaluate(() => {
    const ok = window.__viewer.sketchMode.applyEdits();
    return !!ok;
  });
  check('правки применены («Применить» без закрытия)', applied);
  const traj = await modelTraj(page);
  // ищем ребро контура, на котором теперь лежит траектория паза
  let best = null;
  for (const e of traj.contour) {
    const d = Math.max(distToSeg(traj.p1, e.p1, e.p2), distToSeg(traj.p2, e.p1, e.p2));
    if (!best || d < best.d) best = { d, e };
  }
  check('паз следует за гранью: траектория легла на ребро контура',
    !!best && best.d < 0.5,
    `расстояние до ближайшего ребра: ${best ? best.d.toFixed(2) : '—'} мм; траектория ${JSON.stringify(traj.p1)}`);
  const len = Math.hypot(traj.p2.x - traj.p1.x, traj.p2.y - traj.p1.y);
  const edgeLen = e => Math.hypot(e.p2.x - e.p1.x, e.p2.y - e.p1.y);
  // длина паза меняется пропорционально длине грани (паз «тянется» за гранью)
  const ratioEdge = edgeLen(best.e) / 2606;      // былое левое ребро = 2606 мм
  const ratioTraj = len / 1400;                  // былой паз = 1400 мм
  check('паз сохранил пропорцию грани', Math.abs(ratioEdge - ratioTraj) < 0.005,
    `грань ×${ratioEdge.toFixed(4)}, паз ×${ratioTraj.toFixed(4)}`);
  check('паз уехал со старого места (x > 0)', traj.p1.x > 1, 'x начала: ' + traj.p1.x.toFixed(2));
  await page.close();
}

/* ============ 2. правленную руками траекторию не трогаем ============ */
{
  const page = await openPanel(true);
  // пользователь увёл паз в сторону (правка узла паза)
  await page.evaluate(() => {
    const sk = window.__viewer.sketchMode.sketch;
    const e = sk.entities.find(x => x.meta && x.meta.role === 'cut' && x.meta.seg === 0);
    const p = sk.points.find(p => p.id === e.p1);
    p.x = 40;
  });
  await page.evaluate(() => window.__viewer.sketchMode.applyEdits());
  const traj = await modelTraj(page);
  check('правленную руками траекторию не перепривязываем',
    Math.abs(traj.p1.x - 40) < 0.5, 'x начала: ' + traj.p1.x.toFixed(2));
  await page.close();
}

/* ============ 3. Ctrl+S применяет правки и закрывает 2D-режим; файл НЕ пишет ===== */
{
  const page = await openPanel(true);
  const dls = [];
  page.on('download', d => dls.push(d.suggestedFilename()));
  await page.evaluate(() => {
    const sk = window.__viewer.sketchMode.sketch;
    const e = sk.entities.find(x => x.meta && x.meta.role === 'cut' && x.meta.seg === 0);
    const p = sk.points.find(p => p.id === e.p1);
    p.x = 55;
  });
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(1200);
  const traj = await modelTraj(page);
  check('Ctrl+S: правки паза применены к детали', Math.abs(traj.p1.x - 55) < 0.5,
    'x начала: ' + traj.p1.x.toFixed(2));
  const closed = await page.evaluate(() => !window.__viewer.sketchMode);
  check('Ctrl+S: 2D-режим закрыт (правки зафиксированы)', closed);
  /* Итерация 50: из 2D-режима файл НЕ выгружается — выгрузка отдельным
     осознанным действием в 3D-режиме (жалоба пользователя). */
  check('Ctrl+S в 2D-режиме: файл НЕ выгружается', dls.length === 0,
    'скачиваний: ' + dls.length + (dls.length ? ' (' + dls.join(',') + ')' : ''));
  /* Ctrl+S в 3D-режиме — здесь файл выгружается. */
  await page.evaluate(() => { document.activeElement && document.activeElement.blur(); });
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(1800);
  check('Ctrl+S в 3D-режиме: файл выгружен', dls.length === 1,
    'скачиваний: ' + dls.length + (dls.length ? ' (' + dls.join(',') + ')' : ''));
  await page.close();
}

/* ============ 4. кнопка «Сохранить» в топбаре 2D-режима ============ */
{
  const page = await openPanel(true);
  const labels = await page.evaluate(() =>
    [...document.querySelectorAll('.rcad-topbar button')].map(b => b.textContent.trim()));
  check('топбар 2D-режима: кнопка «Сохранить»', labels.includes('Сохранить'), labels.join(' | '));
  check('топбар 2D-режима: кнопка «Применить»', labels.includes('Применить'), labels.join(' | '));
  await page.close();
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

await browser.close();
console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
