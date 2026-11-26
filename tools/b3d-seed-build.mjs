// tools/b3d-seed-build.mjs — сборка эталонной схемы src/b3d/seed.js из боевого .b3d.
//
// Запускать ТОЛЬКО при смене версии формата Базиса:
//   node tools/b3d-seed-build.mjs <source.b3d> <seed.b3d> [--base64]
//
// Что делает (СТРУКТУРНО — имена полей в .b3d пофайловые, отбор по типам/ролям):
//   1) панель-шаблон — реальная панель 2026.9 с пазом (контейнер операций,
//      операция с blob136-профилем, blob37-траекторией, объектом параметров и
//      128-байтовой матрицей) и списком кромок (одна запись остаётся шаблоном);
//   2) крепёж-шаблон с живой ссылкой на свою форму;
//   3) в каталоге сверления остаются две формы: форма этого крепежа и одна
//      простая (одна деталь);
//   4) строки обезличены, журнал пуст, превью 1×1;
//   5) контейнер пересобран (payload + zlib + SHA-512-хвост).
//
// Схема нужна, потому что Базис читает записи ПОЗИЦИОННО: раскладка записи
// должна совпадать с боевой (панель = [i32 класс][имя][арт][обозн][uid][pos]…,
// иначе uid/материал/пазы читаются со сдвигом — «деградация»: панели есть,
// фурнитура с габаритами 0, сверлений и пазов нет).
//
// Это dev-инструмент, в рантайме не используется.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SRC = path.resolve('src/b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer } = await import(mod('container.js'));
const { inflateSync } = await import(mod('inflate.js'));
const { parseRecords, parsePool } = await import(mod('records.js'));
const { serializeRecordsWithPool, deflateSync, sha512, encodeBlob, makePreviewPng } = await import(mod('writer.js'));
const { parseHeader, serializeHeader } = await import(mod('header.js'));
const { classCodeOf, posKid, nameKid, materialKid, opsKid, edgeListKid } = await import(mod('roles.js'));
const { formInfo } = await import(mod('forms.js'));

const SALT = Uint8Array.from([0x8d, 0xba, 0x57, 0x08, 0xcc, 0x5e, 0x4d, 0xfe]);
const [source, outPath] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const wantB64 = process.argv.includes('--base64');
if (!source || !outPath) {
  console.error('usage: node tools/b3d-seed-build.mjs <source.b3d> <seed.b3d> [--base64]');
  process.exit(2);
}

const buf = new Uint8Array(fs.readFileSync(source));
const c = parseContainer(buf);
const payload = inflateSync(buf, c.payloadStart, c.payloadEnd).data;
const t = parseRecords(payload);
const pool = parsePool(payload);
const clone = (r) => ({ name: r.name, idx: r.idx, nameIndex: r.nameIndex, type: r.type, v: r.v, raw: r.raw, kids: (r.kids || []).map(clone) });
const root = t.roots[0];
const set = (r, n, v) => { const k = (r.kids || []).find((x) => x.name === n); if (k) k.v = v; };

// Отбор записей структурно (роли, не имена).
const isPanel = (r) => classCodeOf(r) === 4002;
const isFast = (r) => classCodeOf(r) === 3001;

/** У панели есть настоящий паз: контейнер операций с операцией, у которой
 *  blob136-профиль + 128-матрица (+ объект параметров). */
function grooveOps(panel) {
  const box = opsKid(panel);
  if (!box) return [];
  return (box.kids || []).filter((op) => op.type === 0
    && (op.kids || []).some((k) => k.type === 7 && k.raw && k.raw.length === 128)
    && (op.kids || []).filter((k) => k.type === 7 && k.raw && k.raw.length !== 128).length >= 1);
}

// 1) Каталог сверления.
const catalog = root.kids[3];
if (!catalog || catalog.type !== 0 || !(catalog.kids || []).length) {
  throw new Error('в источнике нет каталога сверления (ребёнок корня № 3)');
}

// 2) Ветка модели — root[4] (имя ветки плавает: Trans/Value/AngleY/...).
const branch = root.kids[4];
const panels = [], fasts = [];
const walk = (r) => { if (isPanel(r)) panels.push(r); else if (isFast(r)) fasts.push(r); for (const k of r.kids || []) walk(k); };
walk(branch);
if (!panels.length || !fasts.length) throw new Error('в источнике нет панели/крепежа для шаблона');

// Панель-шаблон: с настоящим пазом; из них — с i32-uid (не u8-слот) и кромками.
const candidates = panels.filter((p) => grooveOps(p).length && posKid(p));
const withUid32 = candidates.filter((p) => {
  const nk = nameKid(p);
  const i = nk ? p.kids.indexOf(nk) : -1;
  for (let j = i + 1; j < p.kids.length; j++) {
    const k = p.kids[j];
    if (k.type === 3 || k.type === 4) return k.type === 4;
  }
  return false;
});
const panel = clone((withUid32[0] || candidates[0] || panels[0]));
const fast = clone(fasts[0]);
branch.kids = [fast, panel];

// 3) Формы: форма выбранного крепежа + одна простая (одна деталь) — донор.
const pk = posKid(fast);
const fastKeyKid = (() => {
  const kids = fast.kids || [];
  const pi = pk ? kids.indexOf(pk) : -1;
  for (let i = pi + 1; i < kids.length; i++) {
    const k = kids[i];
    if (k.type === 4 && typeof k.v === 'number') return k;
  }
  return null;
})();
const keep = [];
const keyOf = (f) => formInfo(f) && formInfo(f).key;
if (fastKeyKid && typeof fastKeyKid.v === 'number') {
  const own = (catalog.kids || []).find((f) => keyOf(f) === fastKeyKid.v);
  if (own) keep.push(own);
}
const simple = (catalog.kids || []).find((f) => {
  if (keep.includes(f)) return false;
  const info = formInfo(f);
  if (!info || !Number.isFinite(info.key) || !info.r || !info.depth) return false;
  // одна деталь — транс-контейнер с одним t0-ребёнком по ≥ 7 чисел
  const box = (f.kids || []).find((k) => k && k.type === 0
    && (k.kids || []).some((g) => g && g.type === 0 && (g.kids || []).filter((x) => [3, 4, 5, 10].includes(x.type) && typeof x.v === 'number').length >= 7));
  const parts = box ? box.kids.filter((k) => k.type === 0) : [];
  return parts.length === 1;
});
if (simple && !keep.includes(simple)) keep.push(simple);
if (!keep.length) throw new Error('в каталоге нет ни одной формы с деталями');
// Ключ крепежа — на оставшуюся форму (если своя не сохранилась).
if (fastKeyKid && !keep.some((f) => keyOf(f) === fastKeyKid.v)) fastKeyKid.v = keyOf(keep[0]);
catalog.kids = keep;

// 4) Панель: обезличить строки, обрезать списки до шаблона.
const panelBox = opsKid(panel);
panelBox.kids = grooveOps(panel).slice(0, 1);
const buttList = edgeListKid(panel);
if (buttList) buttList.kids = (buttList.kids || []).filter((k) => k.type === 0).slice(0, 1);
const nk = nameKid(panel);
if (nk) nk.v = 'Панель';
const mk = materialKid(panel);
if (mk) mk.v = 'Материал\r0110';
// строки после имени (арт/обозначение) — нейтральные
{
  const from = nk ? panel.kids.indexOf(nk) + 1 : 0;
  let si = 0;
  for (let j = from; j < panel.kids.length; j++) {
    const k = panel.kids[j];
    if (k.type === 6 && k !== mk) k.v = String(++si);
  }
}
const np = posKid(panel);
if (np) (np.kids || []).forEach((k, i) => { if (i < 7 && typeof k.v === 'number') k.v = [0, 0, 0, 0, 0, 0, 1][i]; });

// 5) Крепёж: обезличить, позиция в ноль, ключ — на свою форму.
const fnk = nameKid(fast);
if (fnk) fnk.v = 'Фурнитура';
const nf = posKid(fast);
if (nf) (nf.kids || []).forEach((k, i) => { if (i < 7 && typeof k.v === 'number') k.v = [0, 0, 0, 0, 0, 0, 1][i]; });

// 6) Формы: обезличить строки (имя формы и строки-описания внутри).
let fi = 0;
const scrubForm = (r) => {
  if (r.type === 6 && typeof r.v === 'string' && r.v) {
    const first = (catalog.kids || []).includes(r) ? 'Форма ' + (++fi) : 'Строка';
    r.v = first;
    r.raw = null;
  }
  for (const k of r.kids || []) scrubForm(k);
};
for (const f of keep) scrubForm(f);

// 7) Пустой журнал: ветка Front без детей.
const front = (root.kids || []).find((k) => k && k.name === 'Front');
if (front) front.kids = [];

// 8) Шапка: структура та же, строки обезличены.
const h = parseHeader(buf, c);
let si = 0;
const hdrScrub = (r) => {
  if (r.type === 6 && typeof r.v === 'string') {
    r.v = (r.name === 'Header' || r.name === 'Thumbnail' || r.name === 'Name') ? (++si === 1 ? 'Модель' : 'Модель') : '';
  }
  for (const k of r.kids || []) hdrScrub(k);
};
for (const r of h.roots) hdrScrub(r);
const headerBytes = serializeHeader(h.roots, h.tail);

// 9) Контейнер: префикс источника до PNG + 1x1 PNG + очищенная шапка.
const png = makePreviewPng();
let pngAt = -1;
const SIG = [0x89, 0x50, 0x4e, 0x47];
for (let i = 0; i + 4 <= buf.length; i++) {
  let ok = true;
  for (let j = 0; j < 4; j++) if (buf[i + j] !== SIG[j]) { ok = false; break; }
  if (ok) { pngAt = i; break; }
}
if (pngAt < 0) throw new Error('в источнике не найдено PNG-превью');
const beforePng = buf.subarray(0, pngAt - 4);
const prefix = new Uint8Array(beforePng.length + 4 + png.length + headerBytes.length);
prefix.set(beforePng, 0);
new DataView(prefix.buffer).setUint32(beforePng.length, png.length, true);
prefix.set(png, beforePng.length + 4);
prefix.set(headerBytes, beforePng.length + 4 + png.length);

// 10) payload + zlib + хвост SHA-512(body || salt8).
// Анонимные записи за границей пула помечаем явным 0xFFFFFFFF: иначе при
// добавлении новых имён их старые индексы стали бы чужими именами.
const anon = (r) => {
  if (!(typeof r.name === 'string' && r.name) && !(Number(r.idx) >= 0 && Number(r.idx) < pool.names.length)) r.idx = 0xffffffff;
  for (const k of r.kids || []) anon(k);
};
for (const r of t.roots) anon(r);
const outPayload = serializeRecordsWithPool(t.roots, payload.subarray(0, pool.end), pool.names);
const z = deflateSync(outPayload);
const body = new Uint8Array(prefix.length + z.length);
body.set(prefix);
body.set(z, prefix.length);
const salted = new Uint8Array(body.length + 8);
salted.set(body);
salted.set(SALT, body.length);
const out = new Uint8Array(body.length + 64);
out.set(body);
out.set(sha512(salted), body.length);
fs.writeFileSync(outPath, out);
console.log('seed', out.length, 'payload', outPayload.length, 'header', headerBytes.length, 'pngAt', pngAt,
  'panel kids', panel.kids.length, 'forms', keep.length);
if (wantB64) console.log(Buffer.from(out).toString('base64'));
