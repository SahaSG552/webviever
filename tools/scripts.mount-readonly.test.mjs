// Ф5.2: read-only directory mounts never write to the selected user folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVfs } from '../src/scripts/fs.js';
import { createMounts } from '../src/scripts/mount.js';

function makeFolder(files = {}) {
  const nodes = new Map(Object.entries(files).map(([name, text]) => [name, new TextEncoder().encode(text)]));
  let writes = 0;
  const handle = {
    kind: 'directory', name: 'work',
    async *values() {
      for (const [name, bytes] of nodes) yield {
        kind: 'file', name,
        async getFile() { return { async arrayBuffer() { return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); } }; },
      };
    },
    async getFileHandle(name, opts) {
      if (!opts?.create && !nodes.has(name)) throw new Error('missing file');
      return { async createWritable() { writes++; return { async write(data) { nodes.set(name, new Uint8Array(data)); }, async close() {} }; } };
    },
    async getDirectoryHandle() { throw new Error('unexpected directory'); },
    async removeEntry(name) { nodes.delete(name); },
  };
  return { handle, nodes, writes: () => writes };
}

test('mounts: read-only FSA mount reads files but flush skips writes and deletes', async () => {
  const vfs = createVfs();
  const mounts = createMounts({ vfs });
  const folder = makeFolder({ 'tasks.csv': 'task,1' });
  const mount = await mounts.addFsa('E:/work', folder.handle, { writable: false });
  assert.equal(mount.writable, false);
  assert.equal(mounts.list()[0].writable, false);
  assert.equal(vfs.fs.readFileSync('E:/work/tasks.csv', 'utf8'), 'task,1');

  vfs.fs.writeFileSync('E:/work/result.txt', 'result');
  vfs.fs.renameSync('E:/work/tasks.csv', 'E:/work/renamed.csv');
  const result = await mounts.flush();
  assert.deepEqual(result.written, []);
  assert.ok(result.skipped.includes('E:/work/result.txt'));
  assert.ok(mounts.outputs().some((item) => item.path === 'E:/work/result.txt'), 'вывод остаётся доступным для zip');
  assert.equal(folder.writes(), 0, 'createWritable was never called');
  assert.equal(folder.nodes.has('tasks.csv'), true, 'read-only mount does not remove files');
});

test('mounts: FSA mounts remain writable by default for existing script/export folders', async () => {
  const vfs = createVfs();
  const mounts = createMounts({ vfs });
  const folder = makeFolder();
  const mount = await mounts.addFsa('E:/out', folder.handle);
  assert.equal(mount.writable, true);
  vfs.fs.writeFileSync('E:/out/result.txt', 'saved');
  const result = await mounts.flush();
  assert.deepEqual(result.written, ['E:/out/result.txt']);
  assert.equal(folder.writes(), 1);
});
