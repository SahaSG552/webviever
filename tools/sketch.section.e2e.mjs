/**
 * E2E-проверка подпроекта B — РЕДАКТОР СЕЧЕНИЯ (профиля) паза.
 *
 *   1. панель сечения открывается по кнопке «Сечение…» (операция на своей стороне);
 *   2. в сечении рисуется прямоугольник ТЕМИ ЖЕ инструментами палитры;
 *   3. «Применить к операции» → в модели prof непустой, w/d = габарит, X сохранён;
 *   4. библиотека: профиль из библиотеки грузится в редактор и пишется в операцию;
 *   5. цель переключается последним кликом, инструменты детали гасятся;
 *   6. правило стороны: для чужой стороны правка отклоняется.
 *
 * Запуск:  node tools/sketch.section.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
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
  headless: process.env.SKETCH_HEADFUL ? false : true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox']
});
const pageErrors = [];
const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 3).join(' | ')));
await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
await page.waitForTimeout(700);

/* ИСХОДНОЕ состояние палитры (цель «Деталь») — с ним сравниваем гашение */
const paletteState = () => page.evaluate(() => {
  const g = id => {
    const b = document.querySelector('.rcad-palette button[data-id="' + id + '"]');
    return b ? b.disabled : null;
  };
  return { rect: g('rect'), gaps: g('gaps'), cutout: g('cutout') };
});
const palBase = await paletteState();

/* состояние редактора сечения */
const sectionOpen = () => page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const s = m.section && m.section.state();
  return { open: !!(m.section && m.section.isOpen()), state: s };
});
/* экранная точка в СК сечения (внутри канваса) */
const secPoint = (x, y) => page.evaluate(([x, y]) => {
  const m = window.__viewer.sketchMode;
  const p = m.section.project({ x, y });
  if (!p) return null;
  const cv = document.querySelector('.rcad-sk-section-canvas');
  if (!cv) return null;
  const r = cv.getBoundingClientRect();
  return { x: r.left + p.x, y: r.top + p.y };
}, [x, y]);
/* панель детали 577 в модели */
const modelPanel = () => page.evaluate(() => {
  const walk = n => {
    if (!n) return null;
    if (String(n.uid) === '577') return n;
    for (const c of n.children || []) { const r = walk(c); if (r) return r; }
    return null;
  };
  const n = walk(window.__viewer.model.root);
  return (n && n.panel) || null;
});
const modelCut = async idx => {
  const p = await modelPanel();
  return ((p && p.cuts) || [])[idx] || null;
};
/* клик по холсту сечения (координаты — из СК сечения) */
const clickSec = async (x, y) => {
  const p = await secPoint(x, y);
  if (!p) return false;
  const tag = await page.evaluate(([px, py]) => {
    const el = document.elementFromPoint(px, py);
    return el ? el.tagName + '.' + (typeof el.className === 'string' ? el.className : '') : 'null';
  }, [p.x, p.y]);
  if (!/^CANVAS/.test(tag)) throw new Error(`точка сечения (${x},${y}) перекрыта: ${tag}`);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(220);
  return true;
};

/* =============== 1. открытие панели =============== */
const cuts = await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  return m && m.activeOp ? true : false;
});
let opened = false, OP = -1;
const nCuts = ((await modelPanel()) || {}).cuts || [];
for (let i = 0; i < nCuts.length; i++) {
  const ok = await page.evaluate(k => window.__viewer.sketchMode.section.open(k), i);
  await page.waitForTimeout(350);
  const st = await sectionOpen();
  if (ok && st.open) { opened = true; OP = i; break; }
}
let st = await sectionOpen();
check('панель сечения открывается по кнопке «Сечение…» (операция на своей стороне)',
  opened && st.open, `операций: ${nCuts.length}, открыта: ${OP}`);
const panelVisible = await page.isVisible('.panel[data-pid="sk-section"]').catch(() => false);
check('док-панель «Сечение паза» видна справа', panelVisible, '');
const hasCanvas = await page.$('.rcad-sk-section-canvas');
check('в панели есть свой холст сечения', !!hasCanvas, '');

/* ПЕРЕВОД МОДЕЛЬ → РЕДАКТОР: профиль операции загружен в СК редактора.
   Верхняя грань — зеркало Y → thk − Y (мутация M1 «не зеркалить»). */
const mirrorCheck = await page.evaluate(idx => {
  const m = window.__viewer.sketchMode;
  const walk = n => {
    if (!n) return null;
    if (String(n.uid) === '577') return n;
    for (const c of n.children || []) { const r = walk(c); if (r) return r; }
    return null;
  };
  const node = walk(window.__viewer.model.root);
  const cut = (((node && node.panel && node.panel.cuts) || [])[idx]);
  const ed = m.section.contour();
  if (!cut || !cut.prof || !cut.prof.elems || !ed || !ed.elems || !ed.elems.length) {
    return { skip: true, reason: 'нет профиля у операции' };
  }
  const thk = m.section.state().thk;
  const front = cut.front ? 1 : 0;
  const near = (a, b) => Math.abs(a - b) < 0.01;
  const modelPts = cut.prof.elems.map(e => ({ x: e.p1.x, y: e.p1.y }));
  const editorPts = ed.elems.map(e => ({ x: e.p1.x, y: e.p1.y }));
  let matched = 0;
  for (const p of editorPts) {
    const q = modelPts.find(mp => near(mp.x, p.x) && near((front ? thk - mp.y : mp.y), p.y));
    if (q) matched++;
  }
  return {
    skip: false, front, thk,
    ok: matched === editorPts.length && editorPts.length === modelPts.length,
    matched, nEditor: editorPts.length, nModel: modelPts.length,
    modelCc: cut.prof.ccw, editorCc: ed.ccw
  };
}, OP);
check('загруженный профиль переведён в СК редактора (верхняя грань — зеркало)',
  mirrorCheck.skip ? false : mirrorCheck.ok,
  mirrorCheck.skip ? mirrorCheck.reason
    : `front=${mirrorCheck.front} thk=${mirrorCheck.thk} совпало ${mirrorCheck.matched}/${mirrorCheck.nEditor} (в модели ${mirrorCheck.nModel}), ccw ${mirrorCheck.modelCc}→${mirrorCheck.editorCc}`);

/* =============== 2. рисование в сечении =============== */
await page.click('.rcad-palette button[data-id="rect"]').catch(() => {});
await page.waitForTimeout(250);
/* сечение со СМЕЩЕНИЕМ по X (5…15 мм от траектории): потеря позиции (мутация
   M2 — привязка к началу) должна быть видна в модели */
await clickSec(5, 0);
await clickSec(15, 6);
await page.waitForTimeout(350);
st = await sectionOpen();
check('в сечении рисуется прямоугольник (4 элемента)', st.state && st.state.count === 4,
  st.state ? 'элементов: ' + st.state.count : 'нет состояния');
const prof = await page.evaluate(() => window.__viewer.sketchMode.section.contour());
check('контур сечения непустой (4 элемента)', !!(prof && prof.elems && prof.elems.length === 4),
  prof ? 'элементов: ' + prof.elems.length : 'нет');
const bb = prof && prof.elems ? (() => {
  const xs = [], ys = [];
  for (const e of prof.elems) {
    for (const q of [e.p1, e.p2]) { if (q) { xs.push(q.x); ys.push(q.y); } }
  }
  return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys), x0: Math.min(...xs) };
})() : null;
check('габарит нарисованного — 10×6', bb && Math.abs(bb.w - 10) < 0.01 && Math.abs(bb.h - 6) < 0.01,
  bb ? `w=${bb.w} h=${bb.h}` : '');

/* =============== 3. применение к операции =============== */
const applied = await page.evaluate(() => window.__viewer.sketchMode.section.apply());
await page.waitForTimeout(400);
check('«Применить к операции» — принято', !!applied, String(applied));
await page.evaluate(() => window.__viewer.sketchMode.applyEdits());
await page.waitForTimeout(900);
const cut = await modelCut(OP);
check('в модели: тип 1 (паз с профилем)', cut && String(cut.ptype) === '1',
  cut ? 'ptype=' + cut.ptype : 'нет записи');
check('в модели: сечение непустое (4 элемента)',
  cut && cut.prof && cut.prof.elems && cut.prof.elems.length === 4,
  cut && cut.prof ? 'элементов: ' + cut.prof.elems.length : 'нет профиля');
check('в модели: ширина/глубина — из габарита',
  cut && Math.abs(cut.w - 10) < 0.05 && Math.abs(cut.d - 6) < 0.05,
  cut ? 'w=' + cut.w + ' d=' + cut.d : '');
const x0 = cut && cut.prof && cut.prof.elems[0] ? cut.prof.elems[0].p1.x : null;
check('в модели: позиция по X сохранена (5…15 мм от траектории)', x0 != null && Math.abs(x0 - 5) < 0.05, 'x0=' + x0);
const ccw = cut && cut.prof ? cut.prof.ccw : null;
/* знак обхода в модели — по грани операции: front="1" → ccw="0", front="0" → ccw="1"
   (эталон Базиса; на верхней грани сечение зеркалится) */
const cutFront = cut && cut.front ? 1 : 0;
const expectCc = cutFront === 1 ? false : true;
check('в модели: знак обхода соответствует грани (front=' + cutFront + ')',
  ccw === expectCc, 'ccw=' + ccw + ' (ожидался ' + expectCc + ')');

/* =============== 4. библиотека профилей =============== */
const libSel = await page.$('.panel[data-pid="sk-section"] select.rcad-sk-profile');
check('в панели сечения есть выбор профиля из библиотеки', !!libSel, '');
if (libSel) {
  const opts = await libSel.evaluate(el => [...el.options].map(o => o.value));
  check('список библиотеки непуст', opts.filter(Boolean).length > 0, opts.join(','));
  await page.selectOption('.panel[data-pid="sk-section"] select.rcad-sk-profile', 'fillet-6');
  await page.waitForTimeout(600);
  const prof2 = await page.evaluate(() => window.__viewer.sketchMode.section.contour());
  check('профиль из библиотеки загружен в редактор (прямая, дуга, прямая)',
    !!(prof2 && prof2.elems && prof2.elems.map(e => e.t).join(',') === 'line,arc,line'),
    prof2 && prof2.elems ? prof2.elems.map(e => e.t).join(',') : 'нет');
  const applied2 = await page.evaluate(() => window.__viewer.sketchMode.section.apply());
  await page.waitForTimeout(400);
  await page.evaluate(() => window.__viewer.sketchMode.applyEdits());
  await page.waitForTimeout(900);
  const cut2 = await modelCut(OP);
  check('в модели: сечение — профиль из библиотеки',
    cut2 && cut2.prof && cut2.prof.elems.map(e => e.t).join(',') === 'line,arc,line',
    cut2 && cut2.prof ? cut2.prof.elems.map(e => e.t).join(',') : 'нет профиля');
  const arc = cut2 && cut2.prof && cut2.prof.elems.find(e => e.t === 'arc');
  check('у дуги библиотечного профиля есть углы a1/a2 (формат XML Базиса)',
    arc && Number.isFinite(Number(arc.a1)) && Number.isFinite(Number(arc.a2)),
    arc ? `a1=${arc.a1} a2=${arc.a2}` : 'нет дуги');
}

/* =============== 5. цель и гашение инструментов =============== */
const target = await paletteState();
check('в цели «Сечение» инструменты геометрии доступны', target.rect === false,
  'rect.disabled=' + target.rect);
check('в цели «Сечение» инструменты детали гасятся',
  target.gaps === true && target.cutout === true,
  `gaps=${target.gaps} cutout=${target.cutout}`);
check('исходное состояние палитры (цель «Деталь») зафиксировано',
  palBase.rect === false, JSON.stringify(palBase));

/* клик по чертежу детали возвращает цель «Деталь».
   Клик должен попасть в CANVAS (поверх холста лежат служебные DOM-блоки —
   панель назначения, кнопки навигации), как в sketch.profile.e2e.mjs. */
const clickDetail = async () => {
  const geo = await page.evaluate(() => {
    const s = window.__viewer.sketchMode.sketch;
    const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  });
  const cands = [
    { x: geo.x0 - 220, y: geo.y0 - 220 },
    { x: geo.x1 + 220, y: geo.y0 - 220 },
    { x: geo.x0 - 220, y: geo.y1 + 220 },
    { x: geo.x1 + 220, y: geo.y1 + 220 }
  ];
  for (const c of cands) {
    const p = await page.evaluate(([x, y]) => window.__viewer.sketchMode.view.project({ x, y }), [c.x, c.y]);
    if (!p || p.x < 5 || p.y < 5 || p.x > 1590 || p.y > 940) continue;
    const tag = await page.evaluate(([px, py]) => {
      const el = document.elementFromPoint(px, py);
      if (!el) return 'null';
      const cls = typeof el.className === 'string' ? el.className : '';
      /* холст ПАНЕЛИ СЕЧЕНИЯ тоже CANVAS — но клик по нему возвращает цель
         «Сечение». Рисующий холст детали лежит вне 2D-оверлея (#skmode). */
      if (el.closest('#skmode')) return 'OVERLAY:' + el.tagName + '.' + cls;
      return el.tagName + '.' + cls;
    }, [p.x, p.y]);
    if (!/^CANVAS/.test(tag)) continue;
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(320);
    const a = await paletteState();
    if (a.gaps === palBase.gaps && a.cutout === palBase.cutout) return { ok: true, tag };
  }
  return { ok: false, tag: 'точка не найдена' };
};
const detailClick = await clickDetail();
const after = await paletteState();
check('клик по чертежу детали возвращает цель «Деталь» (палитра восстановлена)',
  detailClick.ok, `${detailClick.tag}; gaps=${after.gaps} cutout=${after.cutout} (база ${JSON.stringify(palBase)})`);

/* =============== 6. правило стороны =============== */
await page.evaluate(i => window.__viewer.sketchMode.section.open(i), OP);
await page.waitForTimeout(400);
await page.evaluate(() => window.__viewer.sketchMode.setFace(
  (window.__viewer.sketchMode.face() === 'top' ? 'bottom' : 'top')));
await page.waitForTimeout(600);
const ownOnOther = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.section.state();
  return s ? s.own : null;
});
check('на чужой стороне сечение не правится', ownOnOther === false, String(ownOnOther));
const refuse = await page.evaluate(() => {
  const m = window.__viewer.sketchMode;
  const before = JSON.stringify(m.section.contour());
  const ok = m.section.apply();
  return { ok, before };
});
check('«Применить» на чужой стороне отклонено', refuse.ok === false, JSON.stringify(refuse.ok));

/* Известная ошибка 3D-стороны (main.js → showInfo): пока открыт 2D-редактор,
   панель #info снята с DOM, и отложенный пересчёт узла пишет в null. */
const KNOWN_ERR = /Cannot set properties of null \(setting 'innerHTML'\)/;
const realErrors = pageErrors.filter(e => !KNOWN_ERR.test(e || ''));
const knownErrors = pageErrors.length - realErrors.length;
check('без ошибок в консоли', realErrors.length === 0,
  (knownErrors ? 'известных (main.js showInfo): ' + knownErrors + '; ' : '') + realErrors.slice(0, 3).join(' | '));

console.log('\nИТОГО: ' + pass + ' ok, ' + fail + ' FAIL');
await browser.close();
process.exit(fail ? 1 : 0);
