/**
 * E2E: РЕЖИМ ЧЕРТЕЖА — проекция сцены на плоскость детали по текущей камере.
 *
 *   node tools/b3d-part-drawing.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-part-drawing.e2e.mjs
 *
 * Проверяет:
 *   • пункт «Режим чертежа (плоскость детали)» в контекстном меню детали;
 *   • камера встаёт на нормаль детали (взгляд — вдоль нормали панели);
 *   • остальные детали скрыты, в подсказке — имя детали;
 *   • Esc возвращает прежний вид и видимость.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ\\LMZHF673D1.b3d';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = msg => console.log('✓ ' + msg);

const HELPERS = `
window.__T = {
  /** Первая деталь (панель) с контуром. */
  panel() {
    let res = null;
    const walk = n => {
      if (!res && n.panel && n.panel.contour) res = { uid: String(n.uid), name: n.name };
      for (const c of n.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    return res;
  },
  /** Правая кнопка по строке → пункт меню «Режим чертежа». */
  drawingMode(uid) {
    const li = document.querySelector('#tree li.tnode[data-uid="' + uid + '"]');
    if (!li) return 'нет строки';
    const r = li.getBoundingClientRect();
    li.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.left + 30, clientY: r.top + 6 }));
    const item = [...document.querySelectorAll('#tmenu .tmenu-item')].find(x => /Режим чертежа/.test(x.textContent || ''));
    if (!item) return 'нет пункта меню';
    item.click();
    return 'ok';
  },
  /** Правая кнопка по строке → пункт меню «Редактировать чертёж (2D)». */
  editSketch(uid) {
    const li = document.querySelector('#tree li.tnode[data-uid="' + uid + '"]');
    if (!li) return 'нет строки';
    const r = li.getBoundingClientRect();
    li.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: r.left + 30, clientY: r.top + 6 }));
    const item = [...document.querySelectorAll('#tmenu .tmenu-item')].find(x => /Редактировать чертёж/.test(x.textContent || ''));
    if (!item) return 'нет пункта меню';
    item.click();
    return 'ok';
  },
  /** Открыт ли 2D-редактор (скетч). */
  sketchOpen() { return !!window.__viewer.sketchMode; },
  /** Нормаль детали в мире (локальная +Z панели в мировой рамке). */
  normal(uid) {
    const v = window.__viewer;
    let obj = null;
    v.modelGroup.traverse(o => {
      if (!obj && o.isMesh && o.userData.node && String(o.userData.node.uid) === String(uid)) obj = o;
    });
    if (!obj) return null;
    obj.updateWorldMatrix(true, false);
    const e = obj.matrixWorld.elements;
    const n = [e[8], e[9], e[10]];
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    return [n[0] / len, n[1] / len, n[2] / len];
  },
  /** Состояние камеры и видимости мешей. */
  camState() {
    const v = window.__viewer;
    const c = v.activeCam;
    let visible = 0, hidden = 0;
    v.modelGroup.traverse(o => { if (o.isMesh) { if (o.visible) visible++; else hidden++; } });
    return {
      pos: [c.position.x, c.position.y, c.position.z],
      up: [c.up.x, c.up.y, c.up.z],
      target: [v.controls.target.x, v.controls.target.y, v.controls.target.z],
      visible, hidden,
      hint: (document.getElementById('stHint') || {}).textContent || '',
    };
  },
};
`;

await page.goto(URL0, { waitUntil: 'load' });
await page.setInputFiles('#file', SAMPLE_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
await page.waitForTimeout(1500);
await page.evaluate(HELPERS);

const target = await page.evaluate(() => window.__T.panel());
if (!target) { console.error('✗ в модели нет деталей'); await browser.close(); process.exit(1); }
console.log('· деталь:', JSON.stringify(target));

const before = await page.evaluate(() => window.__T.camState());
console.log('· до:', JSON.stringify(before));

const res = await page.evaluate(uid => window.__T.drawingMode(uid), target.uid);
console.log('· меню:', res);
if (res !== 'ok') fail('не удалось открыть режим чертежа из меню структуры');
else ok('пункт «Режим чертежа» в меню структуры работает');

await page.waitForTimeout(500);
const after = await page.evaluate(() => window.__T.camState());
const nrm = await page.evaluate(uid => window.__T.normal(uid), target.uid);
console.log('· после:', JSON.stringify(after), '· нормаль:', JSON.stringify(nrm));

if (!after.hint.includes('Режим чертежа')) fail('в подсказке нет режима чертежа: ' + after.hint);
else ok('подсказка режима чертежа: ' + after.hint);

// камера смотрит вдоль нормали детали
if (nrm) {
  const d = [after.pos[0] - after.target[0], after.pos[1] - after.target[1], after.pos[2] - after.target[2]];
  const len = Math.hypot(d[0], d[1], d[2]) || 1;
  const dot = Math.abs((d[0] * nrm[0] + d[1] * nrm[1] + d[2] * nrm[2]) / len);
  if (dot < 0.999) fail('камера не встала на нормаль детали (|cos| = ' + dot.toFixed(4) + ')');
  else ok('камера встала на нормаль детали (|cos| = ' + dot.toFixed(4) + ')');
} else fail('не найден меш детали');

// прочие детали скрыты
if (after.visible >= before.visible) fail('прочие детали не скрыты (было ' + before.visible + ', стало ' + after.visible + ')');
else ok('прочие детали скрыты (' + before.visible + ' → ' + after.visible + ')');

// Esc — возврат прежнего вида
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
const back = await page.evaluate(() => window.__T.camState());
const near = (a, b, eps = 0.5) => Math.abs(a - b) < eps;
if (!near(back.pos[0], before.pos[0]) || !near(back.pos[1], before.pos[1]) || !near(back.pos[2], before.pos[2])) {
  fail('вид не восстановился: ' + JSON.stringify(back.pos) + ' против ' + JSON.stringify(before.pos));
} else ok('Esc вернул прежний вид');
if (back.visible !== before.visible) fail('видимость деталей не восстановилась (' + back.visible + ' против ' + before.visible + ')');
else ok('видимость деталей восстановлена');

// ── 2D-редактор прямо из режима чертежа (кнопка в подсказке)
const res3 = await page.evaluate(uid => window.__T.drawingMode(uid), target.uid);
if (res3 !== 'ok') fail('режим чертежа не открылся для проверки кнопки 2D');
await page.waitForTimeout(400);
const clicked = await page.evaluate(() => {
  const b = document.querySelector('#stHint button.stlink');
  if (!b) return 'нет кнопки';
  b.click();
  return 'ok';
});
if (clicked !== 'ok') fail('в подсказке режима чертежа нет кнопки «Редактировать чертёж (2D)»');
else ok('в подсказке режима чертежа есть кнопка «Редактировать чертёж (2D)»');
await page.waitForFunction(() => window.__viewer.sketchMode, null, { timeout: 20000 }).catch(() => {});
const sk3 = await page.evaluate(() => window.__T.sketchOpen());
if (!sk3) fail('2D-редактор не открылся из режима чертежа');
else ok('2D-редактор открылся прямо из режима чертежа');
await page.keyboard.press('Escape');
await page.waitForTimeout(700);
const back3 = await page.evaluate(() => window.__T.camState());
if (back3.visible !== before.visible) fail('после 2D из режима чертежа видимость не восстановилась (' + back3.visible + ' против ' + before.visible + ')');
else ok('после 2D из режима чертежа видимость восстановлена');

// ── «Редактировать чертёж (2D)»: 2D-редактор открывается на грани, видной по камере
const res2 = await page.evaluate(uid => window.__T.editSketch(uid), target.uid);
console.log('· меню 2D:', res2);
if (res2 !== 'ok') fail('нет пункта «Редактировать чертёж (2D)» в меню структуры');
else ok('пункт «Редактировать чертёж (2D)» есть в меню структуры');
await page.waitForFunction(() => window.__viewer.sketchMode, null, { timeout: 20000 }).catch(() => {});
const sk = await page.evaluate(() => window.__T.sketchOpen());
if (!sk) fail('2D-редактор не открылся по пункту меню');
else ok('2D-редактор открылся (грань выбрана по камере)');
await page.keyboard.press('Escape');
await page.waitForTimeout(700);
const sk2 = await page.evaluate(() => window.__T.sketchOpen());
if (sk2) fail('2D-редактор не закрылся по Esc');
else ok('2D-редактор закрылся по Esc');
const back2 = await page.evaluate(() => window.__T.camState());
if (!near(back2.pos[0], before.pos[0]) || !near(back2.pos[1], before.pos[1]) || !near(back2.pos[2], before.pos[2])) {
  fail('после 2D-режима вид не восстановился: ' + JSON.stringify(back2.pos));
} else ok('после 2D-режима вид восстановлен');

if (errors.length) {
  console.log('· ошибки страницы: ' + errors.length);
  for (const e of errors.slice(0, 5)) console.log('   ' + e);
}
await browser.close();
if (process.exitCode) { console.error('✗ ПРОВАЛ'); process.exit(1); }
console.log('✓ ОК');
