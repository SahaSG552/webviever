/**
 * E2E-проверка выгрузки чертежей: панель настроек, предпросмотр, сохранение PDF.
 *
 *   node tools/draw.ui.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/draw.ui.e2e.mjs
 *
 * Требуется запущенный dev-сервер (npm run dev).
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const URL0 = process.env.SKETCH_URL || 'http://localhost:5174/';
const OUT = join(ROOT, 'dev', 'drawshot');
mkdirSync(OUT, { recursive: true });

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE,
  headless: process.env.SKETCH_HEADFUL ? false : true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('response', r => { if (r.status() >= 400) errors.push('http' + r.status() + ': ' + r.url()); });

const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };

await page.goto(URL0 + '?sample=MEBCOM1221.model.xml', { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 40000 });
console.log('· модель загружена');

// базовый уровень ошибок (3D-сцена может давать свои предупреждения —
// их не считаем ошибками выгрузки, сравниваем только НОВЫЕ)
await page.waitForTimeout(1200);
const baseErrors = errors.length;
if (baseErrors) console.log('· базовые ошибки 3D-сцены (не относятся к выгрузке): ' + baseErrors);

await page.evaluate(() => window.__viewer.openDrawings());
await page.waitForSelector('#bv-draw', { timeout: 15000 });
await page.waitForTimeout(1200);

// Переход в редактор компоновки: уже открытая модель должна передаться
// напрямую (postMessage), а не только через попытку чтения файла с диска.
try {
  const popupPromise = page.waitForEvent('popup');
  await page.click('#bv-draw [data-a=editor]');
  const popup = await popupPromise;
  popup.on('pageerror', e => errors.push('editor pageerror: ' + e.message));
  await popup.waitForLoadState('load');
  await popup.waitForFunction(() => (document.querySelector('#page')?.textContent || '').startsWith('Лист'), { timeout: 40000 });
  if (await popup.locator('#paper .drop').count()) fail('редактор компоновки не получил открытую модель');
  else console.log('· редактор компоновки получил модель из вьювера');
  await popup.close();
} catch (e) {
  fail('переход в редактор компоновки: ' + e.message.split('\\n')[0]);
}

const info = await page.evaluate(() => {
  const p = document.getElementById('bv-draw');
  return {
    stat: p.querySelector('[data-a=stat]').textContent,
    page: p.querySelector('[data-a=page]').textContent,
    svg: !!p.querySelector('.prev svg'),
    shapes: p.querySelectorAll('.prev svg *').length,
    groups: [...p.querySelectorAll('fieldset legend')].map(el => el.textContent)
  };
});
console.log('· панель:', JSON.stringify(info));
if (!info.svg) fail('предпросмотр пуст');
if (info.shapes < 50) fail('в предпросмотре мало элементов: ' + info.shapes);
if (!/Лист \d+\/\d+/.test(info.page)) fail('нет счётчика листов: ' + info.page);
if (!['Лист', 'Состав комплекта', 'Оформление и таблицы'].every(g => info.groups.includes(g))) {
  fail('настройки чертежа не сгруппированы: ' + info.groups.join(', '));
}

const navX = [];
for (let i = 0; i < 3; i++) {
  const box = await page.locator('#bv-draw [data-a=next]').boundingBox();
  navX.push(box.x);
  await page.evaluate(() => document.querySelector('#bv-draw [data-a=next]').click());
  await page.waitForTimeout(180);
}
if (new Set(navX.map(x => x.toFixed(1))).size !== 1) fail('кнопка «следующий лист» смещается при смене подписи');
for (let i = 0; i < 3; i++) {
  await page.evaluate(() => document.querySelector('#bv-draw [data-a=prev]').click());
  await page.waitForTimeout(150);
}

await page.screenshot({ path: join(OUT, 'panel.png') });
console.log('· скриншот:', join(OUT, 'panel.png'));

// PDF: клик по кнопке и перехват скачивания
try {
  // клик делаем через DOM: над панелью выгрузки может лежать другая
  // всплывающая панель (например, панель скриптов) и перехватывать
  // событие мыши — проверяем обработчик кнопки, а не z-order панелей
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 60000 }),
    page.evaluate(() => document.querySelector('#bv-draw [data-a=pdf]').click())
  ]);
  const p = join(OUT, 'e2e.pdf');
  await dl.saveAs(p);
  const size = existsSync(p) ? (await import('node:fs')).statSync(p).size : 0;
  console.log(`· PDF сохранён: ${dl.suggestedFilename()} (${Math.round(size / 1024)} КБ)`);
  if (size < 5000) fail('PDF подозрительно мал: ' + size + ' байт');
} catch (e) {
  fail('PDF не скачался: ' + e.message);
  const st = await page.evaluate(() => document.querySelector('#bv-draw [data-a=stat]').textContent);
  console.error('  статус панели: ' + st);
}

// смена формата (A3, 3 колонки) и пересборка
await page.selectOption('#bv-draw select[data-k=paper]', 'A3');
await page.waitForTimeout(600);
await page.uncheck('#bv-draw input[data-k="detail.twoSided"]');
await page.waitForTimeout(1500);
const info2 = await page.evaluate(() => ({
  stat: document.querySelector('#bv-draw [data-a=stat]').textContent,
  w: document.querySelector('#bv-draw .prev svg')?.getAttribute('width')
}));
console.log('· после смены формата:', JSON.stringify(info2));
if (!/^420mm/.test(info2.w || '')) fail('формат листа не сменился на A3 (ожидалось 420mm): ' + info2.w);
await page.screenshot({ path: join(OUT, 'panel-a3.png') });

// пункт меню «Файл → Экспорт → Чертежи (PDF/SVG)»
await page.evaluate(() => document.getElementById('bv-draw')?.remove());
try {
  await page.evaluate(() => {
    const vis = el => !!(el.offsetParent || el.getClientRects().length);
    const b = [...document.querySelectorAll('button')]
      .find(x => (x.getAttribute('title') || '').startsWith('Экспорт') && vis(x));
    if (!b) throw new Error('нет видимой кнопки «Экспорт»');
    b.click();
  });
  await page.waitForSelector('#tmenu', { timeout: 5000 });
  await page.evaluate(() => {
    const it = [...document.querySelectorAll('#tmenu .tmenu-item')].find(x => x.textContent.includes('Чертежи'));
    if (!it) throw new Error('нет пункта «Чертежи» в меню');
    it.click();
  });
  await page.waitForSelector('#bv-draw', { timeout: 15000 });
  console.log('· пункт меню «Чертежи» открывает панель');
} catch (e) {
  console.error('✗ пункт меню не сработал: ' + e.message.split('\n')[0]);
  process.exitCode = 1;
}

if (errors.length > baseErrors) {
  console.error('✗ ошибки страницы (новые, после открытия выгрузки):');
  for (const e of errors.slice(baseErrors, baseErrors + 10)) console.error('   ' + e);
  process.exitCode = 1;
} else {
  console.log('✓ ошибок в консоли нет (выгрузка не добавила ни одной)');
}

await browser.close();
