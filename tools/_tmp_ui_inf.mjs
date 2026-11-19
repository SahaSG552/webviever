import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1680, height: 980 } });
await page.addInitScript(() => localStorage.setItem('bv.theme','light'));
await page.goto('http://localhost:5173/?sample=MEBCOM1245.model.xml', { waitUntil:'domcontentloaded', timeout:60000 });
await page.waitForTimeout(11000);
console.log((await page.evaluate(() => document.querySelector('#info').innerHTML)).slice(0,1200));
await browser.close();
