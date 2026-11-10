/* Временный зонд: почему панель не теряет объём после «паза с профилем». */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const EXE = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find(p => existsSync(p));
const URL_ = 'http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top';
const browser = await chromium.launch({ executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
page.on('console', m => { const t = m.text(); if (/brep|паз|вырез/i.test(t)) console.log('  [console] ' + t); });
await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(800);

const dump = await page.evaluate(async () => {
  const walk = n => {
    if (!n) return null;
    if (String(n.uid) === '577') return n;
    for (const c of (n.children || [])) { const r = walk(c); if (r) return r; }
    return null;
  };
  const n = walk(window.__viewer.model && window.__viewer.model.root);
  const p = n && n.panel;
  const bb = prof => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const e of (prof.elems || [])) for (const q of [e.p1, e.p2, e.c]) {
      if (!q) continue;
      x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
    }
    return [x0, y0, x1, y1];
  };
  const pd = await window.__viewer.brepDebug.panelDebug(p);
  const cd = await window.__viewer.brepDebug.cutDebug(p);
  return {
    thickness: p.thickness,
    cuts: (p.cuts || []).map(c => ({ name: c.name, ptype: c.ptype, front: c.front, type: c.type,
      thick: c.thick, w: c.w, d: c.d, profBB: bb(c.prof || {}) })),
    panelDebug: pd,
    cutDebug: cd
  };
});
console.log(JSON.stringify(dump, null, 2));
await browser.close();
