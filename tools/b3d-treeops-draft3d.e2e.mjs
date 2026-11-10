/**
 * E2E: операции над структурой (создать/разрушить блок) + построение в 3D.
 *
 *   node tools/b3d-treeops-draft3d.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ SAMPLE=LMZHF673D1.b3d node tools/b3d-treeops-draft3d.e2e.mjs
 *
 * Проверяет:
 *   • в панели «Структура модели» есть кнопки «создать блок» / «разрушить блок»;
 *   • «создать блок» переносит выделенные элементы внутрь нового блока;
 *   • «разрушить блок» поднимает его детей на уровень родителя;
 *   • инструмент «Размер 3D» создаёт узел размера (тип size3d) в модели;
 *   • откат (Ctrl+Z) убирает созданный размер.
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
  executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = msg => console.log('✓ ' + msg);

await page.goto(URL0, { waitUntil: 'load' });
await page.setInputFiles('#file', SAMPLE_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
console.log('· модель загружена:', SAMPLE);
await page.waitForTimeout(1200);

// ── 1. кнопки структуры ────────────────────────────────────────────────────
const btns = await page.evaluate(() => ({
  newblock: !!document.querySelector('#tnewblock'),
  explode: !!document.querySelector('#texplode'),
  sort: !!document.querySelector('#tsort'),
  nest: !!document.querySelector('#tnest'),
}));
console.log('· кнопки структуры:', JSON.stringify(btns));
if (!btns.newblock || !btns.explode) fail('нет кнопок «создать/разрушить блок»');
else ok('кнопки структуры на месте');

// ── 2. создать блок из выделенного узла ────────────────────────────────────
await page.click('#texpand');
await page.waitForTimeout(900);
const firstUid = await page.evaluate(() => {
  const li = document.querySelector('#tree li.tnode[data-uid]');
  return li ? li.dataset.uid : null;
});
if (!firstUid) { fail('в дереве нет узлов'); await browser.close(); process.exit(1); }
await page.click(`#tree li.tnode[data-uid="${firstUid}"] > .trow .tlabel`);
await page.waitForTimeout(700);

const beforeBlocks = await page.evaluate(() => {
  let n = 0;
  const walk = x => { if (x.type === 'block') n++; for (const c of x.children || []) walk(c); };
  walk(window.__viewer.model.root);
  return n;
});
await page.click('#tnewblock');
await page.waitForTimeout(2500);
const afterCreate = await page.evaluate((uid) => {
  let blocks = 0, newBlock = null;
  const walk = x => {
    if (x.type === 'block') { blocks++; if (x.children && x.children.some(c => String(c.uid) === String(uid))) newBlock = { uid: x.uid, name: x.name, kids: x.children.length }; }
    for (const c of x.children || []) walk(c);
  };
  walk(window.__viewer.model.root);
  return { blocks, newBlock };
}, firstUid);
console.log('· блоков до/после:', beforeBlocks, '/', afterCreate.blocks, JSON.stringify(afterCreate.newBlock));
if (afterCreate.blocks !== beforeBlocks + 1) fail('блок не создался');
else if (!afterCreate.newBlock) fail('выделенный узел не попал внутрь нового блока');
else ok('блок создан, выделенный узел внутри него');

// ── 3. разрушить блок ──────────────────────────────────────────────────────
if (afterCreate.newBlock) {
  const nbUid = String(afterCreate.newBlock.uid);
  await page.click(`#tree li.tnode[data-uid="${nbUid}"] > .trow .tlabel`).catch(() => {});
  await page.waitForTimeout(700);
  await page.click('#texplode');
  await page.waitForTimeout(2500);
  const afterExplode = await page.evaluate((uid) => {
    let blocks = 0, still = null;
    const walk = x => {
      if (x.type === 'block') blocks++;
      if (String(x.uid) === String(uid)) still = { type: x.type, parent: null };
      for (const c of x.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    return { blocks, still };
  }, nbUid);
  console.log('· после разрушения блока:', JSON.stringify(afterExplode));
  if (afterExplode.still) fail('блок не удалён после разрушения');
  else if (afterExplode.blocks !== beforeBlocks) fail('число блоков не восстановилось');
  else ok('блок разрушен, дети подняты на уровень родителя');
}

// ── 4. инструмент «Размер 3D» ─────────────────────────────────────────────
const dimsBefore = await page.evaluate(() => {
  let n = 0;
  const walk = x => { if (x.type === 'size3d') n++; for (const c of x.children || []) walk(c); };
  walk(window.__viewer.model.root);
  return n;
});
const sizeBtn = await page.$('button[title^="Размер 3D"]');
if (!sizeBtn) fail('нет кнопки «Размер 3D»');
else {
  await sizeBtn.click();
  await page.waitForTimeout(600);
  const pts = await page.evaluate(() => {
    // ищем точки ТОЛЬКО между колонками панелей (там, где реально холст)
    const dl = document.getElementById('dockL');
    const dr = document.getElementById('dockR');
    const x0 = dl ? dl.getBoundingClientRect().right + 20 : 100;
    const x1 = dr ? dr.getBoundingClientRect().left - 20 : innerWidth - 100;
    const y0 = 90, y1 = innerHeight - 80;
    const found = [];
    for (let x = Math.round(x0); x < x1 && found.length < 2; x += 30) {
      for (let y = y0; y < y1 && found.length < 2; y += 30) {
        if (window.__viewer.pickPoint(x, y)) { found.push({ x, y }); break; }
      }
    }
    return found;
  });
  console.log('· точки для размера:', JSON.stringify(pts));
  if (pts.length < 2) fail('не нашлось двух точек модели');
  else {
    await page.mouse.click(pts[0].x, pts[0].y);
    await page.waitForTimeout(500);
    await page.mouse.click(pts[1].x, pts[1].y);
    await page.waitForTimeout(2500);
    const dimsAfter = await page.evaluate(() => {
      const out = [];
      const walk = x => {
        if (x.type === 'size3d') out.push({ uid: x.uid, size: x.body && x.body.size, val: x.body && x.body.val });
        for (const c of x.children || []) walk(c);
      };
      walk(window.__viewer.model.root);
      return out;
    });
    console.log('· размеров до/после:', dimsBefore, '/', dimsAfter.length, JSON.stringify(dimsAfter.slice(-2)));
    if (dimsAfter.length !== dimsBefore + 1) fail('размер 3D не создался');
    else ok('размер 3D создан: ' + JSON.stringify(dimsAfter[dimsAfter.length - 1]));

    // ── клик по ЗНАЧЕНИЮ размера в 3D → поле ввода ─────────────────────────
    const lab = await page.evaluate(() => {
      const cam = window.__viewer.activeCam;
      const g = window.__viewer.scene.getObjectByName('bazis-model');
      if (!g) return null;
      let sp = null;
      g.traverse(o => {
        if (!sp && o.isSprite && o.userData && o.userData.node && o.userData.node.type === 'size3d') sp = o;
      });
      if (!sp) return { err: 'нет подписи размера в сцене' };
      const p = sp.getWorldPosition(sp.position.clone()).project(cam);
      return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight };
    });
    console.log('· подпись размера на экране:', JSON.stringify(lab));
    if (!lab || lab.err) fail(lab ? lab.err : 'нет подписи размера');
    else {
      await page.mouse.click(lab.x, lab.y);
      await page.waitForTimeout(700);
      const box = await page.$('.bv-gumball-input');
      if (!box) fail('клик по значению размера не открыл поле ввода');
      else {
        const val = await page.$eval('.bv-gumball-input input', el => el.value);
        ok('клик по значению размера открыл поле ввода (значение ' + val + ')');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
      }
    }

    // откат
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(2500);
    const dimsUndo = await page.evaluate(() => {
      let n = 0;
      const walk = x => { if (x.type === 'size3d') n++; for (const c of x.children || []) walk(c); };
      walk(window.__viewer.model.root);
      return n;
    });
    if (dimsUndo !== dimsBefore) fail('откат не убрал созданный размер');
    else ok('откат убрал созданный размер');
  }
}

if (errors.length) { console.log('· ошибки страницы: ' + errors.length); errors.slice(0, 6).forEach(e => console.log('   ' + e)); }
await browser.close();
console.log(process.exitCode ? '✗ ПРОВАЛ' : '✓ ОК');
