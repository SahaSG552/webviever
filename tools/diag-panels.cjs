'use strict';
// diag-panels.cjs — ИСТОРИЧЕСКИЙ инструмент (сентябрь-октябрь 2026), оставлен как
// объяснение старой поломки. Считает кандидатов по СТАРОМУ правилу
// «замкнутый контур + глубина ≤ 3 + код 4002» — на реальных файлах оно даёт 0
// (строки «closed&D<=3=0» ниже — это и есть та поломка).
//
// ДЕЙСТВУЮЩИЙ инструмент: tools/b3d-corpus.mjs (сверка панелей с эталоном model.xml)
// и tools/b3d.structure.test.mjs. Правила — в src/b3d/roles.js, см. AGENTS.md §2–3.
//
// Запуск из корня проекта: node tools/diag-panels.cjs
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const b3d = (f) => import(pathToFileURL(path.join(__dirname, '..', 'src', 'b3d', f)).href);
const ROOT = path.join(__dirname, '..');

const FILES = [
  'public/samples/Test.b3d',
  'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ/LERCOM1058.b3d',
  'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ/MEBCOM1217.b3d',
];

const nameOf = (r) => (r.kids || []).find((k) => (k.name === 'name' || k.name === 'Name') && k.type === 6);

// pos-подобный kid: под-объект с Rx/Ry (или похожими координатами).
const posOf = (r) => (r.kids || []).find((k) => {
  const ks = k.kids || [];
  const nm = new Set(ks.map((x) => String(x.name)));
  return (nm.has('Rx') && nm.has('Ry')) || (nm.has('X') && nm.has('Y'));
});

const blobsOf = (r) => (r.kids || []).filter((k) => k.type === 7 && k.raw);
const isNum = (k) => k.type === 4 || k.type === 5 || k.type === 10;

function pathOf(parents, rec) {
  const parts = parents.map((p) => {
    const nm = nameOf(p);
    return nm ? String(nm.v).slice(0, 24) : (p.name != null ? String(p.name) : '#' + p.idx);
  });
  const nm = nameOf(rec);
  parts.push(nm ? String(nm.v).slice(0, 24) : '#' + rec.idx);
  return parts.join(' > ');
}

(async () => {
  const { isB3d, parseContainer, inflatePayload } = await b3d('container.js');
  const { parseRecords } = await b3d('records.js');
  const { decodeBlob, primPathClosed } = await b3d('geom.js');
  const { isPanelRec } = await b3d('roles.js');
  const { toViewerModel } = await b3d('adapter.js');

  for (const f of FILES) {
    const p = path.isAbsolute(f) ? f : path.join(ROOT, f);
    const label = path.basename(p);
    const buf = fs.readFileSync(p);
    const c = parseContainer(buf);
    const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
    const tree = parseRecords(payload);
    const roots = tree.roots;
    const root = roots[0];

    let total = 0, named = 0, withPos = 0, closed = 0, num4002 = 0;
    let isPanelHits = 0, closed4002 = 0, depthOkClosed = 0, depthOk4002 = 0;
    const depthHist = {};
    const samples = [];
    const stack = roots.map((r) => ({ r, d: 0, parents: [] }));
    while (stack.length) {
      const { r, d, parents } = stack.pop();
      total++;
      const nm = nameOf(r);
      if (nm) named++;
      let hasPos = false, hasClosed = false;
      if (nm) {
        if (posOf(r)) {
          withPos++;
          hasPos = true;
          hasClosed = blobsOf(r).some((b) => {
            const prims = decodeBlob(b.raw);
            return !!prims && primPathClosed(prims);
          });
          if (hasClosed) closed++;
        }
      }
      const nums = (r.kids || []).filter(isNum).map((k) => `${k.name}=${k.v}`);
      const has4002 = (r.kids || []).some((k) => isNum(k) && k.v === 4002);
      if (has4002) num4002++;
      if (isPanelRec(r)) isPanelHits++;
      if (hasClosed && has4002) closed4002++;
      if (hasClosed && d <= 3) depthOkClosed++;
      if (hasClosed && has4002 && d <= 3) depthOk4002++;
      if (hasClosed && has4002) {
        depthHist[d] = (depthHist[d] || 0) + 1;
        if (samples.length < 5) samples.push({ d, path: pathOf(parents, r), nums: nums.join(',').slice(0, 200) });
      }
      const nextParents = parents.concat([r]);
      for (const k of (r.kids || [])) stack.push({ r: k, d: d + 1, parents: nextParents });
    }

    const model = toViewerModel(roots);
    console.log(`\n=== ${label}`);
    console.log(`bytes=${buf.length} isB3d=${isB3d(buf)} roots=${roots.length} recs=${tree.count} maxDepth=${tree.maxDepth} rootKids=${(root && root.kids || []).length}`);
    console.log(`total=${total} named=${named} withPos=${withPos} closedContour=${closed} num4002=${num4002} named+closed+4002=${closed4002}`);
    console.log(`isPanelRec=${isPanelHits} closed&D<=3=${depthOkClosed} closed&4002&D<=3=${depthOk4002}`);
    console.log(`depthHist(named+pos+closed+4002)=${JSON.stringify(depthHist)}`);
    for (const s of samples) console.log(`  sample d=${s.d} path=${s.path} nums=[${s.nums}]`);
    console.log(`adapter: panels=${model.extras.panels} unknown=${model.extras.unknown} records=${model.extras.records} children=${model.root.children.length}`);
    if (model.root.children.length) {
      console.log('  first:', model.root.children.slice(0, 3).map((n) => `${n.name}@${n.pos.x},${n.pos.y},${n.pos.z}`).join(' | '));
    }
  }
})().catch((e) => { console.error(e); process.exit(1); });
