/**
 * E2E: выбор пазов/отверстий из панели свойств.
 *
 *   node tools/b3d-ops-select.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-ops-select.e2e.mjs
 *
 * Проверяет, что в .b3d-заказе (uid — ЧИСЛО) клик по строке «Отверстия» в панели
 * свойств даёт подсветку строки и 3D-оверлей операции. Раньше не работало:
 * objByUid клался «сырым» uid, а искали по String(uid) ⇒ объект панели не
 * находился ⇒ ни выделение, ни оверлей.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE = process.env.SAMPLE || 'MEBCOM1221.b3d';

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

const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };

await page.goto(URL0 + '?sample=' + SAMPLE, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 60000 });
console.log('· модель загружена:', SAMPLE);

// раскрыть дерево и выбрать панель с отверстиями
await page.click('#texpand');
await page.waitForTimeout(600);
// берём первую панель с отверстиями прямо из модели — селектор одинаков для .b3d и .xml
const uid = await page.evaluate(() => {
  let found = null;
  const walk = n => {
    for (const c of n.children || []) {
      if (!found && c.panel && c.panel.holes && c.panel.holes.length) found = c;
      walk(c);
    }
  };
  walk(window.__viewer.model.root);
  return found ? found.uid : null;
});
if (uid == null) { console.error('✗ в модели нет панелей с отверстиями'); process.exit(1); }
const panelSel = '#tree li.tnode[data-uid="' + uid + '"] > .trow .tlabel';
await page.waitForSelector(panelSel, { timeout: 15000 });
await page.click(panelSel);
await page.waitForTimeout(600);

// в панели свойств должны быть секции «Пазы»/«Отверстия»
const info = await page.evaluate(() => {
  const t = document.getElementById('info').textContent || '';
  return {
    hasCuts: /Пазы \(/.test(t),
    hasHoles: /Отверстия \(/.test(t),
    holeRows: document.querySelectorAll('#info tr.oprow[data-kind="hole"]').length,
    cutRows: document.querySelectorAll('#info tr.oprow[data-kind="cut"]').length
  };
});
console.log('· панель свойств:', JSON.stringify(info));
if (!info.hasHoles) fail('нет секции «Отверстия»');
if (!info.holeRows) fail('нет строк отверстий');

// клик по строке отверстия → подсветка строки + 3D-оверлей
await page.click('#info tr.oprow[data-kind="hole"]');
await page.waitForTimeout(500);
const sel = await page.evaluate(() => {
  const row = document.querySelector('#info tr.oprow.sel');
  let overlay = 0;
  window.__viewer.modelGroup.traverse(o => { if (o.userData && o.userData.op) overlay++; });
  return { rowSel: !!row, rowKind: row ? row.dataset.kind : null, overlay };
});
console.log('· после клика по строке:', JSON.stringify(sel));
if (!sel.rowSel) fail('строка отверстия не подсвечена');
if (!sel.overlay) fail('нет 3D-оверлея операции (markOps не нашёл панель)');

if (errors.length) { console.log('· ошибки страницы: ' + errors.length); errors.slice(0, 5).forEach(e => console.log('   ' + e)); }
await browser.close();
console.log(process.exitCode ? '✗ ПРОВАЛ' : '✓ ОК');
