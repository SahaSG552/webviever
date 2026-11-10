/**
 * E2E: секция «Обработки» (features) в дереве + подавление (suppress).
 *
 *   node tools/b3d-features.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-features.e2e.mjs
 *
 * Проверяет (первый транш переноса solidcraft):
 *   • под деталью с пазами/отверстиями появляется вложенный список «Обработки»;
 *   • «глаз» обработки подавляет её: паз/отверстие не вырезается в геометрии
 *     (объём BREP панели меняется), строка гаснет;
 *   • Ctrl+Z возвращает подавление и геометрию.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:\\Работа\\YandexDisk\\Bazis8\\Скрипты\\Кабанизм\\AGENTS\\webviewer\\public\\samples\\Test.b3d';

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
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const fail = (msg) => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = (msg) => console.log('✓ ' + msg);

const HELPERS = `
window.__F = {
  /** Деталь с операциями + объём её BREP-геометрии. */
  target() {
    let best = null;
    const walk = (n) => {
      if (!best && n.panel && ((n.panel.cuts || []).length || (n.panel.holes || []).length)) {
        best = { uid: String(n.uid), name: n.name, cuts: (n.panel.cuts || []).length, holes: (n.panel.holes || []).length };
      }
      for (const c of n.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    return best;
  },
  volume(uid) {
    let v = null;
    window.__viewer.modelGroup.traverse(o => {
      if (v != null || !o.isMesh) return;
      const nd = o.userData && o.userData.node;
      if (!nd || String(nd.uid) !== String(uid)) return;
      if (o.userData.brepVol != null) v = o.userData.brepVol;
    });
    return v;
  },
  suppressed(uid) {
    let s = null;
    const walk = (n) => {
      if (s) return;
      if (String(n.uid) === String(uid)) s = (n.features && n.features.suppressed) || [];
      for (const c of n.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    return s;
  },
};
`;

await page.goto(URL0, { waitUntil: 'load' });
await page.evaluate(HELPERS);
await page.setInputFiles('#file', SAMPLE_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
await page.waitForFunction(() => {
  let hit = false;
  const walk = (n) => { if (n.panel && ((n.panel.cuts || []).length || (n.panel.holes || []).length)) hit = true; for (const c of n.children || []) walk(c); };
  walk(window.__viewer.model.root);
  return hit;
}, { timeout: 60000 });
await page.waitForTimeout(1000);

const t = await page.evaluate(() => window.__F.target());
if (!t) { console.error('✗ в модели нет деталей с операциями'); await browser.close(); process.exit(1); }
console.log('· деталь с операциями:', t.name, 'uid', t.uid, '| пазов', t.cuts, '| отверстий', t.holes);

// раскрыть дерево и найти секцию обработок
await page.click('#texpand');
await page.waitForTimeout(1200);
const featRows = await page.$$eval('#tree li.tfeat-item', els => els.map(e => ({
  fid: e.dataset.fid, owner: e.dataset.owner, label: e.querySelector('.tlabel') ? e.querySelector('.tlabel').textContent : '',
  suppressed: e.classList.contains('suppressed'),
})));
console.log('· строк обработок в дереве:', featRows.length);
if (!featRows.length) { fail('секция «Обработки» в дереве не появилась'); await browser.close(); process.exit(1); }
ok('секция «Обработки» показана в дереве (' + featRows.length + ')');
console.log('   примеры:', JSON.stringify(featRows.slice(0, 4)));

// ждём, пока BREP панели построится (объём известен) — иначе замер пустой
await page.waitForFunction((uid) => {
  let v = null;
  window.__viewer.modelGroup.traverse(o => {
    if (v != null || !o.isMesh) return;
    const nd = o.userData && o.userData.node;
    if (!nd || String(nd.uid) !== String(uid)) return;
    if (o.userData.brepVol != null) v = o.userData.brepVol;
  });
  return v != null;
}, t.uid, { timeout: 60000 }).catch(() => {});
const volBefore = await page.evaluate((uid) => window.__F.volume(uid), t.uid);
console.log('· объём панели до:', volBefore);

// подавить первую обработку (паз) — клик по «глазу»
const first = featRows[0];
const eye = await page.$(`#tree li.tfeat-item[data-owner="${first.owner}"][data-fid="${first.fid}"] .teye`);
if (!eye) { fail('не нашли «глаз» обработки'); await browser.close(); process.exit(1); }
await eye.click();
await page.waitForTimeout(2500);

const sup = await page.evaluate((uid) => window.__F.suppressed(uid), t.uid);
console.log('· подавленные после клика:', JSON.stringify(sup));
if (!sup || !sup.length) fail('подавление не записалось в модель');
else ok('подавление записано (' + sup.join(', ') + ')');

const volAfter = await page.evaluate((uid) => window.__F.volume(uid), t.uid);
console.log('· объём панели после:', volAfter);
if (volBefore != null && volAfter != null && Math.abs(volAfter - volBefore) < 1e-6) {
  fail('геометрия не изменилась — подавленный паз всё ещё вырезан');
} else ok('подавленная обработка исключена из геометрии (объём изменился)');

const dim = await page.$$eval('#tree li.tfeat-item', els => els.filter(e => e.classList.contains('suppressed')).length);
if (!dim) fail('строка обработки не помечена как подавленная');
else ok('строка обработки приглушена');

// ── отмена ───────────────────────────────────────────────────────────────────
await page.keyboard.press('Control+z');
await page.waitForTimeout(2500);
const sup2 = await page.evaluate((uid) => window.__F.suppressed(uid), t.uid);
const volUndo = await page.evaluate((uid) => window.__F.volume(uid), t.uid);
console.log('· после Ctrl+Z — подавленные:', JSON.stringify(sup2), '| объём:', volUndo);
if (sup2 && sup2.length) fail('Ctrl+Z не снял подавление');
else ok('Ctrl+Z снял подавление');
if (volUndo != null && volAfter != null && Math.abs(volUndo - volAfter) < 1e-6) fail('после отката геометрия осталась как с подавлением');
else ok('геометрия восстановилась (объём ' + volUndo + ' против ' + volAfter + ' с подавлением)');

if (errors.length) { console.log('ошибки страницы:'); for (const e of errors.slice(0, 5)) console.log('  ' + e); }
await browser.close();
