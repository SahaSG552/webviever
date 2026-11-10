// tools/b3d-fastforensics.mjs — ФОРЕНЗИКА КРЕПЕЖЕЙ: что отличает «лишние» от подтверждённых.
//
// Эталон: пары «панель → крепёж» из model.xml (<holes> … fast="uid").
// Для каждого крепежа печатаем: поля записи, резолвится ли форма по хешу,
// сколько деталей у формы, сверлится ли он в Базисе.
//
// Запуск: node tools/b3d-fastforensics.mjs <file.b3d> <file.model.xml> [--dump uids]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const R = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const [B3D, XML] = argv;
if (!B3D || !XML) {
  console.error('usage: node tools/b3d-fastforensics.mjs <file.b3d> <file.model.xml> [--dump uids]');
  process.exit(1);
}
const dumpIdx = argv.indexOf('--dump');
const DUMP = dumpIdx >= 0 ? String(argv[dumpIdx + 1] || '').split(',').map((s) => s.trim()) : [];

const buf = fs.readFileSync(B3D);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;

// ---------- каталог форм ----------
const rootKids = (roots[0] && roots[0].kids) || [];
const branch = R.drillBranch(rootKids);
const forms = new Map();          // большое число → {name, parts, rec}
const byName = new Map();         // имя → [{name, parts}]
const seenBig = new Map();
for (const rec of (branch && branch.kids) || []) {
  const parts = R.catalogParts(rec);
  if (!parts.length) continue;
  const nm = R.formNameOf(rec);
  const entry = { name: nm, parts, rec };
  for (const f of rec.kids || []) {
    if (typeof f.v !== 'number' || Math.abs(f.v) <= 1000) continue;
    seenBig.set(f.v, (seenBig.get(f.v) || 0) + 1);
    if (!forms.has(f.v)) forms.set(f.v, entry);
  }
  if (nm !== undefined) {
    const short = String(nm).replace(/[\r\n].*$/s, '').replace(/\s+$/, '');
    for (const key of [nm, short]) {
      if (!key) continue;
      if (!byName.has(key)) byName.set(key, []);
      byName.get(key).push(entry);
    }
  }
}

// ---------- эталон: какие крепежи сверлятся в Базисе ----------
const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(XML));
const refFast = new Map();        // fastUid → число отверстий в эталоне
{
  const re = /fast="([^"]+)"/g;
  let m;
  while ((m = re.exec(xml))) refFast.set(m[1], (refFast.get(m[1]) || 0) + 1);
}
const refFurn = new Map();        // src="furn" (свои отверстия фурнитуры)
{
  const re = /<h\b([^>]*)\/>/g;
  let m;
  while ((m = re.exec(xml))) {
    const a = m[1];
    if (/src="furn"/.test(a)) {
      const um = a.match(/fast="([^"]+)"/);
      if (um) refFurn.set(um[1], (refFurn.get(um[1]) || 0) + 1);
    }
  }
}

// ---------- записи крепежей ----------
const fastRecs = [];
{
  const stack = [...rootKids];
  while (stack.length) {
    const r = stack.pop();
    if (!r || !r.kids) continue;
    if (R.classCodeOf(r) === R.FASTENER_CLASS_CODE) fastRecs.push(r);
    for (const k of r.kids) if (k.type === 0 && k.kids && k.kids.length) stack.push(k);
  }
}

const isNum = (k) => k.type === 3 || k.type === 4 || k.type === 5 || k.type === 9 || k.type === 10;

console.log(`=== ${path.basename(B3D)} ===`);
console.log(`записей крепежа: ${fastRecs.length}; форм в каталоге: ${forms.size}`);

const rows = [];
for (const rec of fastRecs) {
  const uid = String(R.uidOf(rec));
  const nameKid = R.nameKid(rec);
  const name = nameKid ? String(nameKid.v) : '';
  const bigs = [];
  for (const f of rec.kids || []) {
    if (typeof f.v === 'number' && Math.abs(f.v) > 1000) bigs.push({ field: f.name || '?', v: f.v });
  }
  // разрешение формы: хеш → уникальный → имя
  let how = 'нет';
  let form = null;
  for (const b of bigs) {
    if (forms.has(b.v)) { how = `хеш:${b.field}`; form = forms.get(b.v); break; }
    if (seenBig.get(b.v) === 1) { how = `уник:${b.field}`; form = forms.get(b.v); break; }
  }
  if (!form) {
    const short = name.replace(/[\r\n].*$/s, '').replace(/\s+$/, '');
    const lst = byName.get(name) || byName.get(short);
    if (lst && lst.length) { how = `имя(${lst.length})`; form = lst[0]; }
  }
  // сколько деталей формы — свои отверстия фурнитуры
  const own = form ? form.parts.length : 0;
  // сколько форм с таким именем (конкуренция)
  const short = name.replace(/[\r\n].*$/s, '').replace(/\s+$/, '');
  const sameName = (byName.get(name) || byName.get(short) || []).length;
  const refHoles = refFast.get(uid) || 0;
  const furnHoles = refFurn.get(uid) || 0;
  rows.push({ uid, name, bigs, how, own, sameName, refHoles, furnHoles, parts: form ? form.parts : [] });
}

// ---------- сводные таблицы ----------
const key = (r) => `${r.refHoles > 0 ? 'сверлится' : 'НЕ сверлится'}`;
const tab = new Map();
for (const r of rows) {
  const k = key(r);
  const sub = `${r.how.startsWith('хеш') || r.how.startsWith('уник') ? 'по хешу' : 'по имени'}`;
  const kk = `${k} / ${sub}`;
  const t = tab.get(kk) || { n: 0, holes: 0 };
  t.n++;
  t.holes += r.own;
  tab.set(kk, t);
}
console.log('\n--- сводка (по эталону сверлится? / как нашли форму) ---');
for (const [k, t] of [...tab.entries()].sort()) console.log(`  ${k.padEnd(34)} крепежей=${String(t.n).padStart(4)}  деталей формы=${t.holes}`);

// ---------- по полям: какое поле резолвится, сколько деталей, сверлится ли ----------
const byField = new Map();
for (const r of rows) {
  const k = `${r.refHoles > 0 ? 'сверл' : 'НЕ'} | ${r.how} | деталей=${r.own} | hasMode=${r.parts.filter((p) => p.hasMode).length}`;
  const t = byField.get(k) || { n: 0, ex: [] };
  t.n++;
  if (t.ex.length < 3) t.ex.push(`${r.uid}«${String(r.name).replace(/\r?\n/g, ' ').slice(0, 34)}»`);
  byField.set(k, t);
}
console.log('\n--- по полю-резолверу ---');
for (const [k, t] of [...byField.entries()].sort()) console.log(`  ${k.padEnd(52)} ${String(t.n).padStart(4)}  ${t.ex.join(' | ')}`);

// ---------- значения Model / Weight по группам ----------
const valOf = (r, f) => { const b = r.bigs.find((x) => x.field === f); return b ? b.v : null; };
for (const f of ['Model', 'Weight', 'Mat', 'Color']) {
  const g = new Map();
  for (const r of rows) {
    const v = valOf(r, f);
    if (v === null) continue;
    const k = `${r.refHoles > 0 ? 'сверл' : 'НЕ'}`;
    const t = g.get(k) || { n: 0, vals: new Set() };
    t.n++; t.vals.add(v);
    g.set(k, t);
  }
  for (const [k, t] of g) console.log(`  поле ${f}: ${k} — крепежей=${t.n}, различных значений=${t.vals.size}`);
}

// разрез: сверлится ли в Базисе vs (форма по хешу? / сколько форм с тем же именем / деталей)
const cross = new Map();
for (const r of rows) {
  const byHash = r.how.startsWith('хеш') || r.how.startsWith('уник');
  const k = `Базис:${r.refHoles > 0 ? 'да' : 'нет'} | форма:${byHash ? 'по хешу' : 'по имени'}`;
  const t = cross.get(k) || { n: 0, uids: [] };
  t.n++; t.uids.push(r.uid);
  cross.set(k, t);
}
console.log('\n--- перекрёстная таблица ---');
for (const [k, t] of [...cross.entries()].sort()) console.log(`  ${k.padEnd(40)} ${t.n}`);

// ---------- подробности «лишних» ----------
const extra = rows.filter((r) => r.refHoles === 0 && r.how.startsWith('имя'));
console.log(`\n--- сверятся только по имени, но в Базисе НЕ сверлятся: ${extra.length} ---`);
for (const r of extra.slice(0, 30)) {
  console.log(`  uid=${r.uid} «${String(r.name).replace(/\r?\n/g, ' ').slice(0, 60)}»`);
  console.log(`     как=${r.how} деталей=${r.own} форм_с_именем=${r.sameName} refОтв=${r.refHoles} furn=${r.furnHoles}`);
  console.log(`     большие поля: ${r.bigs.map((b) => `${b.field}=${b.v}${forms.has(b.v) ? '(есть)' : ''}`).join(', ') || '—'}`);
}

// ---------- дамп конкретных uid ----------
for (const u of DUMP) {
  const r = rows.find((x) => x.uid === u);
  if (!r) { console.log(`\nuid ${u}: не найден`); continue; }
  console.log(`\n=== DUMP uid=${r.uid} «${String(r.name).replace(/\r?\n/g, ' ')}» ===`);
  console.log(`  refHoles=${r.refHoles} furnHoles=${r.furnHoles} форма=${r.how} деталей=${r.own}`);
  const rec = fastRecs.find((x) => String(R.uidOf(x)) === u);
  for (const f of (rec && rec.kids) || []) {
    let vs = '';
    if (typeof f.v === 'number') vs = String(f.v);
    else if (typeof f.v === 'string') vs = JSON.stringify(String(f.v).slice(0, 60));
    else if (f.type === 0) vs = `{${(f.kids || []).length} детей}`;
    else if (f.type === 7) vs = `blob[${(f.raw || f.v || []).length}]`;
    console.log(`    ${String(f.name).padEnd(18)} t=${f.type} ${vs}`);
  }
  if (r.parts.length) {
    console.log('  детали формы:');
    for (const p of r.parts) console.log(`     x=${p.x} y=${p.y} z=${p.z} flags=${p.flags} r=${p.r} depth=${p.depth} mode=${p.mode} hasMode=${p.hasMode}`);
  }
}
