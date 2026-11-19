import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1680, height: 980 } });
const bad=[]; page.on('response', r => { if (r.status()>=400) bad.push(r.status()+' '+r.url()); });
await page.goto('http://localhost:5173/?sample=MEBCOM1245.model.xml&sketch=577&face=top', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(9000);
console.log(await page.evaluate(() => {
  const b = document.querySelector('.rcad-palette button.rcad-tool[data-id="rect"]');
  const svg = b.querySelector('svg'); const p = svg.querySelector('path, rect');
  const cs = getComputedStyle(svg); const cp = getComputedStyle(p);
  return { btnColor: getComputedStyle(b).color, svg: { fill: cs.fill, stroke: cs.stroke, sw: cs.strokeWidth, color: cs.color, cls: svg.getAttribute('class') }, path: { fill: cp.fill, stroke: cp.stroke, sw: cp.strokeWidth, opacity: cp.opacity }, html: svg.outerHTML.slice(0,180) };
}));
console.log('bad', bad.slice(0,8));
await browser.close();
