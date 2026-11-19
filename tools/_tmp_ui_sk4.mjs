import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'] });
for (const theme of ['dark','light']) {
  const page = await browser.newPage({ viewport: { width: 1680, height: 980 }, deviceScaleFactor: 2 });
  const errs=[]; page.on('pageerror',e=>errs.push(String(e))); page.on('console',m=>{if(m.type()==='error')errs.push(m.text());});
  await page.addInitScript(t => localStorage.setItem('bv.theme', t), theme);
  await page.goto('http://localhost:5173/?sample=MEBCOM1245.model.xml&sketch=577&face=top', { waitUntil:'domcontentloaded', timeout:60000 });
  await page.waitForTimeout(11000);
  const st = await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, top: document.querySelector('.rcad-topbar')?.innerText.replace(/\n/g,' | '), themeBtn: !!document.querySelector('.rcad-topbar [data-bv-theme-toggle]'), glyphs: (document.body.innerText.match(/[★☆⚙▶◀✔✖✓☑☐📁📄↶↷]/g)||[]) }));
  console.log(theme, st, 'errs', errs.slice(0,4));
  await page.screenshot({ path:`tmp/th-${theme}-sk.png` });
  await page.close();
}
await browser.close();
