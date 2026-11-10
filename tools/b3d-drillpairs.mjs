// tools/b3d-drillpairs.mjs — СВЕРКА ПАР «ПАНЕЛЬ → КРЕПЁЖ» с эталоном.
//
// Эталонные пары берём из model.xml: в <holes> панели каждое отверстие engine-типа
// имеет атрибут fast="<uid крепежа>". Наш движок (src/b3d/adapter.js) отдаёт
// hole.src === 'engine' и hole.fast === uid крепежа.
//
// Вывод: панели, для которых наш движок даёт ЛИШНИЕ пары (у Базиса отверстия нет)
// и НЕДОСТАЮЩИЕ (у Базиса есть, у нас нет) + геометрия каждого отверстия.
//
// Запуск: node tools/b3d-drillpairs.mjs <file.b3d> <file.model.xml>

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));

const [B3D, XML] = process.argv.slice(2);
if (!B3D || !XML) {
  console.error('usage: node tools/b3d-drillpairs.mjs <file.b3d> <file.model.xml>');
  process.exit(1);
}

// ---------- наш движок ----------
const buf = fs.readFileSync(B3D);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;
const model = toViewerModel(roots);

const ours = new Map();   // panelUid → Map(fastUid → hole)
const panelByUid = new Map();
const fastByUid = new Map();
(function collect(n) {
  if (n.type === 'panel' && n.uid !== undefined) {
    panelByUid.set(String(n.uid), n);
    const m = new Map();
    for (const h of (n.panel && n.panel.holes) || []) {
      if (h.src !== 'engine' || h.fast === undefined) continue;
      m.set(String(h.fast), h);
    }
    ours.set(String(n.uid), m);
  }
  if (n.type === 'fastener' && n.uid !== undefined) fastByUid.set(String(n.uid), n);
  for (const ch of n.children || []) collect(ch);
})(model.root || model);

// ---------- эталон ----------
const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(XML));
const ref = new Map();
const starts = [...xml.matchAll(/<node\s+([^>]*)>/g)];
for (let i = 0; i < starts.length; i++) {
  const attrs = starts[i][1];
  if (!/type="panel"/.test(attrs)) continue;
  const um = attrs.match(/uid="([^"]+)"/);
  if (!um) continue;
  const end = i + 1 < starts.length ? starts[i + 1].index : xml.length;
  const chunk = xml.slice(starts[i].index, end);
  const hb = chunk.match(/<holes>([\s\S]*?)<\/holes>/);
  const set = new Set();
  if (hb) for (const m of hb[1].matchAll(/fast="([^"]+)"/g)) set.add(m[1]);
  ref.set(um[1], set);
}

let ourTotal = 0, refTotal = 0;
const extras = [], missing = [];
for (const [pUid, m] of ours) {
  ourTotal += m.size;
  const r = ref.get(pUid) || new Set();
  for (const [f, h] of m) if (!r.has(f)) extras.push({ pUid, f, hole: h });
  for (const f of r) if (!m.has(f)) missing.push({ pUid, f });
}
for (const [, set] of ref) refTotal += set.size;

console.log(`=== ${path.basename(B3D)} vs ${path.basename(XML)} ===`);
console.log(`наш движок: панелей ${ours.size}, пар ${ourTotal}`);
console.log(`эталон     : панелей ${ref.size}, пар ${refTotal}`);
console.log(`ЛИШНИЕ пары (у нас есть, у Базиса нет): ${extras.length}`);
console.log(`НЕДОСТАЮЩИЕ пары (у Базиса есть, у нас нет): ${missing.length}`);

if (extras.length) {
  console.log('\n--- ЛИШНИЕ ---');
  for (const e of extras.slice(0, 40)) {
    const p = panelByUid.get(e.pUid), f = fastByUid.get(e.f), h = e.hole;
    console.log(`  панель ${e.pUid} «${p && p.name}» th=${p && p.thickness} front=${p && p.front}`
      + `  ↔ крепёж ${e.f} «${f && f.name}»`);
    console.log(`     отверстие: x=${h.x} y=${h.y} z=${h.z} r=${h.r} dz=${h.dz} depth=${h.depth} mode=${h.mode}`);
  }
}
if (missing.length) {
  console.log('\n--- НЕДОСТАЮЩИЕ ---');
  for (const m of missing.slice(0, 40)) {
    const p = panelByUid.get(m.pUid), f = fastByUid.get(m.f);
    console.log(`  панель ${m.pUid} «${p && p.name}» ↔ крепёж ${m.f} «${f && f.name}»`);
  }
}
