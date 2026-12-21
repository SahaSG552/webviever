// tools/b3d.nor518-small.test.mjs — мелкие группы остатка NOR518 (закрыты в
// deps/patch-updates-2026-12-14):
//
// 1) bbox пустых служебных контейнеров: в Базисе габарит узла БЕЗ детей и БЕЗ
//    своей геометрии не вычисляется ⇒ выгрузка даёт дефолт 1;1;1, а в
//    объединение РОДИТЕЛЯ такой узел НЕ входит (NOR518 uid 15081/15139
//    «Присадка», родители 15079/15137 «Направляющие»; также LERCOM1058 uid
//    4121 и MEBKOM1249 uid 1146/3078/1101 «Цоколь плитный материал»).
// 2) matWidth панели: ширина материала — поле MtWidth нативной записи .b3d
//    (между Mat и Thick; «Коврик противоскользящий 480*1», NOR518 uid
//    3264/3316/3367/15049/15107, NOR475 — 6 панелей). Без поля ⇒ 0.
// 3) asmUnit корня uid 1: только у файлов-проектов (в нативном header'е есть
//    Article → ExtraInfo → Drawings), у файлов-изделий корень без asmUnit.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createModelApi } from '../src/scripts/api/model.js';
import { writeNativeB3d, nativeToViewerModel } from '../src/b3d/native-doc.js';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };
const P = (x, y, z) => ({ x, y, z });

/** Пустой контейнер «Присадка» (NOR518 uid 15081) и его родитель «Направляющие»
    (uid 15079): родитель —limits+два крепежа+пустой блок. */
function fixtureBoxes() {
  const empty = { uid: 15081, type: 'block', name: 'Присадка', pos: P(0, 1, 0), quat: IDENT, children: [] };
  const panel = {
    uid: 15045, type: 'panel', name: 'Панель', pos: P(0, 0, 0), quat: IDENT,
    panel: { thickness: 16, contour: { ccw: true, elems: [
      { t: 'line', p1: P(0, 0), p2: P(568, 0) },
      { t: 'line', p1: P(568, 0), p2: P(568, 45) },
      { t: 'line', p1: P(568, 45), p2: P(0, 45) },
      { t: 'line', p1: P(0, 45), p2: P(0, 0) },
    ] } },
    children: [],
  };
  const parent = { uid: 15079, type: 'block', name: 'Направляющие', pos: P(0, 6, 0), quat: IDENT, children: [panel, empty] };
  const root = { uid: 1, type: 'model', name: 'Model', pos: P(0, 0, 0), quat: IDENT, children: [parent] };
  return { root, parent, panel, empty };
}

function apiOf(root, extraState = {}) {
  const st = { root, file: 'E:/model.b3d', article: null, selected: [], ...extraState };
  return createModelApi({}, () => st);
}

/** Обход дерева API: найти обёртку по UID. */
function byUid(api, uid) {
  const M = api.Model;
  const walk = (o) => {
    if (String(o.UID) === String(uid)) return o;
    const n = o.Count || 0;
    for (let i = 0; i < n; i++) {
      const hit = walk(o[i]);
      if (hit) return hit;
    }
    return null;
  };
  return walk(M);
}

const near = (a, b, eps = 0.002) => Math.abs(a - b) < eps;
const nearVec = (v, e, msg) => {
  assert.ok(near(v.x, e.x) && near(v.y, e.y) && near(v.z, e.z),
    `${msg}: получено ${JSON.stringify(v)}, ожидалось ${JSON.stringify(e)}`);
};

test('пустой контейнер: габарит — дефолт 1;1;1 (а не 0;0;0..0;0;16)', () => {
  const fx = fixtureBoxes();
  const api = apiOf(fx.root);
  const o = byUid(api, 15081);
  nearVec(o.GMin, P(0, 0, 0), 'GMin пустого контейнера');
  nearVec(o.GMax, P(1, 1, 1), 'GMax пустого контейнера — дефолт 1;1;1');
  nearVec(o.GSize, P(1, 1, 1), 'GSize пустого контейнера');
});

test('пустой контейнер НЕ входит в объединение габарита родителя', () => {
  const fx = fixtureBoxes();
  // пустышка ВНЕ бокса панели (600;100;50): если бы она вошла в union,
  // GMax родителя поднялся бы до (601;101;51)
  fx.empty.pos = P(600, 100, 50);
  const api = apiOf(fx.root);
  const parent = byUid(api, 15079);
  nearVec(parent.GMin, P(0, 0, 0), 'GMin родителя — только от панели');
  nearVec(parent.GMax, P(568, 45, 16), 'GMax родителя — только от панели, без вклада пустышки');
});

test('непустой контейнер с детьми: габарит — объединение детей (без изменений)', () => {
  const fx = fixtureBoxes();
  // добавляем пустышке ребёнка — она перестаёт быть пустой
  fx.empty.children.push({ uid: 1, type: 'limits', name: 'Габаритная рамка', pos: P(0, 0, 0), quat: IDENT,
    body: { w: 10, h: 20, d: 30 }, children: [] });
  const api = apiOf(fx.root);
  const o = byUid(api, 15081);
  nearVec(o.GMax, P(10, 20, 30), 'контейнер с ребёнком — габарит от ребёнка');
});

test('asmUnit корня: флаг _rootAsmUnit в article (проект vs изделие)', () => {
  const fx = fixtureBoxes();
  // файл-проект (Article → ExtraInfo → Drawings есть)
  let api = apiOf(fx.root, { article: { name: 'A', _rootAsmUnit: true } });
  assert.equal(api.Model.IsAssemblyUnit, true, 'проект: asmUnit=1');
  // файл-изделие (Drawings нет)
  api = apiOf(fx.root, { article: { name: 'B', _rootAsmUnit: false } });
  assert.equal(api.Model.IsAssemblyUnit, false, 'изделие: asmUnit нет');
  // флага нет (старый путь чтения .b3d, модель из XML) — поведение по умолчанию
  api = apiOf(fx.root, { article: { name: 'C' } });
  assert.equal(api.Model.IsAssemblyUnit, true, 'без флага — по умолчанию asmUnit=1');
  // у НЕкорневых узлов правило не меняется: блок с desig — asmUnit
  const blk = { uid: 5, type: 'block', name: 'Блок', desig: 'B.01.00', pos: P(0, 0, 0), quat: IDENT, children: [] };
  const root2 = { uid: 1, type: 'model', name: 'Model', pos: P(0, 0, 0), quat: IDENT, children: [blk] };
  api = apiOf(root2, { article: { name: 'B', _rootAsmUnit: false } });
  assert.equal(byUid(api, 5).IsAssemblyUnit, true, 'блок с desig остаётся asmUnit=1');
});

test('matWidth панели: из panel.matWidth (MtWidth), без поля — 0', () => {
  const fx = fixtureBoxes();
  fx.panel.panel.matWidth = 480;   // «Коврик противоскользящий 480*1» (NOR518 uid 15049)
  const api = apiOf(fx.root);
  assert.equal(byUid(api, 15045).MaterialWidth, 480, 'MaterialWidth = MtWidth');
  delete fx.panel.panel.matWidth;
  const api2 = apiOf(fx.root);
  assert.equal(byUid(api2, 15045).MaterialWidth, 0, 'без MtWidth — 0 (как было)');
});

test('native round-trip: MtWidth панели переживает write→read', () => {
  // UID в нативе = ID Obj (writer перенумеровывает), поэтому ищем по имени
  const panel = (name, matWidth) => ({
    uid: 11, type: 'panel', name, pos: P(0, 0, 0), quat: IDENT,
    panel: {
      thickness: 1, mat: 'Коврик противоскользящий 480*1', matArt: 'MNS.T04',
      ...(matWidth !== undefined ? { matWidth } : {}),
      contour: { ccw: true, elems: [
        { t: 'line', p1: P(0, 0), p2: P(529, 0) },
        { t: 'line', p1: P(529, 0), p2: P(529, 480) },
        { t: 'line', p1: P(529, 480), p2: P(0, 480) },
        { t: 'line', p1: P(0, 480), p2: P(0, 0) },
      ] },
      butts: [], cuts: [], holes: [],
    },
    children: [],
  });
  const blk = { uid: 5, type: 'block', name: 'Корпус', pos: P(0, 0, 0), quat: IDENT, children: [panel('С рулоном', 480), panel('Без рулона')] };
  const model = { root: { type: 'root', name: 'ТЕСТ', pos: P(0, 0, 0), quat: IDENT, children: [blk] }, article: 'ТЕСТ' };
  const { bytes } = writeNativeB3d(model, { name: 'ТЕСТ' });
  const { model: back } = nativeToViewerModel(bytes);
  const panels = [];
  const walk = (n) => { if (n.type === 'panel') panels.push(n); for (const c of n.children || []) walk(c); };
  walk(back.root);
  assert.equal(panels.length, 2);
  const withWidth = panels.find((p) => p.name === 'С рулоном');
  const without = panels.find((p) => p.name === 'Без рулона');
  assert.equal(withWidth.panel.matWidth, 480, 'MtWidth=480 прочитан обратно');
  assert.equal(without.panel.matWidth, undefined, 'панель без MtWidth не обзавелась полем');
});
