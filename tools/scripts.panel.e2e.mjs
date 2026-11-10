/**
 * E2E: панель «Скрипты» + движок в браузере (фазa Ф0).
 *
 *   node tools/scripts.panel.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/scripts.panel.e2e.mjs
 *
 * Критерий Ф0 из AGENTS.md §51.4: «скрипт грузится и выполняется, system.log
 * виден в панели». Здесь всё это — ЧЕРЕЗ панель и через боевой realm (скрытый
 * iframe), т.е. именно тот путь, которым будет пользоваться пользователь.
 *
 * Проверяет:
 *   • чип «Скрипты» в интерфейсе, по клику открывается панель;
 *   • скрипт (с BOM) грузится и исполняется в iframe-realm;
 *   • system.log попадает в журнал панели классом k-log;
 *   • system.include('bz_lib.js') даёт включённому файлу доступ к глобальным
 *     переменным вызывающего (боевая семантика Базиса, Excel_to_Bazis.js:58-78);
 *   • system.writeTextFile кладёт файл в виртуальную ФС движка;
 *   • отсутствующий include → ловится скриптом как ENOENT;
 *   • ошибка в скрипте показана как «файл:строка», движок не падает;
 *   • в консоли браузера нет ошибок.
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

// ── 1. панель «Скрипты» — плавающая, как «Структура»/«Свойства»/«История» ──
const panelSel = '.panel[data-pid="scripts"]';
const wrap = await page.$(panelSel);
check(!!wrap, 'в интерфейсе есть панель «Скрипты» (data-pid=scripts)');
if (!wrap) { await browser.close(); process.exit(1); }
const head = await page.$eval(panelSel + ' .phead', (el) => el.textContent || '');
check(/Скрипты/.test(head), 'заголовок панели — «Скрипты»');
check(await page.$eval(panelSel, (el) => el.classList.contains('is-float')), 'панель ПЛАВАЮЩАЯ (is-float)');
check(await page.$eval(panelSel, (el) => el.parentElement === document.body), 'плавающая панель лежит поверх холста (в body)');
check(await page.$eval('.bv-scr-body', (el) => !!el), 'содержимое панели — тело .bv-scr-body');
// крестик в заголовке скрывает панель (как у остальных панелей вьювера)
await page.click(panelSel + ' .pclose');
await page.waitForTimeout(200);
const afterClose = await page.$(panelSel);
check(!afterClose || (await afterClose.evaluate((el) => el.style.display === 'none')),
  'крестик в заголовке скрывает панель');
await page.evaluate(() => window.__viewer.scripts.panel.open());
await page.waitForTimeout(200);
const shownAfterOpen = await page.$(panelSel);
check(!!shownAfterOpen && (await shownAfterOpen.evaluate((el) => el.style.display !== 'none')),
  'панель открывается обратно (open() → система панелей)');

// ── 2. скрипт с BOM + include боевой библиотеки ────────────────────────────
// bz_lib «из Сudden»: объявляет var BZ и читает глобальную переменную вызывающего.
const LIB = '\ufeffvar BZ = (function () {\r\n' +
  '  return { version: ' + "'0.9-e2e'" + ', including: typeof BZ_INCLUDING !== "undefined" };\r\n' +
  '})();\r\n';
const MAIN = [
  "var BZ_INCLUDING = true;",
  "try { system.include('bz_lib.js'); } catch (e) { system.log('нет библиотеки: ' + e.name); }",
  "system.log('версия ' + BZ.version + ' seeing=' + BZ.including);",
  "system.writeTextFile('E:\\\\out\\\\результат.txt', 'готово');",
  "system.sleep(1000);",
].join('\n');

const added = await page.evaluate(async (files) => {
  const panel = window.__viewer.scripts.panel;
  for (const f of files) {
    await panel.addFile(new File([f.text], f.name));
  }
  panel.select('main.js');
  // run() асинхронный (перечитывает подключённые папки) — без await файл
  // читался бы ДО исполнения скрипта
  await panel.run();
  // движок пишет текст в cp1251 (как Базис) ⇒ читаем байты и декодируем cp1251
  const bytes = window.__viewer.scripts.runtime.vfs.bytes('E:/out/результат.txt');
  return bytes ? new TextDecoder('windows-1251').decode(bytes) : null;
}, [
  { name: 'bz_lib.js', text: LIB },
  { name: 'main.js', text: MAIN },
]);
await page.waitForTimeout(300);

const log = await page.$$eval('.bv-scr-log div', (ns) => ns.map((n) => ({ cls: n.className, text: n.textContent })));
const textOf = (re) => (log.find((l) => re.test(l.text)) || {}).text;

check(/версия 0\.9-e2e seeing=true/.test(textOf(/версия/) || ''), 'system.log виден в панели; include исполнился в области вызывающего');
check(!!textOf(/загружен: .+main\.js/), 'загруженный скрипт показан в журнале по полному пути');
check(added === 'готово', 'system.writeTextFile кладёт файл в виртуальную ФС движка');
check(/sleep\(1000\).*пропущено/.test(textOf(/пропущено/) || ''), 'system.sleep помечен в журнале как пропущенный');
check((log.find((l) => /пропущено/.test(l.text)) || {}).cls === 'k-warn', 'служебное сообщение движка — класс k-warn');

// ── 3. скрипт не найден → ошибка с именем файла ─────────────────────────────
const missing = await page.evaluate(() => {
  const rt = window.__viewer.scripts.runtime;
  const res = rt.run('nope.js');
  return { ok: res.ok, name: res.error && res.error.name, inLogs: res.logs.some((l) => /nope\.js/.test(l.text)) };
});
check(missing.ok === false && missing.name === 'ENOENT' && missing.inLogs, 'несуществующий скрипт — ENOENT с именем файла в журнале');

// include отсутствующего файла → скрипт ловит e.name (боевой приём bz_lib: try/catch)
const caught = await page.evaluate(() => {
  const rt = window.__viewer.scripts.runtime;
  rt.addScriptFile('catcher.js', "try { system.include('нет-такой.js'); } catch (e) { system.log('нет библиотеки: ' + e.name); }");
  const res = rt.run('catcher.js');
  return { ok: res.ok, line: rt.lines().filter((l) => /нет библиотеки/.test(l.text)).map((l) => l.text)[0] };
});
check(caught.ok === true && /нет библиотеки: ENOENT/.test(caught.line || ''), 'include несуществующего файла → скрипт ловит ENOENT (браузерный realm)');

// ── 4. ошибка в скрипте: «файл:строка» и движок жив ─────────────────────────
const errRun = await page.evaluate(async () => {
  const rt = window.__viewer.scripts.runtime;
  rt.addScriptFile('boom.js', "function bad() { return nope.deep(); }\nbad();");
  const res = rt.run('boom.js');
  // панель запускает ВЫБРАННЫЙ скрипт — выбираем boom.js, иначе повторила бы main.js
  window.__viewer.scripts.panel.select('boom.js');
  window.__viewer.scripts.panel.run();
  return { name: res.error && res.error.name, at: res.error && res.error.at, line: res.error && res.error.line };
});
await page.waitForTimeout(200);
// nope не объявлен → ReferenceError; проверка в том, что ошибка из iframe-realm
// долетела нормализованной (с именем и позицией), а не «instanceof не работает»
check(errRun.name === 'ReferenceError', 'ошибка из realm нормализована (' + errRun.name + ', а не «instanceof не работает»)');
check(/boom\.js:1/.test(errRun.at || ''), 'позиция ошибки — файл:строка (' + errRun.at + ')');
const errRow = await page.$$eval('.bv-scr-log div.k-error', (ns) => ns.map((n) => n.textContent));
check(errRow.some((t) => /boom\.js:1/.test(t)), 'ошибка показана в панели классом k-error');

// ── 5. панель не оставляет мусор и консоль чистая ───────────────────────────
const iframeCount = await page.$$eval('iframe[title="bazis-script-realm"]', (ns) => ns.length);
check(iframeCount === 1, 'realm — ровно один скрытый iframe (не на каждый запуск)');

const bad = errors.filter((e) => !/favicon/i.test(e));
check(bad.length === 0, 'консоль браузера без ошибок' + (bad.length ? ': ' + bad.join(' | ') : ''));

await browser.close();
console.log(`\n${process.exitCode ? 'Есть падения' : 'OK'} — ${pass} проверок`);
