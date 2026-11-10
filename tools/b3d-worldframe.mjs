// tools/b3d-worldframe.mjs — сверка МИРОВЫХ рамок узлов с эталоном.
//
// Для каждой панели считаем её мировой габарит из нашего контура и мировой
// рамки (накопленная цепочка pos/quat) и сравниваем с gabmin/gabmax эталона.
// Расхождение означает ошибку в накоплении ориентаций.
//
// Запуск: node --max-old-space-size=6144 tools/b3d-worldframe.mjs [--maxmb 200] [--limit N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));
const { quatRot } = await import(mod('xform.js'));

const argv = process.argv.slice(2);
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const MAXMB = Number((argv.includes('--maxmb') ? argv[argv.indexOf('--maxmb') + 1] : 200));
const LIMIT = Number((argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : 10));

const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const v3 = (s) => (s ? s.split(';').map(Number) : [0, 0, 0]);

// эталон: панели с gabmin/gabmax
function refPanels(xml) {
  const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)]
    .map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
  const out = [];
  const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) {
    let par = null;
    for (const n of nodeTags) if (n.at < pm.index && !n.self) par = n.a;
    out.push({ uid: par && par.uid, gabmin: v3(par && par.gabmin), gabmax: v3(par && par.gabmax) });
  }
  return out;
}
function ourPanels(node, out = []) {
  if (!node) return out;
  if (node.type === 'panel') out.push(node);
  for (const ch of node.children || []) ourPanels(ch, out);
  return out;
}

let bad = 0; let total = 0; let shown = 0;
for (const f of fs.readdirSync(DIR).filter((x) => x.toLowerCase().endsWith('.b3d')).sort()) {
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
  } catch (e) { continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(xmlPath));
  const refs = refPanels(xml);
  const ours = ourPanels(toViewerModel(roots).root);
  const n = Math.min(ours.length, refs.length);
  let fBad = 0;
  for (let i = 0; i < n; i++) {
    total++;
    const o = ours[i];
    const r = refs[i];
    if (!o.pos || !o.quat) continue;
    // мировой габарит панели из её контура
    const elems = (o.panel.contour && o.panel.contour.elems) || [];
    const th = Math.abs(o.panel.thickness || 16);
    let mn = [Infinity, Infinity, Infinity]; let mx = [-Infinity, -Infinity, -Infinity];
    for (const e of elems) {
      const pts = e.t === 'circle' ? [e.c] : [e.p1, e.p2, e.c].filter(Boolean);
      for (const p of pts) {
        for (const z of [0, th]) {
          const w = quatRot([o.quat.x, o.quat.y, o.quat.z, o.quat.w], [p.x, p.y, z])
            .map((v, k) => v + o.pos[['x', 'y', 'z'][k]]);
          for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], w[k]); mx[k] = Math.max(mx[k], w[k]); }
        }
      }
    }
    if (!Number.isFinite(mn[0])) continue;
    const d = Math.max(...[0, 1, 2].map((k) => Math.max(Math.abs(mn[k] - r.gabmin[k]), Math.abs(mx[k] - r.gabmax[k]))));
    if (d > 0.51) {
      fBad++; bad++;
      if (shown < LIMIT) {
        shown++;
        console.log(`${f} uid=${r.uid}: наш [${mn.map((v) => v.toFixed(1)).join(','))}]…[${mx.map((v) => v.toFixed(1)).join(',')}] ` +
          `эталон [${r.gabmin.map((v) => v.toFixed(1)).join(',')}]…[${r.gabmax.map((v) => v.toFixed(1)).join(',')}] Δ=${d.toFixed(2)}`);
      }
    }
  }
  if (fBad) console.log(`  ${f}: расхождений мировой рамки ${fBad}`);
}
console.log(`\nпанелей проверено ${total}, с расхождением мировой рамки ${bad}`);
