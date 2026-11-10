// tools/b3d-elastic-one.mjs — ПРИЦЕЛЬНЫЙ разбор одного .b3d на эластичный блок.
//
// Задача: на файле-примере (LMZHF673D1 — корпус с эластичным блоком и вложенными
// эластичными блоками ящиков) показать:
//   * дерево объектов модели (класс, тип, имя, uid) с отметкой блоков;
//   * полный под-объект параметров эластичности у каждого блока;
//   * все поля блока (ищем sizeMin/sizeMax/sizeStep и «условия»);
//   * где в файле лежат записи с осью 0..2 («секущие плоскости»).
//
// Запуск:
//   node tools/b3d-elastic-one.mjs <file.b3d> [--tree] [--depth N] [--fields] [--blocks]

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(PROJECT, 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;
const { parseContainer, inflatePayload } = await import(mod('container.js'));
const { parseRecords } = await import(mod('records.js'));
const { classCodeOf, objectType, uidOf, nameKid, childListKid, modelRootIndex, limitsDims, posKid, posComponents, contourBlobOf, quatOf } = await import(mod('roles.js'));

const argv = process.argv.slice(2);
const FILE = argv.find((a) => !a.startsWith('--'));
const has = (k) => argv.includes(k);
const num = (k, d) => (argv.includes(k) ? Number(argv[argv.indexOf(k) + 1]) : d);

if (!FILE) {
  if (!has('--corpus')) {
    console.error('usage: node tools/b3d-elastic-one.mjs <file.b3d> [--tree] [--depth N] [--fields] [--blocks] [--geo] [--planes-check]');
    console.error('       node tools/b3d-elastic-one.mjs --corpus [--dir D]');
    process.exit(1);
  }
  // ---------- корпусный режим ----------
  const DIR = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1] : 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ';
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const numK = (k) => k && typeof k.v === 'number' && (k.type === 3 || k.type === 4 || k.type === 5 || k.type === 10);
  const findElastic = (rec, depth) => {
    if (!rec || depth > 3) return null;
    for (const k of rec.kids || []) {
      if (k.type !== 0) continue;
      if (k.name === 'Elastic') return k;
      const hit = findElastic(k, depth - 1);
      if (hit) return hit;
    }
    return null;
  };
  const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.b3d')).sort();
  const elemHist = new Map(), recurseHist = new Map(), planesHist = new Map();
  let totalBlocks = 0, totalElastic = 0, totalArtPos = 0;
  for (const f of files) {
    const buf = fs.readFileSync(path.join(DIR, f));
    let roots;
    try {
      const c = parseContainer(buf);
      const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
      roots = parseRecords(payload).roots;
    } catch (e) { console.log(`  ${f}: НЕ ЧИТАЕТСЯ`); continue; }
    let blocks = 0, el = 0, artpos = 0;
    const walk = (rec) => {
      if (classCodeOf(rec) === 1005) {
        blocks++;
        const e = findElastic(rec, 3);
        if (e) {
          el++;
          for (const k of e.kids || []) {
            if (k.type !== 0) continue;
            artpos++;
            const fl = {};
            for (const x of k.kids || []) if (numK(x)) fl[x.name] = r3(x.v);
            const axis = fl.Elem === undefined ? 0 : fl.Elem;
            elemHist.set(axis, (elemHist.get(axis) || 0) + 1);
            recurseHist.set(fl.Recurse, (recurseHist.get(fl.Recurse) || 0) + 1);
          }
        }
        const pl = (rec.kids || []).find((k) => k.name === 'Planes' && k.type === 6);
        if (pl) planesHist.set(String(pl.v), (planesHist.get(String(pl.v)) || 0) + 1);
      }
      for (const k of rec.kids || []) if (k.type === 0) walk(k);
    };
    for (const r of roots) walk(r);
    totalBlocks += blocks; totalElastic += el; totalArtPos += artpos;
    console.log(`  ${f}: блоков ${blocks}, с Elastic ${el}`);
  }
  console.log(`\n  ИТОГО: блоков ${totalBlocks}, с Elastic ${totalElastic}, записей ArtPos ${totalArtPos}`);
  console.log(`  Elem (ось): ${[...elemHist.entries()].sort().map(([k, v]) => `${k}:${v}`).join('  ')}`);
  console.log(`  Recurse: ${[...recurseHist.entries()].map(([k, v]) => `${k}:${v}`).join('  ')}`);
  console.log(`  поле Planes (строка) у блоков: ${[...planesHist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `"${k}":${v}`).join('  ')}`);
  process.exit(0);
}

const f3 = (v) => Math.round(v * 1000) / 1000;
const isNum = (k) => k && typeof k.v === 'number' && (k.type === 3 || k.type === 4 || k.type === 5 || k.type === 10);

const buf = fs.readFileSync(FILE);
const c = parseContainer(buf);
const payload = await inflatePayload(buf, c.payloadStart, c.payloadEnd);
const roots = parseRecords(payload).roots;

const nameOf = (rec) => {
  const k = nameKid(rec);
  if (k) return String(k.v).replace(/\r/g, '').trim();
  const s = (rec.kids || []).find((x) => x.type === 6);
  return s ? String(s.v).replace(/\r/g, '').trim() : '';
};

/**
 * Под-объект параметров эластичности.
 * ИЗМЕРЕНО (LMZHF673D1): лежит как Document:t0 → { Elastic:t0 → { ArtPos:t0×N } },
 * где ArtPos = { Elem:int, Cuts:float, Recurse:float } — ось, положение плоскости, флаг.
 * Ищем по ИМЕНИ 'Elastic' (глубина 1..2), а не по эвристике «хэш/список».
 */
function elasticKid(rec) {
  // цепочка ИЗМЕРЕНА: block → Drawing:t0 → Document:t0 → Elastic:t0 → ArtPos×N
  const dig = (k, depth) => {
    if (k.type !== 0) return null;
    if (k.name === 'Elastic') return k;
    if (depth <= 0) return null;
    for (const k2 of k.kids || []) {
      const hit = dig(k2, depth - 1);
      if (hit) return hit;
    }
    return null;
  };
  for (const k of (rec && rec.kids) || []) {
    const hit = dig(k, 3);
    if (hit) return hit;
  }
  return null;
}

/** Компактная строка по списку плоскостей. */
function planesLine(el) {
  const out = [];
  for (const k of el.kids || []) {
    if (k.type !== 0) continue;
    const f = {};
    for (const x of k.kids || []) {
      if (x.type === 6) f[x.name] = String(x.v).replace(/\r/g, '').trim();
      else if (isNum(x)) f[x.name] = f3(x.v);
    }
    const keys = Object.keys(f);
    out.push(keys.length ? keys.map((q) => `${q}=${f[q]}`).join(',') : '(пусто)');
  }
  return out;
}

function dumpSub(sub, ind, depth) {
  for (const k of sub.kids || []) {
    let extra = '';
    if (k.type === 6) extra = ` = ${JSON.stringify(String(k.v).slice(0, 60))}`;
    else if (k.type === 0) extra = ` → {${(k.kids || []).map((x) => `${x.name}:t${x.type}`).join(',')}}`;
    else if (isNum(k)) extra = ` = ${f3(k.v)}`;
    console.log(`${ind}${k.name}:t${k.type}${extra}`);
    if (depth < 5 && k.type === 0) dumpSub(k, ind + '  ', depth + 1);
  }
}

// ---------- обход дерева модели ----------
const mi = modelRootIndex(roots);
const root = (roots[mi] && (roots[mi].kids || [])[0]) || roots[0];
const base = path.basename(FILE, '.b3d');
console.log(`=== ${base} ===`);
console.log(`модель: ветка #${mi} корня; тип корня = ${objectType(root)} (класс ${classCodeOf(root)})`);

const blocks = [];
const counters = new Map();

function visit(rec, depth, parent) {
  const code = classCodeOf(rec);
  const t = objectType(rec) || `?${code}`;
  counters.set(t, (counters.get(t) || 0) + 1);
  const el = code === 1005 ? elasticKid(rec) : null;
  if (code === 1005) blocks.push({ rec, el, depth, parent });

  if (has('--tree') && depth <= num('--depth', 3)) {
    const mark = el ? '  [ELASTIC]' : '';
    console.log(`${'  '.repeat(depth)}${t} cls=${code} uid=${uidOf(rec)} «${nameOf(rec)}»${mark}`);
  }

  const lk = childListKid(rec);
  if (lk) for (const ch of lk.kids || []) visit(ch, depth + 1, rec);
}
if (root) visit(root, 0, null);

console.log('\n--- сводка по типам ---');
for (const [t, n] of [...counters.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${t}: ${n}`);

console.log(`\n--- блоков (класс 1005): ${blocks.length}, из них с параметрами эластичности: ${blocks.filter((b) => b.el).length} ---`);

if (has('--blocks')) {
  for (const b of blocks) {
    console.log(`\n===== БЛОК «${nameOf(b.rec)}» uid=${uidOf(b.rec)} глубина=${b.depth} =====`);
    if (!b.el) { console.log('  (параметров эластичности нет)'); continue; }
    console.log(`  ключи Elastic: ${(b.el.kids || []).map((k) => `${k.name}:t${k.type}`).join(', ')}`);
    const pl = planesLine(b.el);
    pl.forEach((p, i) => console.log(`  [${i}] ${p}`));
  }
}

if (has('--fields')) {
  console.log('\n=== ПОЛЯ блоков (ищем min/max/step/условия) ===');
  for (const b of blocks.slice(0, 40)) {
    console.log(`\n-- ${nameOf(b.rec)} --`);
    for (const k of b.rec.kids || []) {
      if (k.type === 0) { console.log(`  ${k.name}:t0 → {${(k.kids || []).map((x) => `${x.name}:t${x.type}`).join(',')}}`); continue; }
      if (k.type === 6) { console.log(`  ${k.name}:t6 = ${JSON.stringify(String(k.v).slice(0, 40))}`); continue; }
      if (isNum(k)) { console.log(`  ${k.name}:t${k.type} = ${f3(k.v)}`); continue; }
      console.log(`  ${k.name}:t${k.type}`);
    }
  }
}

// ---------- сверка плоскостей с мировым габаритом блока ----------
if (has('--planes-check')) {
  const { quatMul, quatRot } = await import(mod('xform.js'));
  console.log('\n=== СВЕРКА плоскостей с габаритом блока ===');
  const AX = ['X', 'Y', 'Z'];

  // мировые рамки: рамка блока задана его под-узлом limits (w×h×d от его начала)
  const worldBoxes = new Map();
  function collect(rec, pW, qW) {
    const code = classCodeOf(rec);
    const lk = childListKid(rec);
    const kids = (lk && lk.kids) || [];
    if (code === 1001) {
      const d = limitsDims(rec);
      if (d) {
        const pk = posKid(rec);
        const pc = pk ? posComponents(pk) : null;
        const local = pc ? [pc.x, pc.y, pc.z] : [0, 0, 0];
        const corners = [];
        for (const X of [0, d.w]) for (const Y of [0, d.h]) for (const Z of [0, d.d]) {
          const rp = quatRot(qW.q, [local[0] + X, local[1] + Y, local[2] + Z]);
          corners.push([pW.rot[0] + rp[0], pW.rot[1] + rp[1], pW.rot[2] + rp[2]]);
        }
        const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
        for (const c of corners) for (let i = 0; i < 3; i++) { if (c[i] < mn[i]) mn[i] = c[i]; if (c[i] > mx[i]) mx[i] = c[i]; }
        worldBoxes.set(rec, { mn, mx, d });
      }
    }
    for (const ch of kids) {
      const pk = posKid(ch);
      const pc = pk ? posComponents(pk) : null;
      const lp = pc ? [pc.x, pc.y, pc.z] : [0, 0, 0];
      const q = quatOf(ch);
      const qq = q ? [q.x, q.y, q.z, q.w] : [0, 0, 0, 1];
      const rp = quatRot(qW.q, lp);
      const nq = quatMul(qW.q, qq);
      collect(ch, { rot: [pW.rot[0] + rp[0], pW.rot[1] + rp[1], pW.rot[2] + rp[2]] }, { q: nq });
    }
  }
  if (root) collect(root, { rot: [0, 0, 0] }, { q: [0, 0, 0, 1] });

  // рамка блока = рамка его первого limits-узла
  const blockBox = new Map();
  for (const b of blocks) {
    const lk = childListKid(b.rec);
    for (const ch of (lk && lk.kids) || []) {
      if (classCodeOf(ch) === 1001 && worldBoxes.has(ch)) { blockBox.set(b.rec, worldBoxes.get(ch)); break; }
    }
  }

  for (const b of blocks) {
    if (!b.el) continue;
    const box = blockBox.get(b.rec);
    console.log(`\n-- ${nameOf(b.rec)} (uid ${uidOf(b.rec)}) --`);
    if (box) console.log(`   габарит (мир): X ${f3(box.mn[0])}..${f3(box.mx[0])}  Y ${f3(box.mn[1])}..${f3(box.mx[1])}  Z ${f3(box.mn[2])}..${f3(box.mx[2])}`);
    for (const k of b.el.kids || []) {
      if (k.type !== 0) continue;
      const f = {};
      for (const x of k.kids || []) if (isNum(x)) f[x.name] = f3(x.v);
      const axis = f.Elem === undefined ? 0 : f.Elem; // Elem=0 (X) не сериализуется
      const cut = f.Cuts;
      let note = '';
      if (box && cut !== undefined) {
        const dmin = Math.abs(cut - box.mn[axis]);
        const dmax = Math.abs(cut - box.mx[axis]);
        note = ` | ${AX[axis]}: d(min)=${f3(dmin)} d(max)=${f3(dmax)}`;
        if (dmin < 0.01) note += ' ⇒ СОВПАДАЕТ С min';
        else if (dmax < 0.01) note += ' ⇒ СОВПАДАЕТ С max';
      }
      console.log(`   ось ${AX[axis]}  Cuts=${cut}${note}`);
    }
  }
}

// ---------- геометрия блоков: габаритная рамка + содержимое ----------
if (has('--geo')) {
  console.log('\n=== ГЕОМЕТРИЯ блоков (габаритная рамка + содержимое) ===');
  const dims = (rec) => {
    const d = limitsDims(rec);
    return d ? `w=${f3(d.w)} h=${f3(d.h)} d=${f3(d.d)}` : 'габарита нет';
  };
  for (const b of blocks) {
    if (!b.el) continue;
    console.log(`\n-- ${nameOf(b.rec)} (uid ${uidOf(b.rec)}) -- ${planesLine(b.el).join(' | ')}`);
    const lk = childListKid(b.rec);
    for (const ch of (lk && lk.kids) || []) {
      const cc = classCodeOf(ch);
      const nm = nameOf(ch);
      if (cc === 1001) console.log(`     рамка: ${dims(ch)}`);
      else if (cc === 4002) {
        const pk = posKid(ch);
        const pc = pk ? posComponents(pk) : null;
        const c = contourBlobOf(ch);
        console.log(`     панель «${nm}» pos=${pc ? `${f3(pc.x)};${f3(pc.y)};${f3(pc.z)}` : '?'} контур=${c ? `${c.count} примитивов` : 'нет'}`);
      } else console.log(`     ${cc} «${nm}»`);
    }
  }
}

// ---------- записи с осью 0..2 (плоскости) ----------
console.log('\n=== записи-«плоскости» (ось 0..2) в файле ===');
let planeRecs = 0;
function scanPlanes(rec, pathParts) {
  const code = classCodeOf(rec);
  const kids = rec.kids || [];
  const nums = kids.filter(isNum).map((k) => k.v);
  if (code === 9000 || (nums.length === 3 && nums.every((v) => v >= 0 && v <= 2) && kids.length <= 8)) {
    if (planeRecs < 25) {
      console.log(`  ${pathParts.join('/')} cls=${code} name=«${nameOf(rec)}» nums=[${nums.map(f3).join(', ')}]`);
    }
    planeRecs++;
  }
  for (const k of kids) if (k.type === 0) scanPlanes(k, pathParts.concat(k.name));
}
for (const r of roots) scanPlanes(r, [r.name || 'root']);
console.log(`  всего: ${planeRecs}`);
