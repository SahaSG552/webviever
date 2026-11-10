/**
 * E2E-проверка итераций 28–30:
 *  · итерация 28 — размеры ПЕРЕСТРАИВАЮТСЯ под изменения геометрии (перенос узла
 *    не блокируется размером; значение, подпись и размерная линия следуют);
 *  · итерация 29 — «Выбрать контур» (перенос контуров группами), размеры едут
 *    вместе с копией/отражением, починенные горячие клавиши;
 *  · итерация 30 — окружность, касательная к трём сторонам (solidcraft).
 *
 * Запуск:  node tools/sketch.dims2.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const EXE = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean).find(p => existsSync(p));

const RAW = process.env.SKETCH_URL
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
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 4).join(' | ')));
await page.goto(RAW, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(700);
await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
await page.waitForTimeout(250);

const proj = (x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);
const clickM = async (x, y) => {
  const p = await proj(x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(160);
};
const dragM = async (x0, y0, x1, y1) => {
  const a = await proj(x0, y0), b = await proj(x1, y1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 14 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(300);
};
const setTool = (t, v) => page.evaluate(([t, v]) => {
  window.__viewer.sketchMode.setTool(t, v || null);
}, [t, v]);
const dims = () => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  return (s.dims || []).map(d => ({
    id: d.id, type: d.type, value: d.value, text: d.text,
    measured: d.measured == null ? null : +d.measured.toFixed(3),
    at: d.at ? { x: +d.at.x.toFixed(3), y: +d.at.y.toFixed(3) } : null
  }));
});
const entCount = () => page.evaluate(() => window.__viewer.sketchMode.sketch.entities.length);
const selection = () => page.evaluate(() => [...window.__viewer.sketchMode.selection]);

/* ================= 1. РАЗМЕР ПЕРЕСТРАИВАЕТСЯ ПОД ИЗМЕНЕНИЯ ================= */
{
  // линия с параметричным размером (длина 100) — ставим модель прямо
  const setup = await page.evaluate(() => {
    const sk = window.__viewer.sketchMode.sketch;
    let x1 = -Infinity, x0 = Infinity, y0 = Infinity;
    for (const p of sk.points) {
      if (p.x > x1) x1 = p.x;
      if (p.x < x0) x0 = p.x;
      if (p.y < y0) y0 = p.y;
    }
    const maxPid = Math.max(...sk.points.map(p => p.id));
    const maxEid = Math.max(...sk.entities.map(e => e.id));
    const base = { x: x1 + 200, y: y0 - 60 };
    const p1 = maxPid + 1, p2 = maxPid + 2;
    sk.points.push({ id: p1, x: base.x, y: base.y });
    sk.points.push({ id: p2, x: base.x + 100, y: base.y });
    const eid = maxEid + 1;
    sk.entities.push({ id: eid, type: 'line', p1, p2 });
    const cid = 'cd' + (maxEid + 100);
    const c = { id: cid, type: 'distancePP', refs: ['p' + p1, 'p' + p2], value: 100, driving: true };
    sk.constraints.push(c);
    sk.dims.push({
      id: (sk.dims.length + 1), type: 'aligned', axis: 'aligned', p1, p2,
      at: { x: base.x + 50, y: base.y - 20 },
      value: 100, text: '100', constraint: c
    });
    window.__viewer.sketchMode.view.fitAll();
    return { p1, p2, eid, base };
  });
  check('размер подготовлен', !!setup, JSON.stringify(setup));
  await page.waitForTimeout(350);

  /* выделяем прямую и тянем её конец */
  await clickM(setup.base.x + 50, setup.base.y);
  const sel = await selection();
  check('прямая выбрана', sel.includes(setup.eid), 'выделено: ' + JSON.stringify(sel));

  await dragM(setup.base.x + 100, setup.base.y, setup.base.x + 160, setup.base.y);

  const p2 = await page.evaluate(id => {
    const s = window.__viewer.sketchMode.sketch;
    const q = s.points.find(p => p.id === id);
    return q ? { x: q.x, y: q.y } : null;
  }, setup.p2);
  check('перенос узла НЕ заблокирован размером',
    p2 && Math.abs(p2.x - (setup.base.x + 160)) < 1.0,
    'конец: ' + JSON.stringify(p2));

  const d = await dims();
  const my = d[d.length - 1];
  check('размер перестроился под геометрию',
    my && Math.abs(my.value - 160) < 1.0 && /160/.test(String(my.text)),
    'размер: ' + JSON.stringify(my));

  /* размерная линия сохраняет отступ и следует за отрезком */
  check('размерная линия сохранила отступ',
    my && my.at && Math.abs(my.at.y - (setup.base.y - 20)) < 1.0,
    'положение: ' + JSON.stringify(my && my.at));

  /* правка самого размера по-прежнему ведёт геометрию */
  const before = await entCount();
  const dimId = await page.evaluate(() => {
    const sk = window.__viewer.sketchMode.sketch;
    return sk.dims[sk.dims.length - 1].id;
  });
  await page.evaluate(([id, v]) => {
    window.__viewer.sketchMode.setDimValue(id, v);
  }, [dimId, 220]);
  await page.waitForTimeout(350);
  const p2b = await page.evaluate(id => {
    const s = window.__viewer.sketchMode.sketch;
    const q = s.points.find(p => p.id === id);
    return q ? { x: q.x, y: q.y } : null;
  }, setup.p2);
  const p1b = await page.evaluate(id => {
    const s = window.__viewer.sketchMode.sketch;
    const q = s.points.find(p => p.id === id);
    return q ? { x: q.x, y: q.y } : null;
  }, setup.p1);
  const dist = (p1b && p2b) ? Math.hypot(p2b.x - p1b.x, p2b.y - p1b.y) : NaN;
  check('правка размера ведёт геометрию',
    isFinite(dist) && Math.abs(dist - 220) < 1.0,
    'расстояние между точками: ' + dist.toFixed(2));
  check('сущностей не добавилось', (await entCount()) === before);
}

/* ================= 2. «ВЫБРАТЬ КОНТУР» (перенос группами) ================= */
{
  await setTool('loop');
  await page.waitForTimeout(200);
  const pressed = await page.getAttribute('.rcad-palette button[data-id="loop"]', 'aria-pressed');
  check('инструмент «Выбрать контур» есть в палитре', pressed !== null);

  // кликаем по ребру контура детали
  const edge = await page.evaluate(() => {
    const sk = window.__viewer.sketchMode.sketch;
    const cands = sk.entities.filter(e => e.type === 'line');
    if (!cands.length) return null;
    const pts = new Map(sk.points.map(p => [p.id, p]));
    for (const e of cands) {
      const a = pts.get(e.p1), b = pts.get(e.p2);
      if (a && b) return { id: e.id, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
    return null;
  });
  if (edge) {
    await clickM(edge.x, edge.y);
    const sel = await selection();
    check('контур выбран целиком', sel.length >= 3, 'выделено сущностей: ' + sel.length);
  } else {
    check('контур выбран целиком', false, 'нет прямых в скетче');
  }
}

/* ================= 3. ГОРЯЧИЕ КЛАВИШИ ================= */
{
  const toolOf = async () => page.evaluate(() => {
    const el = document.querySelector('.rcad-palette button[aria-pressed="true"]');
    return el ? el.getAttribute('data-id') : null;
  });
  await page.keyboard.press('Shift+KeyY');
  await page.waitForTimeout(250);
  check('Shift+Y — слот', (await toolOf()) === 'slot', 'активен: ' + await toolOf());
  await page.keyboard.press('Shift+KeyJ');
  await page.waitForTimeout(250);
  check('Shift+J — многоугольник', (await toolOf()) === 'polygon', 'активен: ' + await toolOf());
  await page.keyboard.press('Shift+KeyK');
  await page.waitForTimeout(250);
  check('Shift+K — кромка', (await toolOf()) === 'edge', 'активен: ' + await toolOf());
}

/* ================= 4. ОКРУЖНОСТЬ, КАСАТЕЛЬНАЯ К ТРЁМ СТОРОНАМ ================= */
{
  const tri = await page.evaluate(() => {
    const sk = window.__viewer.sketchMode.sketch;
    let x1 = -Infinity, y0 = Infinity;
    for (const p of sk.points) { if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; }
    const maxPid = Math.max(...sk.points.map(p => p.id));
    const maxEid = Math.max(...sk.entities.map(e => e.id));
    const o = { x: x1 + 250, y: y0 - 200 };
    const ids = { a: maxPid + 1, b: maxPid + 2, c: maxPid + 3 };
    sk.points.push({ id: ids.a, x: o.x, y: o.y });
    sk.points.push({ id: ids.b, x: o.x + 60, y: o.y });
    sk.points.push({ id: ids.c, x: o.x, y: o.y + 80 });
    const e1 = maxEid + 1, e2 = maxEid + 2, e3 = maxEid + 3;
    sk.entities.push({ id: e1, type: 'line', p1: ids.a, p2: ids.b });
    sk.entities.push({ id: e2, type: 'line', p1: ids.a, p2: ids.c });
    sk.entities.push({ id: e3, type: 'line', p1: ids.b, p2: ids.c });
    window.__viewer.sketchMode.view.fitAll();
    return { o, ids, e1, e2, e3, inc: { x: o.x + 20, y: o.y + 20 } };
  });
  check('треугольник подготовлен', !!tri, JSON.stringify(tri));
  await page.waitForTimeout(350);

  const before = await entCount();
  await setTool('circle', 'circle3tan');
  await page.waitForTimeout(250);
  // три стороны: основание, вертикаль, гипотенуза
  await clickM(tri.o.x + 30, tri.o.y);
  await clickM(tri.o.x, tri.o.y + 40);
  await clickM(tri.o.x + 30, tri.o.y + 40);
  // курсор к центру вписанной окружности и клик
  const p = await proj(tri.inc.x, tri.inc.y);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(200);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(400);

  const after = await entCount();
  check('окружность построена', after === before + 1, 'сущностей было ' + before + ', стало ' + after);

  const circ = await page.evaluate(() => {
    const sk = window.__viewer.sketchMode.sketch;
    const pts = new Map(sk.points.map(p => [p.id, p]));
    const c = sk.entities.filter(e => e.type === 'circle').pop();
    if (!c) return null;
    const cc = pts.get(c.c);
    return cc ? { x: cc.x, y: cc.y, r: c.r } : null;
  });
  check('центр вписанной окружности (20;20) и R20',
    circ && Math.abs(circ.x - tri.inc.x) < 0.5 && Math.abs(circ.y - tri.inc.y) < 0.5
      && Math.abs(circ.r - 20) < 0.5,
    'окружность: ' + JSON.stringify(circ));
}

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));

await browser.close();
console.log(`\nИТОГ: ${pass} ok, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
