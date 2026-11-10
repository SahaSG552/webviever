// tools/b3d-drill-reach-sweep.mjs — перебор правил перпендикулярной присадки.
//
// Файл корпуса разбирается ОДИН раз, после чего для каждого варианта правил
// строится наша модель и сверяется с эталонным model.xml (по x,y,диаметру).
//
// Запуск: node tools/b3d-drill-reach-sweep.mjs [--dir DIR] [--only A,B] [--maxmb N] [--full]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));

const argv = process.argv.slice(2);
const arg = (name, dflt) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : dflt);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const ONLY = arg('--only', '') ? arg('--only', '').split(',').map((s) => s.trim().toLowerCase()) : null;

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

/** Прежнее правило (для контроля): деталь на грани входа, допуск 4 мм наружу. */
const legacyFace = (part, rel, dir, th, R) => {
  const dz = dir[2] > 0 ? 1 : -1;
  const z0 = dz > 0 ? 0 : th;
  const d = dz > 0 ? rel[2] - z0 : z0 - rel[2];
  if (d <= R.faceEpsIn && d >= -R.faceEpsOut) {
    const depth = Math.min(Math.abs(part.depth), th);
    if (depth > th + 0.01 || !(depth > 0.01)) return null;
    return { z: z0, dz, depth };
  }
  if (R.faceEpsFar) {
    const far = dz > 0 ? rel[2] - th : -rel[2];
    if (far > 0 && far <= R.faceEpsFar) {
      const depth = Math.min(Math.abs(part.depth), th);
      if (depth > th + 0.01 || !(depth > 0.01)) return null;
      return { z: z0, dz, depth };
    }
  }
  return null;
};

/**
 * Правило «грань входа = ближайшая к детали»: направление сверла задаётс
 * положением детали (снизу — вверх, сверху — вниз), а не знаком флага.
 */
const nearFace = (part, rel, dir, th, R) => {
  const owner = Math.abs(part.depth);
  const mode = part.mode ?? 0;
  const through = mode === 1;
  const relZ = rel[2];
  const eps = R.faceEpsIn;
  const dz = relZ <= th / 2 ? 1 : -1;        // сверло от детали В плиту
  const z0 = dz > 0 ? 0 : th;
  const toFace = Math.abs(relZ - z0);
  if (relZ > eps && relZ < th - eps && !through) return null;
  const len = owner - toFace;
  if (len < R.minReach - 1e-6) return null;
  const depth = through ? th : Math.min(len, th);
  if (!(depth > 0.01)) return null;
  return { z: z0, dz, depth };
};

/** Варианты правил: minReach — минимальная досягаемость, flip — разворот. */
const VARIANTS = [
  { name: 'старое epsOut=4', rules: { faceHole: legacyFace, faceEpsOut: 4, faceEpsIn: 0.25 } },
  { name: 'отрезок без зеркала', rules: { minReach: 0.9, flip: false, nearFace: false, mirrorMax: 0 } },
  { name: 'flip зеркало≤60', rules: { minReach: 0.9, flip: true, mirrorMax: 60, mirrorAcross: false } },
  { name: 'flip зеркало≤60 через', rules: { minReach: 0.9, flip: true, mirrorMax: 60, mirrorAcross: true } },
  { name: 'бок: старое', rules: { minReach: 0.9, flip: true, mirrorMax: 60, mirrorAcross: true, sideHole: null } },
  { name: 'бок: новое', rules: { minReach: 0.9, flip: true, mirrorMax: 60, mirrorAcross: true } },
  { name: 'бок: позади≤10', rules: { minReach: 0.9, flip: true, mirrorMax: 60, mirrorAcross: true, sideBehindMax: 10 } },
  { name: 'бок: позади≤30', rules: { minReach: 0.9, flip: true, mirrorMax: 60, mirrorAcross: true, sideBehindMax: 30 } },
  { name: 'бок: позади≤60', rules: { minReach: 0.9, flip: true, mirrorMax: 60, mirrorAcross: true, sideBehindMax: 60 } },
];

const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};

/** Панели эталона с отверстиями. */
function refPanels(xml) {
  const out = [];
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
    const holes = [...inner.matchAll(/<h\b([^>]*)\/>/g)].map((b) => attrsOf(b[1]));
    out.push({ uid: parentNodeAt(pm.index).uid || '', holes });
  }
  return out;
}

function ourPanels(node, acc = []) {
  if (node.panel) acc.push(node);
  for (const c of node.children || []) ourPanels(c, acc);
  return acc;
}

const hkey = (h) => `${Number(h.x).toFixed(1)},${Number(h.y).toFixed(1)},${Number(h.d).toFixed(1)}`;

const stats = VARIANTS.map(() => ({ hit: 0, miss: 0, spur: 0, ref: 0 }));
const perFile = new Map();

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

  for (let vi = 0; vi < VARIANTS.length; vi++) {
    const v = VARIANTS[vi];
    const ours = ourPanels(toViewerModel(roots, { drillRules: v.rules }).root);
    const n = Math.min(ours.length, refs.length);
    let hit = 0, miss = 0, spur = 0, refN = 0;
    for (let i = 0; i < n; i++) {
      const refH = new Map();
      for (const h of refs[i].holes) refH.set(hkey(h), h);
      const ourH = new Set((ours[i].panel.holes || []).map(hkey));
      for (const k of ourH) if (refH.has(k)) hit++; else spur++;
      for (const k of refH.keys()) if (!ourH.has(k)) miss++;
      refN += refH.size;
    }
    const s = stats[vi];
    s.hit += hit; s.miss += miss; s.spur += spur; s.ref += refN;
    const pf = perFile.get(base) || {};
    pf[v.name] = { hit, miss, spur };
    perFile.set(base, pf);
  }
  process.stdout.write('.');
}

console.log('\n=== ПЕРЕБОР ПРАВИЛ ПЕРПЕНДИКУЛЯРНОЙ ПРИСАДКИ ===');
console.log('вариант                             совпало  не найдено  лишних   полнота  точность');
VARIANTS.forEach((v, i) => {
  const s = stats[i];
  const total = s.hit + s.miss;
  const full = total ? ((s.hit / total) * 100).toFixed(2) : '—';
  const prec = (s.hit + s.spur) ? ((s.hit / (s.hit + s.spur)) * 100).toFixed(2) : '—';
  console.log(`${v.name.padEnd(32)} ${String(s.hit).padStart(7)} ${String(s.miss).padStart(11)} ${String(s.spur).padStart(8)}   ${String(full).padStart(6)}%  ${String(prec).padStart(6)}%`);
});

if (argv.includes('--full')) {
  console.log('\n=== ПОФАЙЛОВО (не найдено / лишних) ===');
  const names = VARIANTS.map((v) => v.name.trim().split(' ')[0]);
  for (const [base, pf] of perFile) {
    const parts = VARIANTS.map((v) => {
      const p = pf[v.name];
      return p ? `${p.miss}/${p.spur}` : '—';
    });
    console.log(`${base.padEnd(18)} ${parts.join('  ')}`);
  }
  console.log('варианты: ' + names.join(' | '));
}
