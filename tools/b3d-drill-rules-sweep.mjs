// tools/b3d-drill-rules-sweep.mjs — перебор правил движка сверления по корпусу.
//
// Каждый набор правил прогоняется по всем файлам корпуса и сравнивается с
// эталоном (ключ отверстия — x,y,диаметр). Печатает полноту/точность и
// раскладку «не найдено / лишние» по файлам.
//
// Запуск: node tools/b3d-drill-rules-sweep.mjs [--only a,b] [--maxmb N] [--set base|far|mode|all]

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
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const ONLY = arg('--only', '') ? arg('--only', '').split(',').map((s) => s.trim().toLowerCase()) : null;
const SET = arg('--set', 'all');

/** Наборы правил: подписи → переопределения DEFAULT_DRILL_RULES. */
const SETS = {
  base: {},
  reach02: { minReach: 0.2 },
  reach05: { minReach: 0.5 },
  reach09: { minReach: 0.9 },
  reach10: { minReach: 1.0 },
  reach15: { minReach: 1.5 },
  in005: { minReach: 0.9, faceEpsIn: 0.05 },
  in050: { minReach: 0.9, faceEpsIn: 0.5 },
  noclip: { minReach: 0.9, clipDepth: false },
  flip: { minReach: 0.9, flip: true, mirrorMax: 60 },
  flip20: { minReach: 0.9, flip: true, mirrorMax: 20 },
  flip150: { minReach: 0.9, flip: true, mirrorMax: 150 },
  mode1: { minReach: 0.9, modeMin: 1 },
  mode2: { minReach: 0.9, modeMin: 2 },
  side1: { minReach: 0.9, sideModeMin: 1 },
  side2: { minReach: 0.9, sideModeMin: 2 },
  edge: { minReach: 0.9, sideOnEdge: true },
  edge2: { minReach: 0.9, sideOnEdge: true, sideEdgeEps: 2 },
};
const KEYS = SET === 'all' ? Object.keys(SETS) : SET.split(',');

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

function refPanels(xml) {
  const out = [];
  const attrsOf = (s) => {
    const o = {};
    for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
    return o;
  };
  const parentNodeAt = (pos) => {
    let best = null;
    const re = /<node\b([^>]*?)(\/?)>/g;
    let m;
    while ((m = re.exec(xml)) && m.index < pos) {
      if (m[2] === '/') continue;
      best = attrsOf(m[1]);
    }
    return best || {};
  };
  const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) {
    const inner = pm[2];
    const holes = [...inner.matchAll(/<h\b([^>]*)\/>/g)].map((h) => attrsOf(h[1]));
    const par = parentNodeAt(pm.index);
    out.push({ uid: par.uid || '', holes });
  }
  return out;
}

function ourPanels(node, acc = []) {
  if (node.panel) acc.push(node);
  for (const c of node.children || []) ourPanels(c, acc);
  return acc;
}

const hkey = (h) => `${Number(h.x).toFixed(1)},${Number(h.y).toFixed(1)},${Number(h.d).toFixed(1)}`;

const stat = new Map();
for (const k of KEYS) stat.set(k, { hit: 0, miss: 0, spur: 0, perFile: new Map() });

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  const buf = new Uint8Array(fs.readFileSync(file));
  let roots;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch (e) { console.log(`!! ${base}: ${e.message}`); continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const refs = refPanels(xml);

  for (const key of KEYS) {
    const rules = SETS[key];
    const ours = ourPanels(toViewerModel(roots, { drillRules: rules }).root);
    const s = stat.get(key);
    const n = Math.min(ours.length, refs.length);
    let hit = 0; let miss = 0; let spur = 0;
    for (let i = 0; i < n; i++) {
      const ourHoles = (ours[i].panel && ours[i].panel.holes) || [];
      const refH = new Map(refs[i].holes.map((h) => [hkey(h), h]));
      const ourSet = new Set(ourHoles.map(hkey));
      for (const k of ourSet) if (refH.has(k)) hit++; else spur++;
      for (const k of refH.keys()) if (!ourSet.has(k)) miss++;
    }
    s.hit += hit; s.miss += miss; s.spur += spur;
    s.perFile.set(base, { hit, miss, spur });
  }
  process.stderr.write(`  ${base} готово\n`);
}

for (const key of KEYS) {
  const s = stat.get(key);
  const tot = s.hit + s.miss;
  const out = s.hit + s.spur;
  console.log(`\n=== ${key} ${JSON.stringify(SETS[key])}`);
  console.log(`   совпало ${s.hit}  не найдено ${s.miss}  лишних ${s.spur}`
    + `   полнота ${tot ? (100 * s.hit / tot).toFixed(1) : 0} %  точность ${out ? (100 * s.hit / out).toFixed(1) : 0} %`);
  const bad = [...s.perFile.entries()].filter(([, v]) => v.miss || v.spur);
  for (const [f, v] of bad) console.log(`     ${f}: нет ${v.miss} лишних ${v.spur}`);
}
