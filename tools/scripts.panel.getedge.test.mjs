// tools/scripts.panel.getedge.test.mjs — панель «Скрипты»: выбор ребра и запись на диск.
//
// Два поведения панели, которые проверяются здесь:
//
//   1. РЕЖИМ ВЫБОРА РЕБРА (`GetEdge`): скрипт встаёт на паузу ⇒ панель показывает
//      подсказку («Укажите левую границу (параллельно Y)») и кнопку «Отмена выбора»;
//      отмена снимает выбор и прячет подсказку; ответ на выбор тоже её прячет.
//      Панель, смонтированная УЖЕ во время ожидания, тоже показывает подсказку.
//
//   2. ЗАПИСЬ НА ДИСК: файлы, записанные скриптом, уходят в подключённую папку
//      ПОСЛЕ ФИНАЛЬНОГО прогона — то есть после перезапуска скрипта по ответам
//      на выбор ребра (`resumePick`). Обычный `run()` панели к этому моменту уже
//      отработал ⇒ запись должна инициировать СОБЫТИЕ успешного прогона.
//
// linkedom ставится опционально: без него DOM проверять нечем — тесты молча
// пропускаются (как в tools/scripts.fs.test.mjs).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';
import { mountScriptPanel } from '../src/scripts/panel.js';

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

/** Пустой DOM (linkedom). null — библиотеки нет, проверять нечем. */
async function makeDom() {
  try {
    const { parseHTML } = await import('linkedom');
    const { document } = parseHTML('<!doctype html><html><body></body></html>');
    return { document };
  } catch (e) {
    return null;
  }
}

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

// ── helpers панели ──────────────────────────────────────────────────────────

/** Кнопка панели с таким текстом (или null). */
function buttonByText(panel, text) {
  for (const b of Array.from(panel.el.querySelectorAll('button'))) {
    if (String(b.textContent).includes(text)) return b;
  }
  return null;
}

/** Кандидат-ребро для ответа движку (модели нет ⇒ владелец null). */
function fakeEdge() {
  return {
    uid: 1,
    kind: 'test',
    poly: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }],
    dir: { x: 1, y: 0, z: 0 },
    length: 1,
  };
}

// ── выбор ребра ─────────────────────────────────────────────────────────────

test('панель: пауза выбора ребра показывает подсказку и кнопку «Отмена выбора»', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const rt = makeRuntime({ 's.js': "var e = GetEdge('Укажите левую границу', AxisY);" });
  rt.setEdgeProvider(() => null);          // провайдер без ответа ⇒ скрипт встаёт на паузу
  const panel = mountScriptPanel({ runtime: rt, document: dom.document });

  const res = rt.run('s.js');
  assert.equal(res.suspended, true, 'скрипт встал на паузу');

  assert.notEqual(panel.pickBox.style.display, 'none', 'блок подсказки показан');
  assert.ok(panel.pickBox.textContent.includes('Укажите левую границу'), 'подсказка из GetEdge');
  assert.ok(panel.pickBox.textContent.includes('параллельно Y'), 'ось в подсказке');
  assert.ok(buttonByText(panel, 'Отмена выбора'), 'кнопка отмены выбора есть');

  panel.dispose();
});

test('панель: «Отмена выбора» отменяет выбор и прячет подсказку', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const rt = makeRuntime({ 's.js': "var e = GetEdge('Укажите левую границу', AxisY);" });
  rt.setEdgeProvider(() => null);
  const panel = mountScriptPanel({ runtime: rt, document: dom.document });
  assert.equal(rt.run('s.js').suspended, true);

  const cancel = buttonByText(panel, 'Отмена выбора');
  assert.ok(cancel, 'кнопка отмены выбора есть');
  cancel.onclick();

  assert.equal(rt.pickState(), null, 'выбор снят');
  assert.equal(panel.pickBox.style.display, 'none', 'подсказка спрятана');

  panel.dispose();
});

test('панель: смонтированная во время ожидания показывает текущий выбор', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const rt = makeRuntime({ 's.js': "var e = GetEdge('Укажите правую границу', AxisX);" });
  rt.setEdgeProvider(() => null);
  assert.equal(rt.run('s.js').suspended, true, 'пауза до монтирования панели');

  const panel = mountScriptPanel({ runtime: rt, document: dom.document });

  assert.notEqual(panel.pickBox.style.display, 'none', 'подсказка показана');
  assert.ok(panel.pickBox.textContent.includes('Укажите правую границу'), 'подсказка из GetEdge');

  panel.dispose();
});

test('панель: после ответа на выбор подсказка исчезает', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const rt = makeRuntime({ 's.js': "var e = GetEdge('Укажите левую границу', AxisY);" });
  rt.setEdgeProvider(() => null);
  const panel = mountScriptPanel({ runtime: rt, document: dom.document });
  assert.equal(rt.run('s.js').suspended, true);

  rt.resumePick(fakeEdge());

  assert.equal(rt.pickState(), null, 'выбора больше нет');
  assert.equal(panel.pickBox.style.display, 'none', 'подсказка спрятана');

  panel.dispose();
});

// ── запись на диск ──────────────────────────────────────────────────────────

test('перезапуск после выбора не очищает outputs, записанные до GetEdge', async () => {
  const rt = makeRuntime({
    'w.js': "fs.writeFileSync('E:\\\\out\\\\before.txt', 'СОХРАНИТЬ'); var e = GetEdge('Укажите ребро');",
  });
  rt.setEdgeProvider(() => null);
  assert.equal(rt.run('w.js').suspended, true);
  assert.equal(rt.outputs().length, 1, 'вывод существует до паузы');
  rt.resumePick(fakeEdge());
  assert.equal(rt.outputs().length, 1, 'вывод пережил перезапуск и не обязан повторно создаваться');
  assert.equal(rt.outputs()[0].path, 'E:/out/before.txt');
});

test('панель: файлы скрипта уходят на диск после финального прогона (после выбора ребра)', async () => {
  const dom = await makeDom();
  if (!dom) return;
  const rt = makeRuntime({
    'w.js': "fs.writeFileSync('E:\\\\out\\\\part.txt', 'ГОТОВО'); var e = GetEdge('Укажите ребро');",
  });
  const folder = fakeFolder();
  await rt.mounts.addFsa('E:/out', folder.handle);
  rt.setEdgeProvider(() => null);
  const panel = mountScriptPanel({ runtime: rt, document: dom.document });

  const res = rt.run('w.js');
  assert.equal(res.suspended, true, 'скрипт встал на паузу');
  assert.equal(fileBytes(folder.root, 'part.txt'), null, 'до финального прогона на диске пусто');

  // ответ на выбор ⇒ движок перезапускает скрипт (с откатом модели) и он
  // завершается успешно ⇒ панель должна записать файлы на диск.
  rt.resumePick(fakeEdge());
  await panel.settled();

  assert.equal(fileBytes(folder.root, 'part.txt'), 'ГОТОВО', 'файл записан после финального прогона');

  panel.dispose();
});
