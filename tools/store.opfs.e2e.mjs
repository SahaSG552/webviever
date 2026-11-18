/**
 * tools/store.opfs.e2e.mjs — проверка настоящего OPFS-бэкенда src/store/opfs.js
 * в браузере (Node opfs-tools не эмулирует): write/read/readSlice, persist,
 * перезагрузка страницы → данные живы, второй вызов ensurePersisted — кэш.
 *
 * Запуск (dev-сервер): SKETCH_URL=http://localhost:5175/ node tools/store.opfs.e2e.mjs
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
  args: ['--enable-unsafe-swiftshader', '--no-sandbox'],
});
const page = await browser.newPage();
page.setDefaultTimeout(60_000);
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

await page.goto(URL0, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.scripts, null, { timeout: 60_000 });
await page.waitForTimeout(300);

/** Внутри страницы: import('/src/store/opfs.js') уже проброшен — см. page.evaluate ниже. */

const r = {};
// 1. идентичность бэкенда и поддержка OPFS
r.kind = await page.evaluate(async () => {
  const { createObjectStore } = await import('/src/store/opfs.js');
  return (await createObjectStore()).kind;
});
r.supported = await page.evaluate(() =>
  !!(navigator.storage && typeof navigator.storage.getDirectory === 'function'));

// 2. запись / чтение / readSlice
r.write = await page.evaluate(async () => {
  const { createObjectStore } = await import('/src/store/opfs.js');
  const s = await createObjectStore();
  const bytes = new Uint8Array(1024);
  for (let i = 0; i < 1024; i++) bytes[i] = i & 0xff;
  await s.write('e2e/probe.bin', bytes);
  const back = await s.read('e2e/probe.bin');
  const slice = await s.readSlice('e2e/probe.bin', 1000, 24);
  const miss = await s.read('e2e/нет-такого');
  return {
    kinds: s.kind,
    writeOk: back && back.length === 1024 && back[7] === 7 && back[1023] === 255,
    sliceOk: slice && slice.length === 24 && slice[0] === (1000 & 0xff),
    missOk: miss === null,
    listSize: (await s.list()).length,
  };
});

// 3. persist + stats
r.persist = await page.evaluate(async () => {
  const { createObjectStore } = await import('/src/store/opfs.js');
  const s = await createObjectStore();
  const p1 = await s.ensurePersisted();
  const p2 = await s.ensurePersisted();
  const st = await s.stats();
  return { p1, p2, statsType: st === null ? 'null' : typeof st, usage: st ? st.usage : -1 };
});

// 4. живучесть после reload — суть фичи
await page.reload({ waitUntil: 'load' });
r.afterReload = await page.evaluate(async () => {
  const { createObjectStore } = await import('/src/store/opfs.js');
  const s = await createObjectStore();
  const back = await s.read('e2e/probe.bin');
  const recs = (await s.list()).filter((x) => x.name === 'e2e_probe.bin');
  return { alive: !!back && back.length === 1024, records: recs.length };
});

// 5. уборка
r.cleanup = await page.evaluate(async () => {
  const { createObjectStore } = await import('/src/store/opfs.js');
  const s = await createObjectStore();
  await s.remove('e2e_probe.bin');
  return (await s.list()).filter((x) => x.name.includes('probe')).length;
});

await browser.close();
console.log(JSON.stringify(r, null, 2));
if (errors.length) console.log('CONSOLE ERRORS:\n' + errors.slice(0, 10).join('\n'));
const ok = r.supported && r.kind === 'opfs' && r.write.writeOk && r.write.missOk
  && r.afterReload.alive && r.cleanup === 0;
console.log(ok ? 'E2E OK' : 'E2E FAIL');
process.exit(ok ? 0 : 1);
