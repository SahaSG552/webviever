// tools/_nativerec.mjs — имена полей нативных записей (цвет/salonType/datum).
import fs from 'node:fs';
import { inflateSync } from '../src/b3d/inflate.js';
import { parseContainer } from '../src/b3d/container.js';

const buf = fs.readFileSync(process.argv[2]);
const c = parseContainer(buf);
const info = inflateSync(buf, c.payloadStart, c.payloadEnd);

// Разбор нативного потока: словарь + записи — как в native-doc.js.
const src = fs.readFileSync(new URL('../src/b3d/native-doc.js', import.meta.url), 'utf-8');
// Проще: позвать экспортированный ридер через нативный модуль.
const mod = await import('../src/b3d/native-doc.js');
const doc = mod.nativeToViewerModel(buf, { fileName: 'x' });
// Обойти готовую модель нельзя — нужны записи; печатаем то, что есть в модели.
const out = [];
(function w(n) {
  if (n.type === 'fastener' && out.length < 2) out.push(n);
  for (const c2 of n.children || []) w(c2);
})(doc.model.root);
console.log('модель построена, узлов-крепежей:', out.length);
console.log('свойства крепежа:', Object.keys(out[0] || {}).join(','));
console.log('fast:', JSON.stringify((out[0] || {}).fast || {}).slice(0, 400));
