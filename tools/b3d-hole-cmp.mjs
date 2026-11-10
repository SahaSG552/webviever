// tools/b3d-hole-cmp.mjs — пофайловая сверка отверстий по ПОЛНОМУ набору полей.
//
// Ключ сравнения: (x, y, диаметр) — как в b3d-panels-cmp, — плюс отдельно
// разбирается расхождение по depth/dz: сколько отверстий совпало позицией,
// но отличается глубиной, и на сколько.
//
// Запуск: node --max-old-space-size=6144 tools/b3d-hole-cmp.mjs [--maxmb 200] [--dir <папка>]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));

const argv = process.argv.slice(2);
const DIR = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1]
  : 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const MAXMB = Number((argv.includes('--maxmb') ? argv[argv.indexOf('--maxmb') + 1] : 200));
const FULL = argv.includes('--full');

const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const key = (h) => `${Number(h.x).toFixed(1)},${Number(h.y).toFixed(1)},${Number(h.d).toFixed(1)}`;

function refPanels(xml) {
  const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)]
    .map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
  const out = [];
  const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) {
    let par = null;
    for (const n of nodeTags) if (n.at < pm.index && !n.self) par = n.a;
    const holes = [...pm[2].matchAll(/<h\b([^>]*)\/>/g)].map((h) => attrsOf(h[1]));
    out.push({ uid: par && par.uid, holes });
  }
  return out;
}
function ourPanels(node, out = []) {
  if (!node) return out;
  if (node.type === 'panel') out.push(node);
  for (const ch of node.children || []) ourPanels(ch, out);
  return out;
}

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d')).sort();
let tRef = 0; let tHit = 0; let tMiss = 0; let tSpur = 0;
let tDepthDiff = 0; let tDzDiff = 0;
const depthKinds = new Map();

for (const f of files) {
  const xmlPath = path.join(DIR, f.replace(/\.b3d$/i, '.model.xml'));
  if (!fs.existsSync(xmlPath)) continue;
  const st = fs.statSync(path.join(DIR, f));
  if (st.size / 1048576 > MAXMB) continue;
  const buf = fs.readFileSync(path.join(DIR, f));
  let roots;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch (e) { console.log(`${f}: ошибка чтения`); continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(xmlPath));
  const refs = refPanels(xml);
  const ours = ourPanels(toViewerModel(roots).root);
  const n = Math.min(ours.length, refs.length);
  let fRef = 0; let fHit = 0; let fMiss = 0; let fSpur = 0; let fDepth = 0; let fDz = 0;
  for (let i = 0; i < n; i++) {
    const ourHoles = (ours[i].panel && ours[i].panel.holes) || [];
    const refH = new Map(refs[i].holes.map((h) => [key(h), h]));
    const ourMap = new Map(ourHoles.map((h) => [key(h), h]));
    fRef += refs[i].holes.length;
    for (const [k, h] of ourMap) {
      if (!refH.has(k)) { fSpur++; continue; }
      fHit++;
      const r = refH.get(k);
      const dd = Math.abs(Number(h.depth) - Number(r.depth));
      if (dd > 0.01) {
        fDepth++;
        const dk = `dz=${r.dz} наш depth=${h.depth} эталон=${r.depth} Δ=${(Number(h.depth) - Number(r.depth)).toFixed(3)}`;
        depthKinds.set(dk, (depthKinds.get(dk) || 0) + 1);
        if (FULL) {
          console.log(`  depth ${f}: панель uid=${refs[i].uid} наш=(${h.x},${h.y},${h.z}) d=${h.d} dz=${h.dz}`
            + ` depth=${h.depth} | эталон=(${r.x},${r.y},${r.z}) d=${r.d} dz=${r.dz} depth=${r.depth} fast=${r.fast}`);
        }
      }
      if (Math.abs(Number(h.dz) - Number(r.dz)) > 0.01) fDz++;
    }
    for (const k of refH.keys()) if (!ourMap.has(k)) fMiss++;
  }
  tRef += fRef; tHit += fHit; tMiss += fMiss; tSpur += fSpur; tDepthDiff += fDepth; tDzDiff += fDz;
  if (fRef) {
    console.log(`${f}: отверстий ${fRef} → совпало ${fHit} (позиция+диаметр), нет ${fMiss}, лишних ${fSpur}` +
      `; расхождение depth ${fDepth}, dz ${fDz}`);
  }
}
console.log(`\nИТОГО: эталон ${tRef}; совпало ${tHit}; не найдено ${tMiss}; лишних ${tSpur}; ` +
  `расхождение depth ${tDepthDiff}, dz ${tDzDiff}`);
console.log('\nрасхождения depth (чаще):');
for (const [k, v] of [...depthKinds.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)) {
  console.log(`  ×${v}  ${k}`);
}
