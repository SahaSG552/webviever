// tools/b3d-holes-proto.mjs — ПРОТОТИП движка сверления: ищем правило по данным.
//
// Что есть в .b3d:
//   * каталог DrillMode — «форма» крепежа: Scale → Name[{Rx,Ry,Rz,MaxZ,MinX,MinY,Drawing,Owner}]
//     (позиция детали в системе крепежа, Drawing = радиус отверстия);
//   * запись фурнитуры ссылается на форму по хешу поля Weight;
//   * дерево модели: локальные pos/quat ⇒ мировая рамка (проверено: 1531/1531).
//
// Что делает движок Базиса: для каждой панели находит отверстия всех крепежей,
// ось которых пересекает панель, и пишет их в локальные координаты панели.
//
// Инструмент сопоставляет каждое эталонное отверстие с деталью формы и
// печатает признаки (сторона, глубина, диаметр) — по ним выводится правило.
//
// Запуск: node tools/b3d-holes-proto.mjs <file.b3d> [--limit N]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { toViewerModel } = await import(mod('adapter.js'));
const { classCodeOf, childListKid, objectType, posKid, posComponents, quatOf, uidOf } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const file = argv[0];
const DIR = 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
const LIMIT = Number((argv.includes('--limit') ? argv[argv.indexOf('--limit') + 1] : 40));

const isNum = (k) => k.type === 3 || k.type === 4 || k.type === 5 || k.type === 9 || k.type === 10;
const quatMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const quatRot = (q, v) => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ];
};
const quatConj = (q) => [-q[0], -q[1], -q[2], q[3]];

// --- .b3d ---
const buf = fs.readFileSync(file);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const tree = parseRecords(payload);
const rootKids = tree.roots[0].kids;

/** Детали формы крепежа: Scale → Name[{Rx,Ry,Rz,MaxZ,Drawing}] */
function catalogParts(rec) {
  // Scale — под-объект, у которого дети — группы с ≥7 числами (детали формы).
  // (Document тоже под-объект с под-объектом, но чисто текстовый.)
  const scale = (rec.kids || []).find((k) => k.type === 0 && (k.kids || []).some((x) =>
    x.type === 0 && (x.kids || []).filter((f) => isNum(f) && typeof f.v === 'number').length >= 7));
  if (!scale) return [];
  const out = [];
  for (const e of scale.kids || []) {
    const f = (e.kids || []).filter((x) => isNum(x) && typeof x.v === 'number');
    if (f.length < 7) continue;
    const g = (n) => (e.kids || []).find((x) => x.name === n);
    out.push({
      x: g('Rx') ? g('Rx').v : f[0].v,
      y: g('Ry') ? g('Ry').v : f[1].v,
      z: g('Rz') ? g('Rz').v : f[2].v,
      side: g('MaxZ') ? g('MaxZ').v : f[3].v,
      r: g('Drawing') ? g('Drawing').v : f[6].v,
    });
  }
  return out;
}
const catByWeight = new Map();
for (const k of (rootKids[3] ? rootKids[3].kids : [])) {
  const w = (k.kids || []).find((f) => f.name === 'Weight' && isNum(f));
  if (w) catByWeight.set(w.v, k);
}

/** Дерево модели с мировыми рамками (обход записей, как в adapter). */
function walkModel() {
  const out = [];
  const branch = rootKids[4];
  const visit = (rec, parentQ, parentP, depth) => {
    const type = objectType(rec);
    if (!type) return;
    const q = [quatOf(rec).x, quatOf(rec).y, quatOf(rec).z, quatOf(rec).w];
    const p = posComponents(posKid(rec));
    const wq = quatMul(parentQ, q);
    const wp = quatRot(parentQ, [p.x, p.y, p.z]).map((v, i) => v + parentP[i]);
    const node = { rec, type, q: wq, p: wp, uid: uidOf(rec), kids: [] };
    out.push(node);
    const lk = childListKid(rec);
    if (lk) for (const ch of lk.kids) visit(ch, wq, wp, depth + 1);
  };
  if (branch) for (const ch of branch.kids) visit(ch, [0, 0, 0, 1], [0, 0, 0], 0);
  return out;
}
const nodes = walkModel();

// --- детали крепежей в мире ---
const fastParts = [];
for (const n of nodes) {
  if (n.type !== 'fastener') continue;
  const w = (n.rec.kids || []).find((f) => f.name === 'Weight' && isNum(f));
  const cat = w ? catByWeight.get(w.v) : null;
  if (!cat) continue;
  for (const part of catalogParts(cat)) {
    const wp = quatRot(n.q, [part.x, part.y, part.z]).map((v, i) => v + n.p[i]);
    fastParts.push({ uid: n.uid, part, p: wp, q: n.q });
  }
}

// --- эталон ---
const xml = new TextDecoder('windows-1251').decode(fs.readFileSync(path.join(DIR, path.basename(file, '.b3d') + '.model.xml')));
const attrsOf = (s) => {
  const o = {};
  for (const a of s.matchAll(/([\w-]+)="([^"]*)"/g)) o[a[1]] = a[2];
  return o;
};
const nodeTags = [...xml.matchAll(/<node\b([^>]*?)(\/?)>/g)].map((m) => ({ a: attrsOf(m[1]), at: m.index, self: m[2] === '/' }));
const refPanels = [];
const panelRe = /<panel\b([^>]*)>([\s\S]*?)<\/panel>/g;
let pm;
while ((pm = panelRe.exec(xml))) {
  let par = null;
  for (const n of nodeTags) { if (n.at < pm.index && !n.self) par = n.a; }
  const holes = [...pm[2].matchAll(/<h\b([^>]*)\/>/g)].map((h) => attrsOf(h[1]));
  if (holes.length) refPanels.push({ uid: par && par.uid, holes, attrs: attrsOf(pm[1]) });
}

// --- сопоставление ---
let shown = 0;
let totalRef = 0; let explained = 0; let unexplained = 0;
const kinds = new Map();
for (const rp of refPanels) {
  const panel = nodes.find((n) => n.type === 'panel' && String(n.uid) === String(rp.uid));
  if (!panel) continue;
  const th = Number(rp.attrs.thickness) || 16;
  const inv = quatConj(panel.q);
  totalRef += rp.holes.length;
  for (const h of rp.holes) {
    const hp = quatRot(inv, [
      Number(h.x) - 0, Number(h.y) - 0, Number(h.z) - 0,
    ]);
    // позиция отверстия в панели → мировая (для поиска источника)
    const world = quatRot(panel.q, [Number(h.x), Number(h.y), Number(h.z)]).map((v, i) => v + panel.p[i]);
    const r = Number(h.r) || Number(h.d) / 2;
    // ищем деталь формы с тем же радиусом и близкой мировой позицией
    let best = null;
    let bestAny = null;
    for (const fp of fastParts) {
      const d = Math.hypot(fp.p[0] - world[0], fp.p[1] - world[1], fp.p[2] - world[2]);
      if (!bestAny || d < bestAny.d) bestAny = { fp, d };
      if (Math.abs(fp.part.r - r) > 0.01) continue;
      if (!best || d < best.d) best = { fp, d };
    }
    if (!best || best.d > 30) {
      unexplained++;
      const key = `НЕОБЪЯСНЁН d=${h.d} r=${h.r} depth=${h.depth} mode=${h.mode} fast=${h.fast} ` +
        `near: ${bestAny ? `${bestAny.fp.part.r.toFixed(2)}@${bestAny.d.toFixed(1)}` : 'нет'}`;
      kinds.set(key, (kinds.get(key) || 0) + 1);
      continue;
    }
    explained++;
    // локальные координаты детали в панели
    const rel = quatRot(inv, best.fp.p.map((v, i) => v - panel.p[i]));
    const axis = quatRot(inv, quatRot(best.fp.q, [1, 0, 0]));
    const key = `side=${best.fp.part.side} z=${rel[2].toFixed(1)} axisZ=${axis[2].toFixed(2)} ` +
      `holeZ=${Number(h.z).toFixed(1)} dz=${Number(h.dz).toFixed(1)} depth=${Number(h.depth).toFixed(1)} ` +
      `mode=${h.mode} th=${th}`;
    kinds.set(key, (kinds.get(key) || 0) + 1);
    if (shown < LIMIT) {
      shown++;
      console.log(`panel ${rp.uid}  деталь[z=${rel[2].toFixed(2)} side=${best.fp.part.side} ` +
        `R=${best.fp.part.r} own=${best.fp.part.depth} az=${axis[2].toFixed(2)} ax=${axis[0].toFixed(2)} ay=${axis[1].toFixed(2)}]` +
        ` → дырка[z=${Number(h.z)} dz=${Number(h.dz)} d=${h.d} depth=${h.depth} mode=${h.mode}] th=${th}`);
    }
  }
}
console.log(`\nотверстий в эталоне ${totalRef}; объяснено деталью формы ${explained}, не объяснено ${unexplained}`);
console.log('паттерны (объяснённые):');
for (const [k, n] of [...kinds.entries()].filter(([k]) => !k.startsWith('НЕОБЪЯСНЁН')).sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ×${n}  ${k}`);
console.log('паттерны (необъяснённые):');
for (const [k, n] of [...kinds.entries()].filter(([k]) => k.startsWith('НЕОБЪЯСНЁН')).sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ×${n}  ${k}`);
