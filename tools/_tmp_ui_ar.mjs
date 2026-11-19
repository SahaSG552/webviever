import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'] });
for (const [mode,url] of [['3d','?sample=AR276-3.b3d'],['sk','?sample=AR276-3.b3d&sketch=577&face=top']]) {
  for (const theme of ['dark','light']) {
    const page = await browser.newPage({ viewport: { width: 1680, height: 980 }, deviceScaleFactor: 1 });
    const errs=[]; page.on('pageerror',e=>errs.push(String(e))); page.on('console',m=>{if(m.type()==='error')errs.push(m.text());});
    await page.addInitScript(t => localStorage.setItem('bv.theme', t), theme);
    await page.goto('http://localhost:5173/'+url, { waitUntil:'domcontentloaded', timeout:60000 });
    await page.waitForTimeout(12000);
    await page.screenshot({ path:`tmp/th-${theme}-${mode}-ar.png` });
    console.log(mode, theme, 'errs', errs.slice(0,3).length, errs.slice(0,2));
    await page.close();
  }
}
await browser.close();
