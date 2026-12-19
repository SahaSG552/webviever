// tools/scripts.article.test.mjs — глобальный `Article` (параметры изделия).
//
// Замер-основание (боевые скрипты, папка `Bazis8\Скрипты`):
//
// * `Lite_Check_7.3.6_by_kaban21.js:13793` — `Article[fields[f][0]]` в
//   `lcCollectOrderNames()`; глобал `Article` не объявлен ⇒ `ReferenceError`
//   ⇒ скрипт падает в `lcChooseOrderBeforeRun` с «Не удалось прочитать номера
//   заказа. Проверка не запущена.» (строка 13821) — проверка не стартует.
// * `Lite_Check:13650` — `Article[propertyName] = value` ⇒ глобал ЗАПИСЫВАЕМЫ.
// * `Фасады_мастер.js:410-436` — `article = currentFileData.article`, потом
//   `article.Name = name; article.Code = ord; …` ⇒ `currentFileData.article`
//   обязан быть ЖИВЫМ объектом, иначе запись теряется.
// * `ModelNameSyncFromFilename20.js:28-31` — `article.NameWithCode()` — функция,
//   результат разбирается `materialData.ExtractMaterialName` (делит по \r).
//
// Поля `Article` во всём корпусе: Name, Code, OrderName, ShortSign, ArticleNumber,
// Order, OrderNumber (+ `NameWithCode()`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';

/** realm на node:vm — тот же интерфейс, что у iframe-области вьювера. */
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

/** Прогнать кусок скрипта в realm и собрать строки журнала. */
function run(code, { article = null, file = 'E:/Order.b3d' } = {}) {
  const rt = createScriptRuntime({ realm: createVmRealm(), scriptDir: 'E:/scripts' });
  rt.setModel({ article, file });
  rt.addScriptFile('probe.js', code, 'E:/scripts');
  const res = rt.run('probe.js');
  const logs = rt.lines().filter((l) => l.kind === 'log').map((l) => l.text);
  return { rt, res, logs };
}

const val = (logs, key) => {
  const row = logs.find((t) => t.startsWith(`${key}|`));
  return row === undefined ? undefined : row.slice(key.length + 1);
};

test('Article — глобал Базиса: поля параметров изделия читаются', () => {
  const { res, logs } = run(`
    system.log('T|' + typeof Article);
    system.log('N|' + Article.Name);
    system.log('C|' + Article.Code);
    system.log('O|' + Article.OrderName);
    system.log('S|' + Article.ShortSign);
    system.log('A|' + Article.ArticleNumber);
  `, { article: { name: 'Шкаф Даната', code: 'ORD-77', shortSign: 'ШД' } });
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'T'), 'object', 'Article — объект, а не undefined');
  assert.equal(val(logs, 'N'), 'Шкаф Даната');
  assert.equal(val(logs, 'C'), 'ORD-77');
  assert.equal(val(logs, 'S'), 'ШД');
});

test('Article.OrderName пишется в канонический article.order (иначе сохранение .b3d теряет заказ)', () => {
  const article = { name: 'Шкаф', order: 'Старый' };
  const { res } = run(`Article.OrderName = 'НОВЫЙ ЗАКАЗ';`, { article });
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(article.order, 'НОВЫЙ ЗАКАЗ', 'writer читают article.order, не orderName');
});

test('Article.OrderNumber/Order — алиасы заказа: снимают _orderSynthetic', () => {
  const article = { name: 'Шкаф', order: 'Шкаф', _orderSynthetic: true };
  const { res } = run(`Article.OrderNumber = 'Кухня';`, { article });
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(article.orderNumber, 'Кухня');
  assert.ok(!('_orderSynthetic' in article), 'явная установка заказа снимает синтетику');
});

test('Article — живой объект: запись видна и в Article, и в currentFileData.article', () => {
  const { res, logs } = run(`
    Article.OrderName = 'НОВЫЙ ЗАКАЗ';
    Article.Code = 'ORD-99';
    system.log('A|' + Article.OrderName);
    system.log('B|' + Article.Code);
    system.log('C|' + currentFileData.article.OrderName);
    system.log('D|' + currentFileData.article.Code);
    currentFileData.article.ShortSign = 'ПС';
    system.log('E|' + Article.ShortSign);
  `, { article: { name: 'Шкаф', code: 'ORD-1' } });
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'A'), 'НОВЫЙ ЗАКАЗ');
  assert.equal(val(logs, 'B'), 'ORD-99');
  assert.equal(val(logs, 'C'), 'НОВЫЙ ЗАКАЗ', 'запись в Article видна через currentFileData.article');
  assert.equal(val(logs, 'D'), 'ORD-99');
  assert.equal(val(logs, 'E'), 'ПС', 'запись в currentFileData.article видна в Article');
});

test('Article === currentFileData.article === Action.Control.Owner.Article', () => {
  const { res, logs } = run(`
    system.log('A|' + (Article === currentFileData.article));
    system.log('B|' + (Article === Action.Control.Owner.Article));
  `, { article: { name: 'Шкаф' } });
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'A'), 'true');
  assert.equal(val(logs, 'B'), 'true');
});

test('Article без параметров изделия — пустые строки, а не исключение', () => {
  const { res, logs } = run(`
    system.log('T|' + typeof Article);
    system.log('N|' + JSON.stringify(Article.Name));
    system.log('W|' + JSON.stringify(Article.NameWithCode()));
  `, { article: null });
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'T'), 'object');
  assert.equal(val(logs, 'N'), '""');
  assert.equal(val(logs, 'W'), '""');
});

test('NameWithCode() — функция: «Имя\\rАртикул» (ExtractMaterialName отдаёт имя)', () => {
  const { res, logs } = run(`
    system.log('W|' + Article.NameWithCode());
    system.log('M|' + materialData.ExtractMaterialName(Article.NameWithCode()));
    system.log('C|' + materialData.ExtractMaterialCode(Article.NameWithCode()));
  `, { article: { name: 'Шкаф', code: 'ORD-5' } });
  assert.equal(res.ok, true, `скрипт упал: ${res.error && res.error.message}`);
  assert.equal(val(logs, 'W'), 'Шкаф\rORD-5');
  assert.equal(val(logs, 'M'), 'Шкаф');
  assert.equal(val(logs, 'C'), 'ORD-5');
});
