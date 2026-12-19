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
const { serializeModel } = await import(pathToFileURL(path.join(PROJECT, 'src', 'modelxml.js')).href);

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
  // Текущее поведение движка (правила по умолчанию) — первый вариант, чтобы
  // сверка показывала состояние, а не только экспериментальные правила.
  { name: 'по умолчанию', rules: {} },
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
  // Map: panel key (name+pos) -> holes. Key by name+pos, NOT by index: panel
  // order in the viewer export differs from the Bazis reference, and index
  // matching reported false differences with identical drilling.
  const out = new Map();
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
    const pa = parentNodeAt(pm.index);
    const pos = String(pa.pos || '0;0;0').split(';').map(Number);
    out.set(pkey(pa.name, pos[0], pos[1], pos[2]), holes);
  }
  return out;
}

// Ключ панели: имя + позиция с округлением до 0.001 (как в эталоне Базиса).
// Без округления «16.499999999999996» не совпадало с «16.5» — панель
// выпадала из сверки, и её отверстия считались «не найденными».
const r3 = (v) => {
  const n = Math.round(Number(v) * 1000) / 1000;
  return n === 0 ? 0 : n;
};
const pkey = (name, x, y, z) => `${name || ''}@${r3(x)};${r3(y)};${r3(z)}`;

/**
 * Наши панели — из XML-выгрузки вьювера (тот же источник, что эталон):
 * сверка «выгрузка против выгрузки» не зависит от внутреннего представления
 * модели и от округления float в памяти.
 */
function ourPanelsFromXml(xml) {
  const out = new Map();
  for (const pm of xml.matchAll(/<node type="panel"([^>]*)>([\s\S]*?)<\/node>/g)) {
    const a = attrsOf(pm[1]);
    const holes = [...pm[2].matchAll(/<h\b([^>]*)\/>/g)].map((b) => attrsOf(b[1]));
    const pos = String(a.pos || '0;0;0').split(';').map(Number);
    out.set(pkey(a.name, pos[0], pos[1], pos[2]), holes);
  }
  return out;
}

// Допуск по координате отверстия, мм: у Базиса координаты записаны с
// точностью 0.001, у нас — полная точность float. Сравнение по ключу
// «округлённое число» ловило границы вида 40.0499999 vs 40.05 и давало
// «нет такого отверстия / лишнее» при полном совпадении геометрии.
const HOLE_TOL = 0.05;

/** Диаметры отверстия (с допуском 0.05 мм) — для группировки. */
const holeD = (h) => Math.round(Number(h.d) * 20) / 20;

/** Есть ли в списке отверстие, совпадающее с h по координатам и диаметру. */
function holeNear(list, h, used) {
  const d = holeD(h);
  const dz = Number(h.dz);
  for (const r of list) {
    // Одно отверстие эталона сопоставляется ОДНОМУ нашему: два отверстия с
    // одинаковыми x,y,z (разный fast) иначе спаривались друг с другом, и
    // второе «не находилось».
    if (used && used.has(r)) continue;
    if (holeD(r) !== d) continue;
    if (Math.abs(Number(r.x) - Number(h.x)) > HOLE_TOL) continue;
    if (Math.abs(Number(r.y) - Number(h.y)) > HOLE_TOL) continue;
    // z и знак направления — тоже: два отверстия с одинаковыми x,y (с двух
    // граней панели) иначе спаривались друг с другом.
    if (Math.abs(Number(r.z) - Number(h.z)) > HOLE_TOL) continue;
    if (dz !== 0 && Number(r.dz) !== 0 && Math.sign(Number(r.dz)) !== Math.sign(dz)) continue;
    return r;
  }
  return null;
}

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
    const ours = ourPanelsFromXml(serializeModel(toViewerModel(roots, { drillRules: v.rules })));
    let hit = 0, miss = 0, spur = 0, refN = 0;
    for (const [key, refHoles] of refs) {
      const ourHoles = ours.get(key) || [];
      const used = new Set();
      for (const h of ourHoles) {
        const r = holeNear(refHoles, h, used);
        if (r) { hit++; used.add(r); } else spur++;
      }
      for (const r of refHoles) if (!used.has(r)) miss++;
      refN += refHoles.length;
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
