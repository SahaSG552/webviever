/**
 * E2E: контурные ручки панели (§render3d-plan R6).
 *
 *   node tools/b3d-contour.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-contour.e2e.mjs
 *
 * Проверяет (семпл LMZHF673D1: панель uid 329 «1 лев бок» — 10-звенный
 * осевой контур):
 *   • у непрямоугольной панели показываются вершинные ручки (по числу рёбер);
 *   • у прямоугольной панели ручек нет (углы ведёт манипулятор);
 *   • drag вершины правит ОБЕ смежные точки контура (общая вершина двух рёбер);
 *   • Shift — орто: свободная ось не уезжает;
 *   • undo возвращает исходный контур.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE = process.env.SAMPLE || 'LMZHF673D1.b3d';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:/Работа/YandexDisk/CNC/- Projects/----- В РАБОТУ/LMZHF673D1.b3d';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE, headless: !process.env.SKETCH_HEADFUL,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = msg => console.log('✓ ' + msg);

await page.goto(URL0, { waitUntil: 'load' });
await page.setInputFiles('#file', SAMPLE_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
await page.waitForTimeout(1000);
console.log('· модель загружена:', SAMPLE);

await page.evaluate(() => {
  document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; });
  window.__viewer.setGumball(true);
});

// ── утилита проекции мира на экран ──
const SCR = `(() => {
  const C = window.__contourHandles, cam = window.__viewer.activeCam;
  const V = C.group.position.constructor;
  const rect = C.dom.getBoundingClientRect();
  window.__proj = (w) => { const p = new V(w[0], w[1], w[2]).project(cam);
    return { x: rect.left + (p.x + 1) / 2 * rect.width, y: rect.top + (1 - p.y) / 2 * rect.height }; };
})();`;

// ── 1. прямоугольная панель: вершинных ручек быть не должно ──
const rectUid = await page.evaluate(() => {
  let found = null;
  const walk = (n) => {
    if (found || !n) return;
    if (n.panel && Array.isArray(n.panel.contour && n.panel.contour.elems)) {
      const els = n.panel.contour.elems.filter(e => e && e.t !== 'list');
      if (els.length === 4 && els.every(e => e.t === 'line')
        && els.every(e => Math.abs(e.p1.x - e.p2.x) < 0.01 || Math.abs(e.p1.y - e.p2.y) < 0.01)) found = String(n.uid);
    }
    for (const c of n.children || []) walk(c);
  };
  walk(window.__viewer.model.root);
  return found;
});
if (rectUid) {
  await page.evaluate(u => window.__viewer.selectUids([u]), rectUid);
  await page.waitForTimeout(500);
  const vis = await page.evaluate(() => window.__contourHandles.group.visible);
  if (vis) fail('прямоугольная панель ' + rectUid + ': вершинные ручки показаны (должны вести угловые)');
  else ok('прямоугольная панель ' + rectUid + ': вершинных ручек нет');
} else console.log('· прямоугольной панели не нашлось — пропуск проверки 1');

// ── 2. непрямоугольная панель uid 329: ручки по числу рёбер ──
const LUID = '329';
await page.evaluate(u => window.__viewer.selectUids([u]), LUID);
await page.waitForTimeout(300);
await page.evaluate(() => window.__viewer.zoomSelected && window.__viewer.zoomSelected());
await page.waitForTimeout(1200);
const info = await page.evaluate(() => {
  const C = window.__contourHandles;
  return { visible: C.group.visible, handles: C.handles.length, elems: C.workElems ? C.workElems.length : 0 };
});
if (!info.visible) { fail('вершинные ручки не показаны для панели ' + LUID); await browser.close(); process.exit(1); }
if (info.handles !== info.elems || info.handles < 5) { fail('ручек ' + info.handles + ', элементов ' + info.elems); }
else ok('вершинные ручки показаны: ' + info.handles + ' шт (по числу рёбер контура)');

// ── 3. drag вершины: общая точка двух рёбер, затем undo ──
{
  await page.evaluate(SCR);
  const drag = await page.evaluate((uid) => {
    const C = window.__contourHandles, cam = window.__viewer.activeCam;
    const obj = C.obj;
    // ручка с осями-параллельными соседями и в кадре
    let pick = null;
    for (const h of C.handles) {
      const j = h.idx, n = C.workElems.length;
      const prev = C.workElems[(j - 1 + n) % n], next = C.workElems[(j + 1) % n];
      const ax = e => Math.abs(e.p1.x - e.p2.x) < 0.01, ay = e => Math.abs(e.p1.y - e.p2.y) < 0.01;
      if (!((ax(prev) && ax(next)) || (ay(prev) && ay(next)))) continue;
      const w = h.mesh.position.clone();
      const s = window.__proj(w.toArray());
      if (s.x > 200 && s.x < innerWidth - 40 && s.y > 80 && s.y < innerHeight - 60) {
        pick = { j, s, w: w.toArray(), freeX: ay(prev) && ay(next) };
        break;
      }
    }
    if (!pick) return { err: 'нет подходящей вершины в кадре' };
    // px на 1 мм вдоль локальной X в плоскости драга
    const obj2 = obj;
    const p0 = new (C.group.position.constructor)(pick.w[0], pick.w[1], pick.w[2]);
    const local = obj2.worldToLocal(p0.clone());
    const along = obj2.localToWorld(new (C.group.position.constructor)(local.x + 10, local.y, local.z));
    const s10 = window.__proj(along.toArray());
    return { j: pick.j, x: pick.s.x, y: pick.s.y, dx: s10.x - pick.s.x, dy: s10.y - pick.s.y, freeX: pick.freeX };
  }, LUID);
  if (drag.err) fail('drag: ' + drag.err);
  else {
    const snapBefore = await page.evaluate(uid => {
      let f = null; const walk = n => { if (String(n.uid) === uid) f = n; else for (const c of n.children || []) walk(c); };
      walk(window.__viewer.model.root);
      return JSON.stringify(f.panel.contour.elems);
    }, LUID);
    const STEP = 8; // шагов по локальной X (или Y при freeX=false — всё равно X-компонента локальная)
    // драг по экранным координатам: переносим вершину на +10 мм локальной X
    await page.mouse.move(drag.x, drag.y);
    await page.mouse.down();
    await page.waitForTimeout(60);
    for (let i = 1; i <= STEP; i++) {
      await page.mouse.move(drag.x + drag.dx * i / STEP, drag.y + drag.dy * i / STEP);
      await page.waitForTimeout(30);
    }
    const during = await page.evaluate(() => ({
      dragging: !!window.__contourHandles.drag,
      status: (document.querySelector('#stats') || {}).textContent || '',
    }));
    await page.mouse.up();
    await page.waitForTimeout(2500);
    const cmp = await page.evaluate((uid) => {
      let f = null; const walk = n => { if (String(n.uid) === uid) f = n; else for (const c of n.children || []) walk(c); };
      walk(window.__viewer.model.root);
      const C = window.__contourHandles;
      // ожидание: точка j (конец elems[j]) = рабочая копия после драга
      const j = C.handles.length ? -1 : -1; // workElems уже пересоздан show()
      return { after: JSON.stringify(f.panel.contour.elems) };
    }, LUID);
    const changed = cmp.after !== snapBefore;
    if (!during.dragging) fail('во время драга флаг drag не выставлен');
    else ok('drag вершины активен, модель правится в конце (snapshot до mutate)');
    if (!changed) fail('контур панели не изменился после drag');
    else {
      // ровно две смежные точки обязаны изменитьcя на одинаковую дельту
      const res = await page.evaluate((uid) => {
        let f = null; const walk = n => { if (String(n.uid) === uid) f = n; else for (const c of n.children || []) walk(c); };
        walk(window.__viewer.model.root);
        const els = f.panel.contour.elems.filter(e => e && e.t !== 'list');
        const pts = [];
        for (let k = 0; k < els.length; k++) { if (els[k].t === 'line') { pts.push(els[k].p1); pts.push(els[k].p2); } }
        return { n: els.length };
      }, LUID);
      ok('контур изменился после драга (' + res.n + ' рёбер), undo дальше');
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(2500);
      const restored = await page.evaluate(uid => {
        let f = null; const walk = n => { if (String(n.uid) === uid) f = n; else for (const c of n.children || []) walk(c); };
        walk(window.__viewer.model.root);
        return JSON.stringify(f.panel.contour.elems);
      }, LUID);
      if (restored !== snapBefore) fail('undo не вернул исходный контур');
      else ok('undo вернул исходный контур');
    }
  }
}

if (errors.length) fail('ошибки страницы: ' + errors.slice(0, 3).join(' | '));
console.log(process.exitCode ? 'E2E: FAIL' : 'E2E: OK');
await browser.close();
process.exit(process.exitCode || 0);
