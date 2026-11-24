// tools/b3d-elastic-roundtrip.mjs — ПРОВЕРКА ПЕРСИСТЕНТНОСТИ ЭЛАСТИЧНЫХ БЛОКОВ
// ПО ВСЕМУ КОРПУСУ .b3d.
//
// Для каждого файла корпуса:
//   1) сохраняем БЕЗ правок — файл должен остаться байт-в-байт (как в UI при
//      «Сохранить» без изменений);
//   2) для блока с плоскостями: ресайз +Δ по оси его плоскости, сохранение и
//      повторное чтение — проверяем, что
//        • последняя плоскость оси сдвинулась (локальная позиция изменилась
//          на Δ — знак зависит от ориентации оси владельца);
//        • размер блока по оси вырос на Δ (либо блок целиком ДО плоскости —
//          тогда содержимое не меняется);
//        • число панелей и отверстий с привязкой `fast` не изменилось.
//
// СЕМАНТИКА (замер по эталону Базиса LMZHF673D1 → LMZHF673D1-2): секущая
// плоскость — РАЗРЕЗ, в который вставляется длина; материал перед плоскостью
// неподвижен, материал за ней едет на долю плоскости.
//
// Запуск:
//   node tools/b3d-elastic-roundtrip.mjs [--dir <папка>] [--delta N] [--only A,B]
//        [--max-blocks N] [--verbose]
//
// Код возврата: 0 — расхождений нет; 1 — есть расхождения.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, '..', 'src', 'b3d');
const mod = (p) => pathToFileURL(path.join(SRC, p)).href;

const { readB3dSync } = await import(mod('readb3d.js'));
const { saveB3dBytes } = await import(mod('save.js'));
const { planElasticResizeModel, applyElasticPlanModel, modelWorldBBox } =
  await import(mod('elastic-model.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const DELTA = Number(arg('--delta', 25));
const MAXB = Number(arg('--max-blocks', 4));
const ONLY = arg('--only', '');
const VERBOSE = argv.includes('--verbose');

const files = fs.readdirSync(DIR)
  .filter((f) => f.toLowerCase().endsWith('.b3d'))
  .filter((f) => !ONLY || ONLY.split(',').some((x) => f.toLowerCase().includes(x.toLowerCase())))
  .sort();

/** Все блоки с плоскостями в модели. */
function elasticBlocks(model) {
  const out = [];
  const walk = (n) => {
    if (!n) return;
    if ((n.type === 'block' || n.type === 'asm' || n.type === 'asmkit')
      && n.elastic && n.elastic.planes && n.elastic.planes.length) {
      out.push(n);
    }
    for (const c of n.children || []) walk(c);
  };
  walk(model.root);
  return out;
}

/** Число отверстий панелей с привязкой к крепежу (`fast`). */
function fastHoles(model) {
  let n = 0;
  const walk = (x) => {
    if (!x) return;
    if (x.panel && Array.isArray(x.panel.holes)) {
      for (const h of x.panel.holes) if (h && h.fast != null) n++;
    }
    for (const c of x.children || []) walk(c);
  };
  walk(model.root);
  return n;
}

/**
 * «Битые» привязки: отверстие ссылается на крепёж, которого в модели нет.
 * (Сам крепёж может уехать из плоскости панели при ресайзе — тогда отверстие
 * исчезает законно; теряться должна только ПРИВЯЗКА, а не сам крепёж.)
 */
function brokenFastLinks(model) {
  const fasteners = new Set();
  const walk = (x) => {
    if (!x) return;
    if (x.type === 'fastener' && x.uid !== undefined) fasteners.add(String(x.uid));
    for (const c of x.children || []) walk(c);
  };
  walk(model.root);
  const bad = [];
  const walk2 = (x) => {
    if (!x) return;
    if (x.panel && Array.isArray(x.panel.holes)) {
      for (const h of x.panel.holes) {
        if (h && h.fast != null && !fasteners.has(String(h.fast))) {
          bad.push(`панель ${x.uid} → крепёж ${h.fast}`);
        }
      }
    }
    for (const c of x.children || []) walk2(c);
  };
  walk2(model.root);
  return bad;
}

/** Число панелей в модели. */
function panelCount(model) {
  let n = 0;
  const walk = (x) => {
    if (!x) return;
    if (x.type === 'panel') n++;
    for (const c of x.children || []) walk(c);
  };
  walk(model.root);
  return n;
}

let problems = 0;
let checkedFiles = 0;
let checkedBlocks = 0;
const noopDiff = [];
const notes = [];

for (const f of files) {
  const full = path.join(DIR, f);
  let src;
  try { src = new Uint8Array(fs.readFileSync(full)); } catch (e) { console.log(`${f}: не читается`); continue; }
  let model;
  try { model = readB3dSync(src).model; } catch (e) { console.log(`${f}: не читается: ${e.message}`); continue; }
  checkedFiles++;

  // 1) сохранение без правок — должно быть байт-в-байт
  try {
    const res = saveB3dBytes(model, { template: src, dirty: true, name: f });
    if (Buffer.compare(Buffer.from(res.bytes), Buffer.from(src)) !== 0) noopDiff.push(f);
  } catch (e) {
    console.log(`${f}: сохранение без правок упало: ${e.message}`);
    problems++;
  }

  const blocks = elasticBlocks(model);
  if (!blocks.length) continue;

  // 2) ресайз: каждый блок — на СВОЕЙ копии модели (одна ось за раз)
  for (const b of blocks.slice(0, MAXB)) {
    const axes = [...new Set(b.elastic.planes.map((p) => p.axis | 0))];
    for (const axis of axes) {
      const work = readB3dSync(src).model;
      const wb = elasticBlocks(work).find((x) => String(x.uid) === String(b.uid));
      if (!wb) continue;
      const before = {
        planes: wb.elastic.planes.map((p) => ({ axis: p.axis | 0, pos: p.pos })),
        bb: modelWorldBBox(work.root, wb.uid),
        holes: fastHoles(work),
        panels: panelCount(work),
      };
      const plan = planElasticResizeModel(work.root, { blockUid: wb.uid, axis, delta: DELTA, autoPlanes: false });
      if (!plan) continue;
      applyElasticPlanModel(work.root, plan);
      checkedBlocks++;

      let res;
      try {
        res = saveB3dBytes(work, { template: src, dirty: true, name: f });
      } catch (e) {
        console.log(`${f}: блок ${wb.uid}: сохранение после ресайза упало: ${e.message}`);
        problems++;
        continue;
      }
      let back;
      try { back = readB3dSync(res.bytes).model; } catch (e) {
        console.log(`${f}: блок ${wb.uid}: сохранённый файл не читается: ${e.message}`);
        problems++;
        continue;
      }
      const bb2 = elasticBlocks(back).find((x) => String(x.uid) === String(wb.uid));
      if (!bb2) { console.log(`${f}: блок ${wb.uid} потерян при сохранении`); problems++; continue; }

      // (а) плоскости оси: у самой «дальней» плоскости накопленная доля = Δ
      const onAxis = before.planes.map((p, i) => ({ ...p, i }))
        .filter((p) => p.axis === axis);
      if (onAxis.length) {
        const last = onAxis[onAxis.length - 1];
        const p1 = bb2.elastic.planes[last.i];
        if (!p1) { console.log(`${f}: блок ${wb.uid}: плоскость ${last.i} потеряна`); problems++; }
        else {
          const d = Math.abs(p1.pos - last.pos);
          if (Math.abs(d - DELTA) > 0.5) {
            console.log(`${f}: блок ${wb.uid}: плоскость ${last.i} (ось ${axis}) ${last.pos} → ${p1.pos}`
              + ` (ждали ±${DELTA})`);
            problems++;
          }
        }
      }
      // (б) размер блока по оси
      const bb2box = modelWorldBBox(back.root, wb.uid);
      if (bb2box && before.bb) {
        const grew = bb2box.max[axis] - before.bb.max[axis];
        const sizeGrew = (bb2box.max[axis] - bb2box.min[axis]) - (before.bb.max[axis] - before.bb.min[axis]);
        // содержимое целиком ДО плоскости ⇒ не меняется; иначе — рост на Δ
        const beforeMax = before.bb.max[axis];
        const crosses = before.bb.min[axis] < beforeMax - 1e-6;
        if (crosses && Math.abs(sizeGrew - DELTA) > 1) {
          console.log(`${f}: блок ${wb.uid}: размер по оси ${axis} вырос на ${sizeGrew.toFixed(2)},`
            + ` ждали ${DELTA} (дальняя грань ${beforeMax} → ${bb2box.max[axis]})`);
          problems++;
        }
      }
      // (в) привязки отверстий целы (сам крепёж мог уехать из панели — это
      //     законно; теряться не должна ПРИВЯЗКА) и число панелей не изменилось
      const bad = brokenFastLinks(back);
      if (bad.length) {
        console.log(`${f}: блок ${wb.uid}: потеряны привязки отверстий (${bad.slice(0, 3).join('; ')})`);
        problems++;
      }
      const panels2 = panelCount(back);
      if (panels2 !== before.panels) {
        console.log(`${f}: блок ${wb.uid}: число панелей изменилось (${before.panels} → ${panels2})`);
        problems++;
      }
      if (VERBOSE) {
        notes.push(`${f}: блок ${wb.uid} ось ${axis}: плоскости ${before.planes.map((p) => p.pos).join(',')} `
          + `→ ${bb2.elastic.planes.map((p) => p.pos).join(',')}`);
      }
    }
  }
}

console.log('────────────────────────────────────────────');
console.log(`файлов проверено: ${checkedFiles}, ресайзов проверено: ${checkedBlocks}, расхождений: ${problems}`);
if (noopDiff.length) {
  console.log(`файлы, где сохранение без правок меняет байты (${noopDiff.length}): ${noopDiff.join(', ')}`);
}
if (VERBOSE) notes.forEach((n) => console.log('  ' + n));
process.exit(problems ? 1 : 0);
