// tools/b3d-front-tex-field.mjs — носитель front/tex: u8-поле записи панели,
// чьё ОТСУТСТВИЕ означает значение по умолчанию (XBS не сериализует default).
//
// Имя поля пляшет от файла к файлу, поэтому поле ищем ПОФАЙЛОВО: среди листовых
// полей записей-панелей берём то, которое вместе с одним «значением при
// отсутствии» предсказывает эталонный front / tex. Печатает точность по каждому
// файлу, имя-носитель и сам недостающий случай (для d0).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const roles = await import(mod('roles.js'));

const DIRI = process.argv.indexOf('--dir');
const DIR = DIRI >= 0 ? process.argv[DIRI + 1] : 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
// параметр вида «--maxmb 200» (один аргумент или два)
const numOpt = (name, dflt) => {
  const i = process.argv.indexOf(name);
  if (i >= 0) return Number(process.argv[i + 1]);
  const joined = process.argv.find((a) => a.startsWith(name + ' '));
  return joined === undefined ? dflt : Number(joined.split(' ')[1]);
};
const MAXMB = numOpt('--maxmb', 200);
const MAXVALS = numOpt('--values', 8);
const DETAIL = process.argv.includes('--detail');

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => fs.existsSync(path.join(DIR, f.replace(/\.b3d$/i, '.model.xml'))))
  .filter((f) => fs.statSync(path.join(DIR, f)).size <= MAXMB * 1024 * 1024)
  .map((f) => path.join(DIR, f)).sort();

const attrs = (s) => { const o = {}; for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2]; return o; };
function refByUid(xml) {
  const out = new Map();
  const nodeAt = (pos) => { let best = {}; const re = /<node\b([^>]*?)(\/?)>/g; let m;
    while ((m = re.exec(xml)) && m.index < pos) { if (m[2] === '/') continue; best = attrs(m[1]); } return best; };
  for (const pm of xml.matchAll(/<panel\b([^>]*)>/g)) {
    const par = nodeAt(pm.index);
    if (par.uid !== undefined) out.set(String(par.uid), attrs(pm[1]));
  }
  return out;
}

// листовые поля записи панели (имя с путём по под-объектам; дубликаты имён —
// первое значение, как в XBS-таблице свойств)
function leaves(rec, prefix, depth, out) {
  for (const k of rec.kids || []) {
    const key = prefix ? `${prefix}.${k.name}` : k.name;
    if (k.type === 0) { if (depth < 2) leaves(k, key, depth + 1, out); continue; }
    if (k.type === 7 || !out.has(key)) out.set(key, String(k.v));
  }
}

const stat = { front: { n: 0, good: 0 }, tex: { n: 0, good: 0 } };
const bad = [];

for (const file of files) {
  const buf = new Uint8Array(fs.readFileSync(file));
  const c = parseContainer(buf);
  const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
  const tree = parseRecords(payload);
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(file.replace(/\.b3d$/i, '.model.xml')));
  const refs = refByUid(xml);
  const recs = [];
  const walk = (rec) => { if (roles.isPanelRec(rec)) recs.push(rec); for (const k of rec.kids || []) if (k.type === 0) walk(k); };
  for (const r of tree.roots) walk(r);

  const panels = [];
  for (const rec of recs) {
    const ref = refs.get(String(roles.uidOf(rec)));
    if (!ref) continue;
    const own = new Map();
    leaves(rec, '', 0, own);
    panels.push({ own, front: ref.front ?? '', tex: ref.tex ?? '', name: String(roles.buildPanel(rec).name ?? '') });
  }
  if (!panels.length) continue;

  const line = [path.basename(file).replace(/\.b3d$/i, ''), `панелей ${panels.length}`];
  for (const answer of ['front', 'tex']) {
    // кандидаты: имена полей, значения которых принимают не больше MAXVALS видов
    const byKey = new Map();
    for (const p of panels) {
      for (const [k, v] of p.own) {
        if (!byKey.has(k)) byKey.set(k, new Set());
        if (byKey.get(k).size <= MAXVALS) byKey.get(k).add(v);
      }
    }
    const refVals = new Set(panels.map((p) => p[answer]));
    let best = null;
    for (const [k, vals] of byKey) {
      if (vals.size > MAXVALS) continue;
      // «значение при отсутствии» — из значений эталона
      for (const d of refVals) {
        let good = 0;
        for (const p of panels) {
          const v = p.own.has(k) ? p.own.get(k) : d;
          if (v === p[answer]) good++;
        }
        if (!best || good > best.good) best = { k, d, good };
      }
    }
    if (!best) { line.push(`${answer}: носителя нет`); continue; }
    stat[answer].n += panels.length;
    stat[answer].good += best.good;
    line.push(`${answer}: ${(100 * best.good / panels.length).toFixed(1)} % «${best.k}» (нет⇒${best.d})`);
    if (best.good < panels.length) {
      for (const p of panels) {
        const v = p.own.has(best.k) ? p.own.get(best.k) : best.d;
        if (String(v) !== p[answer]) bad.push({ file: path.basename(file), answer, key: best.k, d: best.d, v, actual: p[answer], name: p.name });
      }
    }
  }
  console.log(line.join('  ·  '));
}

console.log(`\nфронт по корпусу: front ${stat.front.good}/${stat.front.n} (${(100 * stat.front.good / stat.front.n).toFixed(2)} %) · tex ${stat.tex.good}/${stat.tex.n} (${(100 * stat.tex.good / stat.tex.n).toFixed(2)} %)`);
if (DETAIL) {
  const byFile = new Map();
  for (const b of bad) {
    const k = `${b.file} ${b.answer}`;
    byFile.set(k, (byFile.get(k) || 0) + 1);
  }
  console.log(`\nрасхождения (всего ${bad.length}):`);
  for (const [k, n] of byFile) console.log(`  ${n}\t${k}`);
  for (const b of bad.slice(0, 25)) console.log(`  ${b.file} ${b.answer}: поле «${b.key}»=${b.v} (нет⇒${b.d}) ⇒ предсказали ${b.v}, эталон ${b.actual}  «${b.name}»`);
}
