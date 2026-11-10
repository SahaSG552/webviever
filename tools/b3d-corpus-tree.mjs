// tools/b3d-corpus-tree.mjs — поээлементная сверка дерева .b3d с эталоном model.xml
// по всему корпусу. Главный тест импорта.
//
// Имена сравниваются в cp1251-lossy-виде: эталон Базиса записан в windows-1251
// и символы вне кодировки заменяет на «?», поэтому «Профиль ―» в .b3d и
// «Профиль ?» в XML — это одно и то же имя.
//
// Запуск: node tools/b3d-corpus-tree.mjs [--dir <папка>] [--only A,B] [--maxmb N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { refTree, compareTrees } from './refcmp.mjs';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const MAXMB = Number(arg('--maxmb', '200'));
const ONLY = arg('--only', '') ? arg('--only', '').split(',').map((s) => s.trim().toLowerCase()) : null;

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !f.toLowerCase().includes('.rebuilt.'))
  .filter((f) => (ONLY ? ONLY.includes(path.basename(f, '.b3d').toLowerCase()) : true))
  .map((f) => path.join(DIR, f))
  .filter((f) => fs.statSync(f).size / 1048576 <= MAXMB)
  .sort();

let ok = 0; let bad = 0; let totalProblems = 0; let totalNodes = 0;
const failed = [];
for (const file of files) {
  const base = path.basename(file, '.b3d');
  const refFile = path.join(DIR, base + '.model.xml');
  if (!fs.existsSync(refFile)) continue;
  const buf = new Uint8Array(fs.readFileSync(file));
  let root;
  try {
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    const tree = parseRecords(payload);
    root = toViewerModel(tree.roots).root;
  } catch (e) {
    console.log(`!! ${base}: ${e.message}`);
    bad++;
    continue;
  }
  const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(refFile));
  const ref = refTree(xml);
  const problems = [];
  const nodes = compareTrees(root, ref, (kind, p, detail) => {
    problems.push(`${p}: ${kind}${detail ? ' ' + detail : ''}`);
  });
  totalNodes += nodes;
  totalProblems += problems.length;
  if (!problems.length) { ok++; console.log(`  ${base}: ✅ ${nodes} узлов — совпадение полное`); }
  else {
    bad++;
    failed.push(base);
    const kinds = new Map();
    for (const p of problems) {
      const k = p.replace(/^[^:]*: /, '').replace(/: .*$/, '');
      kinds.set(k, (kinds.get(k) || 0) + 1);
    }
    console.log(`  ${base}: ⚠ ${problems.length} расхождений (узлов ${nodes}): ${[...kinds.entries()].slice(0, 6).map(([k, n]) => `${k}×${n}`).join(', ')}`);
  }
}
console.log(`\n=== ИТОГ: файлов с эталоном ${ok + bad}, полное совпадение ${ok}, с расхождениями ${bad}`);
console.log(`    сверено узлов: ${totalNodes}, расхождений: ${totalProblems}`);
if (failed.length) console.log(`    расхождения: ${failed.join(', ')}`);
