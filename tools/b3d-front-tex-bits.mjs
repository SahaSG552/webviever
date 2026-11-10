// tools/b3d-front-tex-bits.mjs — носитель front/tex внутри БИТ числовых полей панели.
//
// Предыдущие замеры (b3d-front-tex.mjs, -names, -pure, _ft-keys, _ft-absent)
// перебирали ЗНАЧЕНИЯ полей целиком и отсекали поля с большим числом различных
// значений. Если front/tex лежит в поле-флаге (bitmask), такое поле имеет тысячи
// различных значений и отсекалось — здесь проверяем отдельные биты.
//
// Для каждого (поле, бит) считаем согласованность: значение бита ⇒ единственный
// эталонный ответ; и покрытие — какую долю панелей оно вообще описывает.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const roles = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const opt = (k, d) => { const a = argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const DIR = opt('dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const TOP = Number(opt('top', 25));

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => fs.existsSync(path.join(DIR, f.replace(/\.b3d$/i, '.model.xml'))))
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

// key → Map(бит → Map(значение бита → Map(ответ → n)))
const acc = new Map();
const accTex = new Map();
const bump = (m, key, bit, bv, answer) => {
  let byBit = m.get(key); if (!byBit) m.set(key, byBit = new Map());
  let byVal = byBit.get(bit); if (!byVal) byBit.set(bit, byVal = new Map());
  let cell = byVal.get(bv); if (!cell) byVal.set(bv, cell = new Map());
  cell.set(answer, (cell.get(answer) || 0) + 1);
};

const NUMT = new Set([1, 2, 3, 4, 5, 9, 10]);
function numFields(rec) {
  const out = [];
  const push = (key, v) => { if (typeof v === 'number' || typeof v === 'bigint') out.push({ key, v }); };
  (rec.kids || []).forEach((k, i) => {
    if (k.type === 0) {
      (k.kids || []).forEach((kk, j) => {
        if (kk.type === 0) return;
        if (NUMT.has(kk.type)) { push(`${k.name}.${kk.name} (t${kk.type})`, kk.v); }
      });
      if (NUMT.has(k.type)) push(`${k.name} (t0)`, k.v);
    } else if (NUMT.has(k.type)) {
      push(`${k.name} (t${k.type})`, k.v);
      push(`[${i}] (t${k.type})`, k.v);
    }
  });
  return out;
}

const asBig = (v) => (typeof v === 'bigint' ? v : BigInt(Math.trunc(v)));
const bitOf = (v, b) => Number((asBig(v) >> BigInt(b)) & 1n);

let paired = 0;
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
  for (const rec of recs) {
    const ref = refs.get(String(roles.uidOf(rec)));
    if (!ref) continue;
    paired++;
    for (const f of numFields(rec)) {
      const maxBit = typeof f.v === 'bigint' ? 63 : (Math.abs(f.v) > 1 ? 40 : 8);
      for (let b = 0; b <= maxBit; b++) {
        let bv; try { bv = bitOf(f.v, b); } catch { continue; }
        bump(acc, f.key, b, bv, ref.front);
        bump(accTex, f.key, b, bv, ref.tex);
      }
    }
  }
}

const score = (m) => {
  const rows = [];
  for (const [key, byBit] of m) {
    for (const [bit, byVal] of byBit) {
      let tot = 0; let pure = 0; let both = 0;
      for (const byRef of byVal.values()) {
        let n = 0; for (const x of byRef.values()) n += x;
        tot += n; if (byRef.size === 1) pure += n;
      }
      if (byVal.size === 2) both = 1;
      rows.push({ key, bit, pure: pure / (tot || 1), tot, both });
    }
  }
  return rows.sort((a, b) => (b.pure - a.pure) || (b.tot - a.tot));
};

console.log(`файлов ${files.length} · панелей с эталоном ${paired}`);
for (const [label, m] of [['front', acc], ['tex', accTex]]) {
  console.log(`\n=== ${label}: биты полей (только те, что встречаются и 0, и 1) — по согласованности ===`);
  const rows = score(m).filter((r) => r.both && r.tot > paired * 0.1);
  for (const r of rows.slice(0, TOP)) {
    console.log(`${(100 * r.pure).toFixed(1).padStart(6)} %  n=${String(r.tot).padStart(6)} (${((100 * r.tot) / paired).toFixed(0).padStart(3)} %)  бит ${String(r.bit).padStart(2)}  ${r.key}`);
  }
  if (!rows.length) console.log('  (нет полей с обоими значениями бита, покрывающих > 10 % панелей)');
}
