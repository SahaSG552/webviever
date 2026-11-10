/**
 * E2E-проверка итерации A — ПРАВИЛО СТОРОНЫ операции.
 *
 * Проверки нарастают по задачам: T3 — стиль отрисовки, T4 — дерево и меню,
 * T5 — таблица операций, T6 — гейты записи.
 *
 * Панель MEBCOM1245/577: сверлильные отверстия одной стороны (meta.side='top'),
 * поэтому «чужая сторона» проверяется на обратной грани (те же отверстия там
 * чужие), а «своя» — на лицевой.
 *
 * Запуск:  node tools/sketch.side.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
const URL_ = process.env.SKETCH_URL
  || 'http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top';

let pass = 0, fail = 0;
function check(name, ok, info = '') {
  ok ? pass++ : fail++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? '   :: ' + info : ''));
}

const browser = await chromium.launch({
  executablePath: EXE,
  headless: process.env.SKETCH_HEADFUL ? false : true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox']
});
const pageErrors = [];
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 3).join(' | ')));
await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(700);

const setFace = async f => {
  await page.evaluate(f => window.__viewer.sketchMode.setFace(f), f);
  await page.waitForTimeout(350);
};

/* Отверстия детали: индекс, сторона (meta.side), вид (kind).
   Сторона берётся из метаданных скетча — их ставит opsToSketch по holeSide. */
const holes = async () => page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const out = [];
  const seen = new Set();
  for (const e of m.sketch.entities) {
    const mt = e.meta;
    if (!mt || mt.role !== 'hole') continue;
    if (seen.has(mt.idx)) continue;
    seen.add(mt.idx);
    out.push({ i: mt.idx, side: mt.side, kind: mt.kind });
  }
  return out;
});

/* стиль сущности отверстия по индексу */
const styleOfHole = async idx => page.evaluate(idx => {
  const m = window.__viewer.sketchMode;
  const e = m.sketch.entities.find(x => x.meta && x.meta.role === 'hole' && x.meta.idx === idx);
  return e ? m.entityStyle(e.id) : null;
}, idx);

/* экранная точка центра отверстия (для клика мышью) */
const holePoint = async idx => page.evaluate(idx => {
  const m = window.__viewer.sketchMode;
  const e = m.sketch.entities.find(x => x.meta && x.meta.role === 'hole' && x.meta.idx === idx);
  if (!e) return null;
  const p = m.sketch.points[e.c];
  const s = m.view.project({ x: p.x, y: p.y });
  return { x: s.x, y: s.y };
}, idx);

/* --- T3: операции детали по сторонам --- */
await setFace('top');
const list = await holes();
const hist = {};
for (const h of list) { const k = String(h.side) + '/' + String(h.kind); hist[k] = (hist[k] || 0) + 1; }
console.log('info  стороны отверстий (side/kind): ' + JSON.stringify(hist));
/* Своё отверстие на лицевой грани — по meta.side === 'top'.
   Берём самое центральное: отверстия у кромки стоят в нескольких миллиметрах от
   контура, и клик по ним попадал бы в контур (а не в отверстие). */
const ownHole = await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const pts = m.sketch.points || [];
  if (!pts.length) return null;
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  let best = null, bd = Infinity;
  const seen = new Set();
  for (const e of m.sketch.entities) {
    const mt = e.meta;
    if (!mt || mt.role !== 'hole' || mt.kind === 'end' || mt.side !== 'top') continue;
    if (seen.has(mt.idx)) continue;
    seen.add(mt.idx);
    const p = m.sketch.points[e.c];
    if (!p) continue;
    const d = Math.hypot(p.x - cx, p.y - cy);
    if (d < bd) { bd = d; best = mt.idx; }
  }
  return best == null ? null : { i: best, dist: bd };
});
const endHole = list.find(h => h.kind === 'end');
check('в детали есть сверлильное отверстие', !!ownHole, 'отверстий: ' + list.length);

/* --- T3: своя сторона — сплошная; торцевое — проекция --- */
if (ownHole) {
  const st = await styleOfHole(ownHole.i);
  check('своя сторона — сплошная (alpha 1)', !!st && st.alpha === 1, JSON.stringify(st));
  check('своя сторона — без пунктира', !!st && st.dash.length === 0, JSON.stringify(st));
}
if (endHole) {
  const st = await styleOfHole(endHole.i);
  check('торцевое отверстие — сплошное (своя проекция)', !!st && st.alpha === 1, JSON.stringify(st));
} else {
  console.log('info  торцевых отверстий в детали нет — проверка пропущена');
}

/* --- T3: на чужой стороне — бледный пунктир --- */
await setFace('bottom');
if (ownHole) {
  const st = await styleOfHole(ownHole.i);
  check('чужая сторона — бледная (alpha < 0.5)', !!st && st.alpha < 0.5, JSON.stringify(st));
  check('чужая сторона — мелкий пунктир [2;3]', !!st && st.dash.length === 2 && st.dash[0] === 2, JSON.stringify(st));
  check('чужая сторона — тонкая линия', !!st && st.width <= 1.2, JSON.stringify(st));
}

/* --- T3: клик по чужой стороне не выделяет --- */
if (ownHole) {
  const pt = await holePoint(ownHole.i);
  await page.evaluate(() => window.__viewer.sketchMode.setSelection([]));
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(220);
  const sel = await page.evaluate(() => [...window.__viewer.sketchMode.selection]);
  check('клик по чужой стороне не выделяет', sel.length === 0, 'выделено: ' + sel.length);
}

/* --- T3: переключение стороны возвращает «свою» --- */
if (ownHole) {
  await setFace('top');
  const st = await styleOfHole(ownHole.i);
  check('после переключения стороны отверстие своё', !!st && st.alpha === 1, JSON.stringify(st));
}

/* --- T4: дерево «Сущности» — чужая строка помечена, параметры read-only --- */
await setFace('bottom');
/* панель «Сущности» — кнопка палитры (группа «Панели») */
await page.click('.rcad-palette button[data-id="entities"]');
await page.waitForTimeout(450);
let treeOpen = await page.evaluate(() => !!document.querySelector('.rcad-tree-item'));
if (!treeOpen) {
  await page.click('.rcad-palette button[data-id="entities"]');
  await page.waitForTimeout(450);
  treeOpen = await page.evaluate(() => !!document.querySelector('.rcad-tree-item'));
}
check('панель «Сущности» открыта', treeOpen, '');
/* категории дерева по умолчанию свёрнуты — разворачиваем, иначе строки операций нет */
await page.evaluate(() => {
  for (const c of document.querySelectorAll('.rcad-tree-cat')) c.click();
});
await page.waitForTimeout(450);
if (ownHole && treeOpen) {
  const row = await page.evaluate(idx => {
    const it = [...document.querySelectorAll('.rcad-tree-item')].find(r => r.dataset.entity === 'hole:' + idx);
    return it ? { cls: it.className, title: it.title } : null;
  }, ownHole.i);
  check('строка чужой стороны помечена', !!row && row.cls.indexOf('other-side') >= 0, JSON.stringify(row));

  await page.evaluate(idx => window.__viewer.sketchMode.setActiveEntity('hole:' + idx), ownHole.i);
  await page.waitForTimeout(350);
  const st = await page.evaluate(() => {
    const inp = document.querySelector('.rcad-tree-param input');
    return { disabled: inp ? inp.disabled : null, note: !!document.querySelector('.rcad-tree-note.other-side') };
  });
  check('параметры чужой стороны — read-only', st.disabled === true, JSON.stringify(st));
  check('есть пометка «на другой стороне»', st.note === true, JSON.stringify(st));
}

/* --- T4: контекстное меню — переход на другую пласть вместо правки --- */
if (ownHole) {
  const menu = await page.evaluate(idx => {
    const m = window.__viewer.sketchMode;
    m.ctxMenuAt(10, 10, 'hole:' + idx);
    const all = [...document.querySelectorAll('.rcad-ctxmenu *')].map(n => (n.textContent || '').trim());
    return { has: all.join(' | ') };
  }, ownHole.i);
  await page.evaluate(() => window.__viewer.sketchMode.ctxMenuClose());
  await page.waitForTimeout(150);
  check('в меню чужой стороны есть переход на другую пласть',
    /Перейти на пласть/.test(menu.has), menu.has.slice(0, 160));
  check('в меню чужой стороны нет «Изменить сущность»',
    !/Изменить сущность/.test(menu.has), menu.has.slice(0, 160));
}

/* --- T5: таблица операций — чужая строка без полей ввода --- */
await page.click('.rcad-palette button[data-id="ops"]');
await page.waitForTimeout(500);
let opsOpen = await page.evaluate(() => !!document.querySelector('.rcad-holes tbody tr'));
if (!opsOpen) {
  await page.click('.rcad-palette button[data-id="ops"]');
  await page.waitForTimeout(500);
  opsOpen = await page.evaluate(() => !!document.querySelector('.rcad-holes tbody tr'));
}
check('панель «Операции» открыта', opsOpen, '');
if (ownHole && opsOpen) {
  const row = await page.evaluate(() => {
    const tr = [...document.querySelectorAll('.rcad-holes tbody tr')].find(r => r.className === 'is-other');
    return { has: !!tr, inputs: tr ? tr.querySelectorAll('input').length : -1, text: tr ? tr.textContent : '' };
  });
  check('в таблице есть строка чужой стороны', row.has === true, JSON.stringify(row));
  check('в строке чужой стороны нет полей ввода', row.inputs === 0, JSON.stringify(row));
}

/* --- T6: правка чужой стороны отклоняется, значение не меняется --- */
if (ownHole) {
  const before = await page.evaluate(idx => {
    const m = window.__viewer.sketchMode;
    m.setActiveEntity('hole:' + idx);
    const e = m.sketch.entities.find(x => x.meta && x.meta.role === 'hole' && x.meta.idx === idx);
    return { d: e ? e.meta.d : null, own: m.activeOp() ? m.activeOp().own : null };
  }, ownHole.i);
  check('операция на чужой стороне — own=false', before.own === false, JSON.stringify(before));
  const res = await page.evaluate(() => {
    const m = window.__viewer.sketchMode;
    return { r: m.setOpParam('d', 99) };
  });
  check('правка чужой стороны отклонена', res.r === false, JSON.stringify(res));
  const after = await page.evaluate(idx => {
    const m = window.__viewer.sketchMode;
    const e = m.sketch.entities.find(x => x.meta && x.meta.role === 'hole' && x.meta.idx === idx);
    return e ? e.meta.d : null;
  }, ownHole.i);
  check('диаметр чужого отверстия не изменился', after === before.d, 'было ' + before.d + ', стало ' + after);
}

check('без ошибок страницы', pageErrors.length === 0, pageErrors.join(' | '));

await browser.close();
console.log('\nИТОГО: ' + pass + ' ok, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
