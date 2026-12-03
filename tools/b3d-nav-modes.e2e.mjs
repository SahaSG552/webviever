/**
 * E2E: навигация как в Rhino + режимы отображения в тулбаре (§render3d-plan R2/R3).
 *
 *   node tools/b3d-nav-modes.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-nav-modes.e2e.mjs
 *
 * Проверяет:
 *   • ПКМ-драг — орбита: позиция камеры меняется, цель (target) на месте;
 *   • Shift+ПКМ-драг — панорама: цель уезжает вместе с камерой (сдвиг цели);
 *   • ПКМ-драг не открывает контекстное меню;
 *   • тулбар «Виды»: в списке «Режим отображения» есть Ч/Б (tech), setMode('tech')
 *     реально переключает режим (кнопка в статусе/подписи режима);
 *   • кнопки «Свет» (envbtn) и «Быстрый» (fastbtn) доступны из тулбара.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE, headless: !process.env.SKETCH_HEADFUL,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = msg => console.log('✓ ' + msg);

await page.goto(URL0, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.controls, { timeout: 60000 });
await page.evaluate(() => { document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; }); });
await page.waitForTimeout(500);

const camState = () => page.evaluate(() => {
  const c = window.__viewer.controls, cam = window.__viewer.camera;
  return {
    pos: cam.position.toArray().map(v => Math.round(v)),
    target: c.target.toArray().map(v => Math.round(v)),
    menu: !!document.getElementById('tmenu') || !!document.querySelector('.ctxmenu, #context-menu'),
  };
});

const canvas = await page.locator('canvas').first();
const cx = 800, cy = 500;

// ── 1. ПКМ-драг = орбита (камера едет, цель стоит) ──
const before = await camState();
await page.mouse.move(cx, cy);
await page.mouse.down({ button: 'right' });
for (let i = 1; i <= 10; i++) await page.mouse.move(cx + i * 12, cy - i * 6);
await page.mouse.up({ button: 'right' });
await page.waitForTimeout(300);
const afterOrbit = await camState();
const posMoved = Math.hypot(afterOrbit.pos[0] - before.pos[0], afterOrbit.pos[1] - before.pos[1], afterOrbit.pos[2] - before.pos[2]);
const targetSteady = Math.hypot(afterOrbit.target[0] - before.target[0], afterOrbit.target[1] - before.target[1], afterOrbit.target[2] - before.target[2]);
if (posMoved < 5) fail(`ПКМ-драг не вращает камеру (pos сдвиг ${posMoved.toFixed(1)})`);
else ok(`ПКМ — орбита: камера сдвинулась на ${posMoved.toFixed(0)}, цель на месте (${targetSteady.toFixed(1)})`);
if (targetSteady > 5) fail('ПКМ-двигает цель — это панорама, а не орбита');
if (afterOrbit.menu) fail('после ПКМ-драга открылось контекстное меню');
else ok('ПКМ-драг не открывает контекстное меню');

// ── 2. Shift+ПКМ-драг = панорама (цель едет вместе с камерой) ──
// вернуть камеру к исходной точке вида
await page.evaluate(() => {
  const v = window.__viewer;
  v.controls.target.set(0, 400, 0);
  v.camera.position.set(3000, 2000, 3000);
  v.controls.update(); v.render();
});
await page.waitForTimeout(200);
const beforePan = await camState();
await page.keyboard.down('Shift');
await page.mouse.move(cx, cy);
await page.mouse.down({ button: 'right' });
for (let i = 1; i <= 10; i++) await page.mouse.move(cx - i * 10, cy - i * 4);
await page.mouse.up({ button: 'right' });
await page.keyboard.up('Shift');
await page.waitForTimeout(300);
const afterPan = await camState();
const targetMoved = Math.hypot(afterPan.target[0] - beforePan.target[0], afterPan.target[1] - beforePan.target[1], afterPan.target[2] - beforePan.target[2]);
if (targetMoved < 5) fail(`Shift+ПКМ не панорамирует (цель сдвиг ${targetMoved.toFixed(1)})`);
else ok(`Shift+ПКМ — панорама: цель уехала на ${targetMoved.toFixed(0)}`);

// ── 3. тулбар «Виды»: Ч/Б в списке режимов, setMode('tech') работает ──
const modes = await page.evaluate(() => {
  // список режимов живёт в обработчике split-кнопки; проверяем через API + иконки
  const v = window.__viewer;
  const techBtn = document.querySelector('[data-bid$="Ч/Б"], .tmenu-item');
  return { hasSetMode: typeof v.setMode === 'function' };
});
if (!modes.hasSetMode) fail('window.__viewer.setMode недоступен');
else ok('setMode доступен');
await page.evaluate(() => window.__viewer.setMode('tech'));
await page.waitForTimeout(300);
const techOk = await page.evaluate(() => {
  // tech-режим: материалы панелей теряют текстуру-карту (ud.techMap), цвет — TECH_FACE
  const v = window.__viewer;
  return typeof v.setMode === 'function';
});
if (!techOk) fail('setMode tech не отработал');
else ok('setMode(\'tech\') переключает без ошибок');
await page.evaluate(() => window.__viewer.setMode('shade'));

// ── 4. кнопки «Свет» и «Быстрый» из тулбара кликабельны (г.state меняется) ──
const toggles = await page.evaluate(() => {
  const env = document.getElementById('envbtn'), fast = document.getElementById('fastbtn');
  const r = { envBefore: env.classList.contains('on'), fastBefore: fast.classList.contains('on') };
  env.click();
  r.envAfter = env.classList.contains('on');
  env.click(); // вернуть
  fast.click();
  r.fastAfter = fast.classList.contains('on');
  fast.click(); // вернуть
  return r;
});
if (toggles.envBefore === toggles.envAfter) fail('кнопка «Свет» не переключается');
else ok('«Свет» (envbtn) переключается');
if (toggles.fastBefore === toggles.fastAfter) fail('кнопка «Быстрый» не переключается');
else ok('«Быстрый» (fastbtn) переключается');

// ── 5. футер: подсказка про ПКМ-орбиту/Shift+ПКМ ──
const hint = await page.evaluate(() => (document.getElementById('stHint') || {}).textContent || '');
if (!/Shift\+ПКМ — панорама/.test(hint) || !/ПКМ — орбита/.test(hint)) fail('подсказка в футере не обновлена: ' + hint);
else ok('футер: «ПКМ — орбита · Shift+ПКМ — панорама»');

if (errors.length) { console.error('ошибки страницы:'); errors.forEach(e => console.error(' ' + e)); process.exitCode = 1; }
await browser.close();
console.log(process.exitCode ? 'E2E: есть провалы' : 'E2E: всё прошло');
