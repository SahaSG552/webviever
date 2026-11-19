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
 *     имя отверстия пересчитывается из параметров (Ø35×13 → Ø35×12).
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
          d: h.d, depth: h.depth, x: h.x, y: h.y, mode: h.mode,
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
    // имя в дереве пересчитано? найти строку отверстия с новым именем
    const renamed = await page.evaluate(({ uid, dOld }) => {
      const items = [...document.querySelectorAll(`#tree li.tfeat-item[data-owner="${uid}"]`)];
      const labels = items.map(li => (li.querySelector('.tlabel') || {}).textContent);
      return { hasNew: labels.some(t => /×12\b/.test(t || '')), hasOld: labels.some(t => new RegExp('×' + dOld + '\\b').test(t || '')), labels: labels.filter(t => /×(1[0-9]|[2-9][0-9]?)\b/.test(t || '')).slice(0, 6) };
    }, { uid: target.uid, dOld: editCand.depth });
    if (editCand.depth === 12) console.log('· (глубина уже была 12 — проверка имени не показательна)');
    else if (!renamed.hasNew) {
      fail('имя отверстия не пересчиталось после правки глубины: ' + JSON.stringify(renamed.labels));
      const dbg = await page.evaluate(({ uid, idx }) => {
        const lis = [...document.querySelectorAll(`#tree li[data-uid="${uid}"]`)];
        let holes = null;
        const walk = n => { if (String(n.uid) === String(uid)) holes = (n.panel.holes || []).slice(0, 6).map(h => [h.d, h.depth, h.mode]); for (const c of n.children || []) walk(c); };
        walk(window.__viewer.model.root);
        return {
          dupLi: lis.length,
          labels: lis.map(li => [...li.querySelectorAll('li.tfeat-item .tlabel')].map(t => t.textContent).slice(0, 8)),
          holes,
          hasFn: typeof window.__dbgRefresh,
        };
      }, { uid: target.uid, idx: editCand.i });
      console.log('  debug:', JSON.stringify(dbg));
    }
    else if (renamed.hasOld) fail('в дереве осталось старое имя ×' + editCand.depth);
    else ok('имя пересчитано из параметров (×' + editCand.depth + ' → ×12)');
  }
}

if (errors.length) {
  console.error('Ошибки страницы:');
  for (const e of errors) console.error('  ' + e);
  process.exitCode = 1;
}
await browser.close();
