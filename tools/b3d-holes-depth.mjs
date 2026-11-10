// tools/b3d-holes-depth.mjs — сверка ГЛУБИНЫ отверстий с эталонным model.xml.
//
// Ключ сверки в b3d-holes-diff.mjs (x,y,d) глубину НЕ проверяет — а именно
// глубина отверстия определяет геометрию DXF (прямоугольник TSV) и слой
// («D8_35MM_TSV»). Этот инструмент сверяет depth по каждому совпавшему
// отверстию и печатает расхождения с их параметрами.
//
// Запуск:
//   node tools/b3d-holes-depth.mjs <file.b3d> [--limit N] [--dz 0] [--all]
//   node tools/b3d-holes-depth.mjs --corpus          # весь корпус с эталонами
//
// Эталон берётся рядом с .b3d: <basename>.model.xml в каталоге корпуса.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));

const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const argv = process.argv.slice(2);
const CORPUS = argv.includes('--corpus');
const LIMIT = Number(argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : 40);
const DZ = argv.includes('--dz') ? Number(argv[argv.indexOf('--dz') + 1]) : null;
const ALL = argv.includes('--all');            // печатать и совпавшие по глубине
const file = CORPUS ? '' : argv[0];

const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const hkey = (h) => `${Number(h.x).toFixed(1)},${Number(h.y).toFixed(1)},${Number(h.d ?? h.diameter).toFixed(1)}`;

/** Панели эталонного XML с их отверстиями. */
function refPanels(file) {
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(path.join(DIR, path.basename(file, '.b3d') + '.model.xml')));
  const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)].map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
  const out = [];
  const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) {
    let par = null;
    for (const n of nodeTags) if (n.at < pm.index && !n.self) par = n.a;
    const holes = [...pm[2].matchAll(/<h\b([^>]*)\/>/g)].map((h) => attrsOf(h[1]));
    out.push({ uid: par && par.uid, holes, attrs: attrsOf(pm[1]) });
  }
  return out;
}

function ourPanels(node, out = []) {
  if (!node) return out;
  if (node.type === 'panel') out.push(node);
  for (const ch of node.children || []) ourPanels(ch, out);
  return out;
}

async function compare(file) {
  const buf = fs.readFileSync(file);
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  const tree = parseRecords(payload);
  const model = toViewerModel(tree.roots);
  const ours = ourPanels(model.root);
  const refs = refPanels(file);

  let nTot = 0, nHit = 0, nDiff = 0, nNoPair = 0, shown = 0;
  const diffs = [];
  for (let i = 0; i < Math.min(ours.length, refs.length); i++) {
    const ourHoles = (ours[i].panel && ours[i].panel.holes) || [];
    const refHoles = refs[i].holes;
    const pool = ourHoles.slice();
    for (const rh of refHoles) {
      if (DZ !== null && Number(rh.dz) !== DZ) continue;
      nTot++;
      const k = hkey(rh);
      const idx = pool.findIndex((h) => hkey(h) === k);
      if (idx < 0) { nNoPair++; continue; }
      const oh = pool.splice(idx, 1)[0];
      const rd = Number(rh.depth), od = Number(oh.depth);
      const delta = od - rd;
      if (Math.abs(delta) < 1e-6) { nHit++; if (ALL && shown < LIMIT) { shown++; console.log(`OK   panel=${refs[i].uid} ${k} depth=${od} dz=${rh.dz}`); } continue; }
      nDiff++;
      if (shown < LIMIT) {
        shown++;
        diffs.push({ uid: refs[i].uid, k, our: od, ref: rd, delta, rh, oh });
      }
    }
  }
  for (const d of diffs) {
    console.log(`DIFF panel=${d.uid} ${d.k} наш depth=${d.our} эталон=${d.ref} Δ=${d.delta.toFixed(4)} ` +
      `dz=${d.rh.dz} dx=${d.rh.dx} dy=${d.rh.dy} z=${d.rh.z} fast=${d.rh.fast} наш x=${d.oh.x} y=${d.oh.y} z=${d.oh.z}`);
  }
  console.log(`\n${path.basename(file)}: отверстий ${nTot}; глубина совпала ${nHit}; расходится ${nDiff}; без пары ${nNoPair}`);
  return { nTot, nHit, nDiff, nNoPair };
}

if (CORPUS) {
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.b3d') && fs.existsSync(path.join(DIR, f.replace(/\.b3d$/, '.model.xml'))));
  let T = 0, H = 0, D = 0, N = 0;
  for (const f of files) {
    const r = await compare(path.join(DIR, f));
    T += r.nTot; H += r.nHit; D += r.nDiff; N += r.nNoPair;
  }
  console.log(`\nИТОГО по корпусу: отверстий ${T}; глубина совпала ${H} (${(100 * H / (T || 1)).toFixed(1)} %); расходится ${D}; без пары ${N}`);
} else {
  await compare(file);
}
