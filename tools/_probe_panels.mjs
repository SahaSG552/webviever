
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-gpu-sandbox','--no-sandbox'] });
const page = await b.newPage({ viewport: { width: 1600, height: 950 } });
page.on('pageerror', e => console.log('PAGEERR', e.message));
await page.goto('http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode);
await page.waitForTimeout(800);
const r = await page.evaluate(async () => {
  const walk = n => { if (!n) return null; if (String(n.uid) === '577') return n; for (const c of (n.children || [])) { const x = walk(c); if (x) return x; } return null; };
  const node = walk(window.__viewer.model.root);
  const panel = node.panel;
  const clone = cuts => JSON.parse(JSON.stringify({ ...panel, cuts: cuts }));
  const orig = panel.cuts;
  const res = {};
  res.cutCount = orig.length;
  res.cutsMeta = orig.map(c => ({ name: c.name, type: c.type, ptype: c.ptype, front: c.front, traj: c.traj && c.traj.elems && c.traj.elems.length, prof: c.prof && c.prof.elems && c.prof.elems.length }));
  const withAll = await window.__viewer.brepDebug.panelDebug(clone(orig));
  const withoutLast = await window.__viewer.brepDebug.panelDebug(clone(orig.slice(0, -1)));
  const onlyOrig = await window.__viewer.brepDebug.panelDebug(clone(orig.slice(0, 1)));
  res.withAll = { volume: withAll.volume, valid: withAll.valid, cutFails: withAll.cutFails, holeFails: withAll.holeFails };
  res.withoutLast = { volume: withoutLast.volume, valid: withoutLast.valid, cutFails: withoutLast.cutFails };
  res.onlyOrig = { volume: onlyOrig.volume, valid: onlyOrig.valid, cutFails: onlyOrig.cutFails };
  res.lastCut = JSON.parse(JSON.stringify(orig[orig.length - 1]));
  return res;
});
console.log(JSON.stringify(r, null, 1));
await b.close();
