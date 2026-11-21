/**
 * E2E: фурнитура в сцене .b3d + панель правки + гармошка «Фурнитура» в свойствах.
 *
 *   node tools/b3d-furniture-ui.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ SAMPLE=MEBCOM1221.b3d node tools/b3d-furniture-ui.e2e.mjs
 *
 * Проверяет три вещи:
 *   1) фурнитура из .b3d ПРИСУТСТВУЕТ в сцене (раньше не рисовалась вообще:
 *      n.fast создавался только в XML-пути, в .b3d-адаптере его не было);
 *   2) есть тулбар «Редактирование» с кнопками Материалы/Кромки/Фурнитура/Пазы;
 *   3) в свойствах детали/блока — гармошка «Фурнитура» со списком крепежа.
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
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
console.log('· модель загружена:', SAMPLE);

// ── 1. фурнитура в сцене ──────────────────────────────────────────────────
const fast = await page.evaluate(() => {
  const objs = [];
  window.__viewer.modelGroup.traverse(o => {
    if (o.userData && o.userData.node && o.userData.node.type === 'fastener') objs.push(o);
  });
  let meshes = 0;
  for (const o of objs) o.traverse(d => { if (d.isMesh) meshes++; });
  let nodes = 0, withDrill = 0;
  const walk = n => {
    if (n.type === 'fastener') { nodes++; if (n.fast && n.fast.drill && n.fast.drill.length) withDrill++; }
    for (const c of n.children || []) walk(c);
  };
  walk(window.__viewer.model.root);
  return { objects: objs.length, meshes, nodes, withDrill };
});
console.log('· фурнитура:', JSON.stringify(fast));
if (!fast.objects) fail('в сцене нет ни одного объекта фурнитуры');
// F6: меш есть только у позиций, для которых в каталоге найден реальный
// .f3d/.fr3d с ExtraInfo. У samples таких файлов нет — это данные, не баг;
// наличие мешей проверяет tools/furn.mesh.test.mjs на публикации.
if (!fast.meshes) console.log('· F6: для позиций samples нет опубликованного меша (данные каталога)');
if (!fast.withDrill) fail('у узлов фурнитуры нет формы сверления (drill)');

// ── 2. тулбар «Редактирование» ───────────────────────────────────────────
const tb = await page.evaluate(() => {
  const bars = [...document.querySelectorAll('.toolbar')];
  const edit = bars.find(b => (b.querySelector('.thead') || {}).title && b.querySelector('.thead').title.startsWith('Редактирование'));
  if (!edit) return { found: false, all: bars.map(b => (b.querySelector('.thead') || {}).title) };
  const btns = [...edit.querySelectorAll('.tbody button')];
  return { found: true, count: btns.length, titles: btns.map(b => b.title) };
});
console.log('· тулбар правки:', JSON.stringify(tb));
if (!tb.found) fail('нет тулбара «Редактирование»');
else if (tb.count < 4) fail('в тулбаре правки меньше 4 кнопок: ' + tb.count);

// ── 3. модалка каталога фурнитуры открывается по кнопке тулбара ──────────
if (tb.found) {
  await page.evaluate(() => {
    const bars = [...document.querySelectorAll('.toolbar')];
    const edit = bars.find(b => (b.querySelector('.thead') || {}).title && b.querySelector('.thead').title.startsWith('Редактирование'));
    const btns = [...edit.querySelectorAll('.tbody button')];
    const b = btns.find(x => /Фурнитура/i.test(x.title || ''));
    if (b) b.click();
  });
  await page.waitForTimeout(1500);
  const modal = await page.evaluate(() => ({
    open: !!document.querySelector('.bv-furn-box, .bv-furn-tree, .bv-furn-wrap'),
    groups: document.querySelectorAll('.bv-furn-node').length,
    rows: document.querySelectorAll('.bv-furn-row').length
  }));
  console.log('· модалка фурнитуры:', JSON.stringify(modal));
  if (!modal.open) fail('модалка каталога фурнитуры не открылась');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
}

// ── 4. гармошка «Фурнитура» в свойствах детали ────────────────────────────
await page.click('#texpand');
await page.waitForTimeout(700);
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
if (uid == null) { console.error('· в модели нет панелей с отверстиями — проверку гармошки пропускаю'); }
else {
  const sel = '#tree li.tnode[data-uid="' + uid + '"] > .trow .tlabel';
  await page.waitForSelector(sel, { timeout: 15000 });
  await page.click(sel);
  await page.waitForTimeout(700);
  const acc = await page.evaluate(() => {
    const t = document.getElementById('info').textContent || '';
    return {
      hasFurniture: /Фурнитура \(\d+\)/.test(t),
      rep: document.querySelectorAll('#info button.furnRep').length,
      del: document.querySelectorAll('#info button.furnDel').length
    };
  });
  console.log('· гармошка «Фурнитура»:', JSON.stringify(acc));
  if (!acc.hasFurniture) fail('в свойствах нет секции «Фурнитура»');
}

if (errors.length) { console.log('· ошибки страницы: ' + errors.length); errors.slice(0, 5).forEach(e => console.log('   ' + e)); }
await browser.close();
console.log(process.exitCode ? '✗ ПРОВАЛ' : '✓ ОК');
