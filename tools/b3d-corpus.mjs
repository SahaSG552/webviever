// tools/b3d-corpus.mjs — корпусная проверка РЕАЛЬНОЙ реализации (src/b3d/*).
//
// Сверяет панели, найденные вьюером (selectModelPanels → toViewerModel),
// с эталоном model.xml по всему корпусу. Это главный тест на «файл открылся».
//
// Запуск: node tools/b3d-corpus.mjs [--dir <папка>] [--only A,B] [--maxmb N] [--no-ref]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;

const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { selectModelPanels } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);

const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '40'));
const ONLY = arg('--only', '') ? arg('--only', '').split(',').map((s) => s.trim().toLowerCase()) : null;

const r3 = (v) => Math.round(v * 1000) / 1000;
const key1 = (name, p) => `${name}@${r3(p.x)};${r3(p.y)};${r3(p.z)}`;

/**
 * XML-выгрузка Базиса пишется в windows-1251 ⇒ символы вне кодировки
 * заменяются на '?'. Имя из .b3d надо привести к тому же виду, иначе
 * панель «Профиль ―» не совпадёт с эталонным «Профиль ?».
 */
let CP1251 = null;
function cp1251Lossy(s) {
  if (!CP1251) {
    CP1251 = new Set();
    const dec = new TextDecoder('windows-1251');
    const one = new Uint8Array(1);
    for (let i = 0; i < 256; i++) {
      one[0] = i;
      const ch = dec.decode(one);
      if (ch !== '\uFFFD') CP1251.add(ch);
    }
  }
  let out = '';
  for (const ch of String(s)) out += CP1251.has(ch) ? ch : '?';
  return out;
}

/** Панели эталона model.xml → ключи (имя, позиция). */
function refPanels(file) {
  const raw = fs.readFileSync(file);
  let s;
  try { s = new TextDecoder('windows-1251').decode(raw); } catch { s = raw.toString('utf8'); }
  const map = new Map();
  for (const m of s.matchAll(/<node type="panel"([^>]*)>/g)) {
    const nm = / name="([^"]*)"/.exec(m[1]);
    const ps = / pos="([^"]*)"/.exec(m[1]);
    if (!nm || !ps) continue;
    const [a, b, c] = ps[1].split(';').map(Number);
    map.set(key1(nm[1], { x: a, y: b, z: c }), nm[1]);
  }
  return map;
}

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

console.log(`корпус: ${files.length} файлов (<= ${MAXMB} МБ) из ${DIR}\n`);

let tHit = 0; let tMiss = 0; let tSpur = 0; let tRef = 0; let tExact = 0; let tFiles = 0; let tPanels = 0;
const bad = [];
for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  const t0 = Date.now();
  let panels; let recCount; let rootKids = [];
  try {
    const buf = fs.readFileSync(file);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    const tree = parseRecords(payload);
    recCount = tree.count;
    rootKids = (tree.roots[0] && tree.roots[0].kids) || [];
    panels = selectModelPanels(tree.roots, {});
  } catch (e) {
    console.log(`!! ${base}: чтение не удалось — ${e.message}`);
    continue;
  }
  const ref = fs.existsSync(refFile) && !has('--no-ref') ? refPanels(refFile) : null;
  const keys = new Set(panels.map((p) => key1(cp1251Lossy(p.panel.name), p.panel.pos)));
  tPanels += panels.length;

  if (!ref) {
    console.log(`=== ${base}: панелей ${panels.length} (эталона нет) | ветка модели = [${rootKids[4] ? rootKids[4].name : '—'}] | ${Date.now() - t0} мс`);
    continue;
  }
  let hit = 0; let spur = 0;
  for (const k of keys) (ref.has(k) ? hit++ : spur++);
  let miss = 0;
  for (const k of ref.keys()) if (!keys.has(k)) miss++;
  tHit += hit; tMiss += miss; tSpur += spur; tRef += ref.size; tFiles++;
  const exact = miss === 0 && spur === 0;
  if (exact) tExact++;
  else bad.push(base);
  console.log(`=== ${base}: панелей ${panels.length} / эталон ${ref.size} → hit ${hit} miss ${miss} spur ${spur} ${exact ? '✅' : '⚠'}`);
  if (!exact) {
    const missNames = [...ref.entries()].filter(([k]) => !keys.has(k)).slice(0, 8).map(([, v]) => v);
    const spurList = [...keys].filter((k) => !ref.has(k)).slice(0, 8).map((k) => k.split('@')[0]);
    console.log(`    miss[${missNames.join(' | ')}]`);
    console.log(`    spur[${spurList.join(' | ')}]`);
  }
}

console.log(`\n=== ИТОГ: файлов с эталоном ${tFiles}, из них точных ${tExact}`);
console.log(`    эталонных панелей ${tRef}, найдено панелей ${tPanels}, hit ${tHit}, miss ${tMiss}, spur ${tSpur}`);
console.log(`    полнота ${tRef ? Math.round((tHit / tRef) * 1000) / 10 : 0}%, точность ${tHit + tMiss ? Math.round((tHit / (tHit + tSpur)) * 1000) / 10 : 0}%`);
if (bad.length) console.log(`    расхождения: ${bad.join(', ')}`);
