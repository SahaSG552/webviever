// Общая модель-фикстура теста нативного документа (эталон: gen_native1.py).
import { } from '../src/b3d/native-doc.js';


// панелью 600×720×16 (кромка, паз Type0 400×32×8, карман Type2 D20×5) и
// присадкой с 2 отверстиями (глухое Ø5×12 и сквозное Ø5) в СК панели.
function testModel() {
  const hwUid = 7;
  const panel = {
    type: 'panel',
    name: 'ТЕСТ-NATIVE панель',
    artPos: '1',
    pos: { x: 0, y: 0, z: 0 },
    quat: { x: 0, y: 0, z: 0, w: 1 },
    panel: {
      thickness: 16,
      mat: 'ЛДСП 16', matArt: 'Арт.Тест16',
      front: 0, tex: 2,
      contour: { ccw: true, elems: [
        { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } },
        { t: 'line', p1: { x: 600, y: 0 }, p2: { x: 600, y: 720 } },
        { t: 'line', p1: { x: 600, y: 720 }, p2: { x: 0, y: 720 } },
        { t: 'line', p1: { x: 0, y: 720 }, p2: { x: 0, y: 0 } },
      ] },
      butts: [{
        mat: 'Кромка ПВХ 2 мм', matArt: 'Арт.Кромка2', sign: 'Кромка ПВХ 2 мм',
        thick: 2, width: 19, elem: 0, over: 0, allow: 0, clip: true, cutIndex: -1,
      }],
      cuts: [
        { name: 'Паз 32х8', sign: 'Паз 32х8', type: '0', thick: 0, front: 0,
          w: 32, d: 8,
          prof: { ccw: true, elems: [
            { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 32, y: 0 } },
            { t: 'line', p1: { x: 32, y: 0 }, p2: { x: 32, y: 8 } },
            { t: 'line', p1: { x: 32, y: 8 }, p2: { x: 0, y: 8 } },
            { t: 'line', p1: { x: 0, y: 8 }, p2: { x: 0, y: 0 } },
          ] },
          traj: { ccw: true, elems: [
            { t: 'line', p1: { x: 100, y: 100 }, p2: { x: 500, y: 100 } },
          ] } },
        { name: 'Карман D20', sign: 'тест', type: '2', thick: 5, front: 0,
          w: 20, d: 5,
          prof: { ccw: true, elems: [
            { t: 'circle', c: { x: 300, y: 500 }, r: 10 },
          ] },
          traj: null },
      ],
      holes: [
        { x: 100, y: 100, z: 16, dx: 0, dy: 0, dz: -1, r: 2.5, d: 5, depth: 12, mode: 2, fast: hwUid, name: '5x13' },
        { x: 300, y: 360, z: 16, dx: 0, dy: 0, dz: -1, r: 2.5, d: 5, depth: 16, mode: 1, fast: hwUid, name: '5x13' },
      ],
    },
    children: [],
  };
  const fastener = {
    type: 'fastener', name: '1', uid: hwUid,
    pos: { x: 100, y: 100, z: 16 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    fast: { mat: '1', art: '', drill: [
      { x: 0, y: 0, z: 0, r: 2.5, depth: 12, axis: 2, sign: -1, mode: 2 },
      { x: 200, y: 260, z: 0, r: 2.5, depth: 16, axis: 2, sign: -1, mode: 1 },
    ] },
    children: [],
  };
  const block = {
    type: 'block', name: 'ТЕСТ-NATIVE корпус',
    pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 },
    children: [panel, fastener],
  };
  return { root: { type: 'root', name: 'ТЕСТ-NATIVE', pos: { x: 0, y: 0, z: 0 }, quat: { x: 0, y: 0, z: 0, w: 1 }, children: [block] }, article: 'ТЕСТ-NATIVE' };
}

export { testModel };
