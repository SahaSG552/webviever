
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-gpu-sandbox','--no-sandbox'] });
const page = await b.newPage({ viewport: { width: 1600, height: 950 } });
await page.goto('http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode);
await page.waitForTimeout(800);
const info = await page.evaluate(() => {
  const rects = [...document.querySelectorAll('.dockcol')].map(el => { const q = el.getBoundingClientRect(); return { cls: el.className, x: Math.round(q.left), y: Math.round(q.top), w: Math.round(q.width), h: Math.round(q.height), pe: getComputedStyle(el).pointerEvents }; });
  const scan = [];
  for (let x = 0; x <= 1600; x += 25) {
    const el = document.elementFromPoint(x, 475);
    scan.push(x + ':' + (el ? el.tagName + '.' + String(el.className).split(' ')[0] : 'null'));
  }
  const scanV = [];
  for (let y = 0; y <= 950; y += 25) {
    const el = document.elementFromPoint(900, y);
    scanV.push(y + ':' + (el ? el.tagName + '.' + String(el.className).split(' ')[0] : 'null'));
  }
  return { rects, scan: scan.join(' '), scanV: scanV.join(' ') };
});
console.log(JSON.stringify(info.rects));
console.log(info.scan);
console.log(info.scanV);
await b.close();
