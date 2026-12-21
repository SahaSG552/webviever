// tools/b3d-export-xml.test.mjs — сверка выгрузки модели ДВИЖКОМ с выгрузкой Базиса.
//
// Проблема (замерена на корпусе 19.12.2026): боевой скрипт Базиса
// `export_model_xml.js`, запущенный ВНУТРИ WebViewer, выдавал модель без
// `pos`/`quat` (нет API `Transformation`), с плоским деревом (`Model[i]` был
// списком всех узлов, а не объектов верхнего уровня) и с типом корня
// `object` вместо `model` ⇒ «сплющенная» модель и неверные положения панелей.
//
// Тест: тот же скрипт в движке на боевом .b3d — структура выгрузки должна
// совпасть с эталоном Базиса (типы узлов, наличие pos/quat, счётчики).
//
// Запуск: node --test tools/b3d-export-xml.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';
import { readB3dSync } from '../src/b3d/readb3d.js';
import { findCorpusByName } from './corpus-files.mjs';

const BAZIS_SCRIPT = 'E:/Работа/YandexDisk/Bazis8/Скрипты/Кабанизм/AGENTS/export_model_xml.js';

function createRealm() {
  const ctx = vm.createContext({});
  return {
    kind: 'vm',
    eval(code, filename) { return vm.runInContext(code, ctx, { filename }); },
    get: (name) => ctx[name], set: (name, value) => { ctx[name] = value; },
    has: (name) => name in ctx, delete: (name) => { delete ctx[name]; },
    global: () => ctx, dispose() {},
  };
}

function makeRuntime(root, file, article, files = {}) {
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts',
    getModelState: () => ({ root, file, article, selected: [] }),
  });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, 'E:/scripts');
  return rt;
}

const cp1251 = (bytes) => new TextDecoder('windows-1251').decode(bytes);

/** Узлы XML-выгрузки: { type, pos, quat } по порядку документа. */
function nodesOf(xml) {
  const out = [];
  for (const m of xml.matchAll(/<node ([^>]*)>/g)) {
    const attrs = m[1];
    const g = (k) => {
      const r = new RegExp(k + '="([^"]*)"').exec(attrs);
      return r ? r[1] : undefined;
    };
    out.push({ type: g('type'), uid: g('uid'), name: g('name'), pos: g('pos'), quat: g('quat') });
  }
  return out;
}

const countType = (nodes, t) => nodes.filter((n) => n.type === t).length;

/* ------------------------------------------------------------------ */
/* 1) API движка: Transformation, класс Базиса, Model — корень.        */
/* ------------------------------------------------------------------ */

test('движок: Transformation/Position+Rotation, класс Базиса, Model = корень', () => {
  const root = {
    type: 'root', name: 'MEBCOM', uid: 1,
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    children: [{
      type: 'block', name: 'Блок', uid: 2,
      pos: { x: 10, y: 20, z: 30 }, quat: { x: 0, y: 0.7071067811865476, z: 0, w: 0.7071067811865476 },
      children: [{
        type: 'panel', name: 'Панель', uid: 3,
        pos: { x: 1, y: 2, z: 3 }, quat: { x: 0, y: 0, z: 0, w: 1 },
        panel: { thickness: 16, mat: 'ЛДСП', contour: { ccw: true, elems: [] } },
      }],
    }],
  };
  const rt = makeRuntime(root, 'E:/out/model.b3d', { name: 'MEBCOM', code: 'MEBCOM', fileType: '1' }, {
    'probe.js': [
      'var b = Model[0];',
      'var p = b[0];',
      'system.log("CLS|" + ("" + Model) + "|" + ("" + b) + "|" + ("" + p));',
      'system.log("T|" + JSON.stringify(b.Transformation));',
      'system.log("P|" + JSON.stringify(p.Transformation));',
      'system.log("M|" + Model.UID + "|" + Model.Name + "|" + Model.Type + "|" + Model.Count + "|" + b.Count + "|" + b.List);',
      'system.log("FT|" + currentFileData.article.FileType);',
    ].join('\n'),
  });
  const res = rt.run('probe.js');
  assert.ok(res.ok, 'скрипт зонда выполнился: ' + JSON.stringify(res.error || {}));
  const logs = res.logs.map((l) => l.text);
  const val = (k) => {
    const line = logs.find((l) => l.startsWith(k + '|'));
    assert.ok(line, 'в журнале есть строка ' + k + ': ' + JSON.stringify(logs));
    return line.split('|').slice(1);
  };
  // класс Базиса виден через `'' + obj`
  assert.deepEqual(val('CLS'), ['[object TModel3D]', '[object TFurnBlock]', '[object TFurnPanel]']);
  // Transformation узла = локальный pos/quat
  assert.deepEqual(JSON.parse(val('T')[0]), {
    Position: { x: 10, y: 20, z: 30 },
    Rotation: { ImagPart: { x: 0, y: 0.7071067811865476, z: 0 }, RealPart: 0.7071067811865476 },
  });
  assert.deepEqual(JSON.parse(val('P')[0]), {
    Position: { x: 1, y: 2, z: 3 },
    Rotation: { ImagPart: { x: 0, y: 0, z: 0 }, RealPart: 1 },
  });
  // Model — корень: UID 1, имя Model, тип model; список — верхний уровень
  assert.deepEqual(val('M'), ['1', 'Model', 'model', '1', '1', 'true']);
  // FileType статьи
  assert.deepEqual(val('FT'), ['1']);
});

/* ------------------------------------------------------------------ */
/* 2) Боевой скрипт Базиса против боевого .b3d: структура = эталону.   */
/* ------------------------------------------------------------------ */

test('выгрузка движка совпадает с выгрузкой Базиса (структура и pos/quat)', (t) => {
  // Пара .b3d + эталон .model.xml ищется РЕКУРСИВНО по имени во всём дереве
  // корпуса (tools/corpus-files.mjs); если найдено несколько копий — каждая
  // пара тестируется (пути отсортированы); пар нет → skip с причиной.
  const pairs = findCorpusByName('MEBCOM1217.b3d')
    .map((p) => ({ b3d: p, ref: p.replace(/\.b3d$/i, '.model.xml') }))
    .filter((pr) => fs.existsSync(pr.ref));
  if (!pairs.length || !fs.existsSync(BAZIS_SCRIPT)) {
    t.skip('нет пары MEBCOM1217.b3d + .model.xml в дереве корпуса или боевого скрипта на этой машине');
    return;
  }
  for (const { b3d, ref } of pairs) {
  const { model } = readB3dSync(fs.readFileSync(b3d));
  const scriptText = fs.readFileSync(BAZIS_SCRIPT, 'utf-8').replace(/^﻿/, '');
  const rt = makeRuntime(model.root, 'E:/out/MEBCOM1217.b3d', model.article, {
    'export_model_xml.js': scriptText,
  });
  const res = rt.run('export_model_xml.js');
  assert.ok(res.ok, 'выгрузка выполнилась: ' + JSON.stringify(res.error || {}));
  const bytes = rt.vfs.fs.readFileSync('E:/out/MEBCOM1217.model.xml');
  const got = cp1251(bytes);
  const refXml = cp1251(fs.readFileSync(ref));

  const gotNodes = nodesOf(got);
  const refNodes = nodesOf(refXml);
  assert.ok(gotNodes.length > 0, 'выгрузка непустая');

  // 1) корень — модель
  assert.equal(gotNodes[0].type, 'model', 'корень выгрузки — model');
  assert.equal(refNodes[0].type, 'model', 'эталон: корень — model');

  // 2) у ВСЕХ узлов есть pos/quat (как в эталоне Базиса)
  const noPos = gotNodes.filter((n) => n.pos === undefined);
  const noQuat = gotNodes.filter((n) => n.quat === undefined);
  assert.equal(noPos.length, 0, 'узлов без pos: ' + noPos.length + ' (первый: ' + JSON.stringify(noPos[0]) + ')');
  assert.equal(noQuat.length, 0, 'узлов без quat: ' + noQuat.length);

  // 3) положение каждого узла (uid → pos/quat) совпадает с эталоном Базиса
  const byUid = (nodes) => {
    const m = new Map();
    for (const n of nodes) if (n.uid !== undefined && !m.has(n.uid)) m.set(n.uid, n);
    return m;
  };
  const gotBy = byUid(gotNodes);
  const refBy = byUid(refNodes);
  let checked = 0;
  const bad = [];
  for (const [uid, r] of refBy) {
    const g = gotBy.get(uid);
    if (!g) { bad.push(`uid ${uid}: нет в выгрузке движка`); continue; }
    if (g.pos !== r.pos || g.quat !== r.quat) {
      bad.push(`uid ${uid}: pos ${g.pos} ≠ ${r.pos}, quat ${g.quat} ≠ ${r.quat}`);
    }
    checked++;
  }
  assert.equal(bad.length, 0, 'расхождений положения: ' + bad.length + '\n  ' + bad.slice(0, 5).join('\n  '));
  assert.ok(checked > 10, 'сверено узлов по uid: ' + checked);

  // 4) типы узлов совпадают с эталоном (по количеству)
  const types = [...new Set([...gotNodes, ...refNodes].map((n) => n.type))].sort();
  for (const ty of types) {
    assert.equal(countType(gotNodes, ty), countType(refNodes, ty),
      'тип ' + ty + ': движок ' + countType(gotNodes, ty) + ' ≠ Базис ' + countType(refNodes, ty) + ' (' + b3d + ')');
  }
  }
});
