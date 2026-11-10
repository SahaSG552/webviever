/**
 * E2E: редактирование СЛОЁВ Базиса (тип 1002) в дереве модели.
 *
 *   node tools/b3d-layer-edit.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-layer-edit.e2e.mjs
 *
 * Проверяет:
 *   • слои из .b3d видны в дереве («Низы», «Верха» в МЕБКОМ1228);
 *   • «Разгруппировать» (кнопка ⊟ и пункт ПКМ-меню) поднимает содержимое
 *     слоя к его родителю, сам слой исчезает;
 *   • «Удалить» удаляет слой вместе с содержимым — И из модели, И из сцены
 *     (регрессия: содержимое слоя оставалось нарисованным);
 *   • Ctrl+Z возвращает удалённый слой.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ\\МЕБКОМ1228.b3d';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find((p) => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
const fail = (msg) => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = (msg) => console.log('✓ ' + msg);

const HELPERS = `
window.__L = {
  snap() {
    const out = { layers: [], rootKids: [], nodes: 0, objs: 0 };
    const walk = (n, d) => {
      out.nodes++;
      if (n.type === 'layer') out.layers.push({ uid: String(n.uid), name: n.name, kids: (n.children || []).map(c => c.name) });
      if (d === 1) out.rootKids.push(n.type + ':' + (n.name || n.uid));
      for (const c of n.children || []) walk(c, d + 1);
    };
    walk(window.__viewer.model.root, 0);
    window.__viewer.scene.traverse(o => { if (o.userData && o.userData.node) out.objs++; });
    return out;
  },
};
`;

await page.goto(URL0, { waitUntil: 'load' });
await page.evaluate(HELPERS);
await page.setInputFiles('#file', SAMPLE_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
await page.waitForFunction(() => {
  let hit = false;
  const walk = (n) => { if (n.type === 'layer') hit = true; for (const c of n.children || []) walk(c); };
  walk(window.__viewer.model.root);
  return hit;
}, { timeout: 60000 });
await page.waitForTimeout(700);

const before = await page.evaluate(() => window.__L.snap());
console.log('· слои:', before.layers.map((l) => `${l.name} (${l.kids.length})`).join(', '));
if (!before.layers.length) { fail('в модели нет слоёв'); await browser.close(); process.exit(1); }
ok('слои импортированы и видны в дереве');

// ── 1. разгруппировать слой «Верха» ─────────────────────────────────────────
const rowTop = await page.$('#tree li.tnode:has(.tlabel:text-is("Верха")) .trow');
if (!rowTop) { fail('нет строки слоя «Верха» в дереве'); await browser.close(); process.exit(1); }
await rowTop.click();
await page.waitForTimeout(250);
await page.click('#texplode');
await page.waitForTimeout(900);
const afterUngroup = await page.evaluate(() => window.__L.snap());
const layerGone = !afterUngroup.layers.some((l) => l.name === 'Верха');
const kidsUp = afterUngroup.rootKids.filter((k) => k.startsWith('block:шк')).length;
if (!layerGone) fail('слой «Верха» не исчез после разгруппировки');
else ok('«Разгруппировать»: слой «Верха» разобран');
if (kidsUp !== 4) fail('содержимое слоя не поднялось к родителю (поднято ' + kidsUp + ' из 4)');
else ok('содержимое слоя поднято на уровень родителя (4 блока)');

// ── 2. удалить слой «Низы» через ПКМ-меню ───────────────────────────────────
const rowLow = await page.$('#tree li.tnode:has(.tlabel:text-is("Низы")) .trow');
if (!rowLow) { fail('нет строки слоя «Низы» в дереве'); await browser.close(); process.exit(1); }
await rowLow.click();
await page.waitForTimeout(250);
await rowLow.click({ button: 'right' });
await page.waitForTimeout(400);
const menu = await page.$$eval('#tmenu .tmenu-item', (els) => els.map((e) => e.textContent));
console.log('· меню слоя:', JSON.stringify(menu));
if (!menu.includes('Разгруппировать')) fail('в меню слоя нет пункта «Разгруппировать»');
else ok('в меню слоя есть «Разгруппировать»');
const del = await page.$('#tmenu .tmenu-item:text-is("Удалить")');
if (!del) { fail('в меню нет пункта «Удалить»'); await browser.close(); process.exit(1); }
await del.click();
await page.waitForTimeout(1200);
const afterDel = await page.evaluate(() => window.__L.snap());
if (afterDel.layers.length) fail('слой не удалился');
else ok('слой удалён');
if (afterDel.objs >= before.objs) fail('содержимое удалённого слоя осталось в сцене (' + afterDel.objs + ' из ' + before.objs + ')');
else ok('содержимое слоя убрано из сцены (' + before.objs + ' → ' + afterDel.objs + ')');
if (afterDel.nodes >= before.nodes) fail('узлы слоя остались в модели');
else ok('узлы слоя убраны из модели (' + before.nodes + ' → ' + afterDel.nodes + ')');

// ── 3. отмена удаления ───────────────────────────────────────────────────────
await page.keyboard.press('Control+z');
await page.waitForTimeout(1200);
const afterUndo = await page.evaluate(() => window.__L.snap());
if (!afterUndo.layers.some((l) => l.name === 'Низы')) fail('Ctrl+Z не вернул слой');
else ok('Ctrl+Z вернул удалённый слой');
if (afterUndo.objs < before.objs - 10) fail('после отката содержимое слоя не вернулось в сцену');
else ok('содержимое слоя вернулось в сцену (' + afterUndo.objs + ')');

// ── 4. переименование слоя (двойной клик по названию) ────────────────────────
const rowRen = await page.$('#tree li.tnode:has(.tlabel:text-is("Низы")) .trow');
if (rowRen) {
  await rowRen.$eval('.tlabel', (el) => el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  await page.waitForTimeout(400);
  const inp = await page.$('#tree input.tinput, #tree .trow input');
  if (inp) {
    await inp.fill('Нижний ярус');
    await inp.press('Enter');
    await page.waitForTimeout(600);
    const renamed = await page.evaluate(() => {
      let hit = null;
      const walk = (n) => { if (n.type === 'layer' && n.name) hit = hit || n.name; for (const c of n.children || []) walk(c); };
      walk(window.__viewer.model.root);
      return hit;
    });
    if (renamed === 'Нижний ярус') ok('слой переименован (двойной клик)');
    else fail('переименование слоя не применилось: ' + renamed);
  } else fail('поле переименования не открылось');
} else fail('после откта не нашлась строка слоя «Низы»');

if (errors.length) { console.log('ошибки страницы:'); for (const e of errors.slice(0, 5)) console.log('  ' + e); }
await browser.close();
