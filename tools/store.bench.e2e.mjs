/**
 * tools/store.bench.e2e.mjs — baseline-замеры для фичи "локальный слой хранения".
 *
 * Что замеряет (Э0 плана idb-opfs-cache):
 *   1. mountFull  — полный пользовательский путь монтирования папки через
 *      `<input webkitdirectory>` (chooser setFiles) → до полной регистрации
 *      файлов в монтировании. Это и есть "подключение папки очень тяжёлое".
 *   2. refreshAll — re-read подключённой папки (rt.refreshMounts()) после
 *      монтирования: чистая стоимость walkHandle+arrayBuffer без UI.
 *   3. b3dOpen    — загрузка образца .b3d (fetch + parse) с числом запросов /tex/.
 *   4. texReload  — повторная загрузка той же модели после reload страницы:
 *      сколько /tex/-запросов достаётся повторно (baseline для Э4).
 *
 * Запуск (нужен работающий dev-сервер на 5173):
 *   node tools/store.bench.e2e.mjs
 *   BENCH_DIR="E:/.../Другая папка" BENCH_OUT=tmp/bench-x.json node tools/store.bench.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const BENCH_DIR = process.env.BENCH_DIR || 'E:/Работа/YandexDisk/Bazis8/Скрипты';
const SAMPLE = process.env.BENCH_SAMPLE || 'MEBCOM1217.b3d';
const OUT = process.env.BENCH_OUT || 'tmp/bench-baseline.json';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find((p) => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }
if (!existsSync(BENCH_DIR)) { console.error('Нет папки: ' + BENCH_DIR); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.setDefaultTimeout(15 * 60_000); // 12k файлов читаются минутами

const texCount = () => page.evaluate(() =>
  performance.getEntriesByType('resource').filter((r) => r.name.includes('/tex/')).length);

/** Загрузить образец и дождаться статистики, вернуть {ms, tex}. */
async function loadSample(name) {
  const t0 = Date.now();
  await page.evaluate((n) => {
    const sel = document.getElementById('samples');
    sel.value = n;
    sel.dispatchEvent(new Event('change'));
  }, name);
  await page.waitForFunction(
    () => /\.b3d: \d+ панел|ошибка загрузки/.test(document.body.innerText),
    null, { timeout: 10 * 60_000 },
  );
  const ms = Date.now() - t0;
  const tex = await texCount();
  return { ms, tex };
}

const result = { dir: BENCH_DIR, at: new Date().toISOString(), steps: {} };

await page.goto(URL0, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.scripts, null, { timeout: 60_000 });
await page.evaluate(() => window.__viewer.scripts.panel.open());
await page.waitForTimeout(300);

// ── 1. mountFull ────────────────────────────────────────────────────────────
{
  const t0 = Date.now();
  await page.fill('.bv-scr-tools input[type=text]', BENCH_DIR);
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.click('text=Папка (файлы)…'),
  ]);
  await chooser.setFiles(BENCH_DIR);
  await page.waitForFunction(
    () => {
      const m = window.__viewer.scripts.runtime.mounts.list()[0];
      return m && m.count > 0;
    }, null,
  );
  const ms = Date.now() - t0;
  const info = await page.evaluate(() => {
    const m = window.__viewer.scripts.runtime.mounts.list()[0];
    return { count: m.count, prefix: m.prefix };
  });
  result.steps.mountFull = { ms, ...info };
  console.log(`mountFull: ${ms} мс, файлов ${info.count} (${info.prefix})`);
}

// ── 2. refreshAll (повторное чтение той же папки) ───────────────────────────
{
  const r = await page.evaluate(() => {
    const t0 = performance.now();
    return window.__viewer.scripts.runtime.refreshMounts()
      .then((rep) => ({ ms: performance.now() - t0, report: rep }));
  });
  result.steps.refreshAll = r;
  console.log(`refreshAll: ${Math.round(r.ms)} мс, отчёт ${JSON.stringify(r.report)}`);
}

// ── 3+4. b3dOpen, затем reload и повторная загрузка (texReload) ─────────────
{
  const open1 = await loadSample(SAMPLE);
  result.steps.b3dOpen = { sample: SAMPLE, ...open1 };
  console.log(`b3dOpen: ${open1.ms} мс, /tex/ запросов: ${open1.tex}`);

  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__viewer && window.__viewer.scripts, null, { timeout: 60_000 });
  const open2 = await loadSample(SAMPLE);
  result.steps.texReload = { sample: SAMPLE, ...open2 };
  console.log(`texReload: ${open2.ms} мс, /tex/ запросов после reload: ${open2.tex}`);
}

mkdirSync('tmp', { recursive: true });
writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n');
console.log('записано: ' + OUT);
if (result.steps.refreshAll && result.steps.mountFull) {
  const m = result.steps.mountFull.ms;
  const r = result.steps.refreshAll.ms;
  console.log(`итог: mount ${m | 0} мс · refresh ${r | 0} мс`);
}
await browser.close();
