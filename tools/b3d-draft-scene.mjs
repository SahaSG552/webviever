// tools/b3d-draft-scene.mjs — проверка ПОСТРОЕНИЯ чертёжных объектов в сцене.
//
// Грузит .b3d production-кодом, строит сцену (build.js) и считает:
//   • сколько чертёжных объектов (limits/size3d/line3d/contour3d/auxline) создано;
//   • сколько вершин у каждого (по правилу геометрии);
//   • габарит всей чертёжной геометрии (в мировых координатах).
//
// Запуск: node tools/b3d-draft-scene.mjs <file.b3d> [--show N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));
const { buildScene, setDraftVisible } = await import(pathToFileURL(path.join(PROJECT, 'src', 'build.js')).href);
const THREE = await import(pathToFileURL(path.join(PROJECT, 'node_modules', 'three', 'build', 'three.module.js')).href);

const argv = process.argv.slice(2);
const file = argv[0];
const SHOW = Number((argv.includes('--show') ? argv[argv.indexOf('--show') + 1] : '3'));

if (!file || !fs.existsSync(file)) {
  console.error('usage: node tools/b3d-draft-scene.mjs <file.b3d> [--show N]');
  process.exit(1);
}

const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const model = toViewerModel(parseRecords(payload).roots);

// сцена без рендерера: three.js считает геометрию без DOM
const scene = { add() {} };
const group = buildScene(model, scene);

const byType = new Map();
let total = 0;
const samples = [];
const bmin = { x: Infinity, y: Infinity, z: Infinity };
const bmax = { x: -Infinity, y: -Infinity, z: -Infinity };
const v = new THREE.Vector3();

group.updateMatrixWorld(true);
group.traverse((o) => {
  if (!o.userData || !o.userData.draft) return;
  const n = o.userData.node;
  const t = n.type;
  byType.set(t, (byType.get(t) || 0) + 1);
  total++;
  const pos = o.geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    v.set(pos.getX(i), pos.getY(i), pos.getZ(i));
    const p = o.localToWorld(v);
    bmin.x = Math.min(bmin.x, p.x); bmin.y = Math.min(bmin.y, p.y); bmin.z = Math.min(bmin.z, p.z);
    bmax.x = Math.max(bmax.x, p.x); bmax.y = Math.max(bmax.y, p.y); bmax.z = Math.max(bmax.z, p.z);
  }
  if (samples.length < SHOW) {
    samples.push({
      type: t, name: n.name, verts: pos.count,
      body: n.body, visible: o.visible,
    });
  }
});

console.log(`${path.basename(file)}: чертёжных объектов в сцене — ${total}`);
for (const [t, k] of [...byType].sort()) console.log(`  ${t}: ${k}`);
const f = (x) => Math.round(x * 1000) / 1000;
console.log(`  габарит чертёжной геометрии (мир): ${f(bmin.x)}..${f(bmax.x)}, ${f(bmin.y)}..${f(bmax.y)}, ${f(bmin.z)}..${f(bmax.z)}`);

console.log('\nпримеры:');
for (const s of samples) {
  console.log(`  ${s.type} «${s.name}» вершин ${s.verts} visible=${s.visible} body=${JSON.stringify(s.body)}`);
}

// переключатель: по умолчанию выключено, после setDraftVisible(true) — видны
console.log('\nпереключатель:');
console.log(`  до:  видимых чертёжных = ${countVisible(group)}`);
setDraftVisible(group, true);
console.log(`  после setDraftVisible(true): видимых = ${countVisible(group)}`);
setDraftVisible(group, false);
console.log(`  после setDraftVisible(false): видимых = ${countVisible(group)}`);

function countVisible(g) {
  let n = 0;
  g.traverse((o) => { if (o.userData && o.userData.draft && o.visible) n++; });
  return n;
}
