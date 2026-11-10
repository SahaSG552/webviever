// tools/b3d-holes-diff.mjs — построчная сверка отверстий импорта с эталоном.
//
// Показывает для каждого расхождения: панель, координаты, параметры,
// крепёж (fast) и ВСЕ детали его формы (MaxZ/Owner/Drawing + позиция),
// чтобы было видно, какое правило движка сверления нарушено.
//
// Запуск: node tools/b3d-holes-diff.mjs <file.b3d> [--limit N] [--only-miss|--only-spur]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileONLYSAFE(import.meta.url)), '..');
function fileONLYSAFE(u) { return fileURLToPath(u); }

const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));
const { quatMul, quatRot, quatConj, contourPolygon, linePolygon, pointInPolygon } = await import(mod('xform.js'));
const { chainElems, contourArea } = await import(pathToFileURL(path.join(PROJECT, 'src', 'contour.js')).href);
const {
  objectType, posKid, posComponents, quatOf, uidOf, childListKid, weightOf, buildPanel, nameKid,
} = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const file = argv[0];
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const LIMIT = Number((argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : 20));
const ONLY_MISS = argv.includes('--only-miss');
const ONLY_SPUR = argv.includes('--only-spur');

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const roots = tree.roots;
const rootKids = roots[0].kids;

/** Дерево модели с мировыми рамками. */
const nodes = [];
{
  const branch = rootKids[4];
  const visit = (rec, parentQ, parentP) => {
    const type = objectType(rec);
    if (!type) return;
    const q = [quatOf(rec).x, quatOf(rec).y, quatOf(rec).z, quatOf(rec).w];
    const p = posComponents(posKid(rec));
    const wq = quatMul(parentQ, q);
    const wp = quatRot(parentQ, [p.x, p.y, p.z]).map((v, i) => v + parentP[i]);
    const node = { rec, type, q: wq, p: wp, uid: uidOf(rec) };
    nodes.push(node);
    const lk = childListKid(rec);
    if (lk) for (const ch of lk.kids) visit(ch, wq, wp);
  };
  if (branch) for (const ch of branch.kids) visit(ch, [0, 0, 0, 1], [0, 0, 0]);
}
const byUid = new Map();
for (const n of nodes) if (n.uid !== undefined && !byUid.has(String(n.uid))) byUid.set(String(n.uid), n);

/** Каталог форм: Weight/имя → [{x,y,z,maxZ,r,depth}] */
const catalog = new Map();
{
  const { fastenerCatalog } = await import(mod('roles.js'));
  const shared = fastenerCatalog(roots);
  for (const [k, parts] of shared) {
    catalog.set(k, parts.map((p) => ({
      x: p.x, y: p.y, z: p.z, flags: p.flags, r: p.r, depth: p.depth,
    })));
  }
}

/** Наша модель: плоский список панелей в порядке дерева. */
function ourPanels(node, out = []) {
  if (!node) return out;
  if (node.type === 'panel') out.push(node);
  for (const ch of node.children || []) ourPanels(ch, out);
  return out;
}
const model = toViewerModel(roots, {
  drillRules: argv.includes('--rules') ? JSON.parse(argv[argv.indexOf('--rules') + 1]) : undefined,
});
const ours = ourPanels(model.root);

/** Эталон: панели с отверстиями. */
const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(path.join(DIR, path.basename(file, '.b3d') + '.model.xml')));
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
    const holes = [...pm[2].matchAll(/<h\b([^>]*)\/>/g)].map((h) => attrsOf(h[1]));
    refs.push({ uid: par && par.uid, holes, attrs: attrsOf(pm[1]) });
  }
}

const hkey = (h) => `${Number(h.x).toFixed(1)},${Number(h.y).toFixed(1)},${Number(h.d).toFixed(1)}`;

/** Диагностика отверстия: крепёж + детали формы + геометрия в панели. */
function diag(hole, panelNode) {
  const fast = byUid.get(String(hole.fast));
  const out = { fast: hole.fast, parts: [] };
  if (!fast) { out.note = 'крепёж не найден'; return out; }
  const w = weightOf(fast.rec);
  const nk = nameKid(fast.rec);
  const parts = (w !== undefined ? catalog.get(w) : null)
    || (nk ? catalog.get(String(nk.v)) : null)
    || (nk ? catalog.get(String(nk.v).replace(/[\r\n].*$/s, '')) : null)
    || [];  const panel = nodes.find((n) => n.type === 'panel' && String(n.uid) === String(panelUid));
  const inv = panel ? quatConj(panel.q) : null;
  for (const p of parts) {
    const wp = quatRot(fast.q, [p.x, p.y, p.z]).map((v, i) => v + fast.p[i]);
    const rel = inv ? quatRot(inv, wp.map((v, i) => v - panel.p[i])) : null;
    const axis = inv ? quatRot(inv, quatRot(fast.q, [1, 0, 0])) : null;
    out.parts.push({
      flags: p.flags, owner: p.depth, r: p.r,
      rel: rel ? rel.map((v) => Math.round(v * 100) / 100) : null,
      axis: axis ? axis.map((v) => Math.round(v * 1000) / 1000) : null,
    });
  }
  out.axis = (() => { const a = quatRot(quatConj(panel.q), quatRot(fast.q, [1, 0, 0])); return a.map((v) => Math.round(v * 1000) / 1000); })();
  out.fastWorld = fast.p.map((v) => Math.round(v * 100) / 100);
  return out;
}

let panelUid = null;
let shown = 0;
let nMiss = 0; let nSpur = 0; let nHit = 0; let nTot = 0;
for (let i = 0; i < Math.min(ours.length, refs.length); i++) {
  const our = ours[i];
  const ref = refs[i];
  panelUid = ref.uid;
  const ourHoles = (our.panel && our.panel.holes) || [];
  const refH = new Map(ref.holes.map((h) => [hkey(h), h]));
  const ourSet = new Set(ourHoles.map(hkey));
  nTot += ref.holes.length;
  for (const k of ourSet) if (refH.has(k)) nHit++; else nSpur++;
  for (const k of refH.keys()) if (!ourSet.has(k)) nMiss++;

  const report = (kind, h) => {
    if (ONLY_MISS && kind !== 'MISS') return;
    if (ONLY_SPUR && kind !== 'SPUR') return;
    if (shown >= LIMIT) return;
    shown++;
    const d = diag(h, our);
    console.log(`${kind} panel=${ref.uid} ${hkey(h)} dz=${h.dz ?? ''} depth=${h.depth ?? ''} mode=${h.mode ?? ''} fast=${h.fast ?? ''}`);
    console.log(`     наши детали: ${JSON.stringify(d)}`);
  };
  for (const k of ourSet) if (!refH.has(k)) report('SPUR', ourHoles.find((x) => hkey(x) === k));
  for (const k of refH.keys()) if (!ourSet.has(k)) report('MISS', refH.get(k));
}
console.log(`\nвсего отверстий эталона ${nTot}; совпало ${nHit}; не найдено ${nMiss}; лишних ${nSpur} ` +
  `(полнота ${nTot ? Math.round((nHit / nTot) * 1000) / 10 : 0} %, точность ${nHit + nSpur ? Math.round((nHit / (nHit + nSpur)) * 1000) / 10 : 0} %)`);

