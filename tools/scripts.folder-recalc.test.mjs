// tools/scripts.folder-recalc.test.mjs — инкрементальный пересчёт папок скрипта.
//
// Требование владельца: «запустил скрипт — необходимые папки перечитались
// (желательно не полностью, а только изменения), и далее скрипт работает с
// актуальными данными».
//
// Проверяем:
//   1. чистый diff (имя, размер, lastModified) — добавлено/изменено/удалено;
//   2. монтирование: изменившийся на диске файл виден скрипту, неизменившиеся
//      не перечитываются (байты не читаются), пропавшие — исчезают из ФС;
//   3. панель: пересчитываются ТОЛЬКО папки скрипта (папка скрипта + параметры
//      доступа), а папка без выданного доступа даёт строку в журнал, а не падение.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createVfs } from '../src/scripts/fs.js';
import { createMounts } from '../src/scripts/mount.js';
import { diffScan } from '../src/scripts/folder-snapshot.js';
import { createScriptRuntime } from '../src/scripts/runtime.js';
import { mountScriptPanel } from '../src/scripts/panel.js';
import { createScriptSettings } from '../src/scripts/script-settings.js';

// ── фейковая папка: метаданные настоящие, байты считаем ─────────────────────

function fakeFolder(files = {}) {
  const nodes = new Map();   // rel → { text, mtime, reads }
  let scans = 0;
  const set = (rel, text, mtime = 1000) => {
    nodes.set(rel, { text, mtime, reads: nodes.get(rel) ? nodes.get(rel).reads : 0 });
  };
  for (const [rel, text] of Object.entries(files)) set(rel, text);
  const fileHandle = (rel, n) => ({
    kind: 'file',
    name: rel.split('/').pop(),
    async getFile() {
      const bytes = new TextEncoder().encode(n.text);
      return {
        size: bytes.byteLength,
        lastModified: n.mtime,
        async arrayBuffer() { n.reads++; return bytes.buffer.slice(0); },
      };
    },
  });
  const handle = {
    kind: 'directory',
    name: 'root',
    async *values() {
      scans++;
      for (const [rel, n] of nodes) yield fileHandle(rel, n);
    },
  };
  return {
    handle,
    set,
    remove: (rel) => nodes.delete(rel),
    reads: (rel) => nodes.get(rel).reads,
    scans: () => scans,
  };
}

// ── 1. чистый diff ──────────────────────────────────────────────────────────

test('diffScan: добавлено/изменено/удалено по (имя, размер, lastModified)', () => {
  const old = new Map([
    ['a.txt', { size: 3, mtime: 1 }],
    ['b.txt', { size: 3, mtime: 1 }],
    ['c.txt', { size: 5, mtime: 7 }],
  ]);
  const d = diffScan(old, [
    { rel: 'a.txt', size: 3, mtime: 1 },   // без изменений
    { rel: 'b.txt', size: 4, mtime: 1 },   // размер
    { rel: 'c.txt', size: 5, mtime: 8 },   // lastModified
    { rel: 'd.txt', size: 1, mtime: 1 },   // новый
  ]);
  assert.deepEqual(d.unchanged.map((e) => e.rel), ['a.txt']);
  assert.deepEqual(d.changed.map((e) => e.rel), ['b.txt', 'c.txt']);
  assert.deepEqual(d.added.map((e) => e.rel), ['d.txt']);
  assert.deepEqual(d.removed, []);

  const d2 = diffScan(old, [{ rel: 'a.txt', size: 3, mtime: 1 }]);
  assert.deepEqual(d2.removed.sort(), ['b.txt', 'c.txt'], 'пропавшие с диска файлы');
  assert.deepEqual(d2.changed, []);
});

test('diffScan: индекс массивом; неизвестные метаданные — всегда «изменился»', () => {
  const d = diffScan([{ rel: 'a.txt', size: 3, mtime: 1 }], [
    { rel: 'a.txt' },                       // метаданных нет — не доверяем
    { rel: 'b.txt', size: 1, mtime: 1 },
  ]);
  assert.deepEqual(d.changed.map((e) => e.rel), ['a.txt']);
  assert.deepEqual(d.added.map((e) => e.rel), ['b.txt']);
  assert.deepEqual(diffScan(null, []).added, [], 'пустое прежнее состояние');
});

// ── 2. монтирование ────────────────────────────────────────────────────────

test('пересчёт: изменившийся файл виден скрипту, неизменившиеся не читаются', async () => {
  const vfs = createVfs();
  const mounts = createMounts({ vfs, snapshot: null });
  const folder = fakeFolder({ 'order.txt': 'v1', 'keep.txt': 'keep' });
  await mounts.addFsa('E:/data/ORD', folder.handle);
  assert.equal(vfs.fs.readFileSync('E:/data/ORD/order.txt', 'utf8'), 'v1');
  const keepReads = folder.reads('keep.txt');

  folder.set('order.txt', 'v2-длиннее', 2000);          // файл изменился на диске
  const rep = (await mounts.refresh('E:/data/ORD', { maxAge: 0 }))[0];
  assert.equal(vfs.fs.readFileSync('E:/data/ORD/order.txt', 'utf8'), 'v2-длиннее');
  assert.equal(rep.changed, 1);
  assert.equal(rep.unchanged, 1);
  assert.equal(rep.added, 0);
  assert.equal(rep.removed, 0);
  assert.equal(folder.reads('keep.txt'), keepReads, 'неизменившийся файл не перечитывался');
});

test('пересчёт: новый файл подхватывается, пропавший с диска — исчезает из ФС', async () => {
  const vfs = createVfs();
  const mounts = createMounts({ vfs, snapshot: null });
  const folder = fakeFolder({ 'a.txt': 'A', 'b.txt': 'B' });
  await mounts.addFsa('E:/data/ORD', folder.handle);
  assert.equal(vfs.has('E:/data/ORD/b.txt'), true);

  folder.set('c.txt', 'C');
  folder.remove('b.txt');
  const rep = (await mounts.refresh('E:/data/ORD', { maxAge: 0 }))[0];
  assert.equal(rep.added, 1);
  assert.equal(rep.removed, 1);
  assert.equal(rep.unchanged, 1);
  assert.equal(vfs.fs.readFileSync('E:/data/ORD/c.txt', 'utf8'), 'C');
  assert.equal(vfs.has('E:/data/ORD/b.txt'), false, 'удалённый с диска файл убран из ФС');
  assert.equal(mounts.files('E:/data/ORD').length, 2);
});

test('пересчёт: файл изменился на диске → скрипт после пересчёта видит новое содержимое', async () => {
  const ctx = vm.createContext({});
  const realm = {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename }); },
    get: (n) => ctx[n], set: (n, v) => { ctx[n] = v; }, has: (n) => n in ctx, delete: (n) => { delete ctx[n]; },
    global: () => ctx, dispose() {},
  };
  const rt = createScriptRuntime({ realm, scriptDir: 'E:/scripts/Sudden' });
  rt.addScriptFile('main.js', "system.log('order=' + fs.readFileSync('E:\\\\data\\\\ORD\\\\order.txt', 'utf8'));");
  const folder = fakeFolder({ 'order.txt': 'v1' });
  await rt.mounts.addFsa('E:/data/ORD', folder.handle);
  assert.equal(rt.run('main.js').ok, true);
  assert.ok(rt.lines().some((l) => l.text.includes('order=v1')));

  folder.set('order.txt', 'v2', 2000);                    // на диске новая версия
  await rt.refreshMounts('E:/data/ORD', { maxAge: 0 });
  assert.equal(rt.run('main.js').ok, true);
  assert.ok(rt.lines().some((l) => l.text.includes('order=v2')), 'скрипт видит актуальные данные');
});

// ── 3. панель ───────────────────────────────────────────────────────────────

async function makeDom() {
  try {
    const { parseHTML } = await import('linkedom');
    return parseHTML('<!doctype html><html><head></head><body></body></html>');
  } catch { return null; }
}

test('панель: пересчитываются только папки скрипта; без доступа — строка в журнал', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const ctx = vm.createContext({});
  const realm = {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename }); },
    get: (n) => ctx[n], set: (n, v) => { ctx[n] = v; }, has: (n) => n in ctx, delete: (n) => { delete ctx[n]; },
    global: () => ctx, dispose() {},
  };
  const rt = createScriptRuntime({ realm, scriptDir: 'E:/scripts/Sudden' });
  const scripts = fakeFolder({ 'main.js': "system.log('ok')" });
  const ord = fakeFolder({ 'order.txt': 'v1' });
  const other = fakeFolder({ 'x.txt': 'x' });
  await rt.mounts.addFsa('E:/scripts/Sudden', scripts.handle);
  await rt.mounts.addFsa('E:/data/ORD', ord.handle);
  await rt.mounts.addFsa('E:/data/OTHER', other.handle);
  const ordScans = ord.scans();
  const otherScans = other.scans();
  const scriptsScans = scripts.scans();

  const settings = createScriptSettings({ storage: null });
  settings.addAccess('E:/scripts/Sudden/main.js', 'E:/data/ORD', false);
  settings.addAccess('E:/scripts/Sudden/main.js', 'E:/data/NOPE', false);   // доступ не выдан
  const panel = mountScriptPanel({
    runtime: rt,
    document: dom.document,
    settings,
    directoryStore: { async list() { return []; }, async put() {}, async remove() {} },
  });

  ord.set('order.txt', 'v2', 2000);
  const total = await panel.recalcScriptFolders('E:/scripts/Sudden/main.js');
  assert.equal(total.changed, 1);
  assert.equal(total.missing, 1, 'папка без доступа не роняет пересчёт');
  assert.ok(ord.scans() > ordScans, 'нужная папка пересчитана');
  assert.ok(scripts.scans() > scriptsScans, 'папка скрипта пересчитана');
  assert.equal(other.scans(), otherScans, 'чужая папка не трогалась');
  assert.equal(rt.fs.readFileSync('E:/data/ORD/order.txt', 'utf8'), 'v2');
  const log = panel.logBox.textContent;
  assert.ok(log.includes('нет доступа к папке E:/data/NOPE'), log);
  assert.ok(log.includes('изменено 1'), log);
  panel.dispose();
});
