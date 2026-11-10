// tools/b3d-limits-cmp.mjs — сверка «габаритных рамок» и прочих limits-объектов.
//
// В эталонном model.xml: <node type="limits" …><body mat="~$$$ModelLimits" w=… h=… d=…/>
// В .b3d — запись класса 1001. Ищем, какие её поля соответствуют w/h/d.
//
// Запуск: node tools/b3d-limits-cmp.mjs [--only A,B] [--maxmb N] [--show N]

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
const SHOW = Number(arg('--show', '6'));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY.length ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

/** Записи-объекты в порядке обхода дерева модели (как в адаптере). */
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

/** Эталонные узлы limits: {name, w, h, d}. */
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
const hitCount = new Map();   // имя поля → сколько раз совпало с w/h/d
let total = 0;
let shown = 0;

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
    const nums = (rec.kids || []).filter((k) => typeof k.v === 'number' && k.name);
    const matched = [];
    for (const k of nums) {
      const tag = [];
      if (Math.abs(k.v - y.w) < 0.01) tag.push('w');
      if (Math.abs(k.v - y.h) < 0.01) tag.push('h');
      if (Math.abs(k.v - y.d) < 0.01) tag.push('d');
      if (tag.length) {
        matched.push(`${k.name}=${f(k.v)}(${tag.join('/')})`);
        const key = `${k.name}→${tag.join('/')}`;
        hitCount.set(key, (hitCount.get(key) || 0) + 1);
      }
    }
    if (matched.length >= 3) fileHit++;
    if (shown < SHOW) {
      shown++;
      console.log(`\n${base} #${i} «${y.name}» эталон w=${y.w} h=${y.h} d=${y.d}`);
      console.log(`   наши числа: ${nums.map((k) => `${k.name}=${f(k.v)}`).join(' ')}`);
      console.log(`   совпало: ${matched.join(', ') || '—'}`);
    }
  }
  console.log(`${base}: наших limits ${ours.length}, эталон ${refs.length}, полных совпадений ${fileHit}`);
}

console.log(`\nвсего пар: ${total}`);
console.log('=== какое поле .b3d соответствует w/h/d ===');
for (const [k, v] of [...hitCount].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${k}: ${v}`);
