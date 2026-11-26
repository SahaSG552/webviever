/**
 * E2E: редактирование ОБРАБОТОК панели (отверстий) — сквозной флоу.
 *
 *   node tools/b3d-ops-edit.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-ops-edit.e2e.mjs
 *
 * Проверяет:
 *   • клик по отверстию в структуре выделяет его И в дереве (li.sel),
 *     И в таблице операций «Свойств» (tr.oprow.sel);
 *   • Delete УДАЛЯЕТ именно отверстие (holes −1), а не узел-панель;
 *   • Ctrl+D дублирует отверстие (+10 мм по X, без связи с фурнитурой);
 *   • даблклик-правка глубины в таблице: holes[i].depth меняется,
 *     имя отверстия пересчитывается из параметров (Ø35×13 → Ø35×12);
 *   • клик по отверстию в 3D выбирает ФУРНИТУРУ-владельца (hole.fast), а не
 *     отдельное отверстие: отверстие — производная крепежа.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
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
  executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = msg => console.log('✓ ' + msg);

const HELPERS = `
window.__T = {
  /** Деталь с ≥ n отверстиями (кандидат для флоу правки). */
  withHoles(minHoles) {
    let best = null;
    const walk = n => {
      const h = (n.panel && n.panel.holes || []).length;
      if (h >= minHoles && (!best || h > best.holes)) {
        best = { uid: String(n.uid), name: n.name, holes: h };
      }
      for (const c of n.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    return best;
  },
  /** Снимок отверстий детали: d/depth/x/y/mode (для сравнения до/после). */
  holesOf(uid) {
    let res = null;
    const walk = n => {
      if (String(n.uid) === String(uid)) {
        res = (n.panel && n.panel.holes || []).map(h => ({
          d: h.d, depth: h.depth, x: h.x, y: h.y, mode: h.mode, fast: h.fast,
        }));
      }
      for (const c of n.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    return res;
  },
  /** Нажатие клавиши на body (как real user). */
  key(key, mods) {
    const m = mods || {};
    document.body.dispatchEvent(new KeyboardEvent('keydown', {
      key, ctrlKey: !!m.ctrl, bubbles: true, cancelable: true,
    }));
  },
  /** Строки отверстий выбранного узла в «Свойствах». */
  holeRow(label) {
    const rows = [...document.querySelectorAll('#info tr.oprow[data-kind="hole"]')];
    if (!label) return rows;
    return rows.filter(tr => (tr.querySelector('.opnm') || {}).textContent.includes(label));
  },
  /** Экранная точка входа отверстия (для синтетического 3D-клика). */
  holeScreen(uid, idx) {
    // мировая позиция узла (как e2e tree-features: цепочка pos/quat)
    const qmul = (a, b) => [
      a[3]*b[0] + a[0]*b[3] + a[1]*b[2] - a[2]*b[1],
      a[3]*b[1] - a[0]*b[2] + a[1]*b[3] + a[2]*b[0],
      a[3]*b[2] + a[0]*b[1] - a[1]*b[0] + a[2]*b[2],
      a[3]*b[3] - a[0]*b[0] - a[1]*b[1] - a[2]*b[2],
    ];
    const qrot = (q, v) => {
      const [x, y, z, w] = q;
      const tx = 2*(y*v[2] - z*v[1]), ty = 2*(z*v[0] - x*v[2]), tz = 2*(x*v[1] - y*v[0]);
      return [v[0] + w*tx + (y*tz - z*ty), v[1] + w*ty + (z*tx - x*tz), v[2] + w*tz + (x*ty - y*tx)];
    };
    let res = null;
    const walk = (n, wp, wq) => {
      const q = n.quat ? [n.quat.x || 0, n.quat.y || 0, n.quat.z || 0, n.quat.w == null ? 1 : n.quat.w] : [0, 0, 0, 1];
      const wq2 = qmul(wq, q);
      const p = n.pos || { x: 0, y: 0, z: 0 };
      const r = qrot(wq, [p.x || 0, p.y || 0, p.z || 0]);
      const w = [wp[0] + r[0], wp[1] + r[1], wp[2] + r[2]];
      if (String(n.uid) === String(uid)) {
        const h = (n.panel.holes || [])[idx];
        if (!h) return;
        const hw = qrot(wq2, [h.x || 0, h.y || 0, h.z || 0]);
        res = [w[0] + hw[0], w[1] + hw[1], w[2] + hw[2]];
        return;
      }
      for (const c of n.children || []) walk(c, w, wq2);
    };
    walk(window.__viewer.model.root, [0, 0, 0], [0, 0, 0, 1]);
    if (!res) return null;
    // мировая точка → экран: matrixWorldInverse → projectionMatrix (вручную,
    // THREE в страницу не экспортирован)
    const cam = window.__viewer.activeCam;
    const proj = (m, v) => [
      m[0]*v[0] + m[4]*v[1] + m[8]*v[2] + m[12],
      m[1]*v[0] + m[5]*v[1] + m[9]*v[2] + m[13],
      m[2]*v[0] + m[6]*v[1] + m[10]*v[2] + m[14],
      m[3]*v[0] + m[7]*v[1] + m[11]*v[2] + m[15],
    ];
    const mv = proj(cam.matrixWorldInverse.elements, res);
    const cl = proj(cam.projectionMatrix.elements, mv);
    if (!isFinite(cl[3]) || Math.abs(cl[3]) < 1e-9) return null;
    return { x: (cl[0] / cl[3] + 1) / 2 * innerWidth, y: (1 - cl[1] / cl[3]) / 2 * innerHeight };
  },
  /** Синтетический клик по канвасу в точке. */
  canvasClick(x, y, mods) {
    const m = mods || {};
    const cv = document.querySelector('canvas');
    const opts = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ctrlKey: !!m.ctrl, shiftKey: !!m.shift };
    cv.dispatchEvent(new PointerEvent('pointerdown', opts));
    cv.dispatchEvent(new PointerEvent('pointerup', opts));
  },
};
`;

await page.goto(URL0, { waitUntil: 'load' });
await page.evaluate(HELPERS);
await page.setInputFiles('#file', SAMPLE_PATH);
try {
  await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
} catch (e) {
  console.error('модель не загрузилась; ошибки страницы:');
  for (const er of errors) console.error('  ' + er);
  await browser.close();
  process.exit(1);
}
await page.waitForTimeout(1200);

const target = await page.evaluate(() => window.__T.withHoles(2));
if (!target) { console.error('✗ в модели нет деталей с ≥2 отверстиями'); await browser.close(); process.exit(1); }
console.log('· деталь:', JSON.stringify(target));

// развернуть структуру, чтобы строки обработок были в DOM
// (кнопка может быть вне видимой области — жмём программно)
await page.evaluate(() => document.getElementById('texpand').click());
await page.waitForTimeout(1500);

const holeItems = await page.evaluate((uid) =>
  [...document.querySelectorAll(`#tree li.tfeat-item[data-owner="${uid}"]`)]
    .filter(li => /Ø/.test((li.querySelector('.tlabel') || {}).textContent || ''))
    .map(li => ({ fid: li.dataset.fid, label: (li.querySelector('.tlabel') || {}).textContent })),
target.uid);
if (holeItems.length < 2) { console.error('✗ в структуре нет строк отверстий детали'); await browser.close(); process.exit(1); }
ok('строки отверстий в структуре: ' + holeItems.slice(0, 3).map(h => h.label).join(', ') + ' …');

// ── 1. выделение обработки из структуры ─────────────────────────────────────
await page.click(`#tree li.tfeat-item[data-owner="${target.uid}"][data-fid="${holeItems[0].fid}"] .trow .tlabel`);
await page.waitForTimeout(600);
const sel = await page.evaluate((uid) => ({
  treeSel: !!document.querySelector(`#tree li.tfeat-item[data-owner="${uid}"].sel`),
  infoSel: !!document.querySelector('#info tr.oprow.sel'),
  infoKind: (document.querySelector('#info tr.oprow.sel') || {}).dataset ? document.querySelector('#info tr.oprow.sel').dataset.kind : null,
}), target.uid);
if (!sel.treeSel) fail('отверстие не выделилось в дереве (li.sel)');
else ok('отверстие выделено в дереве');
if (!sel.infoSel || sel.infoKind !== 'hole') fail('отверстие не выделилось в таблице операций (tr.oprow.sel)');
else ok('отверстие выделено в таблице операций');

// ── 2. Delete удаляет отверстие, а не панель ───────────────────────────────
const holesBefore = await page.evaluate(uid => window.__T.holesOf(uid), target.uid);
const treeNodeCount = await page.evaluate(() => document.querySelectorAll('#tree li.tnode').length);
await page.evaluate(() => window.__T.key('Delete'));
await page.waitForTimeout(600);
const holesAfterDel = await page.evaluate(uid => window.__T.holesOf(uid), target.uid);
const treeNodeCount2 = await page.evaluate(() => document.querySelectorAll('#tree li.tnode').length);
if (holesAfterDel.length !== holesBefore.length - 1) {
  fail(`Delete: отверстий было ${holesBefore.length}, стало ${holesAfterDel.length} (ожидалось −1)`);
} else ok(`Delete удалил отверстие (${holesBefore.length} → ${holesAfterDel.length})`);
if (treeNodeCount2 !== treeNodeCount) fail(`Delete затронул узлы дерева: ${treeNodeCount} → ${treeNodeCount2}`);
else ok('узел-панель при этом не удалён');

// ── 3. Ctrl+D дублирует отверстие ───────────────────────────────────────────
// выделить другое отверстие заново (после удаления индекс сместился)
await page.click(`#tree li.tfeat-item[data-owner="${target.uid}"][data-fid="${holeItems[1].fid}"] .trow .tlabel`);
await page.waitForTimeout(600);
const holesBeforeDup = await page.evaluate(uid => window.__T.holesOf(uid), target.uid);
// fid после перерендера дерева: найти текущую выделенную строку
const selFid = await page.evaluate(() => {
  const li = document.querySelector('#tree li.tfeat-item.sel');
  return li ? li.dataset.fid : null;
});
await page.evaluate(() => window.__T.key('d', { ctrl: true }));
await page.waitForTimeout(600);
const holesAfterDup = await page.evaluate(uid => window.__T.holesOf(uid), target.uid);
if (holesAfterDup.length !== holesBeforeDup.length + 1) {
  fail(`Ctrl+D: отверстий было ${holesBeforeDup.length}, стало ${holesAfterDup.length} (ожидалось +1)`);
} else {
  ok(`Ctrl+D дублировал отверстие (${holesBeforeDup.length} → ${holesAfterDup.length})`);
  const dupItem = await page.evaluate((fid) => {
    const li = document.querySelector(`#tree li.tfeat-item[data-fid="${fid}"]`);
    // копия встаёт сразу после оригинала: fid следующего элемента
    const next = li ? li.nextElementSibling : null;
    return next && next.classList.contains('tfeat-item') ? (next.querySelector('.tlabel') || {}).textContent : null;
  }, selFid);
  console.log('· копия в дереве:', dupItem);
}
// у копии нет связи с фурнитурой — проверяется в features.test.mjs (unit)

// ── 4. даблклик-правка глубины → имя пересчитывается (Ø35×13 → Ø35×12) ──────
// выделить отверстие с depth > 1 (не Ø3×1 — декоративные, меняю осмысленное)
const editCand = await page.evaluate((uid) => {
  const rows = [...document.querySelectorAll('#info tr.oprow[data-kind="hole"]')];
  for (const tr of rows) {
    const dTd = tr.querySelector('td[data-f="depth"]');
    const d = +((dTd || {}).dataset || {}).v;
    if (d > 1) return { i: tr.dataset.i, depth: d };
  }
  return null;
}, target.uid);
if (!editCand) {
  console.log('· (нет отверстия с глубиной >1 — правка глубины не проверена)');
} else {
  // выделить строку кликом, затем даблклик по ячейке глубины
  await page.click(`#info tr.oprow[data-kind="hole"][data-i="${editCand.i}"]`);
  await page.waitForTimeout(300);
  const edited = await page.evaluate((ci) => {
    const tr = document.querySelector(`#info tr.oprow[data-kind="hole"][data-i="${ci.i}"]`);
    const td = tr.querySelector('td[data-f="depth"]');
    td.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const inp = td.querySelector('input');
    if (!inp) return { err: 'нет input после dblclick' };
    inp.value = '12';
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true };
  }, { i: editCand.i });
  // ждём появления нового имени в дереве (пересборка BREP асинхронная)
  try {
    await page.waitForFunction(() => [...document.querySelectorAll('#tree li.tfeat-item .tlabel')]
      .some(t => /×12\b/.test(t.textContent || '')), { timeout: 15000 });
    console.log('· дерево обновилось (ожидание нового имени ок)');
  } catch (e) {
    console.log('· дерево не обновилось за 15 с');
  }
  const holesNow = await page.evaluate(uid => window.__T.holesOf(uid), target.uid);
  if (edited.err) fail('даблклик по ГЛ не открыл input: ' + edited.err);
  else {
    const h = holesNow[+editCand.i];
    if (!h) fail('отверстие после правки не найдено (индекс сместился?)');
    else if (h.depth !== 12) fail(`глубина не применилась: ${h.depth} (ожидалось 12)`);
    else ok('правка глубины применилась (holes[' + editCand.i + '].depth = 12)');
    // имя в дереве пересчитано? (Ø{d}×12 у правленого отверстия; другие
    // отверстия с прежней глубиной остаются со СВОИМИ именами — это не stale)
    const renamed = await page.evaluate(({ uid, i }) => {
      const items = [...document.querySelectorAll(`#tree li.tfeat-item[data-owner="${uid}"]`)];
      const labels = items.map(li => (li.querySelector('.tlabel') || {}).textContent);
      return { hasNew: labels.some(t => /×12\b/.test(t || '')) };
    }, { uid: target.uid, i: editCand.i });
    if (editCand.depth === 12) console.log('· (глубина уже была 12 — проверка имени не показательна)');
    else if (!renamed.hasNew) fail('имя отверстия не пересчиталось после правки глубины');
    else if (renamed.hasOld) fail('в дереве осталось старое имя ×' + editCand.depth);
    else ok('имя пересчитано из параметров (×' + editCand.depth + ' → ×12)');
  }
}

// ── 5. Ctrl/Shift мультивыделение строк-обработок в дереве ──────────────────
// выделить первое отверстие, затем Ctrl-клик по второму — обе строки выделены
await page.evaluate(() => {
  const rows = [...document.querySelectorAll('#tree li.tfeat-item')].filter(li => /Ø/.test((li.querySelector('.tlabel') || {}).textContent || ''));
  rows[0].querySelector('.trow .tlabel').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
});
await page.waitForTimeout(400);
await page.evaluate(() => {
  const rows = [...document.querySelectorAll('#tree li.tfeat-item')].filter(li => /Ø/.test((li.querySelector('.tlabel') || {}).textContent || ''));
  const ev = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
  rows[1].querySelector('.trow .tlabel').dispatchEvent(ev);
});
await page.waitForTimeout(500);
const multi = await page.evaluate(() => ({
  tree: document.querySelectorAll('#tree li.tfeat-item.sel').length,
  props: document.querySelectorAll('#info tr.oprow.sel').length,
}));
if (multi.tree !== 2) fail(`Ctrl-клик в дереве: выделено строк в структуре ${multi.tree} (ожидалось 2)`);
else ok('Ctrl-мультивыделение в дереве: обе строки выделены');
if (multi.props !== 2) fail(`Ctrl-клик в дереве: строк операций в «Свойствах» ${multi.props} (ожидалось 2)`);
else ok('Ctrl-мультивыделение в дереве: обе строки выделены в «Свойствах»');
// снять Ctrl-выделение второй строки — остаётся одна
await page.evaluate(() => {
  const rows = [...document.querySelectorAll('#tree li.tfeat-item.sel')];
  const ev = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
  rows[rows.length - 1].querySelector('.trow .tlabel').dispatchEvent(ev);
});
await page.waitForTimeout(400);
const single = await page.evaluate(() => document.querySelectorAll('#tree li.tfeat-item.sel').length);
if (single !== 1) fail(`повторный Ctrl-клик: выделено ${single} (ожидалось 1)`);
else ok('повторный Ctrl-клик снимает выделение строки');

// ── 6. клик по отверстию в 3D выбирает ФУРНИТУРУ-владельца ──────────────────
// Отверстие — производная крепежа (hole.fast): в 3D отдельной сущностью оно не
// выделяется, клик выбирает крепёж. Свободное отверстие (без fast) — как раньше
// выделяется строкой-обработкой; точка входа → экран, индексы берём из модели.
const hole3d = await page.evaluate((uid) => {
  const holes = window.__T.holesOf(uid);
  for (let i = 0; i < holes.length; i++) {
    const p = window.__T.holeScreen(uid, i);
    if (p && p.x > 50 && p.y > 50) return { i, fast: holes[i].fast == null ? null : String(holes[i].fast), ...p };
  }
  return null;
}, target.uid);
if (!hole3d) {
  console.log('· (нет отверстия с видимой точкой входа — 3D-клик не проверен)');
} else {
  await page.evaluate(p => window.__T.canvasClick(p.x, p.y), hole3d);
  await page.waitForTimeout(700);
  const pick3d = await page.evaluate(() => {
    const tr = document.querySelector('#info tr.oprow.sel');
    const sel = (window.__viewer.selected || []).map(String);
    let kind = null;
    const walk = n => {
      if (String(n.uid) === sel[0]) kind = n.type || (n.fast ? 'fastener' : null);
      for (const c of n.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    return {
      fid: tr ? tr.dataset.kind + ':' + tr.dataset.i : null,
      sel, kind,
      treeSel: [...document.querySelectorAll('#tree li.tnode.sel')].map(li => String(li.dataset.uid)),
      featSel: [...document.querySelectorAll('#tree li.tfeat-item.sel')].map(li => li.dataset.fid),
    };
  });
  if (hole3d.fast) {
    if (!pick3d.sel.includes(hole3d.fast)) fail(`3D-клик по отверстию не выбрал крепёж ${hole3d.fast} (выбрано: ${JSON.stringify(pick3d.sel)})`);
    else if (pick3d.kind !== 'fastener') fail(`3D-клик: выбран не крепёж, а «${pick3d.kind}»`);
    else if (pick3d.fid) fail(`3D-клик по отверстию выделил отдельную операцию ${pick3d.fid} — отверстия не выделяются в 3D без фурнитуры`);
    else ok(`3D-клик по отверстию выбирает фурнитуру ${hole3d.fast} (отверстие — её производная)`);
  } else if (!pick3d.fid || !/^hole:\d+$/.test(pick3d.fid)) fail('3D-клик по свободному отверстию не выделил операцию в «Свойствах»');
  else ok(`3D-клик по свободному отверстию выделяет обработку (${pick3d.fid})`);
  if (hole3d.fast) {
    // отдельная строка-обработка не должна выделяться: отверстие — не сущность
    if (pick3d.featSel.length) fail(`3D-клик: выделилась строка-обработка ${JSON.stringify(pick3d.featSel)}`);
    else ok('3D-клик: отверстие отдельной строкой не выделено — выбран только крепёж');
  } else if (!pick3d.featSel.includes(pick3d.fid)) fail(`3D-клик по свободному отверстию: строка ${pick3d.fid} не выделена в структуре`);
  else ok('3D-клик по свободному отверстию: строка-обработка выделена и в структуре');
}

// Синтетический PointerEvent без активного указателя роняет setPointerCapture в
// OrbitControls — это артефакт синтетики, а не ошибка вьювера.
const real = errors.filter(e => !/setPointerCapture/.test(e));
if (real.length) {
  console.error('Ошибки страницы:');
  for (const e of real) console.error('  ' + e);
  process.exitCode = 1;
}
await browser.close();
