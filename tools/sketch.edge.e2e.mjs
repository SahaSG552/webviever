/**
 * E2E-проверка итерации 11: кромка принадлежит грани детали; инструмент
 * «Кромка» в 2D-режиме (назначение и снятие на ребре контура).
 *
 * Запуск:  node tools/sketch.edge.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const EXE = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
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
await page.waitForTimeout(250);

const proj = (x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);
const clickM = async (x, y) => {
  const p = await proj(x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(150);
};
const rows = () => page.evaluate(() => {
  const r = window.__viewer.sketchMode.edgeRows();
  return r.map(x => ({ elem: x.elem, mat: x.mat, len: x.len, face: x.face, cutIndex: x.cutIndex }));
});

/* ---------- исходное состояние ---------- */
const before = await rows();
check('панель «Кромки»: кромки детали прочитаны', before.length > 0,
  'кромок: ' + before.length + ', грани: ' + JSON.stringify([...new Set(before.map(b => b.face))]));

/* ---------- инструмент «Кромка» ---------- */
await page.click('.rcad-palette button[data-id="edge"]');
await page.waitForTimeout(200);
const active = await page.getAttribute('.rcad-palette button[data-id="edge"]', 'aria-pressed');
check('палитра: инструмент «Кромка» активируется', active === 'true', 'aria-pressed=' + active);
const prompt = await page.textContent('.rcad-cmd-prompt').catch(() => '');
check('консоль: подсказка «укажите ребро»', /ребр/i.test(prompt || ''), prompt || '');

// находим ребро контура (первый отрезок наружного контура) и кликаем по нему
const seg = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  const e = s.entities.find(x => x.type === 'line' && x.meta && x.meta.loop === 0);
  if (!e) return null;
  const a = pts.get(e.p1), b = pts.get(e.p2);
  return { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, p1: { x: a.x, y: a.y }, p2: { x: b.x, y: b.y } };
});
check('геометрия: найден отрезок контура', !!seg, JSON.stringify(seg));

if (seg) {
  // снимаем кромку с этого ребра (если есть), чтобы проверить назначение
  const r0 = await rows();
  const had = r0.length;
  await clickM(seg.mx, seg.my);                       // назначить или снять
  const r1 = await rows();
  const grew = r1.length > had;
  const shrank = r1.length < had;
  check('кромка: клик по ребру назначает или снимает кромку',
    grew || shrank, 'было ' + had + ' → стало ' + r1.length);
  // если назначили — повторный клик снимает
  if (grew) {
    await clickM(seg.mx, seg.my);
    const r2 = await rows();
    check('кромка: повторный клик снимает кромку', r2.length === had,
      'стало ' + r2.length + ' (ожидалось ' + had + ')');
  }
}

/* ---------- кромка принадлежит грани: в таблице видно грань ---------- */
const r3 = await rows();
check('кромка: у каждой строки указана грань детали',
  r3.every(r => !!r.face && r.cutIndex != null),
  JSON.stringify(r3.slice(0, 3)));

/* ---------- панель «Кромки» показывает грани ---------- */
await page.click('.rcad-palette button[data-id="edges"]');
await page.waitForTimeout(300);
const panelText = await page.textContent('.rcad-panel, .rcad-box').catch(() => '');
check('панель «Кромки» открывается', (panelText || '').length > 0, (panelText || '').slice(0, 80));

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));

await browser.close();
console.log('\nитого: ' + pass + ' ok, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
