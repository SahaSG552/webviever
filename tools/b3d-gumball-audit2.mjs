/**
 * АУДИТ ресайза блока на уровне МОДЕЛИ (без мыши): для каждого блока и каждой
 * из 6 граней bbox вызываем ровно тот же путь, что и манипулятор
 * (`ElasticHandles.opts.onResize`), и смотрим, что изменилось в габарите.
 *
 * Требование пользователя: перетаскивание ОДНОЙ грани меняет РОВНО ОДНО
 * измерение и только ОДНУ его грань (min либо max). Иначе — «двигая одну
 * плоскость, меняется 2 габарита».
 *
 *   node tools/b3d-gumball-audit2.mjs
 *   SAMPLE_PATH='...\файл.b3d' LIMIT_BLOCKS=10 node tools/b3d-gumball-audit2.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ\\LMZHF673D1.b3d';
const LIMIT_BLOCKS = Number(process.env.LIMIT_BLOCKS || 14);
const DELTA = 50;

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
page.on('pageerror', e => console.log('PAGEERROR: ' + e.message));

await page.goto(URL0, { waitUntil: 'load' });
await page.setInputFiles('#file', SAMPLE_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
await page.click('#texpand');
await page.waitForTimeout(1000);
console.log('файл:', SAMPLE_PATH);

// список блоков (+ поворот, наличие записанных плоскостей, число детей)
const blocks = await page.evaluate(() => {
  const out = [];
  const w = n => {
    for (const c of n.children || []) {
      if (c.type === 'block') {
        const q = c.quat || { x: 0, y: 0, z: 0, w: 1 };
        const turned = Math.abs(q.w) < 0.999 || Math.abs(q.x) > 0.001 || Math.abs(q.y) > 0.001 || Math.abs(q.z) > 0.001;
        const pl = (c.elastic && c.elastic.planes) || [];
        const kids = (c.children || []).map(k => k.type);
        out.push({
          uid: String(c.uid), name: c.name, planes: pl.map(p => p.axis), turned, kids,
          kidTypes: kids.reduce((m, t) => (m[t] = (m[t] || 0) + 1, m), {}),
        });
      }
      w(c);
    }
  };
  w(window.__viewer.model.root);
  return out;
});
console.log('блоков всего:', blocks.length,
  '· с записанными плоскостями:', blocks.filter(b => b.planes.length).length,
  '· повёрнутых:', blocks.filter(b => b.turned).length);

/** Прогон одной грани через НАСТОЯЩИЙ путь манипулятора. */
async function probe(uid, axis, side) {
  return page.evaluate(async ({ uid, axis, side, delta }) => {
    const H = window.__elasticHandles;
    const node = (function find(n) {
      for (const c of n.children || []) {
        if (String(c.uid) === String(uid)) return c;
        const r = find(c);
        if (r) return r;
      }
      return null;
    })(window.__viewer.model.root);
    if (!node) return { err: 'узел не найден' };
    const before = JSON.parse(JSON.stringify((H.info || {}).bbox || null));
    await H.opts.onResize(node, [{ axis, delta, side }]);
    await new Promise(r => setTimeout(r, 120));
    const after = JSON.parse(JSON.stringify((H.info || {}).bbox || null));
    return { before, after };
  }, { uid, axis, side, delta: DELTA });
}

const bad = [];
let checks = 0, noop = 0;
for (const b of blocks.slice(0, LIMIT_BLOCKS)) {
  const sel = `#tree li.tnode[data-uid="${b.uid}"] > .trow .tlabel`;
  if (!await page.$(sel)) { console.log(`  uid=${b.uid} «${b.name}» — нет строки в дереве`); continue; }
  await page.click(sel).catch(() => {});
  await page.waitForTimeout(700);
  const lines = [];
  for (let ax = 0; ax < 3; ax++) {
    for (const side of [0, 1]) {
      const r = await probe(b.uid, ax, side);
      if (r.err) { lines.push('XYZ'[ax] + (side ? '+' : '-') + ': ' + r.err); continue; }
      checks++;
      const dims = [];
      let twoEdges = false;
      for (let k = 0; k < 3; k++) {
        const dMin = r.after.min[k] - r.before.min[k], dMax = r.after.max[k] - r.before.max[k];
        const mMoved = Math.abs(dMin) > 0.5, xMoved = Math.abs(dMax) > 0.5;
        if (mMoved || xMoved) {
          dims.push('XYZ'[k] + (mMoved ? ' min' + dMin.toFixed(0) : '') + (xMoved ? ' max' + dMax.toFixed(0) : ''));
          if (mMoved && xMoved) twoEdges = true;
        }
      }
      const tag = 'XYZ'[ax] + (side ? '+' : '-');
      const good = dims.length === 1 && dims[0].startsWith('XYZ'[ax]) && !twoEdges;
      if (!dims.length) { noop++; lines.push(tag + ' · без изменений'); }
      else if (!good) {
        bad.push(`uid=${b.uid} «${b.name}» грань ${tag} → ${dims.join(', ')}`);
        lines.push(tag + ' ⚠ ' + dims.join(', ') + (twoEdges ? ' (ОБЕ грани оси!)' : ''));
      } else lines.push(tag + ' ✓ ' + dims[0]);
      // откат
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(700);
    }
  }
  console.log(`  uid=${b.uid} «${b.name}» поворот=${b.turned ? 'ДА' : 'нет'} плоскости=[${b.planes}] дети=${JSON.stringify(b.kidTypes)}`);
  for (const l of lines) console.log('      ' + l);
}
console.log('\nпроверок граней:', checks, '· из них без изменений:', noop, '· с побочными:', bad.length);
bad.forEach(x => console.log('   ⚠ ' + x));
await browser.close();
