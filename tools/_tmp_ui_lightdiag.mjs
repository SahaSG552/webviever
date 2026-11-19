import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1680, height: 980 } });
await page.addInitScript(() => localStorage.setItem('bv.theme','light'));
await page.goto('http://localhost:5173/?sample=MEBCOM1245.model.xml', { waitUntil:'domcontentloaded', timeout:60000 });
await page.waitForTimeout(12000);
console.log(await page.evaluate(() => {
  const r = document.querySelector('#info').getBoundingClientRect();
  const el = document.elementFromPoint(1450, 106);
  const chain=[]; let n=el; for(let i=0;i<5&&n;i++,n=n.parentElement){const c=getComputedStyle(n); chain.push({tag:n.tagName, cls:n.className, bg:c.backgroundColor, color:c.color, txt:(n.textContent||'').slice(0,60)});}
  const cv=document.querySelector('canvas');
  return { chain: chain.slice(0,2), canvasBg: cv ? getComputedStyle(cv).backgroundColor : null };
}));
await page.screenshot({ path:'tmp/th-light3d2.png' });
await browser.close();
