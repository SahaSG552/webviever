// Инструмент: детали операций и кромок панели из выгрузки БАЗИС (.model.xml).
// Показывает сырые атрибуты: торцевые сверления, кромки (butts), пазы (prof/traj).
//
// node tools/xml-ops-detail.mjs <file.model.xml> [panelIndex] [--holes N] [--cuts N]
import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const file = args[0];
if (!file) { console.error('usage: node tools/xml-ops-detail.mjs <file.model.xml> [panelIndex]'); process.exit(1); }

function flag(name, def) {
  const i = args.indexOf('--' + name);
  return i >= 0 ? Number(args[i + 1]) : def;
}

const buf = readFileSync(file);
let text;
if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) text = buf.toString('utf8').slice(3);
else text = buf.toString('latin1'); // windows-1251 грузим как latin1, потом перекодируем
// перекодировка latin1 → windows-1251 (для кириллицы)
const cp1251 = Buffer.from(text, 'latin1');
text = new TextDecoder('windows-1251').decode(cp1251);

const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
const panels = [];
let m;
while ((m = panelRe.exec(text))) {
  const attrs = {};
  const attrRe = /(\w+)="([^"]*)"/g;
  let a;
  while ((a = attrRe.exec(m[1]))) attrs[a[1]] = a[2];
  panels.push({ attrs, body: m[2] });
}

const idx = Number(args[2] ?? 0);
const p = panels[idx];
if (!p) { console.error('панелей в файле:', panels.length); process.exit(1); }
console.log('=== панель', idx, '===', JSON.stringify(p.attrs));

const holes = [...p.body.matchAll(/<h\s([^>]*)\/>/g)].map(x => {
  const o = {};
  const r = /(\w+)="([^"]*)"/g; let y;
  while ((y = r.exec(x[1]))) o[y[1]] = y[2];
  return o;
});
const endHoles = holes.filter(h => Math.abs(Number(h.dz || 0)) < 1e-6);
const vertHoles = holes.filter(h => Math.abs(Number(h.dz || 0)) > 1e-6);
console.log('отверстий:', holes.length, '| вертикальных:', vertHoles.length, '| торцевых (dz=0):', endHoles.length);
console.log('пример вертикального:', JSON.stringify(vertHoles[0] || null));
console.log('пример торцевых:', JSON.stringify(endHoles.slice(0, 4), null, 1));

const butts = [...p.body.matchAll(/<butt\s([^>]*)\/>/g)].map(x => {
  const o = {};
  const r = /(\w+)="([^"]*)"/g; let y;
  while ((y = r.exec(x[1]))) o[y[1]] = y[2];
  return o;
});
console.log('кромок (butt):', butts.length);
console.log(JSON.stringify(butts.slice(0, 12), null, 1));

const plastics = [...p.body.matchAll(/<plastic\s([^>]*)\/>/g)].map(x => x[1]);
console.log('пласти (plastic):', plastics.length, JSON.stringify(plastics.slice(0, 6)));

// контур: индексы элементов, чтобы сопоставить butt.elem
const contour = p.body.match(/<contour[^>]*>([\s\S]*?)<\/contour>/);
if (contour) {
  const es = [...contour[1].matchAll(/<e\s([^>]*)\/>/g)].map(x => {
    const o = {};
    const r = /(\w+)="([^"]*)"/g; let y;
    while ((y = r.exec(x[1]))) o[y[1]] = y[2];
    return o;
  });
  console.log('элементов контура:', es.length);
  for (const b of butts.slice(0, 12)) {
    const e = es[Number(b.elem)];
    console.log('  butt elem=' + b.elem, '→', e ? (e.t + ' ' + (e.p1 || '') + '→' + (e.p2 || '') + (e.c ? ' c=' + e.c : '')) : 'нет элемента');
  }
}

// пазы
const cuts = [...p.body.matchAll(/<cut\s([^>]*)>([\s\S]*?)<\/cut>/g)].map(x => {
  const o = {};
  const r = /(\w+)="([^"]*)"/g; let y;
  while ((y = r.exec(x[1]))) o[y[1]] = y[2];
  o.hasTraj = /<traj/.test(x[2]);
  o.hasProf = /<prof/.test(x[2]);
  const prof = x[2].match(/<prof[^>]*>([\s\S]*?)<\/prof>/);
  o.profBody = prof ? prof[1].slice(0, 400) : null;
  const traj = x[2].match(/<traj[^>]*>([\s\S]*?)<\/traj>/);
  o.trajBody = traj ? traj[1].slice(0, 400) : null;
  return o;
});
console.log('пазов:', cuts.length);
for (const c of cuts.slice(0, flag('cuts', 4))) {
  console.log('  cut', JSON.stringify({ ...c, profBody: undefined, trajBody: undefined }));
  if (c.profBody) console.log('    prof:', c.profBody.replace(/\s+/g, ' ').slice(0, 260));
  if (c.trajBody) console.log('    traj:', c.trajBody.replace(/\s+/g, ' ').slice(0, 260));
}
