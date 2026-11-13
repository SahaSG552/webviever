/**
 * E2E: файловая система скриптов в настоящем браузере (фаза Ф4).
 *
 *   npm run dev            (в отдельном терминале, порт 5173)
 *   node tools/scripts.fs.e2e.mjs
 *   SCRIPT_DIR=E:\...\Sudden node tools/scripts.fs.e2e.mjs
 *
 * Сценарий — ровно то, что жаловался пользователь:
 *   1. подключаем НАСТОЯЩУЮ папку скриптов (в браузере без File System Access
 *      API это вход «Папка (файлы)…» ⇒ `<input webkitdirectory>`);
 *   2. скрипт читает конфиг по зашитому абсолютному `SCRIPT_DIR` — так же, как
 *      `DXF_to_CNC.js:168`;
 *   3. скрипт пишет файл в папку выгрузки (`ДАНАТА/DXF`) — она не подключена,
 *      поэтому файл уходит пользователю zip-ом;
 *   4. zip скачивается и его содержимое проверяется `node:zlib`.
 */
import { chromium } from 'playwright-core';
import { existsSync, readFileSync } from 'node:fs';
import { inflateRawSync, crc32 } from 'node:zlib';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SCRIPT_DIR = process.env.SCRIPT_DIR || 'E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden';
const CONFIG = process.env.SCRIPT_CONFIG || 'DXF_to_CNC_config.json';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find((p) => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }
if (!existsSync(SCRIPT_DIR)) { console.error('Нет папки скриптов: ' + SCRIPT_DIR); process.exit(2); }

const cfgText = readFileSync(`${SCRIPT_DIR}/${CONFIG}`, 'utf8');
const cfg = JSON.parse(cfgText);
const OUT_DIR = cfg.postprocessors?.dxf?.outDir || 'E:/Работа/YandexDisk/ДАНАТА/DXF';

const PROBE = [
  // Внутри строки скрипта обратный слэш удваивается: конечный разделитель
  // папки обязан быть `\\` (иначе `\'` закрывает строку и скрипт не парсится).
  `var SCRIPT_DIR = '${SCRIPT_DIR.replace(/\//g, '\\\\')}\\\\';`,
  `var CONFIG_NAME = '${CONFIG}';`,
  'var cfg = null;',
  "try { cfg = JSON.parse(fs.readFileSync(SCRIPT_DIR + CONFIG_NAME, 'utf8')); } catch (e) { system.log('ошибка чтения: ' + e.message); }",
  "system.log('outDir=' + (cfg && cfg.postprocessors ? cfg.postprocessors.dxf.outDir : 'нет'));",
  `fs.writeFileSync('${OUT_DIR.replace(/\//g, '\\\\')}\\\\ПРОБА.dxf', 'DXF-ТЕСТ');`,
].join('\n');

/** Разобрать zip (центральный каталог) — для проверки скачанного архива. */
function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('EOCD не найден');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(off + 10);
    const crc = buf.readUInt32LE(off + 16);
    const compSize = buf.readUInt32LE(off + 20);
    const rawSize = buf.readUInt32LE(off + 24);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const payload = buf.subarray(start, start + compSize);
    const data = method === 8 ? inflateRawSync(payload) : Buffer.from(payload);
    if (crc32(data) >>> 0 !== crc >>> 0) throw new Error('CRC не совпал: ' + name);
    out.push({ name, data: Buffer.from(data) });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const browser = await chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
const errors = [];
const urlOf = (m) => { try { return m.location()?.url || ''; } catch (e) { return ''; } };
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()} @ ${urlOf(m)}`); });

let pass = 0;
const ok = (m) => { pass++; console.log('✓ ' + m); };
const fail = (m) => { console.error('✗ ' + m); process.exitCode = 1; };
const check = (cond, m) => (cond ? ok(m) : fail(m));

await page.goto(URL0, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.scripts, null, { timeout: 30000 });
// панель «Скрипты» — плавающая панель вьювера; на всякий случай открываем её
await page.evaluate(() => window.__viewer.scripts.panel.open());
await page.waitForTimeout(200);

// ── 1. подключение настоящей папки ─────────────────────────────────────────
await page.fill('.bv-scr-tools input[type=text]', SCRIPT_DIR);
const [chooser] = await Promise.all([
  page.waitForEvent('filechooser'),
  page.click('text=Папка (файлы)…'),
]);
await chooser.setFiles(SCRIPT_DIR);
await page.waitForTimeout(1500);

const mountRow = await page.$eval('.bv-scr-mount-row', (el) => el.textContent).catch(() => '');
check(/\/Sudden/.test(mountRow) && /файл/.test(mountRow), 'папка подключена: ' + JSON.stringify(mountRow.trim()));

// ── 2. скрипт читает конфиг по зашитому SCRIPT_DIR ──────────────────────────
await page.setInputFiles('.bv-scr-tools input[data-role=script-files]', {
  name: 'probe.js', mimeType: 'text/javascript', buffer: Buffer.from(PROBE, 'utf8'),
});
await page.waitForTimeout(400);
await page.click('tr[data-path="probe.js"] button[data-action=run]');
await page.waitForTimeout(1500);
const diag = await page.evaluate(() => ({
  log: (document.querySelector('.bv-scr-log') || {}).textContent || '',
  lines: (window.__viewer.scripts.runtime.lines() || []).map((l) => l.kind + ': ' + l.text),
  items: [...document.querySelectorAll('tr[data-path]')].map((n) => n.getAttribute('data-path')),
}));
await page.waitForFunction(
  (out) => [...document.querySelectorAll('.bv-scr-log div')].some((d) => d.textContent.includes(out)),
  OUT_DIR, { timeout: 15000 },
).catch(() => {});
const logText = await page.$eval('.bv-scr-log', (el) => el.textContent).catch(() => diag.log);
if (!logText.includes('outDir=' + OUT_DIR)) console.log('диагностика: ' + JSON.stringify(diag, null, 1));
check(logText.includes('outDir=' + OUT_DIR), 'скрипт прочитал конфиг по SCRIPT_DIR: ' +
  (logText.match(/outDir=\S+/) || ['нет'])[0]);

// ── 3. файл выгрузки собран и ушёл в zip ────────────────────────────────────
const outputs = await page.evaluate(() => window.__viewer.scripts.runtime.outputs().map((o) => o.path));
check(outputs.some((p) => p.endsWith('ПРОБА.dxf')), 'файл выгрузки создан: ' + JSON.stringify(outputs));

const btnInfo = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.bv-scr-tools button')].map((b) => ({
    text: b.textContent, hasOnclick: typeof b.onclick === 'function',
  }));
  return { btns, outputsZip: typeof window.__viewer.scripts.runtime.outputsZip };
});
console.log('кнопки панели: ' + JSON.stringify(btnInfo));
const zipBtn = page.locator('.bv-scr-tools button', { hasText: 'Сохранить выгрузку' });
check(await zipBtn.count() === 1, 'кнопка выгрузки найдена');
const [download] = await Promise.all([
  page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
  zipBtn.click(),
]);
if (!download) {
  const log2 = await page.$eval('.bv-scr-log', (el) => el.textContent).catch(() => '');
  console.log('после клика «zip», журнал: ' + log2);
  console.log('ошибки страницы: ' + JSON.stringify(errors));
  throw new Error('zip не скачался');
}
const zipPath = await download.path();
const files = readZip(readFileSync(zipPath));
check(files.length === 1, 'в архиве один файл: ' + files.length);
check(files[0] && files[0].name.endsWith('ПРОБА.dxf'), 'имя в архиве: ' + (files[0] ? files[0].name : 'нет'));
check(files[0] && files[0].data.toString('utf8') === 'DXF-ТЕСТ', 'содержимое архива цело');

const bad = errors.filter((e) => !/favicon/i.test(e));
check(bad.length === 0, 'консоль браузера без ошибок' + (bad.length ? ': ' + bad.join(' | ') : ''));

await browser.close();
console.log(`\n${process.exitCode ? 'Есть падения' : 'OK'} — ${pass} проверок`);
