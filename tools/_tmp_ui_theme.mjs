import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1680, height: 980 }, deviceScaleFactor: 1 });
const errs=[]; page.on('pageerror',e=>errs.push(String(e))); page.on('console',m=>{if(m.type()==='error')errs.push(m.text());});
page.on('response', r => { if (r.status()>=400) errs.push(r.status()+' '+r.url()); });
await page.goto('http://localhost:5173/?sample=MEBCOM1245.model.xml', { waitUntil:'domcontentloaded', timeout:60000 });
await page.waitForTimeout(14000);
await page.screenshot({ path:'tmp/th-dark3d.png' });
const info = await page.evaluate(() => ({
  theme: document.documentElement.dataset.theme,
  bg: getComputedStyle(document.body).backgroundColor,
  sceneBg: (() => { try { return window.__sceneBg || ''; } catch { return ''; } })(),
  themeBtn: !!document.querySelector('[data-bv-theme-toggle]'),
  glyphs: (document.body.innerText.match(/[★☆⚙▶◀✔✖✓☑☐📁📄↶↷]/g)||[]),
}));
console.log(info);
await page.click('#stTheme');
await page.waitForTimeout(1500);
await page.screenshot({ path:'tmp/th-light3d.png' });
console.log('after', await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, bg: getComputedStyle(document.body).backgroundColor, ink: getComputedStyle(document.body).color })));
console.log('errs', errs.slice(0,8));
await browser.close();
