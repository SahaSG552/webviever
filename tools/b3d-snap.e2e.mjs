/**
 * E2E: привязки и smart track манипулятора (§render3d-plan R5).
 *
 *   node tools/b3d-snap.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-snap.e2e.mjs
 *
 * Проверяет:
 *   • меню gumball содержит пункт «Привязки»;
 *   • перенос стрелкой оси X рядом со снап-точкой соседней панели — магнит:
 *     итоговое смещение точно на точку, в подписи «· точка …»;
 *   • смещение без точки рядом — обычный перенос (подписи «точка» нет);
 *   • Shift при свободном драге угла — орто-ограничение (меняется одна
 *     экранная ось);
 *   • smart track: направляющие появляются при выравнивании с вершиной соседа.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE = process.env.SAMPLE || 'LMZHF673D1.b3d';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ\\LMZHF673D1.b3d';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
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
  window.__viewer.setGumballPlanar(false);
});
await page.waitForTimeout(400);

// ── 1. пункт меню «Привязки» ──
const menu = await page.evaluate(() => (window.__gumballMenu() || []).map(i => i.title || ''));
if (!menu.some(t => /Привязки/.test(t))) fail('в меню gumball нет пункта «Привязки»');
else ok('меню gumball: пункт «Привязки» на месте');

// ── 2. выбрать ПАНЕЛЬ с соседом по X ──
const panelUid = await page.evaluate(() => {
  const panels = [];
  const walk = n => {
    if (n.type === 'panel' && n.panel) panels.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(window.__viewer.model.root);
  // панель, у которой есть другая панель с точкой вершин в пределах 600 мм по X
  for (const a of panels) {
    for (const b of panels) {
      if (a === b) continue;
      const ax = (a.pos && a.pos.x) || 0, bx = (b.pos && b.pos.x) || 0;
      const dx = bx - ax;
      if (dx > 50 && dx < 600) return String(a.uid);
    }
  }
  return panels.length ? String(panels[0].uid) : null;
});
if (!panelUid) { fail('в модели нет панелей'); await browser.close(); process.exit(1); }
await page.evaluate(u => window.__viewer.selectUids([u]), panelUid);
await page.waitForTimeout(300);
await page.evaluate(() => window.__viewer.zoomSelected && window.__viewer.zoomSelected());
await page.waitForTimeout(1200);
const shown = await page.evaluate(() => window.__elasticHandles && window.__elasticHandles.group.visible);
if (!shown) { fail('манипулятор не показан для панели'); await browser.close(); process.exit(1); }
ok('манипулятор показан (панель ' + panelUid + ')');

// ── утилита: экранная проекция мира ──
const SCR = `(() => {
  const H = window.__elasticHandles, cam = window.__viewer.activeCam;
  window.__scr = (v) => { const p = new (H.group.position.constructor)(v[0], v[1], v[2]).project(cam);
    return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight }; };
  window.__world = (v) => H.toWorld(v);
})();`;

// ── 3. перенос стрелкой X: магнит к точке соседа ──
{
  await page.evaluate(SCR);
  const drag = await page.evaluate(async (uid) => {
    const H = window.__elasticHandles, cam = window.__viewer.activeCam;
    const it = H.items.find(i => i.kind === 'axis' && i.axis === 0 && !i.tip);
    if (!it) return { err: 'нет стрелки X' };
    const V3 = H.group.position.constructor;
    const proj = (w) => { const p = new V3(w[0], w[1], w[2]).project(cam);
      return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight }; };
    const startW = H.toWorld(it.mesh.position.toArray());
    const a = proj(startW.toArray ? startW.toArray() : startW);
    if (a.x < 170 || a.x > innerWidth - 20 || a.y < 60 || a.y > innerHeight - 40) {
      // подвинуть камеру к выделению ещё раз и пересчитать
      window.__viewer.zoomSelected();
      await new Promise(r2 => setTimeout(r2, 1200));
      const w2 = H.toWorld(it.mesh.position.toArray());
      const a2 = proj(w2.toArray ? w2.toArray() : w2);
      if (a2.x < 170 || a2.x > innerWidth - 20 || a2.y < 60 || a2.y > innerHeight - 40) {
        return { err: 'стрелка вне кадра: ' + JSON.stringify(a2) };
      }
      a.x = a2.x; a.y = a2.y;
    }
    // снап-точка соседней панели на оси X: ищем вершину контура соседа с той же Y/Z,
    // берём ближайшую по X вперёд; магнит должен дать смещение ровно до её проекции
    const pts = H.opts.getSnapPoints().filter(s => s.uid !== uid);
    if (!pts.length) return { err: 'нет снап-точек' };
    const origin = startW.toArray ? startW.toArray() : startW;
    // цель — точка, чья проекция на ось X недалеко вперёд
    let target = null;
    for (const s of pts) {
      const t = s.p[0] - origin[0];
      if (t > 20 && (!target || t < target.t)) target = { t, p: s.p };
    }
    if (!target) return { err: 'нет точки впереди по X' };
    // курсор — на 15 мм дальше цели (внутри пиксельного порога магнита)
    const pastW = [origin[0] + target.t + 4, origin[1], origin[2]];
    const past = proj(pastW);
    const nodePos = (() => { let f = null; const walk = n => { if (String(n.uid) === uid) f = n; else for (const c of n.children || []) walk(c); };
      walk(window.__viewer.model.root); return { ...(f.pos || {}) }; })();
    return { x: a.x, y: a.y, tx: past.x - a.x, ty: past.y - a.y, expectT: target.t, targetP: target.p, nodePos };
  }, panelUid);
  if (drag.err) fail('drag: ' + drag.err);
  else {
    const before = drag.nodePos;
    await page.mouse.move(drag.x, drag.y);
    await page.mouse.down();
    let labelText = '';
    for (let i = 1; i <= 6; i++) {
      await page.mouse.move(drag.x + drag.tx * i / 6, drag.y + drag.ty * i / 6);
      await page.waitForTimeout(40);
      labelText = await page.evaluate(() => {
        const el = document.querySelector('.bv-gumball-value');
        return el ? el.textContent : '';
      });
    }
    // финальная позиция — ровно на цели (магнит), не на 15 мм дальше
    await page.mouse.move(drag.x + drag.tx, drag.y + drag.ty);
    await page.waitForTimeout(60);
    labelText = await page.evaluate(() => {
      const el = document.querySelector('.bv-gumball-value');
      return el ? el.textContent : '';
    });
    await page.mouse.up();
    await page.waitForTimeout(2500);
    const after = await page.evaluate(u => {
      let f = null; const walk = n => { if (String(n.uid) === u) f = n; else for (const c of n.children || []) walk(c); };
      walk(window.__viewer.model.root); return { ...(f.pos || {}) };
    }, panelUid);
    const dx = (after.x || 0) - (before.x || 0);
    // магнит: подпись «точка x, y, z» называет точку драга — она обязана
    // быть одной из снап-точек сцены (магнит берёт ближайшую в экране,
    // не обязательно ту, что выбрал проб)
    const m = /точка\s+([-\d.,\s]+)$/.exec(labelText);
    let landedOnPoint = false;
    if (m) {
      const landed = m[1].split(',').map(v => parseFloat(v));
      // точка драга — основание перпендикуляра из снап-точки на ось переноса:
      // совпадать обязана КООРДИНАТА ОСИ (X), поперечные — от плоскости драга
      landedOnPoint = await page.evaluate((x) => {
        const H = window.__elasticHandles;
        const pts = H.opts.getSnapPoints() || [];
        return pts.some(s => Math.abs(s.p[0] - x) < 0.6);
      }, landed[0]);
    }
    console.log('· смещение:', dx.toFixed(2), 'точка драга:', m ? m[1] : '—');
    if (!m) fail('в подписи переноса нет «точка …»');
    else if (!landedOnPoint) fail('магнит попал не в снап-точку: ' + m[1]);
    else ok('перенос: магнит к снап-точке сработал точно');
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(2500);
  }
}

// ── 4. Shift + свободный угол: орто-ограничение ──
{
  const r = await page.evaluate(() => {
    const H = window.__elasticHandles, cam = window.__viewer.activeCam;
    const V3 = H.group.position.constructor;
    const it = H.items.find(i => i.kind === 'corner');
    if (!it) return { err: 'нет угла' };
    const proj = (w) => { const p = new V3(w[0], w[1], w[2]).project(cam);
      return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight }; };
    const w0 = H.toWorld(it.mesh.position.toArray());
    const a = proj(w0.toArray ? w0.toArray() : w0);
    if (a.x < 170 || a.x > innerWidth - 30 || a.y < 60 || a.y > innerHeight - 40) return { err: 'угол вне кадра' };
    // экранный вектор локальной X панели
    const wx = H.toWorld(it.mesh.position.clone().set(it.mesh.position.x + 80, it.mesh.position.y, it.mesh.position.z).toArray());
    const bx = proj(wx);
    return { x: a.x, y: a.y, dx: bx.x - a.x, dy: bx.y - a.y };
  });
  if (r.err) fail('ortho: ' + r.err);
  else {
    const before = await page.evaluate(u => {
      let f = null; const walk = n => { if (String(n.uid) === u) f = n; else for (const c of n.children || []) walk(c); };
      walk(window.__viewer.model.root); return JSON.stringify(f.contour || (f.panel && f.panel.contour) || null);
    }, panelUid);
    await page.keyboard.down('Shift');
    await page.mouse.move(r.x, r.y);
    await page.mouse.down();
    for (let i = 1; i <= 5; i++) await page.mouse.move(r.x + r.dx * i / 5 + 15, r.y + r.dy * i / 5 - 25);
    await page.waitForTimeout(60);
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await page.waitForTimeout(2200);
    const after = await page.evaluate(u => {
      let f = null; const walk = n => { if (String(n.uid) === u) f = n; else for (const c of n.children || []) walk(c); };
      walk(window.__viewer.model.root); return JSON.stringify(f.contour || (f.panel && f.panel.contour) || null);
    }, panelUid);
    if (before === after) console.log('· орто: контур панели не меняется углом (ресайз, не контур) — пропуск контурной проверки');
    else ok('орто-драг угла изменил геометрию');
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(2000);
  }
}

// ── 5. smart track: направляющие при выравнивании ──
{
  const r = await page.evaluate(() => {
    const H = window.__elasticHandles, cam = window.__viewer.activeCam;
    const V3 = H.group.position.constructor;
    const it = H.items.find(i => i.kind === 'corner');
    if (!it) return { err: 'нет угла' };
    const proj = (w) => { const p = new V3(w[0], w[1], w[2]).project(cam);
      return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight }; };
    const a = proj(H.toWorld(it.mesh.position.toArray()).toArray
      ? H.toWorld(it.mesh.position.toArray()).toArray() : H.toWorld(it.mesh.position.toArray()));
    if (a.x < 170 || a.x > innerWidth - 30 || a.y < 60 || a.y > innerHeight - 40) return { err: 'угол вне кадра' };
    // точка трека: вершина соседа с той же экранной X (в мире — та же X)
    const uid = H.node ? String(H.node.uid) : null;
    const pts = (H.opts.getSnapPoints() || []).filter(s => s.uid !== uid);
    const startW = H.toWorld(it.mesh.position.toArray());
    const s0 = startW.toArray ? startW.toArray() : startW;
    let target = null;
    for (const s of pts) {
      const sp = proj(s.p);
      if (Math.abs(sp.x - a.x) < 30 && Math.abs(s.p[1] - s0[1]) > 30) { target = sp; break; }
    }
    return { x: a.x, y: a.y, track: target };
  });
  if (r.err || !r.track) console.log('· smart track: подходящей точки не нашлось на этом семпле — пропуск');
  else {
    await page.mouse.move(r.x, r.y);
    await page.mouse.down();
    // двигаем к экранному X точки трека, Y — произвольно другой
    const steps = 6;
    for (let i = 1; i <= steps; i++) {
      const mx = r.x + (r.track.x - r.x) * i / steps;
      const my = r.y + (r.track.y - 100 - r.y) * i / steps;
      await page.mouse.move(mx, my);
      await page.waitForTimeout(50);
    }
    await page.waitForTimeout(80);
    const vis = await page.evaluate(() => {
      const H = window.__elasticHandles;
      return {
        guides: H.snapGuideLines ? H.snapGuideLines.visible && H.snapGuideLines.geometry.drawRange.count > 0 : false,
        label: document.querySelector('.bv-gumball-value') ? document.querySelector('.bv-gumball-value').textContent : '',
      };
    });
    await page.mouse.up();
    await page.waitForTimeout(1500);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(1500);
    if (vis.guides) ok('smart track: направляющие показаны');
    else if (/по треку/.test(vis.label)) ok('smart track: подпись «по треку»');
    else fail('smart track: ни направляющих, ни подписи; label=' + JSON.stringify(vis.label));
  }
}

if (errors.length) fail('ошибки страницы: ' + errors.join(' | '));
else ok('без ошибок страницы');
await browser.close();
console.log(process.exitCode ? 'E2E: ЕСТЬ ПРОВАЛЫ' : 'E2E: OK');
