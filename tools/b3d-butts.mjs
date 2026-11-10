// tools/b3d-butts.mjs — сверка кромок (butt) импорта с эталоном.
//
// Показывает расхождения по полям и, для первых случаев, СЫРУЮ запись
// кромки из .b3d (все поля с именами и значениями) — чтобы вывести
// правильную раскладку ролей.
//
// Запуск: node tools/b3d-butts.mjs <file.b3d> [--limit N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));
const { edgeListKid, edgeOf, nameKid } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const file = argv[0];
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const LIMIT = Number((argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : 6));

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const roots = tree.roots;

function ourPanels(node, acc = []) {
  if (!node) return acc;
  if (node.type === 'panel') acc.push(node);
  for (const ch of node.children || []) ourPanels(ch, acc);
  return acc;
}
const ours = ourPanels(toViewerModel(roots).root);

/** Сырые записи кромок панелей (для дампа): uid панели → [rec]. */
const rawButts = new Map();
{
  const { childListKid, uidOf } = await import(mod('roles.js'));
  const rootKids = roots[0].kids;
  const visit = (rec, acc) => {
    const lk = edgeListKid(rec);
    if (lk) for (const e of lk.kids) acc.push(e);
    const ck = childListKid(rec);
    if (ck) for (const ch of ck.kids) visit(ch, acc);
  };
  const visitPanel = (rec, uid) => {
    const acc = [];
    const lk = edgeListKid(rec);
    if (lk) for (const e of lk.kids) acc.push(e);
    if (acc.length) rawButts.set(String(uid), acc);
    const ck = childListKid(rec);
    if (ck) for (const ch of ck.kids) visitPanel(ch, uidOf(ch));
  };
  const branch = rootKids[4];
  if (branch) for (const ch of branch.kids) visitPanel(ch, uidOf(ch));
}

const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(path.join(DIR, path.basename(file, '.b3d') + '.model.xml')));
const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)].map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
const refs = [];
{
  const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
  let pm;
  while ((pm = panelRe.exec(xml))) {
    let par = null;
    for (const n of nodeTags) if (n.at < pm.index && !n.self) par = n.a;
    const butts = [...pm[2].matchAll(/<butt\b([^>]*)\/>/g)].map((h) => attrsOf(h[1]));
    refs.push({ uid: par && par.uid, butts });
  }
}

const near = (a, b, eps = 0.01) => Math.abs(Number(a) - Number(b)) <= eps;
const tally = new Map();
let shown = 0;
for (let i = 0; i < Math.min(ours.length, refs.length); i++) {
  const our = (ours[i].panel && ours[i].panel.butts) || [];
  const ref = refs[i].butts;
  for (let j = 0; j < Math.min(our.length, ref.length); j++) {
    const a = our[j]; const b = ref[j];
    const diffs = [];
    if (String(a.mat || '') !== String(b.mat || '')) diffs.push('mat');
    if (String(a.matArt ?? '') !== String(b.matArt ?? '')) diffs.push('matArt');
    if (String(a.sign ?? '') !== String(b.sign ?? '')) diffs.push('sign');
    if (!near(a.thick, b.thick ?? 0)) diffs.push(`thick ${a.thick}≠${b.thick}`);
    if (!near(a.width, b.width ?? 0)) diffs.push(`width ${a.width}≠${b.width}`);
    if (!near(a.elem, b.elem ?? 0)) diffs.push(`elem ${a.elem}≠${b.elem}`);
    if (!near(a.allow, b.allow ?? 0)) diffs.push(`allow ${a.allow}≠${b.allow}`);
    if (!near(a.over, b.over ?? 0)) diffs.push(`over ${a.over}≠${b.over}`);
    if (!!a.clip !== (b.clip === '1')) diffs.push('clip');
    if (a.len !== undefined && !near(a.len, b.len ?? 0)) diffs.push(`len ${a.len}≠${b.len}`);
    if (!diffs.length) {
      if (shown < LIMIT) {
        shown++;
        const raw0 = (rawButts.get(String(refs[i].uid)) || [])[j];
        if (raw0) {
          console.log(`panel=${refs[i].uid} butt#${j} OK запись: ` +
            (raw0.kids || []).map((f) => `${f.name}[t${f.type}]=${f.v}`).join(' '));
        }
      }
      continue;
    }
    for (const d of diffs) {
      const k = d.split(' ')[0];
      tally.set(k, (tally.get(k) || 0) + 1);
    }
    if (shown < LIMIT) {
      shown++;
      console.log(`panel=${refs[i].uid} butt#${j}: ${diffs.join('; ')}`);
      console.log(`   наша:  ${JSON.stringify(a)}`);
      console.log(`   эталон: ${JSON.stringify(b)}`);
      const raw = (rawButts.get(String(refs[i].uid)) || [])[j];
      if (raw) {
        console.log(`   запись .b3d: ${(raw.kids || []).map((f) => `${f.name}[t${f.type}]=${f.v}`).join(' ')}`);
      }
    }
  }
}
console.log('\nитого расхождений по полям:');
for (const [k, n] of [...tally.entries()].sort((x, y) => y[1] - x[1])) console.log(`  ${k}: ${n}`);

