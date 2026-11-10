// tools/b3d-type-dump.mjs — дамп записей по коду класса: что внутри.
//
// Запуск:
//   node tools/b3d-type-dump.mjs <file.b3d> --code 9000 [--limit 2] [--deep]
//   node tools/b3d-type-dump.mjs <file.b3d> --code any --limit 3

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob, primExtent, primPathClosed } = await import(mod('geom.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const file = argv[0];
const CODE = arg('--code', '9000');
const LIMIT = Number(arg('--limit', '2'));
const DEEP = argv.includes('--deep');

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;

const KNOWN = {
  4002: 'panel', 1005: 'block', 1002: 'layer', 1001: 'limits', 1004: 'csg',
  4004: 'asmkit', 4001: 'asm', 3001: 'fastener', 2004: 'extrusion', 2001: 'trajbody',
  9000: 'size3d', 10000: 'importmesh', 8001: 'line3d', 6000: 'auxline', 999: 'extrusion', 8100: 'contour3d',
};

function classCodeGuess(rec) {
  for (const k of (rec && rec.kids) || []) {
    if (k.type !== 4 || typeof k.v !== 'number' || !Number.isInteger(k.v)) continue;
    if (k.v >= 100 && k.v <= 99999) return k.v;
  }
  return null;
}

const f = (v) => (Math.round(v * 1000) / 1000);
function dumpPrims(prims, ind) {
  if (!prims || !prims.length) { console.log(`${ind}(нет примитивов)`); return; }
  const ext = primExtent(prims);
  console.log(`${ind}примитивов ${prims.length}, замкнут ${primPathClosed(prims)}, габ ${f(ext.x1 - ext.x0)}×${f(ext.y1 - ext.y0)}`);
  for (const p of prims.slice(0, 10)) {
    if (p.t === 'line') console.log(`${ind}  line (${f(p.x1)},${f(p.y1)}) → (${f(p.x2)},${f(p.y2)})`);
    else if (p.t === 'arc') console.log(`${ind}  arc  (${f(p.x1)},${f(p.y1)}) → (${f(p.x2)},${f(p.y2)}) ц (${f(p.cx)},${f(p.cy)})`);
    else console.log(`${ind}  circle ц (${f(p.cx)},${f(p.cy)}) r=${f(p.r)}`);
  }
  if (prims.length > 10) console.log(`${ind}  … ещё ${prims.length - 10}`);
}

function dumpRec(rec, ind, depth) {
  for (const k of rec.kids || []) {
    let extra = '';
    if (k.type === 7 && k.raw) {
      const pr = decodeBlob(k.raw);
      extra = pr && pr.length ? ` blob ${pr.length} прим.` : ` blob[${k.raw.length}] не-геометрия`;
    } else if (k.type === 6) {
      extra = ` = ${JSON.stringify(String(k.v).slice(0, 60))}`;
    } else if (k.type === 0) {
      extra = ` → {${(k.kids || []).map((x) => `${x.name}:t${x.type}`).join(',')}}`;
    } else if (k.v !== null && k.v !== undefined) {
      extra = ` = ${typeof k.v === 'number' ? f(k.v) : JSON.stringify(String(k.v).slice(0, 40))}`;
    }
    console.log(`${ind}${k.name}:t${k.type}${extra}`);
    if (DEEP && k.type === 0 && depth < 4) dumpRec(k, ind + '  ', depth + 1);
    if (DEEP && k.type === 7 && k.raw) {
      const pr = decodeBlob(k.raw);
      if (pr && pr.length) dumpPrims(pr, ind + '    ');
    }
  }
}

const found = [];
const walk = (rec) => {
  const code = classCodeGuess(rec);
  if (code !== null) {
    const want = CODE === 'any' ? true : String(code) === CODE;
    if (want) found.push({ rec, code });
  }
  for (const k of rec.kids || []) if (k.type === 0) walk(k);
};
for (const r of roots) walk(r);

console.log(`${path.basename(file)}: записей с кодом ${CODE} — ${found.length}`);
for (const { rec, code } of found.slice(0, LIMIT)) {
  console.log(`\n===== код ${code}${KNOWN[code] ? ` (${KNOWN[code]})` : ''} =====`);
  dumpRec(rec, '  ', 0);
}
