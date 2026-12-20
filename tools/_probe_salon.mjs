// tools/_probe_salon.mjs — носитель salonType: первое числовое поле после поля-uid,
// значение которого ∈ {0,1} (домен «салонного типа»).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const roles = await import(mod('roles.js'));

const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d'))
  .map((f) => path.join(DIR, f)).sort();

let totHit = 0, totAll = 0;

for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  const buf = fs.readFileSync(file);
  let tree;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    tree = parseRecords(payload);
  } catch (e) { console.log(`!! ${base}: ${e.message}`); continue; }

  const ref = new Map();
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  for (const m of xml.matchAll(/<node\b([^>]*)>/g)) {
    const a = {};
    for (const k of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) a[k[1]] = k[2];
    if (a.uid !== undefined && a.salonType !== undefined) ref.set(a.uid, Number(a.salonType));
  }

  let hit = 0, all = 0;
  const bad = [];
  function walk(rec) {
    const uid = roles.uidOf(rec);
    if (uid !== undefined && uid !== null && ref.has(String(uid))) {
      const want = ref.get(String(uid));
      const kids = rec.kids || [];
      let at = -1;
      for (let i = 0; i < kids.length; i++) {
        const v = typeof kids[i].v === 'bigint' ? Number(kids[i].v) : kids[i].v;
        if (typeof v === 'number' && v === Number(uid)) { at = i; break; }
      }
      let got = 0;
      for (let i = at + 1; i < kids.length; i++) {
        if (i < 0) break;
        const v = typeof kids[i].v === 'bigint' ? Number(kids[i].v) : kids[i].v;
        if (typeof v !== 'number') continue;
        got = (v === 0 || v === 1) ? v : 0;
        break;
      }
      all++;
      if (got === want) hit++;
      else if (bad.length < 3) bad.push(`uid ${uid}: наше ${got} ≠ эталон ${want}`);
    }
    for (const k of rec.kids || []) walk(k);
  }
  for (const r of tree.roots) walk(r);
  totHit += hit; totAll += all;
  console.log(`${base}: ${hit}/${all}${hit === all ? ' ✔' : ' ✘'}`);
  for (const b of bad) console.log('   ', b);
}
console.log(`\nИТОГО: ${totHit}/${totAll} (${(100 * totHit / totAll).toFixed(2)} %)`);
