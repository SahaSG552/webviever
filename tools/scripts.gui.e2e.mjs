/**
 * E2E: GUI-слой скриптов в настоящем браузере (фаза Ф3).
 *
 *   npm run dev            (в отдельном терминале, порт 5173)
 *   node tools/scripts.gui.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/scripts.gui.e2e.mjs
 *   DXF_TO_CNC_JS=E:\...\DXF_to_CNC.js node tools/scripts.gui.e2e.mjs
 *
 * Критерий приёмки Ф3: «дашборд DXF открывается, клики работают».
 * Здесь это проверяется на **настоящем** коде: функция `showExportDashboard()`
 * вырезается из продакшн-файла `Sudden/DXF_to_CNC.js` как есть, выполняется в
 * боевом realm (скрытый iframe) и рисуется в DOM вьювера.
 *
 * Отличие от `tools/scripts.dxf-dashboard.test.mjs`: там DOM — linkedom и node:vm,
 * здесь — настоящий браузер и боевой realm ⇒ проверяются iframe-realm, реальная
 * отрисовка и реальные клики мышью.
 */
import { chromium } from 'playwright-core';
import { existsSync, readFileSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const DXF_SRC = process.env.DXF_TO_CNC_JS || 'E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden/DXF_to_CNC.js';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find((p) => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }
if (!existsSync(DXF_SRC)) { console.error('Нет продакшн-файла: ' + DXF_SRC); process.exit(2); }

/** Вырезать `showExportDashboard()` из продакшн-файла как есть. */
function extractDashboard(src) {
  const lines = src.split(/\r?\n/);
  const start = lines.findIndex((l) => /^function showExportDashboard\(/.test(l));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^function\s+\w+\s*\(/.test(lines[i])) { end = i; break; }
  }
  return lines.slice(start, end).join('\n');
}
const DASH = extractDashboard(readFileSync(DXF_SRC, 'utf-8'));
if (!DASH) { console.error('В файле нет showExportDashboard()'); process.exit(2); }

const STUBS = `
var OrigSel = [];
var CFG = {postprocessors: {dxf: {}}, activePostProcessor: 'dxf'};
var CONFIG_NAME = 'DXF_to_CNC_config.json';
var SCRIPT_DIR = 'E:/scripts/Sudden/';
function OrderName() { return 'ТЕСТ-ЗАКАЗ'; }
function cfgPP(k) { return CFG.postprocessors.dxf[k]; }
function snapshotFromInfos() {}
function RunExport() {}
function showConfigPanel() {}
`;
const CALL = `
var infos = [
  {mat: 'ЛДСП 16', key: 'K1', name: 'Боковина', w: 600, h: 800, t: 16, selected: false,
   twoSided: false, tsvOnly: false, hasViborka: false, hasProfile: false, hasFrax: false,
   conflict: false, front: true, back: false, highZIsFront: true, ffSpecified: true, texture: 0,
   nonrect: false, cuts: [{layer: 'L1', kind: 'paz'}], nFaceHoles: 4, nBackHoles: 0, nTsv: 0, panel: {}},
  {mat: 'ХДФ 3', key: 'K2', name: 'Дно', w: 400, h: 500, t: 3, selected: false,
   twoSided: true, tsvOnly: false, hasViborka: true, hasProfile: false, hasFrax: false,
   conflict: false, front: false, back: true, highZIsFront: false, ffSpecified: false, texture: 1,
   nonrect: false, cuts: [], nFaceHoles: 0, nBackHoles: 2, nTsv: 0, panel: {}}
];
showExportDashboard(infos, ['ЛДСП 16', 'ХДФ 3'], {'ЛДСП 16': 1, 'ХДФ 3': 1});
`;

const browser = await chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
// у «Failed to load resource» текст общий, поэтому держим URL — по нему и
// отсекаем факультативные ресурсы (фавикон и т.п.)
const urlOf = (m) => { try { return m.location()?.url || ''; } catch (e) { return ''; } };
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()} @ ${urlOf(m)}`); });

let pass = 0;
const ok = (m) => { pass++; console.log('✓ ' + m); };
const fail = (m) => { console.error('✗ ' + m); process.exitCode = 1; };
const check = (cond, m) => (cond ? ok(m) : fail(m));

await page.goto(URL0, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.scripts, null, { timeout: 30000 });
await page.waitForTimeout(600);

// ── 1. запуск боевого дашборда в realm вьювера ──────────────────────────────
const run = await page.evaluate(({ script }) => {
  const rt = window.__viewer.scripts.runtime;
  rt.addScriptFile('dxf-dashboard.js', script);
  const res = rt.run('dxf-dashboard.js');
  return { ok: res.ok, error: res.error && (res.error.message + ' @ ' + res.error.at) };
}, { script: STUBS + DASH + CALL });
check(run.ok, 'дашборд DXF выполнился в realm' + (run.ok ? '' : ': ' + run.error));
await page.waitForTimeout(300);

// ── 2. окно нарисовано ──────────────────────────────────────────────────────
const form = await page.$('[data-bv-ui="form"]');
check(!!form, 'окно дашборда появилось в DOM');

// ── 2a. окно скрипта живёт на токенах вьювера в обеих темах ─────────────────
const formChrome = () => page.evaluate(() => {
  const el = document.querySelector('[data-bv-ui="form"]');
  const title = document.querySelector('.bv-ui-form-title');
  const css = getComputedStyle(el);
  return {
    bg: css.backgroundColor,
    color: css.color,
    font: css.fontFamily,
    titleH: Math.round(title.getBoundingClientRect().height),
    titleBg: getComputedStyle(title).backgroundColor,
    buttonBg: getComputedStyle(document.querySelector('[data-bv-ui="button"]')).backgroundColor,
    gridBg: getComputedStyle(document.querySelector('[data-bv-ui="stringgrid"]')).backgroundColor,
  };
});
await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
const darkForm = await formChrome();
check(darkForm.font.includes('Roboto'), 'шрифт формы — общий Roboto');
check(darkForm.titleH === 32, 'шапка формы — общая метрика 32px');
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'light';
  window.dispatchEvent(new CustomEvent('bv-theme', { detail: { theme: 'light' } }));
});
await page.waitForTimeout(400);
const lightForm = await formChrome();
check(lightForm.bg !== darkForm.bg && lightForm.titleBg !== darkForm.titleBg
  && lightForm.buttonBg !== darkForm.buttonBg && lightForm.gridBg !== darkForm.gridBg,
  `окно, кнопки и сетка следуют теме: ${darkForm.bg} → ${lightForm.bg}`);
await page.evaluate(() => {
  document.documentElement.dataset.theme = 'dark';
  window.dispatchEvent(new CustomEvent('bv-theme', { detail: { theme: 'dark' } }));
});

const cap = await page.$eval('.bv-ui-form-cap', (el) => el.textContent).catch(() => '');
check(/DXF_to_CNC/.test(cap), 'подпись окна: ' + JSON.stringify(cap));
const mats = await page.$$eval('[data-bv-ui="listbox"] option', (ns) => ns.map((n) => n.textContent));
check(mats.length === 2, 'список материалов: ' + mats.length + ' строк');
const head = await page.$eval('th[data-r="0"][data-c="1"]', (el) => el.textContent).catch(() => '');
check(head === 'Ключ', 'шапка сетки: ' + JSON.stringify(head));
const key = await page.$eval('td[data-r="1"][data-c="1"]', (el) => el.textContent).catch(() => '');
check(key === 'K1', 'ячейка сетки: ' + JSON.stringify(key));

// ── 3. клик мышью по кнопке «Все» ───────────────────────────────────────────
const btn = await page.evaluateHandle(() => Array.from(document.querySelectorAll('[data-bv-ui="button"]'))
  .find((b) => b.textContent === '☑ Все' || b.textContent === '☐ Ничего'));
const btnEl = btn.asElement();
check(!!btnEl, 'кнопка «Все» найдена');
if (btnEl) {
  await btnEl.click();
  await page.waitForTimeout(200);
  const marked = await page.$eval('td[data-r="1"][data-c="0"]', (el) => el.textContent).catch(() => '');
  check(marked === '✓', 'клик по кнопке отметил деталь в сетке: ' + JSON.stringify(marked));
  const upload = await page.evaluate(() => Array.from(document.querySelectorAll('[data-bv-ui="button"]'))
    .map((b) => b.textContent).find((t) => t.startsWith('▶ Выгрузить')) || '');
  check(/Выгрузить отмеченные \(1\)/.test(upload), 'счётчик отмеченных: ' + JSON.stringify(upload));
}

// ── 4. двойной клик по строке сетки ─────────────────────────────────────────
const cell = await page.$('td[data-r="1"][data-c="0"]');
check(!!cell, 'ячейка строки найдена');
if (cell) {
  await cell.dblclick();
  await page.waitForTimeout(200);
  const after = await page.$eval('td[data-r="1"][data-c="0"]', (el) => el.textContent).catch(() => '');
  check(after === '', 'двойной клик снял отметку: ' + JSON.stringify(after));
}

// ── 5. ошибок нет ───────────────────────────────────────────────────────────
const bad = errors.filter((e) => !/favicon/i.test(e));
check(bad.length === 0, 'консоль браузера без ошибок' + (bad.length ? ': ' + bad.join(' | ') : ''));
await browser.close();
console.log(`\n${process.exitCode ? 'Есть падения' : 'OK'} — ${pass} проверок`);
