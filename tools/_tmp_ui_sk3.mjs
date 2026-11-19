import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1680, height: 980 }, deviceScaleFactor: 2 });
const errs = []; page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type()==='error') errs.push(m.text()); });
await page.goto('http://localhost:5173/?sample=MEBCOM1245.model.xml&sketch=577&face=top', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(12000);
const d = await page.evaluate(() => ({
  tools: [...document.querySelectorAll('.rcad-palette button.rcad-tool')].map(b => ({ id: b.dataset.id, svg: !!b.querySelector('svg.bv-icon'), missing: b.textContent === '?' })),
  glyphs: [...document.querySelectorAll('.rcad-palette, .rcad-topbar, .rcad-cmdbar, .rcad-status, .panel')].map(e => e.textContent).join(' ').match(/[★☆⚙▶◀✔✖✓☑☐📁📄]/g) || []
}));
console.log('missing', d.tools.filter(t => t.missing).map(t=>t.id));
console.log('without svg', d.tools.filter(t => !t.svg).map(t=>t.id).length, 'of', d.tools.length);
console.log('glyphs', d.glyphs); console.log('errs', errs.slice(0,5));
await page.screenshot({ path: 'tmp/sk-palette.png', clip: { x: 0, y: 40, width: 460, height: 860 } });
await browser.close();
