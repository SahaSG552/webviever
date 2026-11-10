/**
 * E2E: панель «Скрипты» помнит положение после ПЕРЕЗАГРУЗКИ страницы.
 *
 *   node tools/scripts.panel.pos.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/scripts.panel.pos.e2e.mjs
 *
 * Жалоба пользователя: «Scripts panel doesn't remember last position wher page
 * refreshed». Сценарий — БОЕВОЙ: панель перетаскивается МЫШЬЮ (тот же путь,
 * что у пользователя: pointerdown → pointermove → pointerup → save()), страница
 * перезагружается, положение сравнивается.
 *
 * Проверяет:
 *   • после перетаскивания положение панели записано в bv.layout.v1;
 *   • после перезагрузки панель стоит там же (а не «по умолчанию»);
 *   • скрытие панели крестиком переживает перезагрузку;
 *   • после сброса раскладки панель встаёт на место по умолчанию.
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
const EXE = BROWSERS.find((p) => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
// «Failed to load resource» — текст общий для всех 404, поэтому держим URL:
// факультативные ресурсы (favicon) отсекаем, как в scripts.panel.e2e.mjs
const urlOf = (m) => { try { return m.location()?.url || ''; } catch (e) { return ''; } };
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  const u = urlOf(m);
  if (/favicon\.ico$/.test(u)) return;
  errors.push(`console: ${m.text()} @ ${u}`);
});

let pass = 0;
const ok = (m) => { pass++; console.log('✓ ' + m); };
const fail = (m) => { console.error('✗ ' + m); process.exitCode = 1; };
const check = (cond, m) => (cond ? ok(m) : fail(m));

const PANEL = '.panel[data-pid="scripts"]';
const LS = 'bv.layout.v1';

/** Положение панели «Скрипты» из сохранённой раскладки (или null). */
const savedFloat = () => page.evaluate((ls) => {
  const s = JSON.parse(localStorage.getItem(ls) || '{}');
  return (s.floats || []).find(f => f.id === 'scripts') || null;
}, LS);

/** Геометрия панели на экране. */
const geom = () => page.$eval(PANEL, (el) => {
  const r = el.getBoundingClientRect();
  return { left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
});

const ready = async () => {
  await page.goto(URL0, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__viewer && window.__viewer.scripts, null, { timeout: 30000 });
  await page.waitForTimeout(700);
};

await ready();

// ── 1. перетащить панель мышью ───────────────────────────────────────────────
const before = await geom();
const head = await page.$(PANEL + ' .phead');
const hb = await head.boundingBox();
const from = { x: hb.x + hb.width / 2, y: hb.y + hb.height / 2 };
const to = { x: from.x - 260, y: from.y + 140 };
await page.mouse.move(from.x, from.y);
await page.mouse.down();
await page.mouse.move(from.x - 60, from.y + 30, { steps: 6 });
await page.mouse.move(to.x, to.y, { steps: 10 });
await page.mouse.up();
await page.waitForTimeout(400);

const after = await geom();
check(Math.abs(after.left - before.left) > 100,
  'панель перетащилась мышью (было X=' + before.left + ', стало X=' + after.left + ')');

const rec = await savedFloat();
check(!!rec, 'положение панели записано в bv.layout.v1');
check(rec && Math.abs(rec.x - after.left) <= 2 && Math.abs(rec.y - after.top) <= 2,
  'в раскладке лежит именно то положение, где панель стоит (x=' + (rec && rec.x) + ', y=' + (rec && rec.y) + ')');

// ── 2. перезагрузка страницы ────────────────────────────────────────────────
await ready();
const reloaded = await geom();
check(Math.abs(reloaded.left - after.left) <= 2 && Math.abs(reloaded.top - after.top) <= 2,
  'после перезагрузки панель осталась на месте (X=' + reloaded.left + ' vs ' + after.left +
  ', Y=' + reloaded.top + ' vs ' + after.top + ')');
check(Math.abs(reloaded.w - after.w) <= 2,
  'после перезагрузки панель сохранила размер (W=' + reloaded.w + ' vs ' + after.w + ')');
const rec2 = await savedFloat();
check(!!rec2 && Math.abs(rec2.x - after.left) <= 2,
  'положение пережило перезагрузку в bv.layout.v1');

// ── 3. скрытие панели переживает перезагрузку ───────────────────────────────
await page.click(PANEL + ' .pclose');
await page.waitForTimeout(300);
check(await page.evaluate((ls) => {
  const s = JSON.parse(localStorage.getItem(ls) || '{}');
  return (s.hidden || []).includes('scripts');
}, LS), 'скрытие панели записано в bv.layout.v1');

await ready();
const stillHidden = await page.evaluate(() => {
  const el = document.querySelector('.panel[data-pid="scripts"]');
  return !el || el.style.display === 'none';
});
check(stillHidden, 'после перезагрузки панель осталась скрытой');

// ── 4. сброс раскладки возвращает панель на место по умолчанию ──────────────
// путь пользователя: Ctrl+Shift+P («аварийный сброс раскладки панелей»)
await page.keyboard.press('Control+Shift+P');
await page.waitForTimeout(400);
const afterReset = await geom();
check(Math.abs(afterReset.left - after.left) > 50,
  'после сброса раскладки панель встала на место по умолчанию (X=' + afterReset.left + ')');
const visibleAfterReset = await page.evaluate(() => {
  const el = document.querySelector('.panel[data-pid="scripts"]');
  return !!el && el.style.display !== 'none';
});
check(visibleAfterReset, 'после сброса раскладки панель снова видна (сброс снимает и скрытие)');

check(errors.length === 0, 'в консоли браузера нет ошибок' + (errors.length ? ': ' + errors.join(' | ') : ''));

await browser.close();
console.log('\nИтог: ' + pass + ' проверок пройдено' + (process.exitCode ? ', есть провалы' : ', все зелёные'));
process.exit(process.exitCode || 0);
