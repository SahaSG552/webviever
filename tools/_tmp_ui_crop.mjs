import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1680, height: 980 }, deviceScaleFactor: 3 });
await page.addInitScript(() => localStorage.setItem('bv.theme','light'));
await page.goto('http://localhost:5173/?sample=MEBCOM1245.model.xml', { waitUntil:'domcontentloaded', timeout:60000 });
await page.waitForTimeout(11000);
const box = await page.evaluate(() => { const r=document.querySelector('#info').getBoundingClientRect(); return {x:r.left,y:r.top,width:r.width,height:200}; });
await page.screenshot({ path:'tmp/th-crop-info.png', clip: box });
await browser.close();
