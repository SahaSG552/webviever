// tools/b3d-ref-panel.mjs — сырой фрагмент эталонного model.xml для панели.
// Запуск: node tools/b3d-ref-panel.mjs <file.model.xml> <panelUid>
import fs from 'node:fs';
import path from 'node:path';

const file = process.argv[2];
const want = process.argv[3];
const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(file));

const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)]
  .map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
let pm;
while ((pm = panelRe.exec(xml))) {
  let par = null;
  for (const n of nodeTags) if (n.at < pm.index && !n.self) par = n.a;
  if (!par || String(par.uid) !== String(want)) continue;
  console.log(`<node ${JSON.stringify(par)}>`);
  console.log(`<panel ${pm[1]}>`);
  console.log(pm[2].replace(/<h /g, '\n<h '));
  console.log('</panel>');
}
