// tools/scripts.mount-host.test.mjs — подключение папки скриптов списком с хоста.
//
// Пользователь подключает папку скриптов пикером (showDirectoryPicker →
// loadScriptFolder → addFsa). Агенту/мосту пикер недоступен, поэтому панель
// открыла loadScriptFolderHost (panel.js): файлы приходят списком, заворачиваются
// в псевдо-File с webkitRelativePath и идут через ТОТ ЖЕ конвейер —
// rt.mounts.addFiles → refresh → виртуальная ФС под настоящими путями.
//
// Проверяем createMounts.addFiles именно с псевдо-File (форма, в которую
// loadScriptFolderHost заворачивает {rel, bytes} с хоста):
//  * файлы в vfs под настоящим префиксом (как читает скрипт: SCRIPT_DIR + имя);
//  * вложенные подпапки обходятся;
//  * итог с FSA-монтажом совпадает (та же карта файлов в mounts.files).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVfs } from '../src/scripts/fs.js';
import { createMounts } from '../src/scripts/mount.js';

function pseudoFile(webkitRelativePath, text) {
  const bytes = new TextEncoder().encode(text);
  return {
    name: webkitRelativePath.split('/').pop(),
    webkitRelativePath,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

test('mounts.addFiles: host-список → vfs под настоящим префиксом, подпапки на месте', async () => {
  const vfs = createVfs();
  const mounts = createMounts({ vfs });
  const prefix = 'E:/Работа/YandexDisk/Bazis8/Скрипты/Sudden';
  await mounts.addFiles(prefix, [
    pseudoFile('Sudden/Фасады_мастер.js', 'alert(1);'),
    pseudoFile('Sudden/subs/Кабанизм.js', 'alert(2);'),
    pseudoFile('Sudden/config.json', '{}'),
  ]);
  assert.equal(vfs.fs.readFileSync(prefix + '/Фасады_мастер.js', 'utf8'), 'alert(1);');
  assert.equal(vfs.fs.readFileSync(prefix + '/subs/Кабанизм.js', 'utf8'), 'alert(2);');
  assert.equal(vfs.fs.readFileSync(prefix + '/config.json', 'utf8'), '{}');
  const files = mounts.files(prefix).map(f => f.rel).sort();
  assert.deepEqual(files, ['config.json', 'subs/Кабанизм.js', 'Фасады_мастер.js']);
});

test('mounts.addFiles: тот же расклад, что у FSA-подключения той же папки', async () => {
  const mkFolder = (files) => ({
    kind: 'directory', name: 'Sudden',
    async *values() {
      for (const [name, text] of Object.entries(files)) yield {
        kind: 'file', name,
        async getFile() { return { async arrayBuffer() { return new TextEncoder().encode(text).buffer; } }; },
      };
    },
  });
  const a = createMounts({ vfs: createVfs() });
  await a.addFsa('E:/Scripts/Sudden', mkFolder({ 'a.js': 'x=1;' }));
  const b = createMounts({ vfs: createVfs() });
  await b.addFiles('E:/Scripts/Sudden', [pseudoFile('Sudden/a.js', 'x=1;')]);
  assert.deepEqual(
    b.files('E:/Scripts/Sudden').map(f => ({ rel: f.rel, path: f.path })),
    a.files('E:/Scripts/Sudden').map(f => ({ rel: f.rel, path: f.path })),
    'host-список даёт тот же mounts-расклад, что пикер');
});
