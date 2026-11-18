// tools/scripts.fs.test.mjs — файловая система скриптов (фаза Ф4).
//
// Ф4 закрывает две жалобы: «не подгружаются файлы конфигов» и «не выгружаются
// файлы через скрипт на файловую систему». Проверяем:
//
//   1. zip корректен — его читает НЕ наш код: `node:zlib` распаковывает поток,
//      а центральный каталог разбирается прямо из байтов по формату PKZIP;
//   2. подключённая папка видна скрипту по НАСТОЯЩЕМУ пути — ровно тот lookup,
//      что в `DXF_to_CNC.js:168` (`SCRIPT_DIR + CONFIG_NAME`);
//   3. записи скрипта попадают на диск (в подключённые папки), а всё, что вне
//      них, не теряется, а уходит в zip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { inflateRawSync, crc32 } from 'node:zlib';

import { createScriptRuntime } from '../src/scripts/runtime.js';
import { writeZip, crc32 as ownCrc32 } from '../src/scripts/zip.js';

function createVmRealm() {
  const ctx = vm.createContext({});
  return {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename: filename || 'script.js' }); },
    get: (name) => ctx[name],
    set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx,
    delete: (name) => { delete ctx[name]; },
    global: () => ctx,
    dispose() { },
  };
}

function makeRuntime(files = {}, dir = 'E:/scripts/Sudden') {
  const rt = createScriptRuntime({ realm: createVmRealm(), scriptDir: dir });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, dir);
  return rt;
}

const logsOf = (rt, kind) => rt.lines().filter((l) => !kind || l.kind === kind).map((l) => l.text);

// ── zip: чтение чужим кодом ──────────────────────────────────────────────────

/** Разобрать zip по формату PKZIP (центральный каталог + локальные заголовки). */
function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  assert.ok(eocd >= 0, 'EOCD не найден');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(off), 0x02014b50, 'запись центрального каталога');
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
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const payload = buf.subarray(dataStart, dataStart + compSize);
    const data = method === 8 ? inflateRawSync(payload) : Buffer.from(payload);
    assert.equal(data.length, rawSize, 'размер в каталоге совпал с данными');
    assert.equal(crc32(data) >>> 0, crc >>> 0, 'CRC совпал');
    out.push({ name, data: Buffer.from(data), method });
    off += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

test('zip: архив читается сторонним распаковщиком — имена, содержимое и CRC целы', async () => {
  const bytes = await writeZip([
    { name: 'order/part.dxf', data: 'DXF-ТЕКСТ\n' },
    { name: 'order/sub/other.txt', data: 'ещё' },
  ]);
  const files = readZip(Buffer.from(bytes));
  assert.equal(files.length, 2);
  assert.equal(files[0].name, 'order/part.dxf');
  assert.equal(files[0].data.toString('utf8'), 'DXF-ТЕКСТ\n');
  assert.equal(files[1].name, 'order/sub/other.txt');
  assert.equal(files[1].data.toString('utf8'), 'ещё');
});

test('zip: без сжатия архив тоже корректен (fallback для старых браузеров)', async () => {
  const bytes = await writeZip([{ name: 'a.txt', data: 'x'.repeat(100) }], { compress: false });
  const files = readZip(Buffer.from(bytes));
  assert.equal(files[0].method, 0);
  assert.equal(files[0].data.length, 100);
});

test('zip: CRC-32 совпадает с zlib (наша таблица — не копия с ошибкой)', () => {
  const data = Buffer.from('проверка crc — 0123456789');
  assert.equal(ownCrc32(data) >>> 0, crc32(data) >>> 0);
});

// ── фейковый File System Access API ─────────────────────────────────────────

function node(name, kind) {
  return { name, kind, bytes: null, children: new Map() };
}

function addFile(root, rel, text) {
  const segs = rel.split('/');
  let cur = root;
  for (let i = 0; i < segs.length - 1; i++) {
    if (!cur.children.has(segs[i])) cur.children.set(segs[i], node(segs[i], 'directory'));
    cur = cur.children.get(segs[i]);
  }
  const f = node(segs[segs.length - 1], 'file');
  f.bytes = new TextEncoder().encode(text);
  cur.children.set(f.name, f);
  return f;
}

function fileBytes(root, rel) {
  const segs = rel.split('/');
  let cur = root;
  for (let i = 0; i < segs.length - 1; i++) {
    cur = cur.children.get(segs[i]);
    if (!cur) return null;
  }
  const f = cur.children.get(segs[segs.length - 1]);
  return f && f.bytes ? Buffer.from(f.bytes).toString('utf8') : null;
}

function fileHandle(c) {
  return {
    kind: 'file',
    name: c.name,
    async getFile() {
      return {
        async arrayBuffer() {
          return c.bytes.buffer.slice(c.bytes.byteOffset, c.bytes.byteOffset + c.bytes.byteLength);
        },
      };
    },
    async createWritable() {
      return {
        async write(data) { c.bytes = new Uint8Array(data); },
        async close() { },
      };
    },
  };
}

function handleOf(n) {
  return {
    kind: 'directory',
    name: n.name,
    async *values() {
      for (const c of n.children.values()) {
        yield c.kind === 'directory' ? handleOf(c) : fileHandle(c);
      }
    },
    async getDirectoryHandle(name, opts) {
      let c = n.children.get(name);
      if (!c) {
        if (!opts || !opts.create) throw new Error('нет папки: ' + name);
        c = node(name, 'directory');
        n.children.set(name, c);
      }
      return handleOf(c);
    },
    async getFileHandle(name, opts) {
      let c = n.children.get(name);
      if (!c) {
        if (!opts || !opts.create) throw new Error('нет файла: ' + name);
        c = node(name, 'file');
        n.children.set(name, c);
      }
      return fileHandle(c);
    },
    async removeEntry(name) { n.children.delete(name); },
  };
}

function fakeFolder(files = {}) {
  const root = node('root', 'directory');
  for (const [rel, text] of Object.entries(files)) addFile(root, rel, text);
  return { root, handle: handleOf(root) };
}

// ── чтение: конфиг по настоящему пути ────────────────────────────────────────

test('монтирование: файлы папки видны по настоящему пути (config-lookup как в DXF_to_CNC.js)', async () => {
  const rt = makeRuntime();
  const folder = fakeFolder({ 'DXF_to_CNC_config.json': '{"outDir":"E:/data/DXF"}' });
  await rt.mounts.addFsa('E:/scripts/Sudden', folder.handle);

  assert.equal(rt.fs.existsSync('E:/scripts/Sudden/DXF_to_CNC_config.json'), true);
  assert.equal(rt.fs.existsSync('e:\\SCRIPTS\\sudden\\dxf_to_cnc_config.json'), true, 'регистр не важен');
  assert.equal(rt.fs.readFileSync('E:/scripts/Sudden/DXF_to_CNC_config.json', 'utf8'), '{"outDir":"E:/data/DXF"}');
  assert.equal(rt.fs.readdirSync('E:/scripts/Sudden').length, 1);
});

test('скрипт читает конфиг из подключённой папки по зашитому SCRIPT_DIR', async () => {
  const rt = makeRuntime({
    'DXF_to_CNC.js': [
      "var SCRIPT_DIR = 'E:\\\\scripts\\\\Sudden\\\\';",
      "var CONFIG_NAME = 'DXF_to_CNC_config.json';",
      'var cands = [SCRIPT_DIR + CONFIG_NAME, CONFIG_NAME];',
      'var cfg = null;',
      'for (var i = 0; i < cands.length; i++) {',
      '  try { if (fs.existsSync(cands[i])) { cfg = JSON.parse(fs.readFileSync(cands[i], "utf8")); break; } } catch (e) {}',
      '}',
      "system.log('cfg=' + (cfg ? cfg.outDir : 'НЕ НАЙДЕН'));",
    ].join('\n'),
  });
  const folder = fakeFolder({ 'DXF_to_CNC_config.json': '{"outDir":"E:/data/DXF"}' });
  await rt.mounts.addFsa('E:/scripts/Sudden', folder.handle);

  const res = rt.run('DXF_to_CNC.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('cfg=E:/data/DXF')), logsOf(rt).join(' | '));
});

test('фолбэк без FSA: подключение файлами — видны по префиксу', async () => {
  const rt = makeRuntime();
  const file = {
    name: 'bz_lib.js',
    webkitRelativePath: 'Sudden/bz_lib.js',
    async arrayBuffer() { return new TextEncoder().encode('var BZ = 1;').buffer; },
  };
  await rt.mounts.addFiles('E:/scripts/Sudden', [file]);
  assert.equal(rt.fs.existsSync('E:/scripts/Sudden/bz_lib.js'), true);
  assert.equal(rt.fs.readFileSync('E:/scripts/Sudden/bz_lib.js', 'utf8'), 'var BZ = 1;');
});

// ── запись: на диск и в zip ─────────────────────────────────────────────────

test('запись скрипта уходит на диск в подключённую папку', async () => {
  const rt = makeRuntime({
    'w.js': "fs.writeFileSync('E:\\\\out\\\\DXF\\\\part.dxf', 'DXF-ТЕКСТ');",
  });
  const folder = fakeFolder();
  await rt.mounts.addFsa('E:/out', folder.handle);

  assert.equal(rt.run('w.js').ok, true);
  const res = await rt.flushMounts();
  assert.deepEqual(res.written, ['E:/out/DXF/part.dxf']);
  assert.equal(fileBytes(folder.root, 'DXF/part.dxf'), 'DXF-ТЕКСТ');
});

test('файл вне подключённых папок не теряется — он в выгрузке (zip)', async () => {
  const rt = makeRuntime({
    'w.js': "fs.writeFileSync('E:\\\\elsewhere\\\\part.dxf', 'ВНЕ');",
  });
  const folder = fakeFolder();
  await rt.mounts.addFsa('E:/out', folder.handle);

  rt.run('w.js');
  const res = await rt.flushMounts();
  assert.deepEqual(res.written, []);
  assert.deepEqual(res.skipped, ['E:/elsewhere/part.dxf']);

  const z = await rt.outputsZip();
  const files = readZip(Buffer.from(z.bytes));
  assert.equal(z.count, 1);
  assert.equal(files[0].name, 'elsewhere/part.dxf');
  assert.equal(files[0].data.toString('utf8'), 'ВНЕ');
});

test('длинный префикс выигрывает: файл пишется в самую глубокую подключённую папку', async () => {
  const rt = makeRuntime({
    'w.js': "fs.writeFileSync('E:\\\\out\\\\DXF\\\\part.dxf', 'ГЛУБОКО');",
  });
  const shallow = fakeFolder();
  const deep = fakeFolder();
  await rt.mounts.addFsa('E:/out', shallow.handle);
  await rt.mounts.addFsa('E:/out/DXF', deep.handle);

  rt.run('w.js');
  const res = await rt.flushMounts();
  assert.deepEqual(res.written, ['E:/out/DXF/part.dxf']);
  assert.equal(fileBytes(deep.root, 'part.dxf'), 'ГЛУБОКО');
  assert.equal(fileBytes(shallow.root, 'DXF/part.dxf'), null, 'в shallow не попало');
});

test('переименование скриптом: новый файл записан, старый удалён на диске', async () => {
  const rt = makeRuntime({
    'w.js': "fs.renameSync('E:\\\\out\\\\old.txt', 'E:\\\\out\\\\new.txt');",
  });
  const folder = fakeFolder({ 'old.txt': 'было' });
  await rt.mounts.addFsa('E:/out', folder.handle);

  rt.run('w.js');
  await rt.flushMounts();
  assert.equal(fileBytes(folder.root, 'new.txt'), 'было');
  assert.equal(fileBytes(folder.root, 'old.txt'), null, 'старый файл удалён');
});

test('фолбэк: файл ищется по имени, если точный путь неизвестен', async () => {
  const rt = makeRuntime();
  const folder = fakeFolder({ 'DXF_to_CNC_config.json': '{"a":1}' });
  await rt.mounts.addFsa('E:/scripts/Sudden', folder.handle);

  assert.equal(rt.fs.existsSync('E:/другая/папка/DXF_to_CNC_config.json'), true);
  assert.equal(rt.fs.readFileSync('E:/другая/папка/DXF_to_CNC_config.json', 'utf8'), '{"a":1}');
});

test('добавленные пользователем файлы не считаются выгрузкой скрипта', async () => {
  const rt = makeRuntime();
  const folder = fakeFolder();
  await rt.mounts.addFsa('E:/out', folder.handle);
  rt.addFile('E:/out/данные.bxf2', 'binary');
  const z = await rt.outputsZip();
  assert.equal(z.count, 0);
  const res = await rt.flushMounts();
  assert.deepEqual(res.written, []);
});

// ── панель ───────────────────────────────────────────────────────────────────

test('панель: есть подключение папки и выгрузка zip', async () => {
  let parseHTML = null;
  try { ({ parseHTML } = await import('linkedom')); } catch (e) { parseHTML = null; }
  if (!parseHTML) return;   // linkedom нет — проверять нечем
  const { mountScriptPanel } = await import('../src/scripts/panel.js');
  const rt = makeRuntime();
  const { document } = parseHTML('<!doctype html><html><body></body></html>');
  const panel = mountScriptPanel({ runtime: rt, document });
  const html = panel.el.textContent;
  assert.ok(html.includes('Подключить папку'), 'кнопка подключения папки');
  // Дизайн 12.11: ручная кнопка zip убрана — выгрузка предлагается сама
  // (zipBox) после прогона, когда файлы остались вне подключённых папок.
  assert.ok(!html.includes('Сохранить выгрузку (zip)'), 'ручной кнопки zip нет');
  assert.equal(typeof rt.outputsZip, 'function', 'выгрузка доступна после прогона');
  assert.ok(rt.scriptDir, 'путь папки подставлен по умолчанию');
  panel.dispose();
});
