/**
 * E2E F8: замена фурнитуры в живой сцене + откат ОДНОЙ записью истории.
 *
 *   node tools/furn.replace.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ SAMPLE=MEBCOM1221.b3d node tools/furn.replace.e2e.mjs
 *
 * Сценарий: находим крепёж, у которого есть отверстия на панели; через
 * fastenerOperations.ReplaceFurniture меняем позицию на «без присадки» —
 * старые отверстия должны исчезнуть; Ctrl+Z возвращает и имя, и отверстия.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE = process.env.SAMPLE || 'MEBCOM1221.b3d';
const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE,
  headless: process.env.SKETCH_HEADFUL ? false : true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };

await page.goto(URL0 + '?sample=' + SAMPLE, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
await page.waitForTimeout(1200);

const target = await page.evaluate(() => {
  const root = window.__viewer.model.root;
  const panels = [];
  const fasts = [];
  const walk = (n) => {
    if (n.type === 'panel') panels.push(n);
    if (n.type === 'fastener') fasts.push(n);
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  for (const f of fasts) {
    const id = String(f.uid);
    const own = panels.flatMap(p => (p.panel.holes || []).filter(h => h.fast != null && String(h.fast) === id));
    if (own.length) return { uid: f.uid, name: f.name || '', holes: own.length, panels: panels.filter(p => (p.panel.holes || []).some(h => String(h.fast) === id)).map(p => p.uid) };
  }
  return null;
});
if (!target) { fail('в модели нет крепежа с отверстиями'); await browser.close(); process.exit(1); }
console.log('· цель:', JSON.stringify(target));

const run = await page.evaluate((t) => {
  const rt = window.__viewer.scripts.runtime;
  rt.clearLines();
  rt.addScriptFile('e2e-replace.js', `
    var info = { name: 'E2E замена', key: 'e2e-replace', drilling: { panel1: [], panel2: [] } };
    var f = fastenerOperations.ReplaceFurniture(${JSON.stringify(t.uid)}, info);
    system.log('OK|' + (!!f));
    system.log('NAME|' + (f ? f.Name : ''));
  `, 'E:/e2e');
  const res = rt.run('e2e-replace.js');
  return { ok: res.ok, error: res.error && res.error.message, logs: res.logs || [] };
}, target);
console.log('· скрипт:', JSON.stringify({ ok: run.ok, error: run.error, logs: run.logs.slice(-3) }));
if (!run.ok) fail('скрипт замены упал: ' + run.error);

const after = await page.evaluate((t) => {
  const root = window.__viewer.model.root;
  let name = '', holes = 0;
  const walk = (n) => {
    if (n.type === 'fastener' && String(n.uid) === String(t.uid)) name = n.name || '';
    if (n.panel) holes += (n.panel.holes || []).filter(h => h.fast != null && String(h.fast) === String(t.uid)).length;
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return { name, holes };
}, target);
console.log('· после замены:', JSON.stringify(after));
if (after.name !== 'E2E замена') fail('имя крепежа не изменилось: ' + after.name);
if (after.holes !== 0) fail('старые отверстия остались: ' + after.holes);

await page.keyboard.press('Control+z');
await page.waitForTimeout(1200);
const undo = await page.evaluate((t) => {
  const root = window.__viewer.model.root;
  let name = '', holes = 0;
  const walk = (n) => {
    if (n.type === 'fastener' && String(n.uid) === String(t.uid)) name = n.name || '';
    if (n.panel) holes += (n.panel.holes || []).filter(h => h.fast != null && String(h.fast) === String(t.uid)).length;
    for (const c of n.children || []) walk(c);
  };
  walk(root);
  return { name, holes };
}, target);
console.log('· после undo:', JSON.stringify(undo));
if (undo.name !== target.name) fail('undo не вернул имя: ' + undo.name + ' ≠ ' + target.name);
if (undo.holes !== target.holes) fail('undo не вернул отверстия: ' + undo.holes + ' ≠ ' + target.holes);

if (errors.length) { console.log('· ошибки страницы: ' + errors.length); errors.slice(0, 5).forEach(e => console.log('   ' + e)); }
await browser.close();
console.log(process.exitCode ? '✗ ПРОВАЛ' : '✓ ОК');
