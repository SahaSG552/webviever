/**
 * Скриншот плавающей панели «Скрипты» (финальная визуальная проверка).
 *   node tools/scripts.panel.shot.mjs [путь png]
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const OUT = process.argv[2] || 'tmp/scripts-panel.png';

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
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
await page.goto(URL0, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.scripts, null, { timeout: 30000 });
await page.waitForTimeout(700);

await page.evaluate(() => window.__viewer.scripts.panel.open());
await page.waitForTimeout(400);

// немного работы в панели, чтобы был виден журнал
await page.evaluate(() => {
  const rt = window.__viewer.scripts.runtime;
  rt.addScriptFile('Ф7-проверка.js', [
    "system.log('Движок скриптов: realm готов, ФС подключена.');",
    "var ok = modelIOOperations.LoadModelFromFile('E:/out/order.b3d');",
    "system.log('LoadModelFromFile → ' + ok);",
  ].join('\n'), 'E:/scripts/Sudden');
  rt.run('Ф7-проверка.js');
});
await page.waitForTimeout(400);

await page.screenshot({ path: OUT });
console.log('Скриншот: ' + OUT);
await browser.close();
