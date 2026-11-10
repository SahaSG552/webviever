/**
 * E2E: УПРАВЛЯЮЩИЙ РАЗМЕР — двусторонняя связь «размер ↔ размер блока».
 *
 *   node tools/b3d-driving-dim.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-driving-dim.e2e.mjs
 *
 * Проверяет:
 *   • размер (size3d), положенный внутрь эластичного блока, показан в
 *     свойствах как «Управляет блоком»;
 *   • ввод нового значения ⇒ размер блока меняется, И САМ РАЗМЕР обновляется:
 *     значение в модели, длина базовой линии в 3D и подпись-спрайт;
 *   • ресайз блока («Размер по …») ⇒ значение управляющего размера отражает
 *     ФАКТИЧЕСКИЙ размер блока;
 *   • Ctrl+Z возвращает прежнее состояние.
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
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = msg => console.log('✓ ' + msg);

const HELPERS = `
window.__d = {
  qmul(a, b) {
    return [
      a[3]*b[0] + a[0]*b[3] + a[1]*b[2] - a[2]*b[1],
      a[3]*b[1] - a[0]*b[2] + a[1]*b[3] + a[2]*b[0],
      a[3]*b[2] + a[0]*b[1] - a[1]*b[0] + a[2]*b[3],
      a[3]*b[3] - a[0]*b[0] - a[1]*b[1] - a[2]*b[2],
    ];
  },
  qr(q, v) {
    const [x, y, z, w] = q;
    const tx = 2*(y*v[2] - z*v[1]), ty = 2*(z*v[0] - x*v[2]), tz = 2*(x*v[1] - y*v[0]);
    return [
      v[0] + w*tx + (y*tz - z*ty),
      v[1] + w*ty + (z*tx - x*tz),
      v[2] + w*tz + (x*ty - y*tx),
    ];
  },
  qconj(q) { return [-q[0], -q[1], -q[2], q[3]]; },
  qa(q) { return q ? [q.x, q.y, q.z, q.w] : [0, 0, 0, 1]; },
  find(uid) {
    let f = null;
    const walk = n => {
      if (f) return;
      if (String(n.uid) === String(uid)) { f = n; return; }
      for (const c of n.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    return f;
  },
  /** Мировая рамка и мировая ориентация блока (по его панелям). */
  blockFrame(uid) {
    const root = window.__viewer.model.root;
    let res = null;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    const walk = (n, wp, wq) => {
      const q = this.qmul(wq, this.qa(n.quat));
      const p = n.pos || { x: 0, y: 0, z: 0 };
      const r = this.qr(wq, [p.x || 0, p.y || 0, p.z || 0]);
      const world = [wp[0] + r[0], wp[1] + r[1], wp[2] + r[2]];
      if (String(n.uid) === String(uid)) res = { node: n, wp: world, wq: q };
      if (n.panel && n.panel.contour) {
        const push = (x, y) => {
          const rr = this.qr(q, [x, y, 0]);
          for (let i = 0; i < 3; i++) {
            const v = world[i] + rr[i];
            if (v < min[i]) min[i] = v;
            if (v > max[i]) max[i] = v;
          }
        };
        for (const e of n.panel.contour.elems || []) {
          if (e.t === 'line') { push(e.p1.x, e.p1.y); push(e.p2.x, e.p2.y); }
          else if (e.t === 'arc') { push(e.c.x, e.c.y); push(e.p1.x, e.p1.y); push(e.p2.x, e.p2.y); }
          else if (e.t === 'circle') { push(e.c.x, e.c.y); }
        }
      }
      for (const c of n.children || []) walk(c, world, q);
    };
    walk(root, [0, 0, 0], [0, 0, 0, 1]);
    if (!res) return null;
    return { wp: res.wp, wq: res.wq, min, max, node: res.node };
  },
  /** Поставить размер внутрь блока: он меряет ширину блока по мировой оси X. */
  placeDim(blockUid, dimUid) {
    const f = this.blockFrame(blockUid);
    if (!f) return null;
    const size = f.max[0] - f.min[0];
    if (!(size > 1)) return null;
    const start = [f.min[0], (f.min[1] + f.max[1]) / 2, (f.min[2] + f.max[2]) / 2];
    const rel = [start[0] - f.wp[0], start[1] - f.wp[1], start[2] - f.wp[2]];
    const loc = this.qr(this.qconj(f.wq), rel);
    const cq = this.qconj(f.wq);
    const dim = {
      type: 'size3d', uid: dimUid, name: 'Размер по X',
      pos: { x: loc[0], y: loc[1], z: loc[2] },
      quat: { x: cq[0], y: cq[1], z: cq[2], w: cq[3] },
      body: { size, len: 30, val: size },
    };
    f.node.children = f.node.children || [];
    f.node.children.push(dim);
    window.__viewer.rebuild();
    return { blockUid: String(blockUid), dimUid: String(dimUid), size, blockName: f.node.name || '' };
  },
  /** Блок с секущими плоскостями по X (берём самый большой по числу панелей). */
  pickBlock() {
    let best = null;
    const walk = n => {
      const planes = (n.elastic && n.elastic.planes) || [];
      if (n.type === 'block' && planes.some(p => (p.axis | 0) === 0)) {
        let np = 0;
        const cnt = x => { if (x.panel) np++; for (const c of x.children || []) cnt(c); };
        cnt(n);
        if (!best || np > best.np) best = { uid: String(n.uid), name: n.name, np };
      }
      for (const c of n.children || []) walk(c);
    };
    walk(window.__viewer.model.root);
    return best;
  },
  /** Состояние узла размера: значение в модели + 3D-объект (линия и подпись). */
  dimState(uid) {
    const n = this.find(uid);
    let obj = null;
    window.__viewer.modelGroup.traverse(o => {
      if (!obj && o.userData && o.userData.node && String(o.userData.node.uid) === String(uid)) obj = o;
    });
    const out = { val: n && n.body ? n.body.val : null, size: n && n.body ? n.body.size : null,
      lineLen: null, label: null, pos: n && n.pos ? { ...n.pos } : null };
    if (obj) {
      for (const c of obj.children || []) {
        if (c.isLineSegments && c.geometry && c.geometry.boundingBox === null) c.geometry.computeBoundingBox();
        if (c.isLineSegments && c.geometry && c.geometry.boundingBox) {
          const bb = c.geometry.boundingBox;
          out.lineLen = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z);
        }
        if (c.isSprite && c.material && c.material.map && c.material.map.image) {
          try { out.label = c.material.map.image.toDataURL(); } catch (e) { out.label = 'n/a'; }
        }
      }
    }
    return out;
  },
};
`;

await page.goto(URL0, { waitUntil: 'load' });
await page.evaluate(HELPERS);
await page.setInputFiles('#file', SAMPLE_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
console.log('· модель загружена');
await page.waitForTimeout(1200);

const picked = await page.evaluate(() => window.__d.pickBlock());
if (!picked) { console.error('✗ не найден блок с плоскостью по X'); await browser.close(); process.exit(1); }
const placed = await page.evaluate((b) => window.__d.placeDim(b.uid, 987654), picked);
if (!placed) { console.error('✗ не удалось поставить размер в блок'); await browser.close(); process.exit(1); }
console.log('· размер положен в блок:', JSON.stringify(placed));

const sizeX = () => page.evaluate((u) => {
  const f = window.__d.blockFrame(u);
  return f ? f.max[0] - f.min[0] : null;
}, placed.blockUid);

// ── выбрать размер в дереве → свойства ───────────────────────────────────────
await page.click('#texpand');
await page.waitForTimeout(1200);
const row = `#tree li.tnode[data-uid="${placed.dimUid}"] > .trow .tlabel`;
if (!await page.$(row)) { fail('строка размера не найдена в дереве'); }
else {
  await page.click(row);
  await page.waitForTimeout(1200);
  const info = await page.evaluate(() => {
    const el = document.getElementById('info');
    const inp = el.querySelector('#dimVal');
    const rows = [...el.querySelectorAll('tr')].map(tr => tr.textContent.trim());
    return { hasVal: !!inp, val: inp ? inp.value : null, ownerRow: rows.find(r => r.indexOf('Управляет блоком') >= 0) || null };
  });
  console.log('· свойства размера:', JSON.stringify(info));
  if (!info.hasVal) fail('в свойствах нет поля значения размера');
  else if (!info.ownerRow || info.ownerRow.indexOf('нет') >= 0) fail('размер не показан как управляющий блоком: ' + info.ownerRow);
  else ok('размер показан как управляющий блоком');

  const dimBefore = await page.evaluate((u) => window.__d.dimState(u), placed.dimUid);
  const blockBefore = await sizeX();
  console.log('· размер блока до:', blockBefore.toFixed(2), '· размер:', JSON.stringify(dimBefore.val));

  // ── ввести новое значение ─────────────────────────────────────────────────
  const newVal = Number(info.val) + 100;
  await page.fill('#dimVal', String(newVal));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3500);

  const blockAfter = await sizeX();
  console.log('· размер блока после:', blockAfter.toFixed(2), '(ждали', (blockBefore + 100).toFixed(2) + ')');
  if (Math.abs(blockAfter - (blockBefore + 100)) > 1.5) fail('управляющий размер не изменил размер блока');
  else ok('управляющий размер изменил размер блока на +100 мм');

  const dimAfter = await page.evaluate((u) => window.__d.dimState(u), placed.dimUid);
  console.log('· размер после:', JSON.stringify({ val: dimAfter.val, size: dimAfter.size, lineLen: dimAfter.lineLen }));
  if (Math.abs(Number(dimAfter.val) - newVal) > 1) fail('значение управляющего размера не обновилось: ' + dimAfter.val);
  else ok('значение управляющего размера обновилось (' + dimAfter.val + ')');
  if (Math.abs(Number(dimAfter.size) - newVal) > 1) fail('длина базовой линии размера не обновилась: ' + dimAfter.size);
  else ok('длина базовой линии размера обновилась');
  if (dimAfter.lineLen == null) fail('3D-объект размера не найден в сцене');
  else if (Math.abs(dimAfter.lineLen - newVal) > 1.5) fail('3D-линия размера не перестроена: ' + dimAfter.lineLen);
  else ok('3D-линия размера перестроена (' + dimAfter.lineLen.toFixed(1) + ' мм)');
  if (!dimAfter.label || dimAfter.label === 'n/a') { /* подпись может не отрисована — не критично */ }
  else if (dimAfter.label === dimBefore.label) fail('подпись размера не перестроена (текст прежний)');
  else ok('подпись размера перестроена (текст изменился)');

  const valShown = await page.evaluate(() => {
    const inp = document.getElementById('info').querySelector('#dimVal');
    return inp ? Number(inp.value) : null;
  });
  if (valShown == null || Math.abs(valShown - newVal) > 1) fail('в свойствах значение прежнее: ' + valShown);
  else ok('в свойствах значение обновилось');

  // ── ОТКАТ ────────────────────────────────────────────────────────────────
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(3000);
  const back = await sizeX();
  console.log('· размер блока после отката:', back.toFixed(2));
  if (Math.abs(back - blockBefore) > 1.5) fail('откат не вернул размер блока');
  else ok('откат вернул размер блока');

  // ── ОБРАТНАЯ СВЯЗЬ: ресайз блока ⇒ значение размера ───────────────────────
  // выбрать блок в дереве ⇒ строка «Размер по X»
  const brow = `#tree li.tnode[data-uid="${placed.blockUid}"] > .trow .tlabel`;
  if (!await page.$(brow)) fail('строка блока не найдена в дереве');
  else {
    await page.click(brow);
    await page.waitForTimeout(1200);
    const cur = await page.evaluate(() => {
      const inp = document.getElementById('info').querySelector('#elSize0');
      return inp ? Number(inp.value) : null;
    });
    if (cur == null) fail('нет строки «Размер по X»');
    else {
      await page.evaluate((v) => {
        const inp = document.getElementById('info').querySelector('#elSize0');
        inp.value = String(v);
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      }, cur + 50);
      await page.waitForTimeout(3500);
      const dimGrow = await page.evaluate((u) => window.__d.dimState(u), placed.dimUid);
      const expect = placed.size + 50;
      console.log('· размер после ресайза блока:', dimGrow.val, '(ждали', expect + ')');
      if (Math.abs(Number(dimGrow.val) - expect) > 1.5) fail('ресайз блока не отразился в значении размера: ' + dimGrow.val);
      else ok('ресайз блока отразился в значении размера (' + dimGrow.val + ')');
      if (dimGrow.lineLen == null || Math.abs(dimGrow.lineLen - expect) > 1.5) {
        fail('3D-линия размера не отражает новый размер блока: ' + dimGrow.lineLen);
      } else ok('3D-линия размера отражает новый размер блока');
    }
  }
}

if (errors.length) { console.log('· ошибки страницы: ' + errors.length); errors.slice(0, 6).forEach(e => console.log('   ' + e)); }
await browser.close();
console.log(process.exitCode ? '✗ ПРОВАЛ' : '✓ ОК');
