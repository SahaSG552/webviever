/**
 * E2E: интерактивный Action в живой сцене.
 *
 *   node tools/scripts.action-pointer.e2e.mjs
 *
 * Скрипт с `Action.Continue()`, `ShowPoints`, `OnMove`, `OnClick`:
 * наведение даёт Pos3 и Get3DObject, клик вызывает OnClick и закрывает
 * операцию через Finish. Проверяется именно путь main.js → runtime → realm.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE = process.env.SAMPLE || 'Test.b3d';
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
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };

await page.goto(URL0 + '?sample=' + SAMPLE, { waitUntil: 'load' });
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
await page.waitForTimeout(800);

const target = await page.evaluate(() => {
  const r = window.__viewer.renderer.domElement.getBoundingClientRect();
  const pts = [];
  for (let y = Math.round(r.top + 60); y < r.bottom - 40; y += 50) {
    for (let x = Math.round(r.left + 60); x < r.right - 40; x += 50) {
      const el = document.elementFromPoint(x, y);
      if (el && el.tagName === 'CANVAS') pts.push([x, y]);
    }
  }
  for (const [x, y] of pts) {
    const hit = window.__viewer.pickPoint(x, y);
    if (hit && hit.node && hit.node.type === 'panel') {
      return { uid: hit.node.uid, name: hit.node.name || '', x, y };
    }
  }
  return { none: true, canvasPoints: pts.length };
});
if (!target || target.none) { fail('в сцене нет панели для наведения'); await browser.close(); process.exit(1); }
console.log('· цель:', JSON.stringify(target));
const probe = await page.evaluate((t) => {
  const el = document.elementFromPoint(t.x, t.y);
  const hit = window.__viewer.pickPoint(t.x, t.y);
  return { el: el && (el.tagName + '.' + el.className), hit: hit ? { node: hit.node && hit.node.name, point: { x: hit.point.x, y: hit.point.y, z: hit.point.z } } : null };
}, target);
console.log('· проба:', JSON.stringify(probe));

const run = await page.evaluate((t) => {
  const rt = window.__viewer.scripts.runtime;
  rt.clearLines();
  rt.addScriptFile('e2e-action.js', `
    Action.Continue();
    Action.ShowPoints = true;
    Action.Hint = 'E2E: наведите и кликните';
    Action.OnMove = function () {
      var o = Action.Get3DObject();
      system.log('MOVE|' + Math.round(Action.Pos3.x) + '|' + Math.round(Action.Pos3.y) + '|' + Math.round(Action.Pos3.z) + '|' + (o ? o.Name : '-'));
    };
    Action.OnClick = function () {
      var o = Action.Get3DObject();
      system.log('CLICK|' + (o ? o.Name : '-') + '|' + Math.round(Action.Pos3.x));
      Action.ShowPoints = false;
      Action.Finish();
    };
  `, 'E:/e2e');
  const res = rt.run('e2e-action.js');
  return { ok: res.ok, props: res.propertiesOpen, error: res.error && res.error.message, state: rt.actionState() };
}, target);
console.log('· action:', JSON.stringify(run));
if (!run.ok) fail('скрипт упал: ' + run.error);
if (!run.props || !run.state.open) fail('Action.Continue не открыл интерактивную операцию');
if (!run.state.showPoints) fail('ShowPoints не установился');

await page.mouse.move(target.x, target.y, { steps: 6 });
await page.waitForTimeout(500);
const logs = await page.evaluate(() => window.__viewer.scripts.runtime.lines().filter(l => l.kind === 'log').map(l => l.text));
const move = logs.find(t => t.startsWith('MOVE|'));
console.log('· наведение:', move || '(нет)');
if (!move) fail('OnMove не сработал от движения мыши');
else if (!move.includes('|' + target.name)) fail('Get3DObject вернул не ту панель: ' + move.split('|').pop() + ' ≠ ' + target.name);

await page.mouse.click(target.x, target.y);
await page.waitForTimeout(500);
const after = await page.evaluate(() => ({
  logs: window.__viewer.scripts.runtime.lines().filter(l => l.kind === 'log').map(l => l.text),
  state: window.__viewer.scripts.runtime.actionState(),
}));
const click = after.logs.find(t => t.startsWith('CLICK|'));
console.log('· клик:', click || '(нет)', '| state:', JSON.stringify(after.state));
if (!click) fail('OnClick не сработал');
if (after.state.open) fail('Action.Finish не закрыл операцию');

if (errors.length) { console.log('· ошибки страницы: ' + errors.length); errors.slice(0, 5).forEach(e => console.log('   ' + e)); }
await browser.close();
console.log(process.exitCode ? '✗ ПРОВАЛ' : '✓ ОК');
