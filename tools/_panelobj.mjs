import fs from 'node:fs';
import { readNativeB3d } from '../src/b3d/native-doc.js';
const buf = fs.readFileSync('E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ/MEBCOM1217.b3d');
const { document } = readNativeB3d(buf);
const kid = (nd, key) => (nd.kids || []).find((k) => k.key === key) || null;
const kidv = (nd, key) => { const k = kid(nd, key); return k ? k.v : undefined; };
const model = kid(document, 'Model');
let n = 0;
const walk = (obj, depth) => {
  const t = kidv(obj, 'Type');
  if (t === 4002 && n < 2) {
    n++;
    console.log('панель, поля:', (obj.kids || []).map((k) => k.key).join(','));
    for (const k of obj.kids || []) {
      const v = k.v;
      if (typeof v === 'string' || typeof v === 'number') console.log('   ', k.key, '=', String(v).slice(0, 50));
    }
  }
  const objs = kid(obj, 'Objs');
  for (const c of (objs && objs.kids) || []) walk(c, depth + 1);
};
// Model: список Objs верхнего уровня
const modelObjs = (model && model.kids || []).filter((k) => k.key === 'Obj');
for (const obj of modelObjs) walk(obj, 0);
