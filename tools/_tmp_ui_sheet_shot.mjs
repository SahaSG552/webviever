import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1520, height: 1200 }, deviceScaleFactor: 2 });
await page.goto('file:///E:/Работа/YandexDisk/Bazis8/Скрипты/Кабанизм/AGENTS/webviewer/tmp/icon-sheet.html', { waitUntil:'load' });
await page.screenshot({ path:'tmp/icon-sheet.png', fullPage:true });
await browser.close();
