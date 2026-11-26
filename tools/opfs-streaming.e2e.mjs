// e2e: OPFS-бэкенд должен читать кэш-куски, пока открыт appendStream —
// потоковый снапшот папки держит writer открытым всю проходку и между
// окнами читает старые байты контейнера (readSlice). Прежде readSlice
// шёл через reader opfs-tools (SyncAccessHandle), который не открывается
// рядом с createWritable: каждый кусок давал null, кэш «не прочитан»,
// всё с диска, контейнер распухал аппендами (боевой кейс — 21,7 ГБ).
// Нужен dev-сервер на 5173 (OPFS в node нет).
import { chromium } from 'playwright-core';

const URL0 = process.env.E2E_URL || 'http://localhost:5173/';
const EXE = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

let pass = 0;
const ok = (m) => { pass++; console.log('✓ ' + m); };
const fail = (m) => { console.error('✗ ' + m); process.exitCode = 1; };

const browser = await chromium.launch({
  executablePath: EXE,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage();
await page.goto(URL0, { waitUntil: 'load' });

const res = await page.evaluate(async () => {
  const { getSharedStore } = await import('/src/store/opfs.js');
  const store = await getSharedStore();
  const name = 'diag-stream-e2e.bin';
  const data = new Uint8Array(4096).map((_, i) => (i * 7) & 0xff);
  try {
    await store.write(name, data);
    const idle = await store.readSlice(name, 100, 8);
    const w = await store.appendStream(name);
    if (!w) return { err: 'appendStream недоступен' };
    let mid = null, afterWrite = null, streamErr = null;
    try {
      mid = await store.readSlice(name, 100, 8);
      await w.write(new Uint8Array(64).fill(9));
      afterWrite = await store.readSlice(name, 100, 8);
    } catch (e) { streamErr = e.message; } finally { await w.end(); }
    const tail = await store.readSlice(name, 4096, 8);
    return {
      kind: store.kind,
      idle: idle && Array.from(idle),
      mid: mid && Array.from(mid),
      afterWrite: afterWrite && Array.from(afterWrite),
      tail: tail && Array.from(tail),
      streamErr,
      size: await store.size(name),
    };
  } finally {
    try { await store.remove(name); } catch { /* уже убран */ }
  }
});

try {
  if (res.err) throw new Error(res.err);
  ok('opfs-бэкенд: ' + res.kind);
  if (!res.idle) throw new Error('idle-чтение не удалось');
  ok('чтение до writer: байты на месте');
  if (!res.mid) throw new Error('чтение при открытом writer дало null — reader/сwritable конфликт вернулся');
  ok('чтение кэш-куска при открытом appendStream работает');
  if (!res.afterWrite || !res.tail) throw new Error('чтение после записи окна дало null: ' + res.streamErr);
  ok('чтение старого куска после дописки окна работает');
  if (res.size !== 4096 + 64) throw new Error('размер контейнера после дописки: ' + res.size);
  ok('дописка окна учтена в размере (4096+64)');
} catch (e) {
  fail(String(e.message || e));
}

// ── 2. полный проход потокового снапшота: full → cache ─────────────────────
const snap = await page.evaluate(async () => {
  const { createFolderSnapshot } = await import('/src/scripts/folder-snapshot.js');
  const snap = await createFolderSnapshot({ host: { log() {}, warn() {} } });
  const mk = (rel, n, seed) => {
    const b = new Uint8Array(n).map((_, i) => (i * seed) & 0xff);
    return { rel, file: new File([b], rel.split('/').pop()) };
  };
  const sources = [mk('a.js', 4096, 3), mk('b.js', 4096, 5), mk('sub/c.js', 10000, 7)];
  const readBytes = async (e) => new Uint8Array(await e.file.arrayBuffer());
  const entries = snap.scanFiles(sources);
  const r1 = await snap.refresh({ prefix: 'e2e-stream', entries, readBytes, putFile() {} });
  const r2 = await snap.refresh({ prefix: 'e2e-stream', entries, readBytes, putFile() {} });
  return { r1, r2 };
});
try {
  if (!snap.r1 || snap.r1.mode !== 'full') throw new Error('первый refresh не full: ' + JSON.stringify(snap.r1));
  ok('снапшот, первый refresh: full (контейнер собран)');
  if (!snap.r2 || snap.r2.mode !== 'cache' || snap.r2.hits !== 3) {
    throw new Error('второй refresh не из кэша: ' + JSON.stringify(snap.r2));
  }
  ok('снапшот, второй refresh: все 3 файла из кэша (mode cache) — чтение при открытом writer работает');
} catch (e) {
  fail(String(e.message || e));
}

console.log(pass + ' проверок');

await browser.close();
