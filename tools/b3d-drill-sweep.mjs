// tools/b3d-drill-sweep.mjs — перебор вариантов правил движка сверления.
//
// Гоняет ПРОДАКШН-код (toViewerModel с opts.drillRules) по корпусу и для
// каждого варианта правил считает полноту/точность отверстий (сравнение
// по (x, y, диаметр), как в b3d-panels-cmp.mjs).
//
// Варианты:
//   entry: fwd  — первое пересечение луча с контуром по ходу сверла;
//          trans — пересечение «снаружи→внутрь» (последнее против хода);
//          none  — без боковых отверстий (только перпендикулярные);
//   depth: owner — глубина = Owner;
//          ownerMinus — Owner − расстояние от детали до точки входа.
//
// Запуск: node --max-old-space-size=6144 tools/b3d-drill-sweep.mjs [--dir <каталог>]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));
const { linePolygon, pointInPolygon } = await import(mod('xform.js'));

const argv = process.argv.slice(2);
const DIR = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1]
  : 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';

const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const hkey = (h) => `${Number(h.x).toFixed(1)},${Number(h.y).toFixed(1)},${Number(h.d).toFixed(1)}`;

/** Панели эталона в порядке дерева. */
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

// --- варианты правил ---
const entryFwd = (poly, rel, dir) => {
  const hits = linePolygon(poly, rel[0], rel[1], dir[0], dir[1]);
  for (const h of hits) if (h.t >= -0.5) return h;
  return null;
};
const entryTrans = (poly, rel, dir) => {
  const hits = linePolygon(poly, rel[0], rel[1], dir[0], dir[1]);
  if (!hits.length) return null;
  const EPS = 0.05;
  const isEntry = (h) =>
    !pointInPolygon(poly, h.x - EPS * dir[0], h.y - EPS * dir[1]) &&
    pointInPolygon(poly, h.x + EPS * dir[0], h.y + EPS * dir[1]);
  for (const h of hits) if (isEntry(h)) return h;
  for (let i = hits.length - 1; i >= 0; i--) if (isEntry(hits[i])) return hits[i];
  return null;
};
// глубина: Owner минус путь сверла до точки входа
const dOwner = (o) => Math.abs(o);
const dOwnerMinus = (o, entry, rel) => Math.abs(o) - Math.hypot(entry.x - rel[0], entry.y - rel[1]);
// глубина: Owner, обрезанная по дальней грани панели вдоль луча сверла
const dOwnerFar = (o, entry, rel, dir, poly) => {
  const owner = Math.abs(o);
  const hits = linePolygon(poly, entry.x, entry.y, dir[0], dir[1]).filter((h) => h.t > 0.01);
  const far = hits.length ? hits[hits.length - 1].t : Infinity;
  return Math.min(owner, far);
};
const VARIANTS = [
  { name: 'entry=trans depth=owner', entry: entryTrans, depth: dOwner },
  { name: 'entry=trans depth=owner−вход', entry: entryTrans, depth: dOwnerMinus },
  {
    name: 'entry=trans depth=min(owner, край)',
    entry: entryTrans,
    depth: (o, entry, rel, dir, poly) => dOwnerFar(o, entry, rel, dir, poly),
  },
  {
    name: 'entry=trans depth=min(owner−вход, край)',
    entry: entryTrans,
    depth: (o, entry, rel, dir, poly) => {
      const v = dOwnerMinus(o, entry, rel);
      const hits = linePolygon(poly, entry.x, entry.y, dir[0], dir[1]).filter((h) => h.t > 0.01);
      const far = hits.length ? hits[hits.length - 1].t : Infinity;
      return Math.min(v, far);
    },
  },
  { name: 'entry=fwd  depth=owner', entry: entryFwd, depth: dOwner },
  {
    name: 'entry=fwd  depth=min(owner, край)',
    entry: entryFwd,
    depth: (o, entry, rel, dir, poly) => dOwnerFar(o, entry, rel, dir, poly),
  },
];

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d')).sort();
const totals = new Map();
for (const v of VARIANTS) totals.set(v.name, { ref: 0, hit: 0, miss: 0, spur: 0 });

for (const f of files) {
  const xmlPath = path.join(DIR, f.replace(/\.b3d$/i, '.model.xml'));
  if (!fs.existsSync(xmlPath)) continue;
  const buf = fs.readFileSync(path.join(DIR, f));
  let roots;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    roots = parseRecords(payload).roots;
  } catch (e) { console.log(`${f}: ошибка чтения`); continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(xmlPath));
  const refs = refPanels(xml);
  for (const v of VARIANTS) {
    let ours;
    try {
      ours = ourPanels(toViewerModel(roots, { drillRules: { sideEntry: v.entry, sideDepth: v.depth } }).root);
    } catch (e) { console.log(`${f}/${v.name}: ошибка модели (${e.message})`); continue; }
    const t = totals.get(v.name);
    const n = Math.min(ours.length, refs.length);
    for (let i = 0; i < n; i++) {
      const ourHoles = (ours[i].panel && ours[i].panel.holes) || [];
      const refH = new Map(refs[i].holes.map((h) => [hkey(h), h]));
      const ourH = new Set(ourHoles.map(hkey));
      t.ref += refs[i].holes.length;
      for (const k of ourH) if (refH.has(k)) t.hit++; else t.spur++;
      for (const k of refH.keys()) if (!ourH.has(k)) t.miss++;
    }
  }
  const line = VARIANTS.map((v) => {
    const t = totals.get(v.name);
    return `${v.name}: ${t.hit}/${t.ref} (${t.ref ? Math.round((t.hit / t.ref) * 1000) / 10 : 0} %) лишних ${t.spur}`;
  });
  console.log(`${f}\n   ${line.join('\n   ')}`);
}
console.log('\n=== ИТОГО ПО КОРПУСУ ===');
for (const v of VARIANTS) {
  const t = totals.get(v.name);
  console.log(`${v.name}: полнота ${t.ref ? Math.round((t.hit / t.ref) * 1000) / 10 : 0} %, ` +
    `точность ${t.hit + t.spur ? Math.round((t.hit / (t.hit + t.spur)) * 1000) / 10 : 100} %, ` +
    `не найдено ${t.miss}, лишних ${t.spur}`);
}
