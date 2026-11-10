// tools/b3d-fast-detail.mjs — детали формы крепежа vs эталонные отверстия.
//
// Печатает ВСЕ детали формы крепежа (позиция в панельных СК, флаги, радиус,
// глубина) и ВСЕ эталонные отверстия этого крепежа — чтобы увидеть
// соответствие «деталь → отверстие» напрямую.
//
// Запуск: node tools/b3d-fast-detail.mjs <file.b3d> --fast <uid> [--panel <uid>]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { quatMul, quatRot, quatConj } = await import(mod('xform.js'));
const R = await import(mod('roles.js'));
const { objectType, posKid, posComponents, quatOf, uidOf, childListKid } = R;

const argv = process.argv.slice(2);
const file = argv[0];
const FAST = argv.includes('--fast') ? String(argv[argv.indexOf('--fast') + 1]) : null;
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const rootKids = roots[0].kids;

// дерево с мировыми рамками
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
    nodes.push({ rec, type, q: wq, p: wp, uid: uidOf(rec) });
    const lk = childListKid(rec);
    if (lk) for (const ch of lk.kids) visit(ch, wq, wp);
  };
  if (branch) for (const ch of branch.kids) visit(ch, [0, 0, 0, 1], [0, 0, 0]);
}
const byUid = new Map();
for (const n of nodes) if (n.uid !== undefined && !byUid.has(String(n.uid))) byUid.set(String(n.uid), n);
const catalog = R.fastenerCatalog(roots);

// эталон: панели с отверстиями
const xml = new TextDecoder('windows-1251').decode(
  fs.readFileSync(path.join(DIR, path.basename(file, '.b3d') + '.model.xml')));
const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)]
  .map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
const refPanels = [];
{
  const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) {
    let par = null;
    for (const n of nodeTags) if (n.at < pm.index && !n.self) par = n.a;
    const holes = [...pm[2].matchAll(/<h\b([^>]*)\/>/g)].map((h) => attrsOf(h[1]));
    refPanels.push({ uid: par && par.uid, holes, attrs: attrsOf(pm[1]) });
  }
}

const r1 = (v) => Math.round(v * 100) / 100;
for (const n of nodes) {
  if (n.type !== 'fastener') continue;
  if (FAST !== null && String(n.uid) !== FAST) continue;
  const parts = R.formPartsOf(catalog, n.rec);
  if (!parts || !parts.length) continue;
  console.log(`\n=== крепёж uid=${n.uid} world=(${n.p.map((v) => r1(v)).join(',')}) ===`);
  console.log('детали формы (позиция в СК КРЕПЕЖА, флаги, r, depth):');
  for (const p of parts) {
    console.log(`  Rx=${r1(p.x)} Ry=${r1(p.y)} Rz=${r1(p.z)} flags=[${p.flags.map((v) => r1(v)).join(',')}] ` +
      `r=${p.r} depth=${p.depth}`);
  }
  // отверстия эталона этого крепежа — по панелям
  for (const rp of refPanels) {
    const hs = rp.holes.filter((h) => String(h.fast) === String(n.uid));
    if (!hs.length) continue;
    const panel = byUid.get(String(rp.uid));
    console.log(`  панель uid=${rp.uid} толщина=${rp.attrs.thickness}`);
    if (panel) {
      const inv = quatConj(panel.q);
      for (const h of hs) {
        const rel = quatRot(inv, [Number(h.x), Number(h.y), Number(h.z)]);
        console.log(`    h x=${h.x} y=${h.y} z=${h.z} d=${h.d} depth=${h.depth} dir=(${h.dx},${h.dy},${h.dz})` +
          `  → в СК панели: (${rel.map((v) => r1(v)).join(',')})`);
      }
    } else {
      for (const h of hs) console.log(`    h x=${h.x} y=${h.y} z=${h.z} d=${h.d} depth=${h.depth} dir=(${h.dx},${h.dy},${h.dz})`);
    }
  }
}
