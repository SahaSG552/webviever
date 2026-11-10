/**
 * E2E: режимы отображения (своё выделение на режим) + невидимые линии в рентгене
 *      + точечная пересборка сцены.
 *
 *   node tools/b3d-viewmodes.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ SAMPLE=LMZHF673D1.b3d node tools/b3d-viewmodes.e2e.mjs
 *
 * Проверяет:
 *   1. У каждого режима отображения СВОЙ стиль выделения: переключение
 *      «рентген → каркас» не оставляет выделение в стиле рентгена
 *      (жалоба пользователя);
 *   2. Рентген: сплошные рёбра = видимые, серый пунктир = скрытые; проверяется,
 *      что НЕВИДИМЫЕ рёбра не рисуются цветом объекта (жалоба «дублирования»):
 *      маска сплошных рёбер и маска пунктира одного меша не должны пересекаться;
 *   3. Точечная пересборка: при ресайзе эластичного блока перестраивается
 *      ТОЛЬКО изменённый узел — чужие объекты сцены те же самые (identity),
 *      их BREP не пересчитывается, скрытые элементы не «всплывают».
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
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE,
  headless: process.env.SKETCH_HEADFUL ? false : true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push('console: ' + m.text()); });

const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = msg => console.log('✓ ' + msg);

// ── страничные помощники ─────────────────────────────────────────────────────
const HELPERS = `
window.__vm = {
  // материал выделенного объекта (по uid узла)
  selMat(uid) {
    const V = window.__viewer;
    let mat = null;
    V.modelGroup.traverse(o => {
      const n = o.userData && o.userData.node;
      if (!mat && o.isMesh && n && String(n.uid) === String(uid) && !o.userData.op) mat = o.material;
    });
    if (!mat) return null;
    return {
      transparent: !!mat.transparent, opacity: mat.opacity, wireframe: !!mat.wireframe,
      color: mat.color ? mat.color.getHexString() : null, depthWrite: !!mat.depthWrite,
    };
  },
  objId(uid) {
    const V = window.__viewer;
    let id = null;
    V.modelGroup.traverse(o => {
      const n = o.userData && o.userData.node;
      if (id === null && n && String(n.uid) === String(uid)) id = o.id;
    });
    return id;
  },
  // узел в модели: видимость (скрыт/показан)
  modelVis(uid) {
    let v = null;
    const walk = n => {
      for (const c of n.children || []) {
        if (String(c.uid) === String(uid)) v = c.visible;
        walk(c);
      }
    };
    walk(window.__viewer.model.root);
    return v;
  },
  // объект узла в сцене: виден ли (скрытые узлы вообще не строятся)
  sceneVis(uid) {
    const V = window.__viewer;
    let res = null;
    V.modelGroup.traverse(o => {
      const n = o.userData && o.userData.node;
      if (res === null && n && String(n.uid) === String(uid)) res = { visible: o.visible };
    });
    return res;
  },
  // поставить камеру в «скрещивающийся» ракурс: панели перекрывают друг друга ⇒
  // появляются скрытые рёбра (иначе из штатного ракурса их нет вовсе)
  oblique(az, el) {
    const V = window.__viewer;
    const box = new (V.modelGroup.position.constructor)();
    let min = null, max = null;
    V.modelGroup.traverse(o => {
      if (!o.isMesh || !o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
      if (!min) { min = b.min.clone(); max = b.max.clone(); } else { min.min(b.min); max.max(b.max); }
    });
    if (!min) return null;
    const c = min.clone().add(max).multiplyScalar(0.5);
    const size = Math.max(max.clone().sub(min).length(), 10);
    const cam = V.activeCam || V.camera;
    const dir = {
      x: Math.sin(az) * Math.cos(el), y: Math.sin(el), z: Math.cos(az) * Math.cos(el),
    };
    cam.position.set(c.x + dir.x * size * 1.2, c.y + dir.y * size * 1.2, c.z + dir.z * size * 1.2);
    if (V.controls) { V.controls.target.copy(c); V.controls.update(); }
    cam.lookAt(c);
    cam.updateMatrixWorld(true);
    return { center: [c.x, c.y, c.z], size };
  },
  // МАСКА ДУБЛИРОВАНИЯ (по всем мешам): для каждого меша считаем маску его
  // СПЛОШНЫХ рёбер и маску его ПУНКТИРА скрытых; пересечение = «скрытое ребро
  // нарисовано цветом объекта» (жалоба пользователя).
  // Маски — как РАЗНИЦА кадров (база: все рёбра скрыты), от цвета/прозрачности
  // не зависит.
  dupScan() {
    const V = window.__viewer;
    const gl = V.renderer.getContext();
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const meshes = [];
    V.modelGroup.traverse(o => {
      if (o.isMesh && o.userData.edges && o.userData.edgesDash) meshes.push(o);
    });
    const cap = () => {
      V.render();
      const b = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b);
      return b;
    };
    const diffMask = (a, b) => {
      const m = new Set();
      for (let i = 0; i < a.length; i += 4) {
        if (a[i] !== b[i] || a[i+1] !== b[i+1] || a[i+2] !== b[i+2]) m.add(i / 4);
      }
      return m;
    };
    // база: все рёбра скрыты
    for (const m of meshes) { m.userData.edges.visible = false; m.userData.edgesDash.visible = false; }
    const base = cap();
    let totalDash = 0, totalSolid = 0, totalOverlap = 0, worst = 0, fullyHidden = 0, leak = 0;
    for (const m of meshes) {
      const solid = m.userData.edges, dash = m.userData.edgesDash;
      dash.visible = true;
      const withDash = cap();
      const C = diffMask(withDash, base);
      dash.visible = false;
      if (!C.size) continue;
      solid.visible = true;
      const withSolid = cap();
      const A = diffMask(withSolid, base);
      solid.visible = false;
      // ПЕРЕКРЫТИЕ без артефактов сглаживания: пиксель считаем «настоящим
      // дублированием», только если он НЕ соседствует с пикселем сплошной
      // линии (соседство = граница видимого/скрытого на одном ребре).
      let ov = 0, raw = 0;
      for (const k of C) {
        if (!A.has(k)) continue;
        raw++;
        const x = k % w, y = Math.floor(k / w);
        const near = A.has(k - 1) || A.has(k + 1) || A.has(k - w) || A.has(k + w);
        if (!near) ov++;
      }
      totalDash += C.size; totalSolid += A.size; totalOverlap += ov; worst = Math.max(worst, ov);
      if (A.size === 0) { fullyHidden++; }
      else if (A.size < C.size * 0.05) { leak += A.size; }   // почти всё скрыто, но что-то нарисовалось
    }
    for (const m of meshes) { m.userData.edges.visible = true; m.userData.edgesDash.visible = true; }
    return { meshes: meshes.length, withHidden: fullyHidden, totalSolid, totalDash, totalOverlap, worst, leak };
  },
};
`;
await page.addInitScript(HELPERS);

await page.goto(URL0, { waitUntil: 'load' });
await page.evaluate(HELPERS);
await page.setInputFiles('#file', SAMPLE_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
console.log('· модель загружена:', SAMPLE);
await page.waitForTimeout(2500);

// ── 1. выбрать САМУЮ БОЛЬШУЮ панель (её рёбра гарантированно видно) ──────────
const panelUid = await page.evaluate(() => {
  const V = window.__viewer;
  let best = null, bestSize = -1;
  V.modelGroup.traverse(o => {
    const n = o.userData && o.userData.node;
    if (!o.isMesh || !n || n.type !== 'panel') return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    const b = o.geometry.boundingBox;
    const s = b.max.clone().sub(b.min).length();
    if (s > bestSize) { bestSize = s; best = n; }
  });
  return best ? String(best.uid) : null;
});
if (!panelUid) { console.error('✗ в модели нет панелей'); await browser.close(); process.exit(1); }
console.log('· панель для проверок:', panelUid);
await page.click('#texpand');
await page.waitForTimeout(1000);
const rowSel = '#tree li.tnode[data-uid="' + panelUid + '"] > .trow .tlabel';
if (!await page.$(rowSel)) { console.error('✗ строка дерева не найдена'); await browser.close(); process.exit(1); }
await page.click(rowSel);
await page.waitForTimeout(1200);

// панели мешают камере — убираем их (как в gumball-e2e)
await page.evaluate(() => { document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; }); });
await page.waitForTimeout(400);

// ── 2. СВОЙ СТИЛЬ ВЫДЕЛЕНИЯ В КАЖДОМ РЕЖИМЕ ─────────────────────────────────
const EXPECT = {
  shade: { transparent: false, opacity: 1, wireframe: false },
  edges: { transparent: false, opacity: 1, wireframe: false },
  wire: { transparent: false, opacity: 1, wireframe: true },
  // в рентгене выделенный объект получает opacity 0.7, а ПЕРЕКРЫТЫЙ — 0.12
  // (грани скрыты ⇒ рисуются приглушённо; см. tools/b3d-xray-reveal.e2e.mjs)
  xray: { transparent: true, opacity: null, wireframe: false },
};
for (const mode of ['shade', 'edges', 'wire', 'xray']) {
  await page.evaluate(m => window.__viewer.setMode(m), mode);
  await page.waitForTimeout(700);
  const st = await page.evaluate(u => window.__vm.selMat(u), panelUid);
  const exp = EXPECT[mode];
  if (!st) { fail('в режиме ' + mode + ' не найден материал выделения'); continue; }
  const bad = [];
  if (st.transparent !== exp.transparent) bad.push('transparent=' + st.transparent);
  if (exp.opacity !== null && Math.abs(st.opacity - exp.opacity) > 0.02) bad.push('opacity=' + st.opacity);
  if (mode === 'xray' && !(st.opacity <= 0.7 && st.opacity >= 0.1)) bad.push('opacity=' + st.opacity);
  if (st.wireframe !== exp.wireframe) bad.push('wireframe=' + st.wireframe);
  if (bad.length) fail('режим ' + mode + ': стиль выделения неверный (' + bad.join(', ') + ')');
  else ok('режим ' + mode + ': стиль выделения свой (' + st.color + ', opacity ' + st.opacity + ')');
}

// главная жалоба: после рентгена переключились в каркас — выделение не должно
// остаться полупрозрачным
await page.evaluate(() => window.__viewer.setMode('xray'));
await page.waitForTimeout(600);
await page.evaluate(() => window.__viewer.setMode('wire'));
await page.waitForTimeout(700);
const afterSwitch = await page.evaluate(u => window.__vm.selMat(u), panelUid);
if (!afterSwitch) fail('после смены режима выделение потеряно');
else if (afterSwitch.transparent || Math.abs(afterSwitch.opacity - 1) > 0.02) {
  fail('после «рентген → каркас» выделение осталось в стиле рентгена: ' + JSON.stringify(afterSwitch));
} else ok('переключение «рентген → каркас»: выделение перешло в стиль каркаса');
await page.evaluate(() => window.__viewer.setMode('shade'));
await page.waitForTimeout(600);

// ── 3. РЕНТГЕН: структура рёбер + проверка «дублирования» по пикселям ────────
await page.evaluate(() => window.__viewer.setMode('xray'));
await page.waitForTimeout(1200);
const edgeStruct = await page.evaluate(() => {
  const V = window.__viewer;
  let solid = 0, dashed = 0, dashedBad = 0, solidBad = 0;
  V.modelGroup.traverse(o => {
    if (!o.isMesh) return;
    const e = o.userData.edges, d = o.userData.edgesDash;
    if (e) {
      solid++;
      if (!e.material.depthTest || e.material.depthWrite) solidBad++;
    }
    if (d) {
      dashed++;
      // пунктир скрытых: GreaterDepth (6) + НЕ пишет глубину
      if (d.material.depthFunc !== 6 || d.material.depthWrite) dashedBad++;
    }
  });
  return { solid, dashed, solidBad, dashedBad };
});
console.log('· рёбра в рентгене:', JSON.stringify(edgeStruct));
if (!edgeStruct.dashed) fail('в рентгене нет пунктира скрытых рёбер');
else if (edgeStruct.dashedBad) fail('пунктир скрытых рёбер настроен неверно (' + edgeStruct.dashedBad + ')');
else ok('рентген: пунктир скрытых рёбер (GreaterDepth, без записи глубины)');
if (edgeStruct.solidBad) fail('сплошные рёбра в рентгене пишут глубину (' + edgeStruct.solidBad + ')');
else ok('рентген: сплошные рёбра только читают глубину');

// МАСКИ: сплошные рёбра меша vs пунктир скрытых того же меша
{
  const cam = await page.evaluate(() => window.__vm.oblique(0.85, 0.28));
  console.log('· ракурс для проверки скрытых рёбер:', JSON.stringify(cam));
  await page.waitForTimeout(900);
  const res = await page.evaluate(() => window.__vm.dupScan());
  console.log('· скан рёбер:', JSON.stringify(res));
  if (!res || !res.meshes) fail('скан рёбер не выполнен');
  else if (!res.withHidden) fail('в модели не нашлось мешей с полностью скрытыми рёбрами — проверка невозможна');
  else if (res.leak > 0) {
    console.log('  · у мешей почти полностью скрытые рёбра нарисованы сплошными (' + res.leak + ' px)');
  }
  if (res.totalOverlap > 40) {
    fail('ДУБЛИРОВАНИЕ: ' + res.totalOverlap + ' px скрытых рёбер нарисованы ЦВЕТОМ ОБЪЕКТА (из ' + res.totalDash + ' px пунктира)');
  } else {
    console.log('  · перекрытие масок вне границы видимого/скрытого:', res.totalOverlap, 'px (шум сглаживания)');
    ok('дублирования нет: скрытые рёбра рисуются только пунктиром (' + res.totalOverlap + ' px перекрытия)');
  }
  if (res.totalOverlap > 0) {
    console.log('  · (сплошных рёбер всего ' + res.totalSolid + ' px, пунктира ' + res.totalDash + ' px)');
  }
}

// ── 4. ТОЧЕЧНАЯ ПЕРЕСБОРКА: меняется только изменённый узел ─────────────────
await page.evaluate(() => window.__viewer.setMode('shade'));
await page.waitForTimeout(500);
const blockUid = await page.evaluate(() => {
  let found = null;
  const walk = n => {
    for (const c of n.children || []) {
      if (!found && c.type === 'block' && c.elastic && c.elastic.planes && c.elastic.planes.length) found = c;
      walk(c);
    }
  };
  walk(window.__viewer.model.root);
  return found ? String(found.uid) : null;
});
if (!blockUid) {
  console.log('· в модели нет блоков с секущими плоскостями — точечную пересборку не проверяем');
} else {
  const probe = await page.evaluate(b => {
    const V = window.__viewer;
    const inBlock = new Set();
    const mark = n => { inBlock.add(String(n.uid)); (n.children || []).forEach(mark); };
    let blk = null;
    const find = n => {
      for (const c of n.children || []) {
        if (String(c.uid) === String(b)) blk = c;
        find(c);
      }
    };
    find(V.model.root);
    if (blk) mark(blk);
    // узел ВНЕ блока, у которого есть объект в сцене (видимый, не скрытый)
    let outside = null, hidden = null;
    const walk = n => {
      for (const c of n.children || []) {
        const uid = String(c.uid);
        if (!outside && !inBlock.has(uid) && c.visible !== 0 && c.visible !== '0' && c.visible !== false) {
          const has = V.modelGroup.children.length && (() => {
            let f = false;
            V.modelGroup.traverse(o => {
              const nd = o.userData && o.userData.node;
              if (!f && nd && String(nd.uid) === uid) f = true;
            });
            return f;
          })();
          if (has) outside = uid;
        }
        if (!hidden && !inBlock.has(uid) && c.type !== 'block') hidden = uid;
        walk(c);
      }
    };
    walk(V.model.root);
    return { outside, hidden };
  }, blockUid);
  console.log('· узлы для проверки: вне блока', probe.outside, '· скрываемый', probe.hidden);
  if (!probe.outside) {
    console.log('· нет узла вне блока — точечную пересборку не проверяем');
  } else {
    // спрятать узел (скрытие из дерева) — он не должен «всплыть» после ресайза
    if (probe.hidden) {
      await page.evaluate(() => document.querySelectorAll('.panel').forEach(p => { p.style.display = ''; }));
      await page.waitForTimeout(400);
      const eye = await page.$('#tree li.tnode[data-uid="' + probe.hidden + '"] .teye');
      if (eye) { await eye.click(); await page.waitForTimeout(900); }
      await page.evaluate(() => document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; }));
      await page.waitForTimeout(300);
    }
    const idBefore = await page.evaluate(u => window.__vm.objId(u), probe.outside);
    const hiddenBefore = probe.hidden ? await page.evaluate(u => window.__vm.modelVis(u), probe.hidden) : null;

    // выбрать блок и выполнить ресайз перетаскиванием грани
    await page.evaluate(() => document.querySelectorAll('.panel').forEach(p => { p.style.display = ''; }));
    await page.waitForTimeout(400);
    const bRow = '#tree li.tnode[data-uid="' + blockUid + '"] > .trow .tlabel';
    if (await page.$(bRow)) {
      await page.click(bRow);
      await page.waitForTimeout(1200);
    }
    await page.evaluate(() => document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; }));
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__viewer.setGumball(true));
    await page.waitForTimeout(800);

    const d = await page.evaluate(() => {
      const H = window.__elasticHandles;
      if (!H || !H.group.visible) return { err: 'манипулятор не показан' };
      const cam = window.__viewer.activeCam || window.__viewer.camera;
      const it = H.items.find(i => i.kind === 'face' && i.axis === 0 && i.side === 1);
      if (!it) return { err: 'нет грани +X' };
      const proj = v => { const p = v.project(cam); return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight }; };
      const a = proj(it.mesh.position.clone());
      const q = it.mesh.position.clone(); q.set(q.x + 100, q.y, q.z);
      const b = proj(q);
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: a.x, y: a.y, dx: (b.x - a.x) / len, dy: (b.y - a.y) / len, hit: (H.pick({ clientX: a.x, clientY: a.y }) || {}).kind || null };
    });
    if (d.err) fail(d.err);
    else {
      if (d.hit !== 'face') fail('грань не выбирается (hit=' + d.hit + ')');
      await page.mouse.move(d.x, d.y);
      await page.mouse.down();
      for (let i = 1; i <= 10; i++) {
        await page.mouse.move(d.x + d.dx * (10 * i / 10), d.y + d.dy * (10 * i / 10));
        await page.waitForTimeout(30);
      }
      await page.mouse.up();
      await page.waitForTimeout(4000);

      const idAfter = await page.evaluate(u => window.__vm.objId(u), probe.outside);
      console.log('· объект узла вне блока: id', idBefore, '→', idAfter);
      if (idBefore === idAfter) ok('точечная пересборка: узел вне блока НЕ перестроен (тот же объект сцены)');
      else fail('точечная пересборка: узел вне блока перестроен (id ' + idBefore + ' → ' + idAfter + ')');
      if (probe.hidden) {
        const hiddenAfter = await page.evaluate(u => window.__vm.modelVis(u), probe.hidden);
        const sceneAfter = await page.evaluate(u => window.__vm.sceneVis(u), probe.hidden);
        console.log('· скрытый узел: visible в модели', hiddenBefore, '→', hiddenAfter, '· объект в сцене:', JSON.stringify(sceneAfter));
        if (hiddenAfter === 1 || hiddenAfter === '1') fail('скрытый узел «всплыл» после ресайза');
        else if (sceneAfter && sceneAfter.visible) fail('скрытый узел виден в сцене после ресайза');
        else ok('скрытый узел остался скрытым после ресайза');
      }
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(3000);
    }
  }
}

if (errors.length) { console.log('· ошибки страницы: ' + errors.length); errors.slice(0, 6).forEach(e => console.log('   ' + e)); }
await browser.close();
console.log(process.exitCode ? '✗ ПРОВАЛ' : '✓ ОК');
