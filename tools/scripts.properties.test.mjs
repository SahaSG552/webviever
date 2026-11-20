// tools/scripts.properties.test.mjs — ядро `Action.Properties` (этап 2).
//
// Проверяем модель свойств и XML на реальных файлах Базиса: `Save.xml`,
// `SaveAventosHF.xml`, `Настройки.xml`, `PanelNumbers.xml`. Скрипты создают
// дерево через New*, затем Load/Save; значения и флаги должны совпадать.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import vm from 'node:vm';

import { createPropertiesApi } from '../src/scripts/api/properties.js';
import { createScriptRuntime } from '../src/scripts/runtime.js';

const SCRIPTS = 'E:/Работа/YandexDisk/Bazis8/Скрипты';
const SAVE = `${SCRIPTS}/Save.xml`;
const AVENTOS = `${SCRIPTS}/Кабанизм/SaveAventosHF.xml`;
const LOW = `${SCRIPTS}/ОБУЧЕНИЕ/Низ/Настройки.xml`;
const NUMBERS = `${SCRIPTS}/Номера на деталях/PanelNumbers.xml`;
const HAVE = fs.existsSync(SAVE) && fs.existsSync(AVENTOS) && fs.existsSync(LOW) && fs.existsSync(NUMBERS);

function propsAt(dir = 'E:/scripts/Sudden') {
  const files = new Map();
  const writes = [];
  const api = createPropertiesApi({
    readTextFile(p) {
      const key = String(p).toLowerCase();
      if (files.has(key)) return files.get(key);
      const abs = path.isAbsolute(p) ? p : `${dir}/${p}`;
      if (fs.existsSync(abs)) return fs.readFileSync(abs, 'utf8');
      throw new Error('ENOENT: ' + p);
    },
    writeTextFile(p, text) {
      const abs = p.startsWith('E:') ? p : `${dir}/${p}`;
      files.set(String(abs).toLowerCase(), text);
      writes.push({ path: abs, text });
      return true;
    },
    absolutePath() { return dir; },
    warn() {},
  });
  return { api, writes, files };
}

test('свойства: New*/Count/Items/ItemIndex/события', () => {
  const { api } = propsAt();
  const g = api.NewGroup('Корпус');
  const n = g.NewNumber('Ширина', 500);
  const c = g.NewCombo('Петли', 'Слева\nСправа');
  const b = g.NewBool('Включено', true);
  const s = g.NewString('Имя', 'Панель');
  const mat = g.NewMaterial('Материал');
  const btn = g.NewButton('Применить');
  const lab = g.NewLabel('Подпись');
  const sep = g.NewSeparator();

  assert.equal(api.Count, 1);
  assert.equal(api.Items.Count, 1);
  assert.equal(api.Items[0], g);
  assert.equal(g.Count, 8);
  assert.equal(g[0], n);
  assert.equal(n.Value, 500);
  assert.equal(c.Value, 'Слева');
  assert.equal(c.ItemIndex, 0);
  assert.equal(b.Value, true);
  assert.equal(s.Value, 'Панель');
  assert.equal(mat.Thickness, 0);
  assert.equal(btn.Name, 'Применить');
  assert.equal(lab.Name, 'Подпись');
  assert.equal(sep.kind, 'separator');

  const changes = [];
  g.OnChange = (sender) => changes.push(['group', sender.Name]);
  n.OnValueChange = (sender) => changes.push(['value', sender.Value]);
  n.Value = 600;
  assert.equal(n.Value, 600);
  assert.deepEqual(changes, [['value', 600], ['group', 'Корпус']]);

  c.ItemIndex = 1;
  assert.equal(c.Value, 'Справа');
  c.Value = 'Слева';
  assert.equal(c.ItemIndex, 0);

  g.Clear();
  assert.equal(g.Count, 0);
  assert.equal(g.Value, true);
});

test('свойства: Combo.AddItem/Clear — списки выбора из Выделение по маске', () => {
  const { api } = propsAt();
  const c = api.NewCombo('Материал', '');
  assert.equal(c.Value, '');
  assert.equal(c.ItemIndex, -1);
  c.AddItem('');
  c.AddItem('ЛДСП');
  c.AddItem('МДФ');
  assert.deepEqual(c.Options, ['', 'ЛДСП', 'МДФ']);
  assert.equal(c.Value, '');
  c.ItemIndex = 2;
  assert.equal(c.Value, 'МДФ');
  c.Clear();
  assert.deepEqual(c.Options, []);
  assert.equal(c.Value, '');
  assert.equal(c.ItemIndex, -1);
});

test('свойства: динамические числовые строки (Полки.js: SelfCount[i].Name)', () => {
  const { api } = propsAt();
  const self = api.NewNumber('Кол-во полок:', 0);
  self.Value = 3;
  self.Clear();
  const a = self.NewNumber(300);
  a.NewBool('Внутренняя полка');
  const b = self.NewNumber(250);
  assert.equal(self.Count, 2);
  assert.equal(a.Name, '300');
  assert.equal(parseFloat(a.Name), 300);
  assert.equal(a[0].Value, false);
  assert.equal(b.Name, '250');
  assert.equal(self.Value, 3);
});

test('свойства: Name/Clear не дёргают OnValueChange (иначе Полки.js зацикливается)', () => {
  const { api } = propsAt();
  const self = api.NewNumber('Кол-во', 1);
  let calls = 0;
  self.OnValueChange = () => {
    calls++;
    self.Clear();
    const row = self.NewNumber(300);
    row.Name = 250;
  };
  self.Value = 2;
  assert.equal(calls, 1, 'ровно один OnValueChange на изменение Value');
  assert.equal(self[0].Name, '250');
});

test('свойства: Load Save.xml — значения, флаги, материал, combo', { skip: !HAVE && 'файлы Базиса недоступны' }, () => {
  const { api } = propsAt();
  const korpus = api.NewGroup('Корпус');
  const shirina = korpus.NewNumber('Ширина', 0);
  const mat = korpus.NewMaterial('ДСП корпуса');
  const left = korpus.NewString('Лево', '');
  const polka = api.NewGroup('Вставная полка');
  const doors = api.NewGroup('Двери');
  const petli = doors.NewCombo('Петли', 'Слева\nСправа');
  const count = doors.NewNumber('Кол-во дверей', 0);

  assert.equal(api.Load(SAVE), true);
  assert.equal(shirina.Value, 1900);
  assert.equal(mat.Value.Name, 'ДСП 16 мм Шлифованная');
  assert.equal(mat.Thickness, 16);
  assert.equal(korpus.ReadOnly, true);
  assert.equal(left.Visible, false);
  assert.equal(polka.Value, true);
  assert.equal(petli.ItemIndex, 1);
  assert.equal(petli.Value, 'Справа');
  assert.equal(count.Enabled, false);
  assert.equal(count.Value, 1);
});

test('свойства: Load Настройки.xml/PanelNumbers.xml и отсутствие файла', { skip: !HAVE && 'файлы Базиса недоступны' }, () => {
  const { api } = propsAt();
  const width = api.NewNumber('Ширина', 0);
  const korpus = api.NewGroup('Корпус');
  const mat = korpus.NewMaterial('Материал корпуса');
  const edge = korpus.NewMaterial('Видимая кромка');
  assert.equal(api.Load(LOW), true);
  assert.equal(width.Value, 500);
  assert.equal(mat.Thickness, 44);
  assert.equal(edge.Value.Overhung, 20);
  assert.equal(edge.Value.Sign, 'П 0,4 коим.темн');

  const p2 = propsAt().api;
  const combo = p2.NewCombo('Брать из панели', 'Имя\nПозицию');
  assert.equal(p2.Load(NUMBERS), true);
  assert.equal(combo.Value, 'Позицию');
  assert.equal(combo.ItemIndex, 1);

  assert.equal(api.Load(`${SCRIPTS}/нет-такого-файла.xml`), false);
});

test('свойства: Save — декларация, Store=false, значение material', () => {
  const { api, writes } = propsAt();
  const g = api.NewGroup('Группа');
  g.NewString('Скрытое', 'x').Store = false;
  g.NewNumber('Число', 42);
  const mat = g.NewMaterial('Материал');
  mat.Value = { Name: 'ЛДСП', Thickness: 16, Width: -1 };
  assert.equal(api.Save('out.xml'), true);
  assert.equal(writes.length, 1);
  const xml = writes[0].text;
  assert.ok(xml.startsWith('\uFEFF<?xml version="1.0" encoding="UTF-8"?>'), 'BOM + декларация');
  assert.ok(xml.includes('<Item Name="Число">'));
  assert.ok(!xml.includes('Скрытое'), 'Store=false не сохраняется');
  assert.ok(xml.includes('<Name>ЛДСП</Name>'));
  assert.ok(xml.includes('<Thickness>16</Thickness>'));
});

test('свойства: Load/Save Aventos HF сохраняет неизвестные поля (<Param>, <File>)', { skip: !HAVE && 'файлы Базиса недоступны' }, () => {
  const { api, writes } = propsAt();
  const furn = api.NewGroup('Фурнитура');
  const ev = furn.NewFurniture('Евровинт');
  assert.equal(api.Load(AVENTOS), true);
  assert.equal(ev.Value.Name, 'Евровинты\\Конфирмат 7 х 50мм');
  assert.equal(ev.Value.Param.Class, '1');
  assert.equal(ev.Value.Param.d1, 7);
  assert.equal(api.Save('aventos-out.xml'), true);
  const xml = writes[0].text;
  assert.ok(xml.includes('<Param Class="1">'), 'атрибут Param сохранён');
  assert.ok(xml.includes('<d1>7</d1>'), 'незнакомое поле d1 сохранено');
  assert.ok(xml.includes('<File>Евровинты\\Конфирмат 7 х 50мм</File>'));
});

test('свойства: группа умеет Load/Save (выбор.js: groupOptions.Load/Save)', { skip: !HAVE && 'файлы Базиса недоступны' }, () => {
  const { api, writes, files } = propsAt();
  const g = api.NewGroup('Параметры');
  const w = g.NewNumber('Ширина', 0);
  const d = g.NewNumber('Глубина', 0);
  assert.equal(g.Load(`${SCRIPTS}/ОБУЧЕНИЕ/Выбор параметров из меню/111.xml`), true);
  assert.equal(w.Value, 2222);
  assert.equal(d.Value, 333);
  assert.equal(g.ReadOnly, true);
  assert.equal(g.Save('group.xml'), true);
  const xml = writes[0].text;
  assert.ok(xml.includes('<Item Name="Ширина">'));
  assert.ok(!xml.includes('<Item Name="Параметры">'), 'группа пишет своё содержимое, не имя');

  const g2 = api.NewGroup('Другая');
  const w2 = g2.NewNumber('Ширина', 0);
  const d2 = g2.NewNumber('Глубина', 0);
  files.set('group.xml', xml);
  files.set('e:/scripts/sudden/group.xml', xml);
  assert.equal(g2.Load('group.xml'), true);
  assert.equal(w2.Value, 2222);
  assert.equal(d2.Value, 333);
});

test('свойства: NewColor — цвет как число', () => {
  const { api } = propsAt();
  const c = api.NewColor('Цвет');
  assert.equal(c.Value, 0);
  c.Value = 16777215;
  assert.equal(c.Value, 16777215);
});

test('свойства: AbsolutePath — папка скрипта с обратным слешем на конце', () => {
  const { api } = propsAt('E:/scripts/Sudden');
  assert.equal(api.AbsolutePath(), 'E:\\scripts\\Sudden\\');
});

function vmRealm() {
  const ctx = vm.createContext({});
  return {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename }); },
    get: (name) => ctx[name],
    set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx,
    delete: (name) => { delete ctx[name]; },
    global: () => ctx,
    dispose() {},
  };
}

test('Action.Properties в realm: New*/Load/Save и сброс между прогонами', { skip: !HAVE && 'файлы Базиса недоступны' }, () => {
  const rt = createScriptRuntime({ realm: vmRealm(), scriptDir: 'E:/scripts/Sudden' });
  rt.addFile('E:/scripts/Sudden/Save.xml', fs.readFileSync(SAVE, 'utf8'));
  const nl = String.fromCharCode(10);
  rt.addScriptFile('p.js', [
    "var P = Action.Properties;",
    "var g = P.NewGroup('Корпус');",
    "var n = g.NewNumber('Ширина', 0);",
    "var c = P.NewCombo('Петли', 'Слева' + String.fromCharCode(10) + 'Справа');",
    "c.ItemIndex = 1;",
    "P.Load('Save.xml');",
    "system.log(n.Value + '|' + c.Value + '|' + c.ItemIndex + '|' + P.Count);",
    "P.Save('out.xml');",
  ].join(nl));
  const res = rt.run('p.js');
  assert.equal(res.ok, true, res.error && res.error.message);
  assert.ok(rt.lines().some((l) => /^1900\|Справа\|1\|\d+$/.test(l.text || '')), 'скрипт видит Load');
  assert.equal(rt.vfs.fs.existsSync('E:/scripts/Sudden/out.xml'), true);

  rt.addScriptFile('q.js', "system.log('count=' + Action.Properties.Count);");
  const res2 = rt.run('q.js');
  assert.equal(res2.ok, true, res2.error && res2.error.message);
  assert.ok(rt.lines().some((l) => l.text === 'count=0'), 'новый прогон — чистое дерево');
});
