/**
 * E2E: Ф7 в настоящем браузере — скрипт грузит модель из файла.
 *
 *   node tools/scripts.load.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/scripts.load.e2e.mjs
 *
 * Проверяет боевой путь целиком:
 *   • файл .b3d кладётся в виртуальную ФС движка (как это делает подключённая
 *     папка или файл, сохранённый самим скриптом);
 *   • скрипт зовёт `modelIOOperations.LoadModelFromFile(path)` — модель
 *     читается СИНХРОННО (свой распаковщик, без DecompressionStream);
 *   • сцена вьювера подменяется загруженной моделью, дерево «Структура»
 *     показывает её панели;
 *   • ошибка загрузки (нет файла) даёт false, а не роняет скрипт.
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
const urlOf = (m) => { try { return m.location()?.url || ''; } catch (e) { return ''; } };
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()} @ ${urlOf(m)}`); });

let pass = 0;
const ok = (m) => { pass++; console.log('✓ ' + m); };
const fail = (m) => { console.error('✗ ' + m); process.exitCode = 1; };
const check = (cond, m) => (cond ? ok(m) : fail(m));

await page.goto(URL0, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.scripts, null, { timeout: 30000 });
await page.waitForTimeout(500);

// ── 1. файл .b3d в виртуальной ФС движка ─────────────────────────────────────
const fetched = await page.evaluate(async () => {
  const r = await fetch('/samples/Test.b3d');
  if (!r.ok) return { ok: false, size: 0 };
  const buf = await r.arrayBuffer();
  const rt = window.__viewer.scripts.runtime;
  rt.addFile('E:/out/order.b3d', new Uint8Array(buf));
  return { ok: true, size: buf.byteLength };
});
check(fetched.ok && fetched.size > 0, `файл .b3d получен и положен в ФС (${fetched.size} Б)`);

// ── 2. скрипт грузит модель ─────────────────────────────────────────────────
const run = await page.evaluate(() => {
  const rt = window.__viewer.scripts.runtime;
  rt.addScriptFile('load.js', `
var ok = modelIOOperations.LoadModelFromFile('E:/out/order.b3d');
var panels = 0;
Model.forEachPanel(function (p) { panels++; });
system.log('готово: ok=' + ok + ', панелей=' + panels);
`, 'E:/scripts/Sudden');
  const res = rt.run('load.js');
  return {
    ok: res.ok,
    error: res.error ? res.error.message : '',
    logs: rt.lines().map((l) => l.text),
  };
});
check(run.ok, 'скрипт отработал без ошибок' + (run.error ? ': ' + run.error : ''));
const logText = run.logs.join('\n');
check(/модель загружена: E:\/out\/order\.b3d/.test(logText), 'журнал: модель загружена');
check(/готово: ok=true/.test(logText), 'скрипт получил true от LoadModelFromFile');

// ── 3. сцена вьювера подменена ──────────────────────────────────────────────
const scene = await page.evaluate(() => {
  const m = window.__viewer.model;
  let panels = 0;
  const walk = (n) => { if (!n) return; if (n.type === 'panel') panels++; for (const c of n.children || []) walk(c); };
  walk(m && m.root);
  const rows = document.querySelectorAll('#tree .row, #tree [data-uid]').length;
  return {
    hasModel: !!(m && m.root),
    panels,
    rows,
    objects: window.__viewer.modelGroup ? window.__viewer.modelGroup.children.length : 0,
    file: m ? m.file : '',
  };
});
check(scene.hasModel, 'у вьювера есть модель после загрузки');
check(scene.panels > 0, `в загруженной модели панели (${scene.panels})`);
check(scene.objects > 0, `сцена собрана (${scene.objects} объектов)`);
check(scene.rows > 0, `дерево «Структура» показывает узлы (${scene.rows})`);

// ── 4. ошибка загрузки → false, скрипт жив ───────────────────────────────────
const bad = await page.evaluate(() => {
  const rt = window.__viewer.scripts.runtime;
  rt.addScriptFile('bad.js', `
var ok = modelIOOperations.LoadModelFromFile('E:/out/нет-такого.b3d');
system.log('плохой файл: ok=' + ok);
`, 'E:/scripts/Sudden');
  const res = rt.run('bad.js');
  return { ok: res.ok, error: res.error ? res.error.message : '', logs: rt.lines().map((l) => l.text) };
});
check(bad.ok, 'скрипт с несуществующим файлом не упал' + (bad.error ? ': ' + bad.error : ''));
check(/плохой файл: ok=false/.test(bad.logs.join('\n')), 'LoadModelFromFile вернул false на отсутствующем файле');

if (errors.length) {
  // favicon 404 — не ошибка приложения (как и в других e2e)
  const bad = errors.filter((e) => !/favicon/i.test(e));
  if (bad.length) {
    console.error('✗ ошибки в консоли браузера:');
    for (const e of bad) console.error('   ' + e);
    process.exitCode = 1;
  } else {
    ok('в консоли браузера нет ошибок');
  }
} else {
  ok('в консоли браузера нет ошибок');
}

await browser.close();
console.log(`\nИТОГ: ${pass} проверок пройдено`);
