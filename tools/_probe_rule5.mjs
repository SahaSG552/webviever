// tools/_probe_rule5.mjs — носитель цвета: поле СРАЗУ ПОСЛЕ поля-uid, если значение
// похоже на цвет (≥255 или дефолт 0x1FFFFFFF), иначе дефолт.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const roles = await import(mod('roles.js'));

const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const DEF = 536870911;
const colorLike = (v) => v === DEF || (v >= 255 && v <= 0xffffff && Number.isInteger(v));

const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d'))
  .map((f) => path.join(DIR, f)).sort();

let filesOk = 0, filesAll = 0, totHit = 0, totAll = 0;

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
    if (a.uid !== undefined && a.color !== undefined) ref.set(a.uid, Number(a.color));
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
        if (kids[i].type === 4 && v === Number(uid)) { at = i; break; }
      }
      let got = DEF;
      if (at >= 0 && at + 1 < kids.length) {
        const nk = kids[at + 1];
        const v = typeof nk.v === 'bigint' ? Number(nk.v) : nk.v;
        if (typeof v === 'number' && colorLike(v)) got = v;
      }
      all++;
      if (got === want) hit++;
      else if (bad.length < 4) bad.push(`uid ${uid}: наше ${got} ≠ эталон ${want} (после uid: ${at >= 0 && at + 1 < kids.length ? (kids[at + 1].name || '?') + '=' + (typeof (typeof kids[at + 1].v === 'bigint' ? Number(kids[at + 1].v) : kids[at + 1].v) === 'number' ? (typeof kids[at + 1].v === 'bigint' ? Number(kids[at + 1].v) : kids[at + 1].v) : '?') : 'нет'})`);
    }
    for (const k of rec.kids || []) walk(k);
  }
  for (const r of tree.roots) walk(r);
  totHit += hit; totAll += all; filesAll++;
  if (hit === all) filesOk++;
  console.log(`${base}: ${hit}/${all}${hit === all ? ' ✔' : ' ✘'}`);
  for (const b of bad) console.log('   ', b);
}
console.log(`\nИТОГО: ${totHit}/${totAll} (${(100 * totHit / totAll).toFixed(2)} %), файлов без расхождений: ${filesOk}/${filesAll}`);
