/**
 * tools/store.snapshot.e2e.mjs — приёмка Э2 (снапшот папки скриптов).
 *
 * На боевой папке (E:/Работа/YandexDisk/Bazis8/Скрипты — 12 033 файла):
 *   1. mountFull  — первое монтирование (webkitdirectory) — с диска + сборка
 *      кэша (контейнер OPFS + индекс IDB);
 *   2. refresh #2 — повторное перечитывание: всё из кэша (mode 'cache'),
 *      ноль чтений содержимого с диска;
 *   3. refresh force («⟳») — полный перечит с диска;
 *   4. refresh #4 — снова кэш.
 *
 * Критерий приёмки: повторное перечитывание < 2 c или ≥ 5x против baseline
 * (17.1 с из tmp/bench-baseline.json).
 *
 * Запуск: SKETCH_URL=http://localhost:5175/ node tools/store.snapshot.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const BENCH_DIR = process.env.BENCH_DIR || 'E:/Работа/YandexDisk/Bazis8/Скрипты';
const OUT = process.env.BENCH_OUT || 'tmp/bench-snapshot.json';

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
  args: ['--enable-unsafe-swiftshader', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.setDefaultTimeout(10 * 60_000);

const result = { dir: BENCH_DIR, at: new Date().toISOString(), steps: {} };

await page.goto(URL0, { waitUntil: 'load' });
await page.waitForFunction(() => window.__scripts && window.__scripts.panel, null, { timeout: 60_000 });
await page.evaluate(() => window.__scripts.panel.open());
await page.waitForTimeout(300);

// ── 1. первое монтирование (с диска, с сборкой кэша) ────────────────────────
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
      const m = window.__scripts.runtime.mounts.list()[0];
      return m && m.count > 0;
    }, null,
  );
  const ms = Date.now() - t0;
  const info = await page.evaluate(() => {
    const m = window.__scripts.runtime.mounts.list()[0];
    return { count: m.count, prefix: m.prefix };
  });
  result.steps.mountFirst = { ms, ...info };
  console.log(`mountFirst: ${ms} мс, файлов ${info.count}`);
}

// ── 2/3/4. перечитывания ─────────────────────────────────────────────────────
const refreshMs = (opts = {}) => page.evaluate((o) => {
  const t0 = performance.now();
  return window.__scripts.runtime.refreshMounts(null, o)
    .then((rep) => ({ ms: performance.now() - t0, report: rep }));
}, opts);

// maxAge: 0 — «обойди заново» (свежий снимок иначе пропускается, см. ниже).
result.steps.refreshCache1 = await refreshMs({ maxAge: 0 });
console.log(`refreshCache1: ${Math.round(result.steps.refreshCache1.ms)} мс → ${JSON.stringify(result.steps.refreshCache1.report)}`);

result.steps.refreshForce = await refreshMs({ force: true });
console.log(`refreshForce:  ${Math.round(result.steps.refreshForce.ms)} мс → ${JSON.stringify(result.steps.refreshForce.report)}`);

result.steps.refreshCache2 = await refreshMs({ maxAge: 0 });
console.log(`refreshCache2: ${Math.round(result.steps.refreshCache2.ms)} мс → ${JSON.stringify(result.steps.refreshCache2.report)}`);

// То, что видит пользователь, нажимая «Запустить»: бюджет ожидания обхода.
result.steps.refreshLaunch = await refreshMs({ budget: 400, maxAge: 1500 });
console.log(`refreshLaunch: ${Math.round(result.steps.refreshLaunch.ms)} мс → ${JSON.stringify(result.steps.refreshLaunch.report)}`);

result.steps.refreshLaunch2 = await refreshMs({ budget: 400, maxAge: 1500 });
console.log(`refreshLaunch2:${Math.round(result.steps.refreshLaunch2.ms)} мс → ${JSON.stringify(result.steps.refreshLaunch2.report)}`);

mkdirSync('tmp', { recursive: true });
writeFileSync(OUT, JSON.stringify(result, null, 2) + '\n');
console.log('записано: ' + OUT);

const c2 = result.steps.refreshCache2.ms;
const baselineMs = process.env.BASELINE_MS ? Number(process.env.BASELINE_MS) : 17_100;
const speedup = baselineMs / c2;
console.log(`итог: кэш ${Math.round(c2)} мс против baseline ${baselineMs} мс — ${speedup.toFixed(1)}x`);
const report = result.steps.refreshCache2.report?.[0] || {};
const ok = result.steps.mountFirst.count > 0
  && report.mode === 'cache'
  && report.hits === result.steps.mountFirst.count
  && (c2 < 2000 || speedup >= 5);
await browser.close();
console.log(ok ? 'E2E OK' : 'E2E FAIL');
process.exit(ok ? 0 : 1);
