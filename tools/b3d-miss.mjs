// tools/b3d-miss.mjs — разбор расхождений: какие панели эталона не нашлись и почему.
// Запуск: node tools/b3d-miss.mjs <file.b3d> <file.model.xml>

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { decodeBlob, primPathClosed, primExtent } = await import(mod('geom.js'));

const b3dFile = process.argv[2];
const xmlFile = process.argv[3];

const buf = fs.readFileSync(b3dFile);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const root = tree.roots[0];

const r3 = (v) => Math.round(v * 1000) / 1000;
const key1 = (name, p) => `${name}@${r3(p.x)};${r3(p.y)};${r3(p.z)}`;

function refPanels(file) {
  const raw = fs.readFileSync(file);
  let s;
  try { s = new TextDecoder('windows-1251').decode(raw); } catch { s = raw.toString('utf8'); }
  const map = new Map();
  for (const m of s.matchAll(/<node type="panel"([^>]*)>/g)) {
    const nm = / name="([^"]*)"/.exec(m[1]);
    const ps = / pos="([^"]*)"/.exec(m[1]);
    if (!nm || !ps) continue;
    const [a, b, c] = ps[1].split(';').map(Number);
    map.set(key1(nm[1], { x: a, y: b, z: c }), { name: nm[1], pos: { x: a, y: b, z: c } });
  }
  return map;
}
const ref = refPanels(xmlFile);

/** Все записи с числовым полем 4002 (класс панели) — без требования позиции. */
const hasCode = (r) => (r.kids || []).some((k) => (k.type === 4 || k.type === 5 || k.type === 10) && k.v === 4002);
const posKid = (r) => (r.kids || []).find((k) => k.type === 0
  && (k.kids || []).some((f) => f.name === 'Rx') && (k.kids || []).some((f) => f.name === 'Ry'));
const posOf = (r) => {
  const pk = posKid(r);
  const g = (n) => { const f = pk && pk.kids.find((x) => x.name === n); return f && typeof f.v === 'number' ? f.v : 0; };
  return { x: g('Rx'), y: g('Ry'), z: g('Rz') };
};
const geoOf = (r) => {
  let any = false; let closed = false;
  for (const b of r.kids || []) {
    if (b.type !== 7 || !b.raw) continue;
    const pr = decodeBlob(b.raw);
    if (!pr || !pr.length) continue;
    any = true; if (primPathClosed(pr)) closed = true;
  }
  return { any, closed };
};

const found = new Map();     // key → rec
const byName = new Map();    // name → [rec]
const stack = [];
for (let i = root.kids.length - 1; i >= 0; i--) stack.push({ r: root.kids[i], top: i, d: 1 });
while (stack.length) {
  const { r, top, d } = stack.pop();
  for (let i = r.kids.length - 1; i >= 0; i--) stack.push({ r: r.kids[i], top, d: d + 1 });
  if (!hasCode(r)) continue;
  const strs = (r.kids || []).filter((k) => k.type === 6).map((k) => String(k.v));
  const pos = posOf(r);
  const g = geoOf(r);
  const nm = strs[0] !== undefined ? strs[0] : '';
  const key = key1(nm, pos);
  if (!found.has(key)) found.set(key, { r, top, d, name: nm, pos, g, strs });
  if (!byName.has(nm)) byName.set(nm, []);
  byName.get(nm).push({ r, top, d, pos, g, strs });
}

console.log(`=== ${path.basename(b3dFile)}: эталонных панелей ${ref.size}, записей с кодом 4002 ${found.size}`);
const missing = [...ref.entries()].filter(([k]) => !found.has(k));
console.log(`не найдено: ${missing.length}`);
for (const [k, v] of missing.slice(0, 20)) {
  console.log(`\n  XML: «${v.name}» pos=(${v.pos.x},${v.pos.y},${v.pos.z})`);
  const same = byName.get(v.name) || [];
  if (!same.length) {
    console.log('    в .b3d нет записей с кодом 4002 и таким именем');
    // поиск по имени без кода
    let foundAny = 0;
    const st2 = [{ r: root, top: -1, d: 0 }];
    while (st2.length && foundAny < 3) {
      const { r, top, d } = st2.pop();
      for (const k of r.kids || []) st2.push({ r: k, top, d: d + 1 });
      const strs = (r.kids || []).filter((k) => k.type === 6).map((k) => String(k.v));
      if (strs.includes(v.name)) {
        foundAny++;
        const pk = posKid(r);
        const g = geoOf(r);
        console.log(`    запись без кода4002: имя=«${strs[0]}» top=${top} d=${d} pos=${pk ? pk.name : '—'} geo=${g.any} поля=${(r.kids || []).map((x) => x.name + ':' + x.type).join(',')}`);
      }
    }
    if (!foundAny) console.log('    записи с таким именем в дереве нет');
    continue;
  }
  for (const s of same.slice(0, 4)) {
    console.log(`    .b3d: top=${s.top} d=${s.d} pos=(${r3(s.pos.x)},${r3(s.pos.y)},${r3(s.pos.z)}) geo=${s.g.any}/closed=${s.g.closed} поля=${(s.r.kids || []).map((x) => x.name + ':' + x.type).join(',')}`);
  }
}
