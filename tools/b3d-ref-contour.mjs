// tools/b3d-ref-contour.mjs — контур панели из эталонного model.xml.
//
// Запуск: node tools/b3d-ref-contour.mjs <file.model.xml> <panelUid>

import fs from 'node:fs';

const [file, uid] = process.argv.slice(2);
const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(file));
const tags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)].map((m) => ({ a: m[1], at: m.index, self: m[2] === '/' }));
const re = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
let m;
while ((m = re.exec(xml))) {
  let par = null;
  for (const t of tags) if (t.at < m.index && !t.self) par = t.a;
  const uidM = /uid="(\d+)"/.exec(par || '');
  if (!uidM || uidM[1] !== uid) continue;
  const head = m[2].split(/<(butts|cuts|plastics|holes|elastic)\b/)[0];
  const cm = /<contour\b([^>]*)>([\s\S]*?)<\/contour>/.exec(head);
  const elems = cm ? [...cm[2].matchAll(/<e\b([^>]*)\/>/g)].map((e) => e[1]) : [];
  console.log(`панель uid=${uid}: элементов контура ${elems.length}`);
  const xs = []; const ys = [];
  for (const e of elems) {
    const a = {};
    for (const at of e.matchAll(/([\w-]+)="([^"]*)"/g)) a[at[1]] = at[2];
    console.log('   ', JSON.stringify(a));
    for (const k of ['x1', 'y1', 'x2', 'y2', 'x', 'y', 'cx', 'cy']) if (a[k] !== undefined) { xs.push(+a[k]); ys.push(+a[k]); }
  }
  console.log('   габарит по координатам:', Math.min(...xs), '..', Math.max(...xs), ' / ', Math.min(...ys), '..', Math.max(...ys));
  break;
}
