/**
 * Рендер страниц PDF в PNG через локальный Chrome (Playwright).
 *
 * Нужен для изучения эталонных чертежей БАЗИС: в системе нет poppler/ghostscript,
 * а Chrome умеет показывать PDF штатным просмотрщиком и рендерить его в canvas.
 *
 * Запуск:
 *   node tools/pdf-shot.mjs "<путь.pdf>" <стр.1> [стр.2 ...] [--out dir] [--headful]
 *
 * Пишет PNG в dev/pdfshot/<имя-файла>-стр<N>.png
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, writeFileSync, copyFileSync, unlinkSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) {
  console.error('Не найден Chrome/Edge');
  process.exit(2);
}

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const outDir = outIdx >= 0 ? args[outIdx + 1] : join(ROOT, 'dev', 'pdfshot');
const headful = args.includes('--headful');
const pdfArg = args.find(a => !a.startsWith('--') && !a.endsWith('.png'));
const pages = args.filter(a => /^\d+$/.test(a)).map(Number);
if (!pdfArg || !pages.length) {
  console.error('Использование: node tools/pdf-shot.mjs "<file.pdf>" 1 [2 ...] [--out dir] [--headful]');
  process.exit(2);
}
const pdfPath = /^[a-zA-Z]:[\\/]/.test(pdfArg) ? pdfArg : join(ROOT, pdfArg);
if (!existsSync(pdfPath)) { console.error('Нет файла: ' + pdfPath); process.exit(2); }
mkdirSync(outDir, { recursive: true });

// копия под уникальным именем: Chrome кэширует file:// и показывал бы старый PDF
const stamp = Date.now();
const tmpName = `~shot_${stamp}_${basename(pdfPath)}`;
const tmpPath = join(outDir, tmpName);
copyFileSync(pdfPath, tmpPath);

const browser = await chromium.launch({
  executablePath: EXE,
  headless: !headful,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1700, height: 1200 }, deviceScaleFactor: 2 });
const base = pathToFileURL(tmpPath).href;
const stem = basename(pdfPath).replace(/\.pdf$/i, '').replace(/[^\wа-яА-ЯЁё\- ]/g, '_');

for (const n of pages) {
  const url = `${base}#page=${n}&zoom=page-fit&toolbar=0&view=FitH`;
  await page.goto('about:blank');
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(2500);
  const out = join(outDir, `${stem}-стр${n}.png`);
  await page.screenshot({ path: out });
  console.log(out);
}
if (existsSync(tmpPath)) unlinkSync(tmpPath);
await browser.close();
