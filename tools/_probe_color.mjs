// tools/_probe_color.mjs — ищем, какое поле записи .b3d несёт цвет/salonType/datum.
//
// Для каждого объекта (uid есть в эталоне model.xml) ищем поле, значение
// которого РАВНО значению из эталона. Печатаем, какое это поле (индекс, тип,
// имя) — так находится носитель признака по файлу.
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
const attr = process.argv[3] || 'color';

const buf = fs.readFileSync(`${DIR}/${base}.b3d`);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);

const ref = new Map();
const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(`${DIR}/${base}.model.xml`));
for (const m of xml.matchAll(/<node\b([^>]*)>/g)) {
  const a = {};
  for (const k of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) a[k[1]] = k[2];
  if (a.uid === undefined) continue;
  ref.set(a.uid, a);
}

/** Прямые дети записи со значением, равным искомому. */
function carriers(rec, want) {
  const out = [];
  const kids = rec.kids || [];
  for (let i = 0; i < kids.length; i++) {
    const k = kids[i];
    const v = typeof k.v === 'bigint' ? Number(k.v) : k.v;
    if (v === want && (typeof v === 'number' || typeof v === 'string')) {
      out.push(`[${i}] t=${k.type} ${k.name || ''} = ${v}`);
    }
  }
  return out;
}

const stats = new Map();
function walk(rec) {
  const uid = roles.uidOf(rec);
  if (uid !== undefined && uid !== null && ref.has(String(uid))) {
    const r = ref.get(String(uid));
    const want = r[attr];
    const type = roles.objectType ? roles.objectType(rec) : '?';
    if (want !== undefined) {
      const hits = carriers(rec, Number(want)) ;
      const hitsS = typeof want === 'string' ? carriers(rec, want) : [];
      const key = `${type}|${hits.length ? hits[0].split(']')[0] + ']' : 'нет'}`;
      stats.set(key, (stats.get(key) || 0) + 1);
      if (!stats.has('__' + key)) {
        stats.set('__' + key, 1);
        console.log(`${type} uid=${uid} ${attr}=${want} → ${hits.length ? hits.join(' ; ') : hitsS.join(' ; ') || 'НЕТ ПОЛЯ'}`);
      }
    }
  }
  for (const k of rec.kids || []) walk(k);
}
for (const r of tree.roots) walk(r);
console.log('\nсводка (тип|индекс поля → сколько объектов):');
for (const [k, v] of [...stats.entries()].filter(([k]) => !k.startsWith('__')).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${k} → ${v}`);
}
