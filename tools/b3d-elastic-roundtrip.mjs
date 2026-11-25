// tools/b3d-elastic-roundtrip.mjs — ПРОВЕРКА ПЕРСИСТЕНТНОСТИ ЭЛАСТИЧНЫХ БЛОКОВ
// ПО ВСЕМУ КОРПУСУ .b3d.
//
// Для каждого файла корпуса:
//   1) сохраняем БЕЗ правок — файл должен остаться байт-в-байт (как в UI при
//      «Сохранить» без изменений); расхождение — предупреждение (известная
//      проблема пересборки payload, см. docs/agents/elastic.md);
//   2) для блока с плоскостями: ресайз +Δ по оси его плоскости, сохранение и
//      повторное чтение — проверяем, что
//        • мировые позиции ВСЕХ секущих плоскостей после перечитки совпали
//          с планом ресайза (newPos) — т.е. ресайз пережил сохранение;
//        • мировой габарит блока после перечитки совпал с габаритом модели;
//        • разрез по оси открылся ровно на Δ (последняя плоскость набора);
//        • число панелей не изменилось и привязки отверстий (`fast`) целы.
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
const { planElasticResizeModel, applyElasticPlanModel, modelWorldBBox, modelElasticPlanes } =
  await import(mod('elastic-model.js'));

const argv = process.argv.slice(2);
const arg = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const DIR = arg('--dir', 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ');
const DELTA = Number(arg('--delta', 25));
const MAXB = Number(arg('--max-blocks', 4));
const ONLY = arg('--only', '');
const VERBOSE = argv.includes('--verbose');
const TOL = 1e-2;                       // допуск: в .b3d позиции хранятся с 3 знаками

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

/** Разница габаритов по осям. */
function boxDiff(a, b) {
  if (!a || !b) return null;
  const d = [];
  for (let i = 0; i < 3; i++) {
    d.push(Math.abs(a.min[i] - b.min[i]), Math.abs(a.max[i] - b.max[i]));
  }
  return Math.max(...d);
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

  const blocksBefore = checkedBlocks;
  const problemsBefore = problems;

  // 1) сохранение без правок — должно быть байт-в-байт
  try {
    const res = saveB3dBytes(model, { template: src, dirty: true, name: f });
    if (Buffer.compare(Buffer.from(res.bytes), Buffer.from(src)) !== 0) noopDiff.push(f);
  } catch (e) {
    console.log(`${f}: сохранение без правок упало: ${e.message}`);
    problems++;
  }

  const blocks = elasticBlocks(model);
  if (!blocks.length) {
    if (VERBOSE) console.log(`${f}: эластичных блоков нет`);
    continue;
  }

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

      // мировые позиции плоскостей после ресайза (из плана) и габарит в памяти
      const planPlanes = plan.planes.filter((p) => p.axis === axis);
      const memBox = modelWorldBBox(work.root, wb.uid);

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

      // (а) блок на месте и плоскости пережили сохранение
      const bb2 = elasticBlocks(back).find((x) => String(x.uid) === String(wb.uid));
      if (!bb2) { console.log(`${f}: блок ${wb.uid} потерян при сохранении`); problems++; continue; }

      for (const p of planPlanes) {
        const got = modelElasticPlanes(back.root, p.uid).find((x) => x.ownIdx === p.ownIdx);
        if (!got) {
          console.log(`${f}: блок ${wb.uid}: плоскость ${p.ownIdx} владельца ${p.uid} потеряна`);
          problems++;
        } else if (Math.abs(got.pos - p.newPos) > TOL) {
          console.log(`${f}: блок ${wb.uid}: плоскость ${p.ownIdx} владельца ${p.uid}:`
            + ` после сохранения ${got.pos.toFixed(3)}, ждали ${p.newPos.toFixed(3)}`);
          problems++;
        }
      }

      // (б) мировой габарит блока после перечитки = габариту модели
      const backBox = modelWorldBBox(back.root, wb.uid);
      const dd = boxDiff(memBox, backBox);
      if (dd != null && dd > TOL) {
        console.log(`${f}: блок ${wb.uid}: габарит после сохранения отличается на ${dd.toFixed(3)}`);
        problems++;
      }

      // (в) разрез по оси открылся ровно на Δ (последняя плоскость набора)
      if (planPlanes.length) {
        const maxCut = Math.max(...planPlanes.map((p) => p.newPos - p.pos));
        if (Math.abs(maxCut - DELTA) > TOL) {
          console.log(`${f}: блок ${wb.uid}: разрез по оси ${axis} = ${maxCut.toFixed(3)}, ждали ${DELTA}`);
          problems++;
        }
      }

      // (г) привязки отверстий целы (сам крепёж мог уехать из панели — это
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
        notes.push(`${f}: блок ${wb.uid} ось ${axis}: плоскости `
          + `${planPlanes.map((p) => `${p.pos.toFixed(1)}→${p.newPos.toFixed(1)}`).join(',')}`);
      }
    }
  }
  // прогресс: по одному файлу (корпус читается целиком — прогон долгий)
  console.log(`${f}: блоков с плоскостями ${blocks.length}, ресайзов ${checkedBlocks - blocksBefore},`
    + ` расхождений ${problems - problemsBefore}`);
}

console.log('────────────────────────────────────────────');
console.log(`файлов проверено: ${checkedFiles}, ресайзов проверено: ${checkedBlocks}, расхождений: ${problems}`);
if (noopDiff.length) {
  console.log(`ВНИМАНИЕ: сохранение без правок меняет байты (${noopDiff.length}): ${noopDiff.join(', ')}`);
  console.log('  (известная проблема пересборки payload, не связана с эластичностью)');
}
if (VERBOSE) notes.forEach((n) => console.log('  ' + n));
process.exit(problems ? 1 : 0);
