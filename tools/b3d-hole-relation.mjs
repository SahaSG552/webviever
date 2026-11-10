// tools/b3d-hole-relation.mjs — КОРПУСНАЯ сверка «деталь формы → запись отверстия».
//
// Связь геометрическая (как в движке сверления): деталь крепежа относится к
// той панели, в контур которой попадает её проекция. Для каждого
// engine-отверстия эталона ищется породившая его деталь (совпадение по XY,
// диаметру и знаку сверла) и печатается СВЯЗЬ:
//   • деталь: положение по толщине (relZ), положение точки крепления (relZ0),
//     знак направления (dz), глубина сверления (owner), радиус (r);
//   • отверстие эталона: точка входа (z), направление (dz), глубина (depth),
//     режим (mode).
//
// Вторая таблица — детали, которые отверстия НЕ дали: именно она отделяет
// «сверлить» от «не сверлить».
//
// Запуск: node tools/b3d-hole-relation.mjs [--dir DIR] [--only a,b] [--examples N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { collectModel, drillDirOf } = await import(mod('adapter.js'));
const { quatRot, quatConj, contourPolygon, pointInPolygon } = await import(mod('xform.js'));
const { chainElems, contourArea } = await import(pathToFileURL(path.join(PROJECT, 'src', 'contour.js')).href);

const argv = process.argv.slice(2);
const arg = (name, dflt) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : dflt);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const ONLY = arg('--only', '');
const EXAMPLES = Number(arg('--examples', 4));

const EPS_XY = 0.6;
const EPS_D = 0.15;

/** Положение по толщине панели. */
function zBucket(v, th) {
  if (v < -0.5) return 'below';
  if (v <= 0.5) return 'bot';
  if (v < th - 0.5) return 'inside';
  if (v <= th + 0.5) return 'top';
  return 'above';
}

/** Положение точки входа отверстия. */
function entryBucket(z, th) {
  if (Math.abs(z) <= 0.5) return 'bot';
  if (Math.abs(z - th) <= 0.5) return 'top';
  if (Math.abs(z - th / 2) <= 0.75) return 'mid';
  return 'other';
}

/** Глубина отверстия относительно owner и толщины панели. */
function depthBucket(depth, owner, th) {
  const d = Math.abs(depth);
  const o = Math.abs(owner);
  if (Math.abs(d - o) <= 0.6) return 'owner';
  if (Math.abs(d - th) <= 0.6) return 'th';
  if (d < o - 0.6 && Math.abs(d - th) <= 0.6) return 'owner→th';
  if (d > o + 0.6) return '>owner';
  return 'other';
}

const files = fs.readdirSync(DIR)
  .filter((f) => f.endsWith('.b3d') && fs.existsSync(path.join(DIR, f.replace(/\.b3d$/, '.model.xml'))))
  .filter((f) => !ONLY || ONLY.split(',').some((k) => f.toLowerCase().includes(k.toLowerCase())))
  .sort();

const table = new Map();          // отверстия есть: relPos × dz
const table0 = new Map();         // отверстия есть: relPos0 (точка крепления) × dz
const noHole = new Map();         // отверстий нет: relPos × dz
const examples = new Map();
const examples0 = new Map();

let nHoles = 0; let nMatched = 0; let nAmb = 0; let nNo = 0; let nNoHole = 0;

const bump = (map, key, rk, n = 1) => {
  if (!map.has(key)) map.set(key, new Map());
  const row = map.get(key);
  row.set(rk, (row.get(rk) || 0) + n);
};
const pushEx = (map, key, text) => {
  if (!map.has(key)) map.set(key, []);
  const a = map.get(key);
  if (a.length < EXAMPLES) a.push(text);
};

for (const f of files) {
  const buf = fs.readFileSync(path.join(DIR, f));
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  const roots = parseRecords(payload).roots;
  const { panelList, fastParts } = collectModel(roots);

  // панели в порядке pre-order (как в эталоне)
  const panels = panelList.slice().sort((a, b) => a.pre - b.pre);

  // эталон: панели в порядке документа + их engine-отверстия
  const xml = new TextDecoder('windows-1251').decode(
    fs.readFileSync(path.join(DIR, f.replace(/\.b3d$/, '.model.xml'))));
  const attrsOf = (s) => {
    const o = {};
    for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
    return o;
  };
  const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)].map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
  const refs = [];
  {
    const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
    let pm;
    while ((pm = panelRe.exec(xml))) {
      let par = null;
      for (const n of nodeTags) if (n.at < pm.index && !n.self) par = n.a;
      const holes = [...pm[2].matchAll(/<h\b([^>]*)\/>/g)]
        .map((h) => attrsOf(h[1]))
        .filter((h) => (h.src || 'engine') === 'engine');
      refs.push({ uid: par && par.uid, holes });
    }
  }

  // детали крепежа — по всем панелям (геометрическая привязка)
  const nP = Math.min(panels.length, refs.length);
  const P = [];
  for (let i = 0; i < nP; i++) {
    const pl = panels[i];
    const elems = (pl.node.panel.contour && pl.node.panel.contour.elems) || [];
    P.push({
      th: Math.abs(pl.node.panel.thickness || 16),
      inv: quatConj(pl.q),
      p: pl.p,
      poly: contourPolygon({ chains: chainElems(elems) }, contourArea),
      uid: refs[i].uid,
      holes: refs[i].holes,
      local: [],
    });
  }
  // детали → панели
  for (const fp of fastParts) {
    for (let i = 0; i < nP; i++) {
      const pn = P[i];
      const rel = quatRot(pn.inv, fp.p.map((v, k) => v - pn.p[k]));
      if (pn.poly && !pointInPolygon(pn.poly, rel[0], rel[1])) continue;
      const rel0 = fp.p0 ? quatRot(pn.inv, fp.p0.map((v, k) => v - pn.p[k])) : null;
      const dir = drillDirOf(fp, pn.inv);
      const dz = dir ? Math.round(dir[2] * 1000) / 1000 : 0;
      const side = dir ? (Math.abs(dz) < 0.1 ? 'side' : 'vert') : 'none';
      pn.local.push({ rel, rel0, dir, dz, side, r: fp.part.r, owner: fp.part.depth, mode: fp.part.mode, uid: fp.uid, key: fp });
    }
  }

  const matched = new Set();     // детали, давшие отверстие (хотя бы в одной панели)
  for (let i = 0; i < nP; i++) {
    const pn = P[i];
    const th = pn.th;
    const hkey = (h) => `${Number(h.x).toFixed(1)},${Number(h.y).toFixed(1)},${Number(h.d).toFixed(1)}`;
    const refKeys = new Set(pn.holes.map(hkey));

    for (const h of pn.holes) {
      nHoles++;
      const hx = Number(h.x); const hy = Number(h.y); const hd = Number(h.d);
      const hdz = Number(h.dz);
      let cands = pn.local.filter((d) => Math.abs(d.rel[0] - hx) <= EPS_XY
        && Math.abs(d.rel[1] - hy) <= EPS_XY
        && Math.abs(2 * d.r - hd) <= EPS_D);
      // уточнение по знаку сверла: у формы бывают «зеркальные» пары деталей
      const byDz = cands.filter((d) => (Math.abs(d.dz) > 0.5) === (Math.abs(hdz) > 0.5)
        && (Math.abs(d.dz) < 0.5 || Math.sign(d.dz) === Math.sign(hdz)));
      if (byDz.length) cands = byDz;
      if (!cands.length) { nNo++; continue; }
      const sig = new Set(cands.map((d) => `${zBucket(d.rel[2], th)}|${d.dz}|${d.side}|${d.owner}|${d.r}`));
      if (sig.size > 1) { nAmb++; continue; }
      nMatched++;
      const d = cands[0];
      matched.add(d.key);
      const key = `${zBucket(d.rel[2], th)} × dz=${d.dz > 0 ? '+1' : d.dz < 0 ? '-1' : '0'} × mode=${d.mode} (${d.side})`;
      const rk = `вход=${entryBucket(Number(h.z), th)} глубина=${depthBucket(Number(h.depth), d.owner, th)} mode=${h.mode ?? '?'}`;
      bump(table, key, rk);
      pushEx(examples, key, `    ${f} uid=${pn.uid} relZ=${d.rel[2].toFixed(2)} owner=${d.owner} r=${d.r}`
        + ` → z=${h.z} dz=${h.dz} depth=${h.depth} mode=${h.mode}`);
      if (d.rel0) {
        const key0 = `${zBucket(d.rel0[2], th)} × dz=${d.dz > 0 ? '+1' : d.dz < 0 ? '-1' : '0'} (точка крепления)`;
        bump(table0, key0, rk);
        pushEx(examples0, key0, `    ${f} uid=${pn.uid} relZ=${d.rel[2].toFixed(2)} relZ0=${d.rel0[2].toFixed(2)}`
          + ` owner=${d.owner} → z=${h.z} dz=${h.dz} depth=${h.depth} mode=${h.mode}`);
      }
    }

    // детали этой панели, не давшие отверстия НИ В ОДНОЙ панели
    for (const d of pn.local) {
      if (matched.has(d.key)) continue;
      // только детали крепежа, стоящего рядом с панелью (иначе — шум)
      if (Math.abs(d.rel[2]) > 60) continue;
      if (d.rel0 && Math.abs(d.rel0[2]) > 60) continue;
      nNoHole++;
      const key = `${zBucket(d.rel[2], th)} × dz=${d.dz > 0 ? '+1' : d.dz < 0 ? '-1' : '0'} × mode=${d.mode} (${d.side})`;
      bump(noHole, key, `owner=${d.owner} r=${d.r}`);
    }
  }
}

const dump = (title, map, exMap) => {
  console.log(`\n===== ${title} =====`);
  for (const [key, row] of [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    console.log(`${key}`);
    for (const [rk, n] of [...row.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)) console.log(`    ${rk.padEnd(48)} ×${n}`);
    for (const ex of (exMap && exMap.get(key)) || []) console.log(ex);
  }
};

console.log(`отверстий эталона ${nHoles}; сопоставлено ${nMatched}; неоднозначно ${nAmb}; без детали ${nNo};`
  + ` деталей без отверстия ${nNoHole}`);
dump('ОТВЕРСТИЯ ЕСТЬ — по положению ДЕТАЛИ', table, examples);
dump('ОТВЕРСТИЯ ЕСТЬ — по положению ТОЧКИ КРЕПЛЕНИЯ', table0, examples0);
dump('ОТВЕРСТИЙ НЕТ', noHole, null);
