// tools/b3d-front-tex-names.mjs — есть ли в .b3d имена полей-носители front/tex?
//
// Ищем по ВСЕМУ дереву записей (не только панели) имена записей и имена полей,
// содержащие front / text / orient / face. Эталон выгружает
// panel front="<faceType>" tex="<textureOrientation>"
// (export_model_xml.js:288 → o.FrontFace, o.TextureOrientation).
//
// node tools/b3d-front-tex-names.mjs [--dir <папка>] [--maxmb N] [--files K]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const FILES = Number(arg('--files', '0'));            // 0 = все

const RE = /(front|text|texture|orient|face|лиц)/i;

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

const names = new Map();     // имя (запись или поле) → вхождения
let done = 0;

const bump = (s) => {
  const k = String(s);
  if (RE.test(k)) names.set(k, (names.get(k) || 0) + 1);
};

const visit = (rec) => {
  bump(rec.name);
  for (const k of rec.kids || []) {
    bump(k.name);
    if (k.type === 0) visit(k);
  }
};

for (const file of files) {
  if (FILES && done >= FILES) break;
  const buf = new Uint8Array(fs.readFileSync(file));
  let tree;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    tree = parseRecords(payload);
  } catch (e) { console.log(`!! ${path.basename(file)}: ${e.message}`); continue; }
  for (const r of tree.roots) visit(r);
  done++;
}

console.log(`файлов: ${done}`);
const list = [...names.entries()].sort((a, b) => b[1] - a[1]);
console.log(`кандидатов-имён: ${list.length}`);
for (const [n, c] of list) console.log(String(c).padStart(8), n);
