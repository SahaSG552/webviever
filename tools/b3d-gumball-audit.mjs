/**
 * АУДИТ манипулятора: перетаскивание каждой грани bbox — какие измерения
 * габарита меняются (должно быть ровно одно — своя ось).
 *
 *   node tools/b3d-gumball-audit.mjs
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

// выбрать блок с плоскостями
const info = await page.evaluate(() => {
  let f = null;
  const w = n => { for (const c of n.children || []) { if (!f && c.type === 'block' && c.elastic && c.elastic.planes && c.elastic.planes.length) f = c; w(c); } };
  w(window.__viewer.model.root);
  return f ? { uid: String(f.uid), name: f.name, planes: f.elastic.planes.map(p => ({ axis: p.axis, pos: p.pos })) } : null;
});
console.log('блок:', JSON.stringify(info));
await page.click('#tree li.tnode[data-uid="' + info.uid + '"] > .trow .tlabel');
await page.waitForTimeout(1500);
await page.evaluate(() => {
  document.querySelectorAll('.panel').forEach(p => { p.style.display = 'none'; });
  window.__viewer.zoomSelected();
});
await page.waitForTimeout(1500);

const bbox = () => page.evaluate(() => (window.__elasticHandles.info || {}).bbox || null);

async function dragFace(axis, side, px = 120) {
  const d = await page.evaluate(({ axis, side }) => {
    const H = window.__elasticHandles;
    const cam = window.__viewer.activeCam;
    const item = H.items.find(i => i.kind === 'face' && i.axis === axis && i.side === side);
    if (!item) return { err: 'нет грани' };
    const proj = (v) => { const p = v.project(cam); return { x: (p.x + 1) / 2 * innerWidth, y: (1 - p.y) / 2 * innerHeight }; };
    const a = proj(item.mesh.position.clone());
    const q = item.mesh.position.clone();
    if (axis === 0) q.set(q.x + 100, q.y, q.z);
    else if (axis === 1) q.set(q.x, q.y + 100, q.z);
    else q.set(q.x, q.y, q.z + 100);
    const b = proj(q);
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const prev = H.opts.onResize;
    let got = null;
    H.opts.onResize = (node, axes) => { got = axes; return prev.call(H.opts, node, axes); };
    window.__gotAxes = () => got;
    return { x: a.x, y: a.y, dx: (b.x - a.x) / len, dy: (b.y - a.y) / len };
  }, { axis, side });
  if (d.err) { console.log('  ' + d.err); return null; }
  await page.mouse.move(d.x, d.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) {
    await page.mouse.move(d.x + d.dx * (px * i / 10), d.y + d.dy * (px * i / 10));
    await page.waitForTimeout(30);
  }
  await page.mouse.up();
  await page.waitForTimeout(3500);
  const axes = await page.evaluate(() => window.__gotAxes ? window.__gotAxes() : null);
  const b = await bbox();
  const n = await page.evaluate(() => window.__elasticHandles.group.children.length);
  return { axes, bbox: b, children: n };
}

for (let axis = 0; axis < 3; axis++) {
  for (const side of [0, 1]) {
    const before = await bbox();
    const r = await dragFace(axis, side);
    if (!r) continue;
    const ch = [];
    for (let a = 0; a < 3; a++) {
      const was = before.max[a] - before.min[a];
      const now = r.bbox.max[a] - r.bbox.min[a];
      if (Math.abs(now - was) > 0.5) ch.push('XYZ'[a] + ' ' + was.toFixed(1) + '→' + now.toFixed(1));
    }
    const mn = [];
    for (let a = 0; a < 3; a++) {
      if (Math.abs(r.bbox.min[a] - before.min[a]) > 0.5) mn.push('XYZ'[a] + 'min ' + before.min[a].toFixed(1) + '→' + r.bbox.min[a].toFixed(1));
      if (Math.abs(r.bbox.max[a] - before.max[a]) > 0.5) mn.push('XYZ'[a] + 'max ' + before.max[a].toFixed(1) + '→' + r.bbox.max[a].toFixed(1));
    }
    console.log(`грань ${'XYZ'[axis]}/${side === 1 ? 'max' : 'min'}: колбэк=${JSON.stringify(r.axes)}`);
    console.log(`   размеры: ${ch.join(', ') || 'не изменились'}`);
    console.log(`   границы: ${mn.join(', ') || 'не изменились'}`);
    console.log(`   объектов в группе: ${r.children}`);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(2500);
  }
}
await browser.close();
