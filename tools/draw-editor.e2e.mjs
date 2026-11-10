/**
 * Проверка страницы-редактора компоновки чертежа.
 *
 *   node tools/draw-editor.e2e.mjs [url]
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const URL_ = process.argv[2] || process.env.SKETCH_URL || 'http://localhost:5173/draw-editor.html';
const OUT = join(ROOT, 'dev', 'preview');
if (!existsSync(OUT)) mkdirSync(OUT, { recursive: true });

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
];
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) { console.error('не найден Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftswiftshader', '--disable-gpu-sandbox', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));

await page.goto(URL_, { waitUntil: 'load' });
await page.waitForTimeout(800);

const fails = [];
const ok = (cond, msg) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) fails.push(msg); };

// 1. страница открылась
ok(await page.locator('#cats .cat').count() > 0, 'категории настроек отрисованы');
ok(await page.locator('#cats .cat').count() >= 8, `категорий: ${await page.locator('#cats .cat').count()}`);

// 2. образец загрузился
await page.selectOption('#sample', 'MEBCOM1221.model.xml');
await page.click('#loadSample');
await page.waitForTimeout(2500);
const pageText = await page.locator('#page').innerText();
ok(/Поз/.test(pageText), 'модель загрузилась: ' + pageText);

// 3. предпросмотр есть
ok(await page.locator('#paper svg').count() > 0, 'лист отрисован в предпросмотре');
const boxes = await page.locator('#paper .ov .box').count();
ok(boxes > 0, `контейнеров на листе: ${boxes}`);

// 4. гамошка раскрывается
await page.locator('#cats .cat').first().click();
await page.waitForTimeout(200);
ok(await page.locator('#cats .cat[open]').count() > 0, 'гармошка раскрывается');

// 5. перетаскивание контейнера меняет настройки
const before = await page.evaluate(() => localStorage.getItem('bv.drawfmt.editor.v1'));
const box = page.locator('#paper .ov .box[data-key="edges"]').first();
if (await box.count()) {
  const b = await box.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2 - 90, b.y + b.height / 2 + 60, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(600);
  const after = await page.evaluate(() => localStorage.getItem('bv.drawfmt.editor.v1'));
  ok(after !== before, 'перетаскивание контейнера изменило настройки');
  const hasEdgeBox = await page.evaluate(() => {
    const f = JSON.parse(localStorage.getItem('bv.drawfmt.editor.v1') || '{}');
    return !!(f.layout && f.layout.edges && f.layout.edges.x != null);
  });
  ok(hasEdgeBox, 'контейнер таблицы кромок получил явные координаты');
} else {
  ok(false, 'нет контейнера таблицы кромок на листе');
}

// 6. список отличий
const diffRows = await page.locator('#diff table tr').count();
ok(diffRows > 0, `строк в списке отличий: ${diffRows}`);

await page.screenshot({ path: join(OUT, 'editor.png'), fullPage: false });

console.log(errors.length ? '\nОшибки консоли:\n' + errors.slice(0, 10).join('\n') : '\nОшибок консоли нет.');
console.log(fails.length ? `\n✗ провалено: ${fails.length}` : '\n✓ все проверки пройдены');
await browser.close();
process.exit(fails.length ? 1 : 0);
