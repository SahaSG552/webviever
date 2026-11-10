// tools/b3d-gap.mjs — что теряется при импорте .b3d по сравнению с эталонным model.xml.
//
// Запуск: node tools/b3d-gap.mjs <file.b3d> <file.model.xml>

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));

const b3dFile = process.argv[2];
const xmlFile = process.argv[3];

const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(xmlFile));
const attrs = (s) => {
  const o = {};
  for (const m of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[m[1]] = m[2];
  return o;
};

// --- разбор эталона: узлы по типам, панели по атрибутам ---
const nodes = [];
for (const m of xml.matchAll(/<node\b([^>]*)>/g)) {
  const a = attrs(m[1]);
  nodes.push(a);
}
const byType = {};
for (const n of nodes) byType[n.type] = (byType[n.type] || 0) + 1;

const panels = nodes.filter((n) => n.type === 'panel');
const quats = new Set(panels.map((p) => p.quat).filter(Boolean));
const nonIdentityQuat = panels.filter((p) => p.quat && p.quat !== '0;0;0;1');
// разрезаем XML на панели (по </panel>)
const panelBlocks = xml.split('<node ').filter((s) => /type="panel"/.test(s));
let withCuts = 0; let withHoles = 0; let cutsTotal = 0; let holesTotal = 0; let withButts = 0; let withPlastics = 0;
for (const b of panelBlocks) {
  const c = (b.match(/<cut\b/g) || []).length;
  const h = (b.match(/<hole\b/g) || []).length;
  if (c) withCuts++;
  if (h) withHoles++;
  cutsTotal += c; holesTotal += h;
  if (/<butt\b/.test(b)) withButts++;
  if (/<plastic\b/.test(b)) withPlastics++;
}
const depths = new Set();
{
  // приблизительная глубина по отступам
  for (const line of xml.split('\n')) {
    const m = /^( *)<node /.exec(line);
    if (m) depths.add(Math.round(m[1].length / 2));
  }
}

console.log(`=== ЭТАЛОН ${path.basename(xmlFile)}`);
console.log(`  узлов всего: ${nodes.length}, типов: ${JSON.stringify(byType)}`);
console.log(`  панелей: ${panels.length}`);
console.log(`  с cuts: ${withCuts} (всего пазов ${cutsTotal}), с holes: ${withHoles} (всего отверстий ${holesTotal})`);
console.log(`  с butts: ${withButts}, с plastics: ${withPlastics}`);
console.log(`  quat: различных ${quats.size}, НЕ тождественных ${nonIdentityQuat.length}`);
console.log(`  примеры quat: ${[...quats].slice(0, 5).join(' | ')}`);
console.log(`  уровней вложенности node: ${Math.min(...depths)}..${Math.max(...depths)}`);

// --- импорт .b3d ---
const buf = new Uint8Array(fs.readFileSync(b3dFile));
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const { root, extras } = toViewerModel(tree.roots);

// обход дерева импорта
const impTypes = {};
let impPanels = 0; let impCuts = 0; let impHoles = 0; let impButts = 0; let impFast = 0;
let impDepth = 0;
const impQuats = new Set();
const visit = (n, d) => {
  impDepth = Math.max(impDepth, d);
  impTypes[n.type] = (impTypes[n.type] || 0) + 1;
  if (n.type === 'panel') {
    impPanels++;
    impCuts += (n.panel?.cuts || []).length;
    impHoles += (n.panel?.holes || []).length;
    impButts += (n.panel?.butts || []).length;
  }
  if (n.type === 'fastener') impFast++;
  if (n.quat) impQuats.add(`${n.quat.x};${n.quat.y};${n.quat.z};${n.quat.w}`);
  for (const c2 of n.children || []) visit(c2, d + 1);
};
for (const n of root.children || []) visit(n, 1);

console.log(`\n=== ИМПОРТ .b3d ${path.basename(b3dFile)}`);
console.log(`  записей: ${extras.records}, узлов в дереве: ${extras.nodes}, глубина: ${impDepth}`);
console.log(`  по типам: ${JSON.stringify(impTypes)}`);
console.log(`  панелей: ${impPanels}, пазов: ${impCuts}, отверстий: ${impHoles}, кромок: ${impButts}, фурнитуры: ${impFast}`);
console.log(`  quat: различных ${impQuats.size} → ${[...impQuats].slice(0, 4).join(' | ')}`);

// --- что в дереве записи б3d (для сравнения) ---
const kidsRoot = tree.roots[0].kids;
console.log(`\n=== ВЕТКА МОДЕЛИ (корень #4 = ${kidsRoot[4]?.name})`);
const dumpTree = (rec, depth, maxDepth) => {
  if (depth > maxDepth) return;
  const k = rec.kids || [];
  for (const ch of k.slice(0, 6)) {
    const nm = (ch.kids || []).find((x) => x.type === 6);
    const cc = (ch.kids || []).some((x) => (x.type === 4 || x.type === 5 || x.type === 10) && x.v === 4002);
    console.log(`${'  '.repeat(depth + 1)}[${depth}] ${ch.name}:t${ch.type} n${k.length} ${nm ? '«' + String(nm.v).slice(0, 24) + '»' : ''} ${cc ? 'C4002' : ''}`);
    dumpTree(ch, depth + 1, maxDepth);
  }
  if (k.length > 6) console.log(`${'  '.repeat(depth + 1)}… ещё ${k.length - 6}`);
};
dumpTree(kidsRoot[4] || { kids: [] }, 0, 5);
