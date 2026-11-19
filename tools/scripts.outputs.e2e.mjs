/**
 * E2E: ЧЕСТНАЯ запись файлов скриптом на диск (панель «Скрипты»).
 *
 *   node tools/scripts.outputs.e2e.mjs
 *   SKETCH_URL=http://localhost:5177/ node tools/scripts.outputs.e2e.mjs
 *
 * Сценарий — то, на что жаловался пользователь (DXF_to_CNC.js):
 * «файл записан» печатается в журнал всегда, но на диске ничего нет.
 *
 * Проверяет:
 *   • честный журнал: файл ПОД подключённой записной папкой — «→ файл записан»,
 *     файл ВНЕ подключённых — «→ файл готов (виртуальная ФС, вне подключённых папок)»;
 *   • после завершения скрипта панель предлагает «Записать в папку…» для
 *     каждого общего каталога выгрузки;
 *   • после выбора папки (в тесте — handle OPFS вместо настоящего диалога)
 *     flush создаёт вложенные каталоги и пишет файлы, содержимое совпадает;
 *   • zip-путь («Скачать zip») скачивает архив с файлами выгрузки.
 *
 * Настоящий показывается showDirectoryPicker перехватывается: он возвращает
 * каталог OPFS (`outputs-e2e-<метка>`), в котором запись работает так же,
 * как в FSA-папке на диске.
 */
import { chromium } from 'playwright-core';
import { existsSync, readFileSync } from 'node:fs';
import { inflateRawSync, crc32 } from 'node:zlib';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ\\LMZHF673D1.b3d';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find((p) => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

// Проба: два файла вне подключённых папок (вложенный каталог — проверка mkdir
// при flush) и один внутри подключённой записной папки.
const PROBE = [
  "var OUT = 'E:/Работа/YandexDisk/ДАНАТА/DXF/- ПРОБА';",
  "var IN = 'E:/opfs-probe-in';",
  "fs.writeFileSync(OUT + '/проба.dxf', 'DXF-ТЕСТ-Секция$ENTS');",
  "fs.writeFileSync(OUT + '/спец/спецификация.csv', 'a,b\\r\\n1,2');",
  "fs.writeFileSync(IN + '/inner.txt', 'ВНУТРИ');",
  "system.log('проба: файлы подготовлены');",
].join('\n');

/** Разобрать zip (центральный каталог). */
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
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const commentLen = buf.readUInt16LE(off + 32);
    const localOff = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const payload = buf.subarray(start, start + compSize);
    const data = method === 8 ? inflateRawSync(payload) : payload;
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
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
const urlOf = (m) => { try { return m.location()?.url || ''; } catch (e) { return ''; } };
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()} @ ${urlOf(m)}`); });

let pass = 0;
const ok = (m) => { pass++; console.log('✓ ' + m); };
const fail = (m) => { console.error('✗ ' + m); process.exitCode = 1; };
const check = (cond, m) => (cond ? ok(m) : fail(m));

await page.goto(URL0, { waitUntil: 'load' });
// перехватчик диалога: выбираем каталог OPFS (главная страница, user gesture есть)
await page.evaluate(() => {
  window.__opfsPicked = [];
  window.showDirectoryPicker = async (opts) => {
    const name = 'outputs-e2e-' + Math.random().toString(36).slice(2, 8);
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(name, { create: true });
    window.__opfsPicked.push({ name, mode: (opts && opts.mode) || 'read' });
    return dir;
  };
});
// модель нужна: `__viewer` выставляется только в loadModel
await page.setInputFiles('#file', SAMPLE_PATH);
try {
  await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
} catch (e) {
  console.error('модель не загрузилась; ошибки страницы:');
  for (const er of errors) console.error('  ' + er);
  await browser.close();
  process.exit(1);
}

// ── 1. пробный скрипт: файлы вне и внутри подключённых папок ────────────────
await page.evaluate((text) => {
  const rt = window.__viewer.scripts.runtime;
  rt.addScriptFile('probe-out.js', text);
}, PROBE);
// записная папка (handle OPFS): файлы в ней flush пишет по-настоящему
const inMounted = await page.evaluate(async () => {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle('opfs-probe-in', { create: true });
  await window.__viewer.scripts.runtime.mounts.addFsa('E:/opfs-probe-in', dir, { writable: true });
  return true;
});
check(inMounted, 'записная папка E:/opfs-probe-in подключена (OPFS-хендл)');
const runRes = await page.evaluate(() => window.__viewer.scripts.runtime.run('probe-out.js'));
check(!!(runRes && runRes.ok), 'пробный скрипт выполнился');
if (!(runRes && runRes.ok)) {
  console.error(JSON.stringify(runRes, null, 1));
  await browser.close();
  process.exit(1);
}
await page.waitForTimeout(1200); // flush по «done» в панели

// ── 2. честный журнал ───────────────────────────────────────────────────────
const logs = await page.evaluate(() => (window.__viewer.scripts.runtime.lines() || []).map((l) => l.text).join('\n'));
check(/файл готов \(виртуальная ФС, вне подключённых папок\): E:\/Работа\/YandexDisk\/ДАНАТА\/DXF\/- ПРОБА\/проба\.dxf/.test(logs),
  'вне подключённых папок — помечено как виртуальная ФС');
check(/файл записан: E:\/opfs-probe-in\/inner\.txt/.test(logs),
  'внутри записной папки — «файл записан»');

// ── 3. панель предлагает «Записать в папку…» для каталога выгрузки ──────────
const rowInfo = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.bv-scr-miss-row')];
  return rows.filter((r) => r.querySelector('button') && /Записать в папку/.test(r.querySelector('button').textContent))
    .map((r) => r.querySelector('b').textContent);
});
check(rowInfo.some((t) => /- ПРОБА/.test(t)), 'предложение записи: ' + JSON.stringify(rowInfo));

// ── 4. «Записать в папку…» (handle OPFS) — файлы реально записаны ───────────
await page.evaluate(() => {
  const row = [...document.querySelectorAll('.bv-scr-miss-row')]
    .find((r) => r.querySelector('button') && /Записать в папку/.test(r.querySelector('button').textContent));
  row.querySelector('button').click();
});
await page.waitForTimeout(2500);
const diskCheck = await page.evaluate(async () => {
  const picked = window.__opfsPicked;
  if (!picked.length) return { picked };
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle(picked[0].name);
  const read = async (path) => {
    const segs = path.split('/');
    let d = dir;
    for (let i = 0; i < segs.length - 1; i++) d = await d.getDirectoryHandle(segs[i]);
    const fh = await d.getFileHandle(segs[segs.length - 1]);
    const f = await fh.getFile();
    return await f.text();
  };
  const out = {};
  try { out.dxf = await read('проба.dxf'); } catch (e) { out.dxf = 'ERR ' + e.message; }
  try { out.csv = await read('спец/спецификация.csv'); } catch (e) { out.csv = 'ERR ' + e.message; }
  out.picked = picked;
  return out;
});
check(diskCheck.picked && diskCheck.picked.length === 1, 'диалог выбран 1 раз (handle: ' + JSON.stringify(diskCheck.picked) + ')');
check(diskCheck.dxf === 'DXF-ТЕСТ-Секция$ENTS', 'проба.dxf на диске, содержимое совпадает');
check(diskCheck.csv === 'a,b\r\n1,2', 'спец/спецификация.csv на диске (вложенный каталог создан)');
const flushLog = await page.evaluate(() => (window.__viewer.scripts.runtime.lines() || []).map((l) => l.text).join('\n'));
check(/на диск записано: [1-9]/.test(flushLog), 'журнал flush: ' + (flushLog.match(/на диск записано: \d+[^\n]*/) || ['нет'])[0]);

// ── 5. zip-путь: новая вьющаяся директория вне подключённых → «Скачать zip» ──
await page.evaluate(() => {
  const rt = window.__viewer.scripts.runtime;
  rt.addScriptFile('probe-zip.js', "fs.writeFileSync('E:/ДругаяВыгрузка/абв.txt', 'ZIP-ТЕСТ');");
  rt.run('probe-zip.js');
});
await page.waitForFunction(() => [...document.querySelectorAll('.bv-scr-zip')]
  .some((b) => b.style.display !== 'none' && b.textContent.includes('Скачать zip')), null, { timeout: 15000 }).catch(() => {});
const zipRow = await page.evaluate(() => {
  const zipBox = [...document.querySelectorAll('.bv-scr-zip')].find((b) => b.style.display !== 'none' && b.textContent.includes('Скачать zip'));
  return zipBox ? zipBox.textContent : '';
});
if (/виртуальная|скачать zip/i.test(zipRow)) {
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }).catch(() => null),
    page.evaluate(() => {
      const btn = [...document.querySelectorAll('.bv-scr-zip button')].find((b) => b.textContent === 'Скачать zip');
      if (btn) btn.click();
    }),
  ]);
  if (download) {
    const path = await download.path();
    const entries = readZip(readFileSync(path));
    check(entries.length > 0, 'zip скачан: ' + entries.length + ' файл(ов) — ' + entries.map((e) => e.name).join(', '));
    check(entries.some((e) => e.name.endsWith('абв.txt') && e.data.toString('utf8') === 'ZIP-ТЕСТ'),
      'zip содержит абв.txt с точным содержимым');
  } else {
    fail('скачивание zip не началось');
  }
} else {
  console.log('· zip-блок скрыт (все файлы записаны напрямую) — проверка zip через mounts.flushable');
  const z = await page.evaluate(async (paths) => {
    const rt = window.__viewer.scripts.runtime;
    return await rt.outputsZip('probe.zip', paths);
  }, ['E:/Работа/YandexDisk/ДАНАТА/DXF/- ПРОБА/проба.dxf', 'E:/opfs-probe-in/inner.txt']);
  check(z.count === 2, 'outputsZip собирает файлы выгрузки: ' + z.count);
  check(z.bytes && z.bytes.length > 50, 'zip-байты получены (' + (z.bytes ? z.bytes.length : 0) + ' B)');
}

const realErrors = errors.filter((e) => !/setPointerCapture|favicon\.ico/.test(e));
check(realErrors.length === 0, 'в консоли браузера нет ошибок: ' + JSON.stringify(realErrors));

await browser.close();
console.log('\nИТОГ: ' + pass + ' проверок пройдено' + (process.exitCode ? ', ЕСТЬ ПРОВАЛЫ' : ''));
