// tools/scripts.mount-refresh.test.mjs — запуск скрипта не должен ждать обхода папок.
//
// Боль: `mounts.refresh()` вызывается перед КАЖДЫМ запуском скрипта и заново
// обходит подключённые папки (на боевой 12 033 файла это секунды). Поэтому у
// обновления есть бюджет ожидания: не успели — запуск идёт по прошлому снимку,
// а обход доигрывает в фоне к следующему запуску; свежий снимок (maxAge) заново
// не обходится; `force` (кнопка ⟳) обходит всегда и полностью.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVfs } from '../src/scripts/fs.js';
import { createMounts } from '../src/scripts/mount.js';

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

/** Папка-фейк: каждый файл отдаёт метаданные с задержкой (обход медленный). */
function slowFolder(count, perFileMs) {
  const stats = { scans: 0 };
  const folder = {
    kind: 'directory',
    name: 'Big',
    async *values() {
      stats.scans++;
      for (let i = 0; i < count; i++) {
        const name = `f${i}.js`;
        yield {
          kind: 'file',
          name,
          async getFile() {
            await delay(perFileMs);
            const bytes = new TextEncoder().encode(`alert(${i});`);
            return {
              size: bytes.length,
              lastModified: 1,
              async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); },
            };
          },
        };
      }
    },
  };
  return { folder, stats };
}

test('mounts.refresh: бюджет не ждёт медленный обход, обход доигрывает в фоне', async () => {
  const vfs = createVfs();
  const mounts = createMounts({ vfs });
  const { folder, stats } = slowFolder(40, 40);
  await mounts.addFsa('E:/Big', folder);          // монтирование обходит папку целиком
  assert.equal(vfs.fs.readFileSync('E:/Big/f7.js', 'utf8'), 'alert(7);');
  const scansAfterMount = stats.scans;

  const t0 = Date.now();
  const rep = await mounts.refresh('E:/Big', { budget: 5, maxAge: 0 });
  const ms = Date.now() - t0;
  assert.ok(ms < 60, `запуск не ждал обход: ${ms} мс`);
  assert.equal(rep[0].background, true, 'обход ушёл в фон');

  // Обход доигрывает: следующий вызов дожидается ТОГО ЖЕ задания, а не нового.
  const rep2 = await mounts.refresh('E:/Big', { maxAge: 0 });
  assert.ok(rep2.length === 1 && !rep2[0].background, 'обход завершился');
  assert.equal(stats.scans, scansAfterMount + 1, 'повторный обход не запускался');

  // Свежий снимок не обходится вовсе.
  const rep3 = await mounts.refresh('E:/Big', { maxAge: 60_000 });
  assert.equal(rep3[0].skipped, true, 'свежий снимок пропускает обход');
  assert.equal(stats.scans, scansAfterMount + 1, 'обхода не было');

  // Кнопка ⟳ (force) обходит всегда и полностью.
  await mounts.refresh('E:/Big', { force: true, maxAge: 60_000 });
  assert.equal(stats.scans, scansAfterMount + 2, 'force обходит заново');
});

test('mounts.refresh: фоновый обход кладёт новые файлы к следующему запуску', async () => {
  const vfs = createVfs();
  const mounts = createMounts({ vfs });
  let count = 2;
  const folder = {
    kind: 'directory',
    name: 'Big',
    async *values() {
      for (let i = 0; i < count; i++) {
        const bytes = new TextEncoder().encode('x' + i);
        yield {
          kind: 'file',
          name: `f${i}.js`,
          async getFile() {
            await delay(30);
            return { size: bytes.length, lastModified: 1, async arrayBuffer() { return bytes.buffer.slice(0); } };
          },
        };
      }
    },
  };
  await mounts.addFsa('E:/Big', folder);
  count = 4;                                   // на диске появились новые файлы
  const rep = await mounts.refresh('E:/Big', { budget: 5, maxAge: 0 });
  assert.equal(rep[0].background, true);
  // Пока обход в полёте, запуски не ждут его (0 мс) — ждём завершения сами.
  const t0 = Date.now();
  while (!vfs.has('E:/Big/f3.js') && Date.now() - t0 < 2000) {
    const t = Date.now();
    await mounts.refresh('E:/Big', { budget: 5, maxAge: 0 });
    assert.ok(Date.now() - t < 60, 'в полёте обход не ждут');
    await delay(20);
  }
  assert.equal(vfs.fs.readFileSync('E:/Big/f3.js', 'utf8'), 'x3', 'новый файл уже в виртуальной ФС');
});