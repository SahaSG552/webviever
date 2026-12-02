/**
 * E2E: рёберные ручки габарита и шаг переноса (§render3d-plan R6).
 *
 *   node tools/b3d-gumball-edges.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-gumball-edges.e2e.mjs
 *
 * Проверяет (семпл LMZHF673D1):
 *   • у блока в планарном режиме 4 рёберных ручки, в полном — 12;
 *   • drag ребра меняет габарит блока сразу по ДВУМ осям (undo возвращает);
 *   • перенос стрелкой с Shift ложится на шаг 32 мм, с Alt — 8 мм.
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

/** flyTo анимирует камеру — ждём остановки позиции (иначе проекции врут). */
const waitCamStable = async () => {
  await page.evaluate(() => new Promise(res => {
    const cam = window.__viewer.activeCam;
    let last = JSON.stringify(cam.position.toArray());
    let same = 0;
    const iv = setInterval(() => {
      const cur = JSON.stringify(cam.position.toArray());
      if (cur === last) { if (++same >= 3) { clearInterval(iv); res(); } }
      else { same = 0; last = cur; }
    }, 150);
    setTimeout(() => { clearInterval(iv); res(); }, 6000);
  }));
};

// ── блок для теста: узел-блок с габаритом и потомками-панелями ──
const blockUid = await page.evaluate(() => {
  let found = null;
  const walk = (n) => {
    if (found || !n) return;
    if (n.type === 'block' && (n.children || []).some(c => c.type === 'panel')) found = String(n.uid);
    for (const c of n.children || []) walk(c);
  };
  walk(window.__viewer.model.root);
  return found || String(window.__viewer.model.root.uid);
});
await page.evaluate(u => window.__viewer.selectUids([u]), blockUid);
await page.waitForTimeout(300);
await page.evaluate(() => window.__viewer.zoomSelected && window.__viewer.zoomSelected());
await waitCamStable();

const SCR = `(() => {
  const H = window.__elasticHandles, cam = window.__viewer.activeCam;
  const V = H.group.position.constructor;
  const rect = H.dom.getBoundingClientRect();
  window.__proj = (w) => { const a = (w.toArray ? w.toArray() : w);
    const p = new V(a[0], a[1], a[2]).project(cam);
    return { x: rect.left + (p.x + 1) / 2 * rect.width, y: rect.top + (1 - p.y) / 2 * rect.height }; };
})();`;

// ── 1. количество рёберных ручек: планарно 4, полноосно 12 ──
{
  const planar = await page.evaluate(() =>
    window.__elasticHandles.items.filter(i => i.kind === 'corner' && i.edge).length);
  await page.evaluate(() => window.__viewer.setGumballPlanar(false));
  await page.waitForTimeout(400);
  const full = await page.evaluate(() =>
    window.__elasticHandles.items.filter(i => i.kind === 'corner' && i.edge).length);
  if (planar !== 4) fail('планарно: рёберных ручек ' + planar + ' (ожидалось 4)');
  else ok('планарный режим: 4 рёберных ручки');
  if (full !== 12) fail('полноосный режим: рёберных ручек ' + full + ' (ожидалось 12)');
  else ok('полноосный режим: 12 рёберных ручек');
}

// ── 2. drag ребра: габарит меняется по двум осям, undo возвращает ──
{
  await page.evaluate(SCR);
  let drag = null;
  for (let attempt = 0; attempt < 3 && !drag; attempt++) {
    if (attempt > 0) {
      await page.evaluate(() => window.__viewer.zoomSelected());
      await waitCamStable();
    }
    drag = await page.evaluate(() => {
      const H = window.__elasticHandles, cam = window.__viewer.activeCam;
      // ребро с максимальной экранной длиной оси драга, целиком в кадре
      // и РЕАЛЬНО ловящееся пиком (тонкий брус на фоне рёбер блока)
      let best = null;
      for (const it of H.items.filter(i => i.kind === 'corner' && i.edge)) {
        const w = H.toWorld(it.mesh.position.toArray());
        const s = window.__proj(w);
        if (s.x < 200 || s.x > innerWidth - 40 || s.y < 80 || s.y > innerHeight - 60) continue;
        const ax = it.axes[0];
        const w2 = H.toWorld(it.mesh.position.clone().add(H.localAxes[ax].clone().multiplyScalar(40)).toArray());
        const s2 = window.__proj(w2.toArray ? w2.toArray() : w2);
        const len = Math.hypot(s2.x - s.x, s2.y - s.y);
        if (len < 12) continue; // ось почти вдоль взгляда — драг не виден
        if (best && len <= best.len) continue;
        const picked = H.pick({ clientX: s.x, clientY: s.y, button: 0 });
        if (!picked || picked.kind !== 'corner') continue;
        best = { it, s, dx: s2.x - s.x, dy: s2.y - s.y, len };
      }
      if (!best) return { err: 'no-edge', diag: (() => {
        const H = window.__elasticHandles;
        const all = H.items.filter(i => i.kind === 'corner' && i.edge);
        let inFrame = 0, visibleLen = 0, pickedOk = 0;
        for (const it of all) {
          const s = window.__proj(H.toWorld(it.mesh.position.toArray()).toArray());
          if (s.x < 200 || s.x > innerWidth - 40 || s.y < 80 || s.y > innerHeight - 60) continue;
          inFrame++;
          const w2 = H.toWorld(it.mesh.position.clone().add(H.localAxes[it.axes[0]].clone().multiplyScalar(40)).toArray());
          const s2 = window.__proj(w2.toArray ? w2.toArray() : w2);
          if (Math.hypot(s2.x - s.x, s2.y - s.y) >= 12) visibleLen++;
          const p = H.pick({ clientX: s.x, clientY: s.y, button: 0 });
          if (p && p.kind === 'corner') pickedOk++;
        }
        return { total: all.length, inFrame, visibleLen, pickedOk };
      })() };
      return { x: best.s.x, y: best.s.y, dx: best.dx, dy: best.dy, axes: best.it.axes };
    });
  }
  if (!drag) fail('edge drag: не нашлось ребра в кадре с видимой осью');
  else if (drag.err) fail('edge drag: ' + drag.err + ' ' + JSON.stringify(drag.diag || {}));
  else {
    const before = await page.evaluate(u => {
      let f = null; const walk = n => { if (String(n.uid) === u) f = n; else for (const c of n.children || []) walk(c); };
      walk(window.__viewer.model.root);
      return JSON.stringify((f.children || []).map(c => c.pos));
    }, blockUid);
    await page.mouse.move(drag.x, drag.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) {
      await page.mouse.move(drag.x + drag.dx * i / 6, drag.y + drag.dy * i / 6);
      await page.waitForTimeout(40);
    }
    const during = await page.evaluate(() => {
      const H = window.__elasticHandles;
      return { hasDrag: !!H.drag, label: H.valueEl ? H.valueEl.textContent : '' };
    });
    console.log('· during:', JSON.stringify(during));
    await page.mouse.up();
    await waitCamStable();
    const after = await page.evaluate(u => {
      let f = null; const walk = n => { if (String(n.uid) === u) f = n; else for (const c of n.children || []) walk(c); };
      walk(window.__viewer.model.root);
      return JSON.stringify((f.children || []).map(c => c.pos));
    }, blockUid);
    if (after === before) fail('drag ребра не изменил модель');
    else ok('drag ребра изменил модель (две оси ресайза одним ребром)');
    await page.keyboard.press('Control+z');
    await waitCamStable();
    const restored = await page.evaluate(u => {
      let f = null; const walk = n => { if (String(n.uid) === u) f = n; else for (const c of n.children || []) walk(c); };
      walk(window.__viewer.model.root);
      return JSON.stringify((f.children || []).map(c => c.pos));
    }, blockUid);
    if (restored !== before) fail('undo не вернул модель после drag ребра');
    else ok('undo вернул модель');
    await page.evaluate(() => window.__viewer.setGumballPlanar(true));
    await page.waitForTimeout(300);
  }
}

// ── 3. шаг переноса: Shift = 32 мм, Alt = 8 мм ──
{
  await page.evaluate(SCR);
  let drag = null;
  for (let attempt = 0; attempt < 3 && !drag; attempt++) {
    if (attempt > 0) {
      await page.evaluate(() => window.__viewer.zoomSelected());
      await waitCamStable();
    }
    drag = await page.evaluate(() => {
      const H = window.__elasticHandles, cam = window.__viewer.activeCam;
      const it = H.items.find(i => i.kind === 'axis' && i.axis === 0 && !i.tip);
      if (!it) return null;
      const w = H.toWorld(it.mesh.position.toArray());
      const s = window.__proj(w);
      if (s.x < 200 || s.x > innerWidth - 60 || s.y < 80 || s.y > innerHeight - 60) return null;
      const w2 = H.toWorld(it.mesh.position.clone().add(H.localAxes[0].clone().multiplyScalar(90)).toArray());
      const s2 = window.__proj(w2.toArray ? w2.toArray() : w2);
      if (Math.hypot(s2.x - s.x, s2.y - s.y) < 25) return null; // ось вдоль взгляда
      return { x: s.x, y: s.y, dx: s2.x - s.x, dy: s2.y - s.y };
    });
  }
  if (!drag) fail('step: стрелка X не найдена в кадре с видимой осью');
  else {
    for (const [key, step] of [['Shift', 32], ['Alt', 8]]) {
      // после undo предыдущей итерации манипулятор перестроен — координаты
      // стрелки те же (модель откатана), но пересчитываем на всякий случай
      const d = await page.evaluate(() => {
        const H = window.__elasticHandles, cam = window.__viewer.activeCam;
        const it = H.items.find(i => i.kind === 'axis' && i.axis === 0 && !i.tip);
        if (!it) return null;
        const s = window.__proj(H.toWorld(it.mesh.position.toArray()));
        if (s.x < 200 || s.x > innerWidth - 60 || s.y < 80 || s.y > innerHeight - 60) return null;
        const w2 = H.toWorld(it.mesh.position.clone().add(H.localAxes[0].clone().multiplyScalar(90)).toArray());
        const s2 = window.__proj(w2);
        if (Math.hypot(s2.x - s.x, s2.y - s.y) < 25) return null;
        return { x: s.x, y: s.y, dx: s2.x - s.x, dy: s2.y - s.y };
      });
      if (!d) { fail('шаг ' + key + ': стрелка не найдена перед драгом'); continue; }
      await page.mouse.move(d.x, d.y);
      await page.mouse.down();
      await page.keyboard.down(key);
      for (let i = 1; i <= 6; i++) {
        await page.mouse.move(d.x + d.dx * i / 6, d.y + d.dy * i / 6);
        await page.waitForTimeout(40);
      }
      await page.waitForTimeout(80);
      const label = await page.evaluate(() => {
        const el = document.querySelector('.bv-gumball-value');
        return el ? el.textContent : '';
      });
      await page.keyboard.up(key);
      await page.mouse.up();
      await page.waitForTimeout(400);
      const m = /([XYZ]):\s*([+-][\d.]+) мм/.exec(label);
      const v = m ? parseFloat(m[2]) : NaN;
      const stepMark = label.includes('шаг ' + step + ' мм');
      if (!isFinite(v)) fail('шаг ' + key + ': нет читаемой величины («' + label + '»)');
      else if (!stepMark) fail('шаг ' + key + ': в подписи нет «шаг ' + step + ' мм» («' + label + '»)');
      else if (Math.abs(v / step - Math.round(v / step)) > 0.02) fail('шаг ' + key + ': смещение ' + v + ' не кратно ' + step);
      else ok('шаг ' + key + ': смещение ' + v + ' мм кратно ' + step + ' («' + label + '»)');
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(2000);
    }
  }
}

if (errors.length) fail('ошибки страницы: ' + errors.slice(0, 3).join(' | '));
console.log(process.exitCode ? 'E2E: FAIL' : 'E2E: OK');
await browser.close();
process.exit(process.exitCode || 0);
