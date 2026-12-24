/**
 * E2E workflow «Паз с профилем»:
 * траектория → назначение → полноценный редактор в панели «Сечение паза» →
 * cut.prof в модели, без профиля-сущности на канвасе детали.
 *
 * Запуск: node tools/sketch.profile.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
const URL_ = process.env.SKETCH_URL
  || 'http://localhost:5181/?sample=MEBCOM1245.model.xml&sketch=577&face=top';

let pass = 0, fail = 0;
function check(name, ok, info = '') {
  ok ? pass++ : fail++;
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (info ? '   :: ' + info : ''));
}

const browser = await chromium.launch({
  executablePath: EXE,
  headless: !process.env.SKETCH_HEADFUL,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const pageErrors = [];
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 3).join(' | ')));
await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(700);

const proj = (x, y) => page.evaluate(([x, y]) => window.__viewer.sketchMode.view.project({ x, y }), [x, y]);
const clickM = async (x, y) => {
  const p = await proj(x, y);
  const tag = await page.evaluate(([px, py]) => {
    const el = document.elementFromPoint(px, py);
    return el ? el.tagName + '.' + (typeof el.className === 'string' ? el.className : '') : 'null';
  }, [p.x, p.y]);
  if (!/^CANVAS/.test(tag)) throw new Error(`клик (${x.toFixed(1)},${y.toFixed(1)}) перекрыт: ${tag}`);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(140);
};
const pickTool = async id => {
  await page.click(`.sk2d-tb button[data-id="${id}"]`);
  await page.waitForTimeout(180);
};
const clearSel = () => page.evaluate(() => window.__viewer.sketchMode.setSelection([]));
const panelOf = (idx = null) => page.evaluate(i => {
  const walk = n => {
    if (!n) return null;
    if (String(n.uid) === '577') return n;
    for (const c of (n.children || [])) { const r = walk(c); if (r) return r; }
    return null;
  };
  const n = walk(window.__viewer.model && window.__viewer.model.root);
  const cuts = (n && n.panel && n.panel.cuts) || [];
  return { cuts: cuts.length, cut: i == null ? null : (cuts[i] || null) };
}, idx);
const sectionState = () => page.evaluate(() => window.__viewer.sketchMode.section.state());
const sectionContour = () => page.evaluate(() => window.__viewer.sketchMode.section.contour());
const clickSec = async (x, y) => {
  const p = await page.evaluate(([x, y]) => {
    const m = window.__viewer.sketchMode;
    const q = m.section.project({ x, y });
    const cv = document.querySelector('.rcad-sk-section-canvas');
    if (!cv || !q) return null;
    const r = cv.getBoundingClientRect();
    return { x: r.left + q.x, y: r.top + q.y };
  }, [x, y]);
  if (!p) throw new Error('нет холста сечения');
  const tag = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.tagName || 'null', [p.x, p.y]);
  if (tag !== 'CANVAS') throw new Error(`точка сечения (${x},${y}) перекрыта: ${tag}`);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(140);
};
const applySection = async () => {
  await page.click('.panel[data-pid="sk-section"] button.rcad-tree-btn:has-text("Применить к операции")');
  await page.waitForTimeout(450);
};

/* Кадр с пустым местом слева от детали — как в старом сценарии назначения. */
const pxPerMm = async () => {
  const a = await proj(0, 0), b = await proj(100, 0);
  return Math.hypot(b.x - a.x, b.y - a.y) / 100;
};
for (let i = 0; i < 5; i++) {
  const cur = await pxPerMm();
  if (!cur || Math.abs(cur - 3.5) / 3.5 < 0.03) break;
  await page.evaluate(f => window.__viewer.sketchMode.view.zoom(f), cur / 3.5);
  await page.waitForTimeout(100);
}
const SCALE = await pxPerMm();
const geo = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys) };
});
const st = await page.evaluate(() => window.__viewer.sketchMode.view.state());
const target = { x: geo.x0 - 220, y: geo.y0 + 220 };
await page.evaluate(([dx, dy]) => window.__viewer.sketchMode.view.pan(dx, dy),
  [-(target.x - st.cx) * SCALE, (target.y - st.cy) * SCALE]);
await page.waitForTimeout(200);
const B = await page.evaluate(() => window.__viewer.sketchMode.view.bounds());
const TR = { x: B.left + 40, y: B.bottom + 40 };
check('кадр: масштаб достаточен для построения траектории', SCALE > 2.5, `px/мм=${SCALE.toFixed(2)}`);

/* 1. Траектория и назначение «Паз с профилем». */
const before = await panelOf();
await pickTool('line');
await clickM(TR.x, TR.y);
await clickM(TR.x + 150, TR.y);
await pickTool('line');
await clickM(TR.x + 150, TR.y);
await clickM(TR.x + 150, TR.y + 150);
await clearSel();
await pickTool('assign');
await clickM(TR.x + 75, TR.y);
await page.waitForTimeout(250);
const variants = await page.evaluate(() => [...document.querySelectorAll('.rcad-skopt-btn')].map(b => b.textContent.trim()));
check('назначение: доступен «Паз с профилем»', variants.includes('Паз с профилем'), JSON.stringify(variants));
await page.click('.rcad-skopt-btn:has-text("Паз с профилем")');
await page.waitForTimeout(450);
let sec = await sectionState();
check('панель «Сечение паза» открывается сразу после назначения', !!sec && sec.idx === null, JSON.stringify(sec));
check('новое сечение наследует грань назначаемой операции', !!sec && sec.front === 'top', sec && sec.front);

/* 2. Рисуем нестандартный контур в панели, а не на канвасе детали. */
await page.evaluate(() => window.__viewer.sketchMode.section.clear());
await pickTool('line');
const pts = [[0, 0], [10, 0], [10, 6], [5, 6], [0, 3], [0, 0]];
for (let i = 0; i < pts.length - 1; i++) {
  await clickSec(...pts[i]);
  await clickSec(...pts[i + 1]);
}
const drawn = await sectionContour();
check('в панели построен замкнутый контур из 5 элементов',
  !!drawn && drawn.closed && drawn.elems.length === 5,
  drawn ? `closed=${drawn.closed} elems=${drawn.elems.length}` : 'нет контура');
await applySection();
await page.waitForTimeout(500);
const after = await panelOf();
check('применение панели сразу создаёт операцию без повторного подтверждения',
  after.cuts === before.cuts + 1, `${before.cuts} → ${after.cuts}`);
const CUT = after.cuts - 1;
const created = (await panelOf(CUT)).cut;
check('новая запись: ptype=1, траектория сохранена, профиль — 5 линий',
  created && String(created.ptype) === '1' && created.traj?.elems?.length === 2
    && created.prof?.elems?.length === 5 && created.prof.elems.every(e => e.t === 'line'),
  created ? `ptype=${created.ptype} traj=${created.traj?.elems?.length} prof=${created.prof?.elems?.length}` : 'нет записи');
check('новая запись лежит на выбранной грани', created && Number(created.front) === 1,
  created ? `front=${created.front}` : '');
sec = await sectionState();
check('редактор переключился на созданную операцию', !!sec && sec.idx === CUT, sec && `idx=${sec.idx}`);
const roles = await page.evaluate(() => window.__viewer.sketchMode.sketch.entities
  .filter(e => e.meta && e.meta.role)
  .map(e => ({ role: e.meta.role, idx: e.meta.idx })));
check('на канвасе детали нет сущностей role=profile', !roles.some(r => r.role === 'profile'), JSON.stringify(roles));
const worlds = await page.evaluate(() => window.__viewer.sketchMode.pointWorlds());
check('нет отдельного мира cut:N:prof', !Object.values(worlds).some(w => String(w).endsWith(':prof')), JSON.stringify(worlds));

/* 3. Пользовательский профиль сохраняется в каноне и читается без зеркала. */
await page.click('.panel[data-pid="sk-section"] button.rcad-tree-btn:has-text("Сохранить в библиотеку")');
await page.waitForTimeout(350);
const saved = await page.evaluate(() => {
  const lib = JSON.parse(localStorage.getItem('bazis-sketch-profiles/v1') || 'null');
  return lib && lib.profiles && lib.profiles[lib.profiles.length - 1];
});
check('библиотека: пользовательский профиль сохранён в каноне редактора',
  saved && saved.prof && saved.prof.ccw === drawn.ccw && saved.prof.elems.length === 5,
  saved && saved.prof ? `ccw=${saved.prof.ccw} elems=${saved.prof.elems.length}` : JSON.stringify(saved));
if (saved && saved.id) {
  await page.selectOption('.panel[data-pid="sk-section"] select.rcad-sk-profile', saved.id);
  await page.waitForTimeout(350);
  const round = await sectionContour();
  check('библиотека: сохранённый профиль загружается без изменения ориентации',
    round && round.ccw === drawn.ccw && round.elems.length === 5,
    round ? `beforeCcW=${drawn.ccw} afterCcW=${round.ccw} elems=${round.elems.length}` : 'нет контура');
}

/* 4. Профиль из библиотеки загружается в тот же редактор и применяется. */
await page.selectOption('.panel[data-pid="sk-section"] select.rcad-sk-profile', 'fillet-6');
await page.waitForTimeout(450);
const libraryContour = await sectionContour();
check('библиотека: fillet-6 загружен в редактор (line,arc,line)',
  !!libraryContour && libraryContour.elems.map(e => e.t).join(',') === 'line,arc,line',
  libraryContour ? libraryContour.elems.map(e => e.t).join(',') : 'нет контура');
await applySection();
await page.evaluate(() => window.__viewer.sketchMode.applyEdits());
await page.waitForTimeout(700);
const applied = (await panelOf(CUT)).cut;
check('библиотека: применённый профиль попал в cut.prof',
  applied && applied.prof?.elems?.map(e => e.t).join(',') === 'line,arc,line',
  applied && applied.prof ? applied.prof.elems.map(e => e.t).join(',') : 'нет профиля');
check('библиотека: траектория не затёрта',
  applied && applied.traj?.elems?.length === 2, applied && `traj=${applied.traj?.elems?.length}`);

/* 5. Чужая грань — просмотр без права правки, а не старый профиль другой операции. */
await page.evaluate(() => window.__viewer.sketchMode.setFace('bottom'));
await page.waitForTimeout(350);
const otherOpen = await page.evaluate(i => window.__viewer.sketchMode.section.open(i), CUT);
await page.waitForTimeout(300);
sec = await sectionState();
check('другая грань: панель открывается для просмотра выбранной операции',
  otherOpen === true && sec && sec.idx === CUT && sec.own === false,
  `open=${otherOpen} state=${JSON.stringify(sec)}`);
check('другая грань: редактор заблокирован', sec && sec.enabled === false, sec && String(sec.enabled));
const refused = await page.evaluate(() => window.__viewer.sketchMode.section.apply());
check('другая грань: применить правку запрещено', refused === false, String(refused));

check('без JS pageerror', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
console.log('\nИТОГО: ' + pass + ' ok, ' + fail + ' FAIL');
await browser.close();
process.exit(fail ? 1 : 0);
