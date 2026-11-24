// tools/b3d-seed-build.mjs — сборка эталонной схемы src/b3d/seed.js из боевого .b3d.
//
// Запускать ТОЛЬКО при смене версии формата Базиса:
//   node tools/b3d-seed-build.mjs <source.b3d> <seed.b3d> [--base64]
//
// Что делает:
//   1) оставляет в каталоге сверления две формы — 3x1 и 35x13;
//   2) оставляет в ветке модели одну панель 100x100x19 и один крепёж 3x1;
//   3) обезличивает материалы, шапку и журнал, ставит превью 1x1;
//   4) собирает контейнер заново (payload + zlib + SHA-512-хвост).
//
// Схема нужна, потому что Базис связывает поля ПО ИМЕНАМ: синтезированные
// имена он не понимает. Поэтому «сохранение без шаблона» пишет поверх этой
// вычищенной схемы, а не собирает формат с нуля.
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
const { classCodeOf } = await import(mod('roles.js'));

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
const get = (r, n) => (r.kids || []).find((x) => x.name === n);

// 1) Каталог сверления: по одной форме 3x1 и 35x13.
const catalog = root.kids[3];
const keep = [];
for (const f of catalog.kids || []) {
  const m = get(f, 'Model');
  if (!m) continue;
  const nm = m.v;
  if ((nm !== '3x1' && nm !== '35x13') || keep.some((k) => get(k, 'Model').v === nm)) continue;
  keep.push(f);
}
if (keep.length !== 2) throw new Error('в источнике нет форм 3x1 и 35x13');
catalog.kids = keep;
const key3x1 = get(keep.find((f) => get(f, 'Model').v === '3x1'), 'DateTime').v;

// 2) Ветка модели — root[4] (имя ветки плавает: Trans/Value/AngleY/...).
const branch = root.kids[4];
const panels = [], fasts = [];
const walk = (r) => { const cc = classCodeOf(r); if (cc === 4002) panels.push(r); else if (cc === 3001) fasts.push(r); for (const k of r.kids || []) walk(k); };
walk(branch);
if (!panels.length || !fasts.length) throw new Error('в источнике нет панели/крепежа для шаблона');
const panel = clone(panels[0]);
const fast = clone(fasts[0]);
branch.kids = [fast, panel];

// 3) Панель: 100x100x19, обезличенный материал, простой контур.
panel.name = 'MaxZ';
set(panel, 'Model', 'Панель');
set(panel, 'DirX', 100);
const np = get(panel, 'NavPos');
if (np) (np.kids || []).forEach((k, i) => { if (i < 7) k.v = [0, 0, 0, 0, 0, 0, 1][i]; });
set(panel, 'MaxY', 'Материал 1');
set(panel, 'Height', 19);
const contour = (panel.kids || []).find((k) => k.type === 7);
if (contour) contour.raw = encodeBlob([
  { t: 'line', x1: 0, y1: 0, x2: 100, y2: 0 },
  { t: 'line', x1: 100, y1: 0, x2: 100, y2: 100 },
  { t: 'line', x1: 100, y1: 100, x2: 0, y2: 100 },
  { t: 'line', x1: 0, y1: 100, x2: 0, y2: 0 },
]);

// 3a) Шаблон паза (§cuts): контейнер операций — ПОСЛЕДНИЙ ребёнок панели
// (замер по корпусу: 588/588). Запись операции клонируется патчером
// patchCuts при добавлении пазов; имена полей — из боевой схемы 2026
// (АКАН024), Базис интерпретирует структуру по типам, а не по именам.
const opsBox = (panel.kids || []).find((k) => k.type === 0 && (k.kids || []).length
  && (k.kids || []).some((g) => g.type === 0 && (g.kids || []).some((f) => f.type === 7 && f.raw)));
if (!opsBox) {
  const mkOp = () => ({
    name: 'Elem', type: 0, kids: [
      { name: 'Holes', type: 6, v: 'Groove' },
      { name: 'Model', type: 6, v: 'Groove' },
      { name: 'MoveX', type: 3, v: 2 },
      { name: 'Name', type: 4, v: -1 },
      { name: 'F115177197', type: 5, v: 8 },
      { name: 'GridSize', type: 7, raw: encodeBlob([
        { t: 'line', x1: 48, y1: 48, x2: 52, y2: 48 },
        { t: 'line', x1: 52, y1: 48, x2: 52, y2: 52 },
        { t: 'line', x1: 52, y1: 52, x2: 48, y2: 52 },
        { t: 'line', x1: 48, y1: 52, x2: 48, y2: 48 },
      ]) },
      { name: 'F1036458349', type: 7, raw: new Uint8Array(4) },
      { name: 'Thick', type: 1, v: false },
      { name: 'F118651483', type: 7, raw: new Uint8Array(128) },
    ],
  });
  panel.kids.push({ name: 'MaxY', type: 0, kids: [mkOp()] });
} else {
  // контейнер уже есть — оставляем ОДНУ операцию как шаблон
  opsBox.kids = opsBox.kids.filter((k) => k.type === 0).slice(0, 1);
  if (opsBox.kids.length) {
    // переставить в конец панели
    panel.kids = panel.kids.filter((k) => k !== opsBox);
    panel.kids.push(opsBox);
  }
}

// 4) Крепёж 3x1: ключ формы — из каталога, иначе Базис не найдёт форму.
fast.name = 'MaxZ';
set(fast, 'Model', '3x1');
set(fast, 'DirX', 101);
const nf = get(fast, 'NavPos');
if (nf) (nf.kids || []).forEach((k, i) => { if (i < 7) k.v = [0, 0, 0, 0, 0, 0, 1][i]; });
set(fast, 'DateTime', key3x1);

// 5) Пустой журнал, обезличенные материалы и камера.
if (root.kids[7]) root.kids[7].kids = [];
let mi = 0;
const scrub = (r) => { if (r.type === 6 && typeof r.v === 'string' && r.v) r.v = 'Материал ' + (++mi); for (const k of r.kids || []) scrub(k); };
if (root.kids[2]) scrub(root.kids[2]);

// 6) Шапка: структура та же, строки обезличены.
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

// 7) Контейнер: префикс источника до PNG + 1x1 PNG + очищенная шапка.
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

// 8) payload + zlib + хвост SHA-512(body || salt8).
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
console.log('seed', out.length, 'payload', outPayload.length, 'header', headerBytes.length, 'pngAt', pngAt);
if (wantB64) console.log(Buffer.from(out).toString('base64'));
