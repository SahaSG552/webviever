// tools/b3d-seed-patch.mjs — хирургия SEED-шаблона под структуру текущего
// Базиса (замер по корпусу «В РАБОТУ» и дифу с реальным выводом Базиса
// 2026.9.11 — LMAR054fas/MEBCOM1221):
//
//   1. Крепёж: слот Elastic (пустой t0) между pos и ключом формы — у 100 %
//      крепежей корпуса ровно один t0 между pos и t4-ключом; без него Базис
//      читает ключ со сдвигом → форма не находится → габариты 0, сверлений
//      нет. Плюс uid t3 → t4 (в текущих файлах — int32).
//   2. Форма: реальный layout — [2]t3 kind, [3]t3 kind, [4]t5=16 (константа),
//      [5]t3=0, [6..11] bbox 6×t5 (объединение цилиндров деталей), детали с
//      9-м числом — режимом сверления (t3), флаг детали Z = −1.
//   3. Операция паза: реальный 8-слотный layout — имя t6, знак t6, сторона
//      t4=−1, thick t5, blob prof, blob traj, bool t1, blob128 (матрица,
//      единичная). Старый seed-операция имел лишний t3/t4 слот — Базис читал
//      со сдвигом и терял пазы.
//
// Запуск: node tools/b3d-seed-patch.mjs  →  печатает base64 и пишет seed-new.b3d.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SRC = path.resolve('src/b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords, parsePool } = await import(mod('records.js'));
const { serializeRecordsWithPool, deflateSync, sha512 } = await import(mod('writer.js'));
const { classCodeOf } = await import(mod('roles.js'));
const { SEED_B3D } = await import(mod('seed.js'));

const SALT = Uint8Array.from([0x8d, 0xba, 0x57, 0x08, 0xcc, 0x5e, 0x4d, 0xfe]);
const isNumT = (k) => [3, 4, 5, 10].includes(k.type) && typeof k.v === 'number';
const ANON = 0xffffffff;
const num = (name, type, v) => ({ name: undefined, idx: ANON, type, v, kids: [] });

const buf = SEED_B3D;
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const t = parseRecords(payload);
const pool = parsePool(payload);
const root = t.roots[0];

// ---------- 1. Крепёж: слот Elastic + uid t4 ----------
const branch = root.kids[4];
let fast = null, panel = null;
const walk = (r) => {
  const cc = classCodeOf(r);
  if (cc === 3001 && !fast) fast = r;
  if (cc === 4002 && !panel) panel = r;
  for (const k of r.kids || []) walk(k);
};
walk(branch);
if (!fast || !panel) throw new Error('в seed нет панели/крепежа');

{
  const kids = fast.kids;
  const posAt = kids.findIndex((k) => k.type === 0 && (k.kids || []).filter(isNumT).length === 7);
  if (posAt !== 3) throw new Error('крепёж: pos не на слоте 3: ' + posAt);
  // uid — первый числовой слот после имени (t6): [2]
  if (kids[2].type === 3) kids[2].type = 4;
  // Elastic: пустой t0 между pos и ключом (t4 после pos)
  const hashAt = kids.findIndex((k, i) => i > posAt && k.type === 4);
  if (hashAt - posAt !== 2) {
    kids.splice(posAt + 1, 0, { name: undefined, idx: ANON, type: 0, kids: [] });
  }
}
console.log('крепёж:', fast.kids.map((k) => 't' + k.type).join(','));

// ---------- 2. Формы — НЕ ТРОГАЕМ (вербатим).
// Ключ формы (Weight) — хеш содержимого, Базис валидирует его при загрузке:
// любая правка строки/числа/layout записи при родном ключе делает крепёж
// «пустым» (без габаритов и сверлений) — деградация 2026-11. Если seed
// собран из файла текущей версии Базиса, формы уже в актуальном layout.
const catalog = root.kids[3];
for (const f of catalog.kids) {
  const kids = f.kids || [];
  if (!(kids[0] && kids[0].type === 6)) throw new Error('форма: нет имени');
  const boxAt = kids.findIndex((k) => k.type === 0 && (k.kids || []).some((g) => g.type === 0 && (g.kids || []).filter(isNumT).length >= 7));
  const trans = boxAt >= 0 ? kids[boxAt] : null;
  if (!trans) throw new Error('форма ' + kids[0].v + ': нет контейнера деталей');
  console.log('форма (вербатим):', kids[0].v, ':', kids.map((k) => 't' + k.type + (isNumT(k) ? '=' + k.v : '')).join(','));
}

// ---------- 3. Операция паза — НЕ трогаем: старый seed-шаблон
// `6,6,3=2,4=-1,5,7(136),7(4),1,7(128)` — точная копия реальной операции из
// боевого АКАН024.b3d (сверено сигнатура-в-сигнатуру). Единичность матрицы
// blob128 обеспечивает patchCutGeometry при сохранении.

// ---------- Сериализация (как b3d-seed-build, шаги 7–8) ----------
const anon = (r) => {
  if (!(typeof r.name === 'string' && r.name) && !(Number(r.idx) >= 0 && Number(r.idx) < pool.names.length)) r.idx = ANON;
  for (const k of r.kids || []) anon(k);
};
for (const r of t.roots) anon(r);
const outPayload = serializeRecordsWithPool(t.roots, payload.subarray(0, pool.end), pool.names);
const z = deflateSync(outPayload);
const body = new Uint8Array(c.payloadStart + z.length);
body.set(buf.subarray(0, c.payloadStart));
body.set(z, c.payloadStart);
const salted = new Uint8Array(body.length + 8);
salted.set(body);
salted.set(SALT, body.length);
const out = new Uint8Array(body.length + 64);
out.set(body);
out.set(sha512(salted), body.length);
fs.writeFileSync('seed-new.b3d', out);
const b64 = Buffer.from(out).toString('base64');
fs.writeFileSync('seed-new.b64', b64);
console.log('seed-new.b3d', out.length, 'b64', b64.length);
