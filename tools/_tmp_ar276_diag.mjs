import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-gpu-sandbox','--no-sandbox'] });
const page = await b.newPage({ viewport: { width: 1400, height: 900 } });
page.on('console', m => { const t=m.text(); if (/BREP|паз|ошибк|AR276/i.test(t)) console.log('[console]', t.slice(0,700)); });
page.on('pageerror', e => console.log('[pageerror]',e.message));
await page.goto('http://localhost:5173/?sample=AR276-3.b3d', { waitUntil:'domcontentloaded', timeout:30000 });
await page.waitForFunction(() => window.__viewer?.model, null, { timeout:90000 });
const data = await page.evaluate(() => {
 const out=[]; const walk=n=>{if(!n)return; if(n.panel?.cuts?.length && n.artPos==='38')out.push({uid:n.uid,artPos:n.artPos,name:n.name,thickness:n.panel.thickness,contour:n.panel.contour,cuts:n.panel.cuts}); for(const c of n.children||[])walk(c);};walk(window.__viewer.model.root);return out;
});
console.log(JSON.stringify(data,null,2));
await b.close();
