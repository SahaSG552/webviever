import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => pathToFileURL(path.join(PROJECT, 'src', 'b3d', p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const roles = await import(mod('roles.js'));
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const base = process.argv[2];
const wantUid = process.argv[3];
const buf = fs.readFileSync(`${DIR}/${base}.b3d`);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(`${DIR}/${base}.model.xml`));
const ref = new Map();
for (const m of xml.matchAll(/<node\b([^>]*)>/g)) {
  const a = {}; for (const k of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) a[k[1]] = k[2];
  if (a.uid !== undefined) ref.set(a.uid, a);
}
function walk(rec) {
  const uid = roles.uidOf(rec);
  if (uid !== undefined && uid !== null && String(uid) === wantUid) {
    const r = ref.get(String(uid)) || {};
    console.log('эталон:', JSON.stringify({ color: r.color, salonType: r.salonType, type: r.type, name: r.name }));
    (rec.kids || []).forEach((k, i) => {
      const v = typeof k.v === 'bigint' ? Number(k.v) : k.v;
      console.log(`  [${i}] t=${k.type} ${k.name || ''} = ${v}`);
    });
  }
  for (const k of rec.kids || []) walk(k);
}
for (const r of tree.roots) walk(r);
