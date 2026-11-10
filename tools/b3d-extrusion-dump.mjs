// tools/b3d-extrusion-dump.mjs — дамп записей-экструзий (профилей) из .b3d.
//
// Экструзия (код класса 2004, TExtrusionBody) — это ПРОФИЛЬ: сечение + путь
// протяжки. В эталонном model.xml — <node type="extrusion"><body mat=… thick=…>
// с <contour> сечения. Инструмент печатает структуру записей и их габариты.
//
// Запуск: node tools/b3d-extrusion-dump.mjs <file.b3d> [--limit N] [--all] [--deep]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob, primExtent, primPathClosed } = await import(mod('geom.js'));
const { objectType, childListKid, modelRootIndex } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const file = argv[0];
const LIMIT = Number(arg('--limit', '3'));
const DEEP = argv.includes('--deep');
const ALL = argv.includes('--all');

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;

/** Панели и прочие узлы модели — обходом адаптера. */
function modelNodes(roots) {
  const kids = (roots && roots[0] && roots[0].kids) || [];
  const mi = modelRootIndex(roots, {});
  const branch = mi >= 0 ? kids[mi] : null;
  const out = [];
  const visit = (rec) => {
    const t = objectType(rec);
    if (t) out.push({ rec, type: t });
    const lk = childListKid(rec);
    if (lk) for (const ch of lk.kids) visit(ch);
  };
  if (branch) for (const ch of branch.kids || []) visit(ch);
  return out;
}

const nodes = modelNodes(roots);
const byType = new Map();
for (const n of nodes) byType.set(n.type, (byType.get(n.type) || 0) + 1);
console.log('типы узлов модели:', [...byType].map(([k, v]) => `${k}:${v}`).join(' '));

const f = (v) => (Math.round(v * 1000) / 1000);
function dumpPrim(prims, ind) {
  if (!prims || !prims.length) { console.log(`${ind}(нет примитивов)`); return; }
  console.log(`${ind}примитивов ${prims.length}, замкнут ${primPathClosed(prims)}`);
  for (const p of prims.slice(0, 12)) {
    if (p.t === 'line') console.log(`${ind}  line (${f(p.x1)},${f(p.y1)}) → (${f(p.x2)},${f(p.y2)})`);
    else if (p.t === 'arc') console.log(`${ind}  arc  (${f(p.x1)},${f(p.y1)}) → (${f(p.x2)},${f(p.y2)}) ц (${f(p.cx)},${f(p.cy)})`);
    else console.log(`${ind}  circle ц (${f(p.cx)},${f(p.cy)}) r=${f(p.r)}`);
  }
  if (prims.length > 12) console.log(`${ind}  … ещё ${prims.length - 12}`);
}

function dumpRec(rec, ind, depth) {
  for (const k of rec.kids || []) {
    let extra = '';
    if (k.type === 7 && k.raw) {
      const pr = decodeBlob(k.raw);
      extra = pr && pr.length
        ? ` blob ${pr.length} прим.${primPathClosed(pr) ? ' closed' : ''} габ ${f(primExtent(pr).x1 - primExtent(pr).x0)}×${f(primExtent(pr).y1 - primExtent(pr).y0)}`
        : ` blob[${k.raw.length}] не-геометрия`;
    } else if (k.type === 6) {
      extra = ` = ${JSON.stringify(String(k.v).slice(0, 70))}`;
    } else if (k.type === 0) {
      extra = ` → {${(k.kids || []).map((x) => `${x.name}:t${x.type}`).join(',')}}`;
    } else if (k.v !== null && k.v !== undefined) {
      extra = ` = ${typeof k.v === 'number' ? f(k.v) : JSON.stringify(String(k.v).slice(0, 40))}`;
    }
    console.log(`${ind}${k.name}:t${k.type}${extra}`);
    if (DEEP && k.type === 0 && depth < 4) dumpRec(k, ind + '  ', depth + 1);
    if (DEEP && k.type === 7 && k.raw) {
      const pr = decodeBlob(k.raw);
      if (pr && pr.length) dumpPrim(pr, ind + '    ');
    }
  }
}

const extr = nodes.filter((n) => n.type === 'extrusion');
console.log(`\nэкструзий (профилей): ${extr.length}`);
const shown = ALL ? extr.length : Math.min(LIMIT, extr.length);
for (const n of extr.slice(0, shown)) {
  console.log(`\n===== узел типа ${n.type} =====`);
  dumpRec(n.rec, '  ', 0);
}
