// tools/b3d-limits-fields.mjs — ПОЗИЦИОННОЕ правило для w/h/d в limits (класс 1001).
//
// Имена полей в .b3d пляшут от файла к файлу (FastID/offset/Owner в LERCOM1055,
// Camera/offset/Owner в MEBCOM1217, NavPos/Weight/Plane — в третьем). Значит роль
// надо искать не по имени, а по ПОЗИЦИИ поля в записи.
//
// Запуск: node tools/b3d-limits-fields.mjs [--maxmb N] [--only A,B] [--show N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { objectType, childListKid, modelRootIndex } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const ONLY = (arg('--only', '') || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const MAXMB = Number(arg('--maxmb', '200'));
const SHOW = Number(arg('--show', '8'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY.length ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

function modelRecords(roots) {
  const kids0 = (roots && roots[0] && roots[0].kids) || [];
  const mi = modelRootIndex(roots, {});
  const branch = mi >= 0 ? kids0[mi] : null;
  const out = [];
  const visit = (rec) => {
    const t = objectType(rec);
    if (t) out.push({ rec, type: t });
    const lk = childListKid(rec);
    if (lk) for (const c of lk.kids) visit(c);
  };
  if (branch) for (const c of branch.kids || []) visit(c);
  return out;
}

function refLimits(xml) {
  const out = [];
  for (const m of xml.matchAll(/<node type="limits"([^>]*)>([\s\S]*?)<\/node>/g)) {
    const attrs = {};
    for (const a of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2];
    const body = /<body\b([^>]*)>/.exec(m[2]);
    const b = {};
    if (body) for (const a of body[1].matchAll(/([\w-]+)="([^"]*)"/g)) b[a[1]] = a[2];
    out.push({ name: attrs.name || '', w: Number(b.w), h: Number(b.h), d: Number(b.d) });
  }
  return out;
}

const f = (v) => (Math.round(v * 1000) / 1000);
// позиция (индекс среди всех детей) → роль
const posRole = new Map();      // "idx" → {w:n, h:n, d:n}
const nameRole = new Map();     // "имя поля" → {w:n,h:n,d:n}
let total = 0;
let shown = 0;
let noMatch = 0;

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  let nodes;
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    nodes = modelRecords(parseRecords(payload).roots);
  } catch (e) { continue; }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const refs = refLimits(xml);
  const ours = nodes.filter((n) => n.type === 'limits');
  if (!ours.length && !refs.length) continue;

  let fileHit = 0;
  for (let i = 0; i < Math.min(ours.length, refs.length); i++) {
    total++;
    const rec = ours[i].rec;
    const y = refs[i];
    const kids = rec.kids || [];
    // числовые скаляры (int32/f64/u8) — прямые дети записи
    const numIdx = [];
    kids.forEach((k, idx) => {
      if ((k.type === 4 || k.type === 5 || k.type === 10 || k.type === 3) && typeof k.v === 'number') {
        numIdx.push({ idx, name: k.name, v: k.v });
      }
    });
    const roleOf = {};
    for (const role of ['w', 'h', 'd']) {
      const want = y[role];
      const hit = numIdx.filter((n) => Math.abs(n.v - want) < 0.01);
      if (hit.length === 1) roleOf[role] = hit[0];   // только однозначное совпадение
      else if (hit.length > 1) roleOf[role] = hit[0]; // берём первый, помечаем
    }
    const have = Object.keys(roleOf);
    if (have.length === 3) {
      fileHit++;
      for (const role of ['w', 'h', 'd']) {
        const n = roleOf[role];
        const pk = String(n.idx);
        const nk = `${n.name}`;
        if (!posRole.has(pk)) posRole.set(pk, { w: 0, h: 0, d: 0 });
        posRole.get(pk)[role]++;
        if (!nameRole.has(nk)) nameRole.set(nk, { w: 0, h: 0, d: 0 });
        nameRole.get(nk)[role]++;
      }
    } else noMatch++;

    if (shown < SHOW) {
      shown++;
      console.log(`\n${base} #${i} «${y.name}» эталон w=${y.w} h=${y.h} d=${y.d}`);
      console.log(`  поля: ${kids.map((k, idx) => {
        const val = k.type === 6 ? JSON.stringify(String(k.v).slice(0, 24))
          : k.type === 7 ? `blob[${(k.raw || []).length}]`
            : k.type === 0 ? `{${(k.kids || []).length}}`
              : String(k.v);
        return `[${idx}]${k.name}:t${k.type}=${val}`;
      }).join(' ')}`);
      console.log(`  роль: ` + ['w', 'h', 'd'].map((role) => {
        const n = roleOf[role];
        return n ? `${role}=#${n.idx}(${n.name})` : `${role}=—`;
      }).join(' '));
    }
  }
  console.log(`${base}: limits наших ${ours.length} / эталон ${refs.length}, полных ${fileHit}`);
}

console.log(`\nвсего пар: ${total}, без однозначного w/h/d: ${noMatch}`);
console.log('\n=== ПОЗИЦИЯ поля (индекс среди детей) → роль ===');
for (const [k, v] of [...posRole].sort((a, b) => Number(a[0]) - Number(b[0]))) {
  console.log(`  #${k}: w=${v.w} h=${v.h} d=${v.d}`);
}
console.log('\n=== ИМЯ поля → роль ===');
for (const [k, v] of [...nameRole].sort((a, b) => (b[1].w + b[1].h + b[1].d) - (a[1].w + a[1].h + a[1].d)).slice(0, 30)) {
  console.log(`  ${k}: w=${v.w} h=${v.h} d=${v.d}`);
}
