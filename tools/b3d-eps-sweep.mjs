// tools/b3d-eps-sweep.mjs — перебор допусков перпендикулярной присадки.
//
// minReach  — минимальная ДОСЯГАЕМОСТЬ сверла (сверло должно дойти до материала);
// faceEpsIn — насколько деталь может стоять ВНУТРИ грани (сверло начинается
//             в материале — Базис такое не сверлит).
//
// Запуск: node tools/b3d-eps-sweep.mjs [--dir <каталог>] [--only A,B]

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
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const ONLY = arg('--only', '') ? arg('--only', '').split(',').map((s) => s.trim().toLowerCase()) : null;

const VARIANTS = [
  { reach: 0.2, in: 0.25 },
  { reach: 0.5, in: 0.25 },
  { reach: 0.9, in: 0.25 },
  { reach: 1.0, in: 0.25 },
  { reach: 0.9, in: 0.05 },
  { reach: 1.5, in: 0.25 },
  { reach: 2.0, in: 0.05 },
];
const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const hkey = (h) => `${Number(h.x).toFixed(1)},${Number(h.y).toFixed(1)},${Number(h.d).toFixed(1)}`;

function refPanels(xml) {
  const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)].map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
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

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d')).sort()
  .filter((f) => !ONLY || ONLY.includes(f.toLowerCase().replace(/\.b3d$/, '')));
const totals = new Map();
for (const v of VARIANTS) totals.set(`${v.reach}/${v.in}`, { hit: 0, miss: 0, spur: 0 });

for (const f of files) {
  const xmlPath = path.join(DIR, f.replace(/\.b3d$/i, '.model.xml'));
  if (!fs.existsSync(xmlPath)) continue;
  const buf = fs.readFileSync(path.join(DIR, f));
  let roots;
  try {
    const c = parseContainer(buf);
    roots = parseRecords(await inflatePayload(buf, c.payloadStart, c.payloadEnd)).roots;
  } catch (e) { console.log(`${f}: ошибка чтения`); continue; }
  const refs = refPanels(new TextDecoder('windows-1251').decode(fs.readFileSync(xmlPath)));
  const line = [];
  for (const v of VARIANTS) {
    const ours = ourPanels(toViewerModel(roots, { drillRules: { minReach: v.reach, faceEpsIn: v.in } }).root);
    const t = totals.get(`${v.reach}/${v.in}`);
    const n = Math.min(ours.length, refs.length);
    for (let i = 0; i < n; i++) {
      const ourHoles = (ours[i].panel && ours[i].panel.holes) || [];
      const refH = new Map(refs[i].holes.map((h) => [hkey(h), h]));
      const ourH = new Set(ourHoles.map(hkey));
      for (const k of ourH) { if (refH.has(k)) t.hit++; else t.spur++; }
      for (const k of refH.keys()) if (!ourH.has(k)) t.miss++;
    }
    line.push(`reach=${v.reach} in=${v.in}: ${t.hit}/${t.hit + t.miss} лишних ${t.spur}`);
  }
  console.log(`${f}\n   ${line.join('\n   ')}`);
}

console.log('\n=== ИТОГО ПО КОРПУСУ ===');
for (const v of VARIANTS) {
  const t = totals.get(`${v.reach}/${v.in}`);
  console.log(`reach=${v.reach} in=${v.in}: полнота ${Math.round((t.hit / (t.hit + t.miss)) * 1000) / 10} %, ` +
    `точность ${Math.round((t.hit / (t.hit + t.spur)) * 1000) / 10} %, не найдено ${t.miss}, лишних ${t.spur}`);
}
