import { createScriptRuntime } from '../src/scripts/runtime.js';
import vm from 'node:vm';

const IDENT = { x: 0, y: 0, z: 0, w: 1 };
const panel = { uid: 11, type: 'panel', name: 'Боковина Л', pos: { x: 0, y: 0, z: 0 }, quat: IDENT, panel: { thickness: 16, mat: 'ЛДСП 16 мм', matArt: '12345', holes: [], cuts: [], butts: [], plastics: [], contour: { ccw: true, elems: [] } } };
const root = { uid: 1, type: 'model', name: 'Модель', pos: { x: 0, y: 0, z: 0 }, quat: IDENT, children: [panel] };

const ctx = vm.createContext({});
const realm = { kind: 'vm', eval(code, filename) { return vm.runInContext(code, ctx, { filename }); }, get: (name) => ctx[name], set: (name, value) => { ctx[name] = value; }, has: (name) => name in ctx, delete: (name) => { delete ctx[name]; }, global: () => ctx, dispose() {} };
const rt = createScriptRuntime({ realm, scriptDir: 'E:/scripts' });
rt.setModel({ root, file: 'E:/model.b3d', selected: [11] });
rt.addScriptFile('probe.js', `
    var p = Model.Selected;
    var mat = materialData.CreateMaterialData('ЛДСП 16 мм' + String.fromCharCode(13) + '12345', 16);
    system.log('MAT|' + JSON.stringify(mat));
    materialData.SetupObjectMaterial(p, mat);
    system.log('AFTER_M|' + JSON.stringify(p.MaterialName));
    system.log('AFTER_N|' + JSON.stringify(p.Material.Name));
    system.log('AFTER_A|' + JSON.stringify(p.Material.Article));
    system.log('RAW_MAT|' + JSON.stringify(p.panel ? p.panel.mat : 'no panel'));
    system.log('RAW_ART|' + JSON.stringify(p.panel ? p.panel.matArt : 'no panel'));
`, 'E:/scripts');
const res = rt.run('probe.js');
console.log('Result:', res.ok, res.error);
const logs = rt.lines().filter(l => l.kind === 'log').map(l => l.text);
logs.forEach(l => console.log(l));