// tools/b3d-worldpos.mjs — мировые рамки узлов (адаптер vs ручной обход).
//
// Печатает мировую позицию узла по uid: из collectModel (движок сверления)
// и по ручному обходу записей — для сверки.
//
// Запуск: node tools/b3d-worldpos.mjs <file.b3d> [--uid=294] [--all]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { collectModel } = await import(mod('adapter.js'));
const R = await import(mod('roles.js'));
const { quatMul, quatRot } = await import(mod('xform.js'));

const argv = process.argv.slice(2);
const FILE = argv.find((a) => !a.startsWith('--'));
const uidArg = argv.find((a) => /^--uid=/.test(a));
const UID = uidArg ? uidArg.slice(6) : null;

const buf = fs.readFileSync(FILE);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;

console.log(`=== ${path.basename(FILE)} ===`);
const mi = R.modelRootIndex(roots);
const branch = ((roots[0] && roots[0].kids) || [])[mi];
console.log(`ветка модели: корень[${mi}]; объектов верхнего уровня: ${(branch && branch.kids || []).length}`);
for (const [i, k] of ((branch && branch.kids) || []).entries()) {
  const nm = R.nameKid(k);
  console.log(`   [${i}] ${R.objectType(k) || '?'} uid=${R.uidOf(k)} «${nm ? String(nm.v).replace(/\r/g, ' ').trim() : ''}»`);
}

// адаптер: мировые рамки панелей
const cm = collectModel(roots);
console.log(`\nпанелей у адаптера: ${cm.panelList.length}`);
for (const pl of cm.panelList.slice(0, 12)) {
  console.log(`   uid=${pl.node.uid} «${pl.node.name}» мир=${pl.p.map((v) => Math.round(v * 1000) / 1000).join(';')}`);
}

// ручной обход: как в дифф-инструменте
function manualWalk() {
  const out = new Map();
  function walk(rec, parent, pW, qW) {
    const uid = R.uidOf(rec);
    if (uid !== undefined) {
      const pk = R.posKid(rec);
      const pc = pk ? R.posComponents(pk) : null;
      const q = R.quatOf(rec);
      const lp = pc ? [pc.x, pc.y, pc.z] : [0, 0, 0];
      const qq = q ? [q.x, q.y, q.z, q.w] : [0, 0, 0, 1];
      const rp = quatRot(qW, lp);
      const world = [pW[0] + rp[0], pW[1] + rp[1], pW[2] + rp[2]];
      out.set(String(uid), { name: R.nameKid(rec) ? String(R.nameKid(rec).v).replace(/\r/g, ' ').trim() : '', world, quat: qq, chain: (parent && parent.chain || []).concat([`${R.objectType(rec)}#${uid}`]) });
      const wq = quatMul(qW, qq);
      const lk = R.childListKid(rec);
      for (const ch of (lk && lk.kids) || []) walk(ch, out.get(String(uid)), world, wq);
    } else {
      const lk = R.childListKid(rec);
      for (const ch of (lk && lk.kids) || []) walk(ch, parent, pW, qW);
    }
  }
  if (branch) for (const ch of (branch.kids || [])) walk(ch, null, [0, 0, 0], [0, 0, 0, 1]);
  return out;
}
const mw = manualWalk();
console.log(`\nручной обход: узлов ${mw.size}`);
for (const [uid, e] of mw) {
  if (UID && uid !== UID) continue;
  if (!UID && e.world.some((v) => Math.abs(v) > 100000)) {
    console.log(`   !!! uid=${uid} «${e.name}» мир=${e.world.map((v) => Math.round(v)).join(';')} цепочка=${e.chain.join(' → ')}`);
  }
}
if (UID) {
  const e = mw.get(UID);
  if (e) console.log(`\nuid=${UID} «${e.name}» ручной мир=${e.world.map((v) => Math.round(v * 1000) / 1000).join(';')} цепочка=${e.chain.join(' → ')}`);
}
