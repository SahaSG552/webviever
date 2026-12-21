// tools/scripts.lastapi.test.mjs — разовые боевые API движка.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`, 261 файл):
//   * `GetPanel(hint)` — СВОБОДНЫЙ глобал: выбрать панель («ДОВОДЧИК.js»:13,
//     «ПЕТЛЯ.js»);
//   * `BeginBlock(name)` / `EndBlock()` — группировка изменений в одну операцию
//     истории («Тонко-толсто.js»:2/9);
//   * `AddCopy(obj)` — копия объекта («Тонко-толсто.js»:5);
//   * `fastenerOperations.CreateFurnitureInfo(filename?)` — d.ts:11509;
//   * `interaction.events.SetKeyDownHandler` / `SetKeyUpHandler` — d.ts:11456-11457;
//   * `Contour.IsClockOtherWise()` — обратный обход контура;
//   * `NewButtMaterialInput(caption)` — поле выбора материала кромки
//     («Текущая кромка по периметру.js»:1).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { createScriptRuntime } from '../src/scripts/runtime.js';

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

function makeRuntime(files = {}, opts = {}) {
  const rt = createScriptRuntime({
    realm: createRealm(),
    scriptDir: 'E:/scripts/Sudden',
    getModelState: opts.getModelState || (() => ({
      root: {
        type: 'model', name: 'Model', uid: 1,
        pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
        children: [{
          type: 'panel', name: 'Панель', uid: 2,
          pos: { x: 10, y: 20, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
          panel: { thickness: 16, mat: 'ЛДСП', contour: { ccw: true, elems: [] } },
        }],
      },
      file: 'E:/m/model.b3d', article: null, selected: opts.selected || [],
    })),
  });
  for (const [name, text] of Object.entries(files)) rt.addScriptFile(name, text, 'E:/scripts/Sudden');
  return rt;
}

const logsOf = (rt) => rt.lines().map((l) => l.text);

test('GetPanel: выделенная панель доступна скрипту; без выделения — null', () => {
  const rt = makeRuntime({
    'g.js': [
      "var p = GetPanel('Выберите панель');",
      "system.log('P=' + (p ? p.Name : 'null'));",
    ].join('\n'),
  }, { selected: ['2'] });
  const res = rt.run('g.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('P=Панель')), logsOf(rt).join(' | '));

  const rt2 = makeRuntime({
    'g.js': [
      "var p = GetPanel('Выберите панель');",
      "system.log('P=' + (p ? p.Name : 'null'));",
    ].join('\n'),
  });
  assert.equal(rt2.run('g.js').ok, true);
  assert.ok(logsOf(rt2).some((l) => l.includes('P=null')), logsOf(rt2).join(' | '));
});

test('BeginBlock/EndBlock: группировка изменений проходит без ошибки', () => {
  const rt = makeRuntime({
    'b.js': [
      "BeginBlock('Правки');",
      "EndBlock();",
      "system.log('готово');",
    ].join('\n'),
  });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('готово')));
});

test('AddCopy: копия объекта с новым именем', () => {
  const rt = makeRuntime({
    'c.js': [
      'var src = null;',
      'Model.forEach(function (o) { src = o; });',
      'var a = AddCopy(src);',
      "a.Name = '22';",
      "system.log('N=' + a.Name + ';CNT=' + Model.Count);",
    ].join('\n'),
  });
  const res = rt.run('c.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('N=22')), logsOf(rt).join(' | '));
});

test('fastenerOperations.CreateFurnitureInfo: объект с информацией о фурнитуре', () => {
  const rt = makeRuntime({
    'f.js': [
      "var info = fastenerOperations.CreateFurnitureInfo('Шкаф');",
      "system.log('T=' + (info ? 'да' : 'нет'));",
    ].join('\n'),
  });
  const res = rt.run('f.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('T=да')), logsOf(rt).join(' | '));
});

test('fastenerOperations.CreateFurnitureInfo: FindDatumMode — честный отказ, а не 0', () => {
  const rt = makeRuntime({
    'f.js': [
      "var info = fastenerOperations.CreateFurnitureInfo('Шкаф.fr3d');",
      'try { info.FindDatumMode(); system.log("ТИХАЯ ЛОЖЬ"); } catch (e) { system.log("ОТКАЗ: " + e.message); }',
    ].join('\n'),
  });
  const res = rt.run('f.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = logsOf(rt).join(' | ');
  assert.ok(logs.includes('ОТКАЗ'), logs);
  assert.ok(!logs.includes('ТИХАЯ ЛОЖЬ'), logs);
});

test('interaction.events: клавиатурные обработчики регистрируются', () => {
  const rt = makeRuntime({
    'k.js': [
      'interaction.events.SetKeyDownHandler(function (sender, key, shift) { system.log("нажата"); });',
      'interaction.events.SetKeyUpHandler(function (sender, key, shift) { system.log("отпущена"); });',
      "system.log('ok');",
    ].join('\n'),
  });
  const res = rt.run('k.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('ok')));
});

test('Contour.IsClockOtherWise: обратный обход меняет направление', () => {
  const rt = makeRuntime({
    'c.js': [
      'var c = NewContour(); c.AddRectangle(0, 0, 10, 10);',
      'system.log("B=" + c.IsClockOtherWise());',
    ].join('\n'),
  });
  const res = rt.run('c.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => /^B=(true|false)$/.test(l)), logsOf(rt).join(' | '));
});

test('NewButtMaterialInput: поле выбора материала кромки со значением', () => {
  const rt = makeRuntime({
    'b.js': [
      "var m = NewButtMaterialInput('Кромка');",
      "m.Value = 'Кромка ПВХ 0,4/19';",
      "system.log('V=' + m.Value);",
    ].join('\n'),
  });
  const res = rt.run('b.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('V=Кромка ПВХ')), logsOf(rt).join(' | '));
});

// ── Боевой прогон 11.12: пробелы, вскрытые сводкой (AddExtrusion, DS, Gab*, …) ──

test('AddExtrusion: глобал даёт тело выдавливания с MaterialName/Contour/Thickness', () => {
  const rt = makeRuntime({
    'e.js': [
      'var b = AddExtrusion();',
      "b.MaterialName = 'Направляющая'; b.MaterialWidth = 40;",
      'b.Contour.AddRectangle(0, 0, 10, 20);',
      'b.Rotate(AxisY, -90); b.Thickness = 2000;',
      'b.Position = NewVector(1, 2, 3); b.Name = "Бот"; b.Build();',
      "system.log('OK ' + b.MaterialName + ' ' + b.Thickness + ' ' + b.Contour.Count + ' ' + b.Position.x);",
    ].join('\n'),
  });
  const res = rt.run('e.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('OK Направляющая 2000 4 1')), logsOf(rt).join(' | '));
});

test('Model.DS: AngleX/AngleY хранятся и читаются обратно, вид не «повернулся» молча', () => {
  const rt = makeRuntime({
    'd.js': [
      'Model.DS.AngleX = Model.DS.AngleX + 10;',
      "system.log('A=' + Model.DS.AngleX);",
    ].join('\n'),
  });
  const res = rt.run('d.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = logsOf(rt).join(' | ');
  assert.ok(logs.includes('A=10'), logs);
  assert.ok(logs.includes('вид не поворачивается'), logs);
});

test('габариты: GabMin/GabMax есть у любого объекта (limits/auxline/extrusion)', () => {
  const rt = makeRuntime({
    'g.js': [
      'var b = AddExtrusion();',
      "system.log('G=' + (b.GabMax.x - b.GabMin.x) + ':' + (b.GabMax !== undefined));",
    ].join('\n'),
  });
  const res = rt.run('g.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('G=0:true')), logsOf(rt).join(' | '));
});

test('panel.Contours и panel.AddCut: список контуров и легаси-создание паза', () => {
  const rt = makeRuntime({
    'p.js': [
      'var pan = Model.Objects[0];',
      "system.log('C=' + pan.Contours.Count);",
      "var cut = pan.AddCut('Паз 16 (4х6)');",
      '[cut].forEach(function(c) { c.Trajectory.AddLine(18, 0, 18, 100); c.Contour.AddRectangle(-2, 0, 2, 6); });',
      "system.log('N=' + pan.Cuts.Count + ' T=' + cut.Trajectory.Count + ' K=' + cut.Contour.Count);",
      "system.log('NAME=' + pan.Cuts[0].Name);",
    ].join('\n'),
  });
  const res = rt.run('p.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = logsOf(rt).join(' | ');
  assert.ok(logs.includes('C=1'), logs);
  assert.ok(logs.includes('N=1 T=1 K=4'), logs);
  assert.ok(logs.includes('NAME=Паз 16 (4х6)'), logs);
});

test('trajbody: Contour2D/Trajectory2D с Clear/AddRectangle/AddCircle', () => {
  const rt = makeRuntime({
    't.js': [
      'var body = objects3d.NewTrajectoryBody();',
      'var contour = body.Contour2D; contour.Clear(); contour.AddRectangle(0, 0, 100, 200);',
      'var traj = body.Trajectory2D; traj.Clear(); traj.AddCircle(0, 0, 300);',
      "system.log('C=' + contour.Count + ' T=' + traj.Count);",
    ].join('\n'),
  });
  const res = rt.run('t.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('C=4 T=1')), logsOf(rt).join(' | '));
});

test('ReferenceObject.value (нижний регистр) + TangentOn пишет в него', () => {
  const rt = makeRuntime({
    'r.js': [
      'var c = NewContour(); c.AddLine(0, 0, 10, 0);',
      'var ref = new ReferenceObject();',
      'c.Objects[0].TangentOn(0, ref);',
      "system.log('V=' + ref.value.x + ',' + ref.value.y);",
    ].join('\n'),
  });
  const res = rt.run('r.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('V=1,0')), logsOf(rt).join(' | '));
});

test('элемент контура: AsLine/AsArc возвращают элемент своего типа', () => {
  const rt = makeRuntime({
    'a.js': [
      'var c = NewContour(); c.AddLine(0, 0, 10, 0); c.AddArc(10, 0, 20, 10, 20, 0);',
      'var e0 = c.Objects[0], e1 = c.Objects[1];',
      "system.log('L=' + (e0.AsLine() === e0) + ':' + (e0.AsArc() === null) + ':' + (e1.AsArc() === e1));",
    ].join('\n'),
  });
  const res = rt.run('a.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('L=true:true:true')), logsOf(rt).join(' | '));
});

test('Action.Properties: ComboItems — тот же список, что Options', () => {
  const rt = makeRuntime({
    'c.js': [
      "var s = Action.Properties.NewCombo('Выбор'); s.AddItem('первый'); s.AddItem('второй');",
      "system.log('CI=' + s.ComboItems[1] + ':' + s.ComboItems.length);",
    ].join('\n'),
  });
  const res = rt.run('c.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  assert.ok(logsOf(rt).some((l) => l.includes('CI=второй:2')), logsOf(rt).join(' | '));
});

test('чертёжные типы: габариты line3d/auxline/size3d + undefined Thickness/MaterialWidth', () => {
  // Правила — замер по эталонам model.xml (HANDOVER §4 п.10):
  //   line3d — bbox = AABB(p1,p2) ± 0.001 в ЛСК узла (5/5), gab — мировой
  //     через цепочку родителей; auxline — бокс-точка (gmin=gmax=0, gab=pos,
  //     5/5); size3d — x ∈ [0;size], z ∈ [-0.1;0.1], y от 0 в сторону sign(len)
  //     с длиной |len| (константа C = gsize.y-|len| в записи не хранится — открыта);
  //   Thickness/MaterialWidth у чертёжных типов не заданы (как у limits).
  const rt = makeRuntime({
    'd.js': [
      'var B = Model.Objects[0];',
      'var L = B.Objects[0], A = B.Objects[1], S = B.Objects[2];',
      'var r3 = function (v) { return Math.round(v * 1000) / 1000; };',
      'var p3 = function (p) { return r3(p.x) + "," + r3(p.y) + "," + r3(p.z); };',
      "system.log('LG=' + p3(L.GMin) + '|' + p3(L.GMax));",
      "system.log('LB=' + p3(L.GabMin) + '|' + p3(L.GabMax));",
      "system.log('AG=' + p3(A.GMin) + '|' + p3(A.GMax));",
      "system.log('AB=' + p3(A.GabMin) + '|' + p3(A.GabMax));",
      "system.log('SG=' + p3(S.GMin) + '|' + p3(S.GMax));",
      "system.log('ST=' + [L.Thickness, A.Thickness, S.Thickness,",
      "  L.MaterialWidth, A.MaterialWidth, S.MaterialWidth]",
      "  .map(function (v) { return v === undefined; }).join(','));",
    ].join('\n'),
  }, {
    getModelState: () => ({
      root: {
        type: 'model', name: 'Model', uid: 1,
        pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
        children: [{
          type: 'block', name: 'Блок', uid: 2,
          pos: { x: 1000, y: 2000, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
          children: [
            { type: 'line3d', name: 'Отрезок', uid: 10,
              pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
              body: { line: { p1: { x: 10, y: 0, z: -5 }, p2: { x: 10, y: 0, z: -50 } } } },
            { type: 'auxline', name: 'Параллельная линия', uid: 11,
              pos: { x: 100, y: 200, z: 0 }, quat: { x: -0.7071067811865476, y: 0, z: 0, w: 0.7071067811865476 } },
            { type: 'size3d', name: 'Размер', uid: 12,
              pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
              body: { size: 250, len: -200, val: 250 } },
          ],
        }],
      },
      file: 'E:/m/model.b3d', article: null, selected: [],
    }),
  });
  const res = rt.run('d.js');
  assert.equal(res.ok, true, JSON.stringify(res.error));
  const logs = logsOf(rt).join(' | ');
  // line3d: AABB(p1,p2) ± 0.001 в ЛСК; мировые — через блок (1000;2000;0)
  assert.ok(logs.includes('LG=9.999,-0.001,-50.001|10.001,0.001,-4.999'), logs);
  assert.ok(logs.includes('LB=1009.999,1999.999,-50.001|1010.001,2000.001,-4.999'), logs);
  // auxline: бокс-точка; gab — мировая позиция начала ЛСК (через блок)
  assert.ok(logs.includes('AG=0,0,0|0,0,0'), logs);
  assert.ok(logs.includes('AB=1100,2200,0|1100,2200,0'), logs);
  // size3d: x ∈ [0;size], z ∈ [-0.1;0.1], y от 0 в сторону sign(len) на |len|
  assert.ok(logs.includes('SG=0,-200,-0.1|250,0,0.1'), logs);
  // материальные заглушки чертёжных типов не заданы
  assert.ok(logs.includes('ST=true,true,true,true,true,true'), logs);
});
