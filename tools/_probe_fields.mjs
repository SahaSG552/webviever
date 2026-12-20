// tools/_probe_fields.mjs — какое поле записи .b3d несёт color/salonType/datum/furnType.
//
// Печатает по несколько объектов каждого типа: все поля записи (индекс, тип,
// имя, значение) + значения из эталона model.xml (выгрузка Базиса).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const roles = await import(mod('roles.js'));

const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const base = process.argv[2] || 'MEBCOM1169';
const LIMIT = Number(process.argv[3] || '3');

const buf = fs.readFileSync(`${DIR}/${base}.b3d`);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);

// эталон: uid → { color, salonType, datum, furnType, type, name }
const ref = new Map();
const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(`${DIR}/${base}.model.xml`));
for (const m of xml.matchAll(/<node\b([^>]*)>/g)) {
  const a = {};
  for (const k of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) a[k[1]] = k[2];
  if (a.uid === undefined) continue;
  ref.set(a.uid, a);
}

const seen = new Map();
function walk(rec, depth) {
  const uid = roles.uidOf(rec);
  if (uid !== undefined && uid !== null) {
    const type = roles.objectType ? roles.objectType(rec) : '?';
    const key = `${type}`;
    if (!seen.has(key)) seen.set(key, 0);
    if (seen.get(key) < LIMIT && ref.has(String(uid))) {
      seen.set(key, seen.get(key) + 1);
      const r = ref.get(String(uid));
      console.log(`\n=== ${type} uid=${uid} ${r ? `эталон: color=${r.color} salonType=${r.salonType} datum=${r.datum} furnType=${r.furnType} artPos=${r.artPos} desig=${r.desig}` : 'нет в эталоне'}`);
      const kids = rec.kids || [];
      kids.forEach((k, i) => {
        const v = typeof k.v === 'bigint' ? Number(k.v) : k.v;
        const want = r && r.color !== undefined ? Number(r.color) : null;
        const mark = want !== null && v === want ? '  <== ЦВЕТ' : '';
        console.log(`   [${i}] t=${k.type} ${k.name || ''} = ${v}${mark}`);
      });
    }
  }
  for (const k of rec.kids || []) walk(k, depth + 1);
}
for (const r of tree.roots) walk(r, 0);
