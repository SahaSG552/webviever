// tools/scripts.buttoninput.test.mjs — цикл «первый пробел» боевого прогона:
// свободный глобал `NewButtonInput` + константы проекций `p3d*` + `SetCamera`.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * `NewButtonInput('<подпись>')` — СВОБОДНЫЙ глобал Базиса (в
//     `bazis-api.d.ts` его нет, в `UI.components` тоже): возвращает кнопку
//     панели скрипта, у которой скрипты задают только `OnChange`
//     («Шкаф Даната4.js»:10-30 — кнопки 'V'/'X'/'<'/'>'; «Двери купе.js»:3-6 —
//     «Построить»);
//   * `p3dFront` / `p3dLeft` / `p3dRight` / `p3dTop` — свободные глобалы
//     Базиса (в d.ts их нет) со значениями проекций;
//   * `SetCamera(p3dFront)` — перевод камеры вьювера в проекцию: скрипт перед
//     `GetEdge` ставит вид, в котором ребро выбирается («Двери купе.js»:1-13 —
//     сначала `p3dFront`, потом `p3dLeft`).
//
// realm — `node:vm`, DOM — linkedom (как в scripts.gui.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';

import { createScriptRuntime } from '../src/scripts/runtime.js';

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
    dispose() { /* контекст живёт до конца теста */ },
  };
}

function makeDom() {
  const { document, window } = parseHTML('<!doctype html><html><head></head><body></body></html>');
  return { document, window };
}

function makeRuntime(files = {}, opts = {}) {
  const rt = createScriptRuntime({
    realm: createVmRealm(),
    scriptDir: opts.scriptDir || 'E:/scripts/Sudden',
    document: opts.document || null,
  });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, rt.scriptDir);
  return rt;
}

const logsOf = (rt, kind) => rt.lines().filter((l) => !kind || l.kind === kind).map((l) => l.text);

// ─────────────────────────────────────────────────────────── NewButtonInput

test('NewButtonInput: свободный глобал realm, возвращает кнопку с подписью', () => {
  const rt = makeRuntime({
    'b.js': `
      var kind = typeof NewButtonInput;
      var btn = NewButtonInput('Построить');
      var cap = btn.Caption;
      var hasHandler = 'OnChange' in btn;
    `,
  });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(rt.realm.get('kind'), 'function', 'NewButtonInput — глобал, а не член namespace\'а');
  assert.equal(rt.realm.get('cap'), 'Построить');
  assert.equal(rt.realm.get('hasHandler'), true);
});

test('NewButtonInput: OnChange присваивается и читается обратно', () => {
  const rt = makeRuntime({
    'b.js': `
      var btn = NewButtonInput('V');
      var fn = function () { hits++; };
      btn.OnChange = fn;
      var same = btn.OnChange === fn;
    `,
  });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(rt.realm.get('same'), true);
});

test('NewButtonInput: кнопка видна в браузере (панель скрипта в оверлее)', () => {
  const { document } = makeDom();
  const rt = makeRuntime({
    'b.js': `
      var btn = NewButtonInput('Построить');
    `,
  }, { document });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  rt.ui.syncNow();

  const form = document.querySelector('[data-bv-ui="form"]');
  assert.ok(form, 'панель кнопок скрипта отрисована');
  const button = document.querySelector('[data-bv-ui="buttoninput"]');
  assert.ok(button, 'кнопка NewButtonInput отрисована');
  assert.equal(button.textContent, 'Построить');
  assert.ok(button.parentNode, 'кнопка лежит в панели, а не сама по себе');
});

test('NewButtonInput: клик по кнопке зовёт OnChange скрипта', () => {
  const { document, window } = makeDom();
  const rt = makeRuntime({
    'b.js': `
      var hits = 0;
      var lastCaption = '';
      var btn = NewButtonInput('Пуск');
      btn.OnChange = function (sender) { hits++; lastCaption = sender.Caption; };
    `,
  }, { document });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  rt.ui.syncNow();

  const button = document.querySelector('[data-bv-ui="buttoninput"]');
  assert.ok(button, 'кнопка отрисована');
  button.dispatchEvent(new window.Event('click', { bubbles: true }));
  assert.equal(rt.realm.get('hits'), 1, 'обработчик вызван один раз');
  assert.equal(rt.realm.get('lastCaption'), 'Пуск', 'sender — сама кнопка');
});

test('NewButtonInput: ошибка в обработчике уходит в журнал и не роняет движок', () => {
  const { document, window } = makeDom();
  const rt = makeRuntime({
    'b.js': `
      var btn = NewButtonInput('Boom');
      btn.OnChange = function () { throw new Error('бум'); };
    `,
  }, { document });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  rt.ui.syncNow();

  const button = document.querySelector('[data-bv-ui="buttoninput"]');
  assert.doesNotThrow(() => button.dispatchEvent(new window.Event('click', { bubbles: true })));
  assert.ok(logsOf(rt, 'warn').some((l) => l.includes('бум')), 'ошибка в журнале');
});

// ──────────────────────────────────────────────────────── p3d* и SetCamera

test('p3dFront/p3dLeft/p3dRight/p3dTop — свободные глобалы-константы проекций', () => {
  const rt = makeRuntime({
    'c.js': `
      var front = p3dFront;
      var left = p3dLeft;
      var right = p3dRight;
      var top = p3dTop;
    `,
  });
  const res = rt.run('c.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(rt.realm.get('front'), 'front');
  assert.equal(rt.realm.get('left'), 'left');
  assert.equal(rt.realm.get('right'), 'right');
  assert.equal(rt.realm.get('top'), 'top');
});

test('SetCamera: переводит камеру вьювера в заданную проекцию', () => {
  const rt = makeRuntime({
    'c.js': `
      SetCamera(p3dFront);
      SetCamera(p3dLeft);
      SetCamera(p3dRight);
      SetCamera(p3dTop);
    `,
  });
  const views = [];
  rt.camera.setProvider((name) => views.push(name));
  const res = rt.run('c.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.deepEqual(views, ['front', 'left', 'right', 'top']);
});

test('SetCamera: без камеры вьювера скрипт не падает, вид пишется в журнал', () => {
  const rt = makeRuntime({
    'c.js': `
      SetCamera(p3dFront);
      var after = 1 + 1;
    `,
  });
  const res = rt.run('c.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(rt.realm.get('after'), 2, 'скрипт продолжился');
  assert.ok(logsOf(rt).some((l) => l.includes('front')), 'вид в журнале');
});

test('SetCamera: неизвестный вид — предупреждение, скрипт продолжается', () => {
  const rt = makeRuntime({
    'c.js': `
      SetCamera('ерунда');
      var after = 2 + 2;
    `,
  });
  const res = rt.run('c.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.equal(rt.realm.get('after'), 4);
  assert.ok(logsOf(rt, 'warn').some((l) => l.includes('SetCamera')), 'предупреждение в журнале');
});
