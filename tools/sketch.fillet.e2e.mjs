/**
 * E2E-проверка итераций 33–34:
 *   * сопряжение — панель «Сторона» (внутрь/наружу) и «Только одна дуга»
 *     (БАЗИС §13.3.12): наружное сопряжение даёт дугу с развёрткой > 180°,
 *     в режиме «одна дуга» второй элемент не подрезается;
 *   * перепривязка размеров: после смещения контура размер не исчезает, а
 *     перестраивается по новой геометрии.
 *
 * Запуск:  node tools/sketch.fillet.e2e.mjs
 * (адрес страницы — переменная SKETCH_URL, по умолчанию dev-сервер 5179)
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
void HERE;
const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
const URL_ = process.env.SKETCH_URL
  || 'http://localhost:5179/?sample=MEBCOM1245.model.xml&sketch=577&face=top';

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

async function openSketch() {
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => pageErrors.push((e.stack || e.message || '').split('\n').slice(0, 4).join(' | ')));
  await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__viewer && window.__viewer.sketchMode, null, { timeout: 90000 });
  await page.waitForTimeout(700);
  await page.evaluate(() => window.__viewer.sketchMode.view.fitAll());
  await page.waitForTimeout(250);
  return page;
}

/** Состояние скетча: сущности с координатами концов + размеры. */
const state = page => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  const TAU = Math.PI * 2;
  return {
    ents: s.entities.map(e => {
      const c = e.c != null ? pts.get(e.c) : null;
      const p1 = e.p1 != null ? pts.get(e.p1) : null;
      const p2 = e.p2 != null ? pts.get(e.p2) : null;
      let sweep = null;
      if (e.type === 'arc' && c && p1 && p2) {
        const a1 = Math.atan2(p1.y - c.y, p1.x - c.x);
        const a2 = Math.atan2(p2.y - c.y, p2.x - c.x);
        let d = a2 - a1;
        if (e.dir) { while (d <= 0) d += TAU; } else { while (d >= 0) d -= TAU; }
        sweep = d;
      }
      return {
        id: e.id, type: e.type, sweep,
        loop: e.meta && e.meta.loop != null ? e.meta.loop : null,
        p1, p2, c, r: e.r
      };
    }),
    dims: (s.dims || []).map(d => ({
      id: d.id, type: d.type, p1: d.p1, p2: d.p2, value: d.value,
      text: d.text, measured: d.measured
    }))
  };
});

const proj = (page, x, y) => page.evaluate(([x, y]) => {
  const p = window.__viewer.sketchMode.view.project({ x, y });
  return { x: p.x, y: p.y };
}, [x, y]);
const clickM = async (page, x, y) => {
  const p = await proj(page, x, y);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(110);
};
const moveM = async (page, x, y) => {
  const p = await proj(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.waitForTimeout(90);
};
const pickTool = async (page, id) => {
  await page.click(`.sk2d-tb button[data-id="${id}"]`);
  await page.waitForTimeout(120);
};
/** Значение поля параметра по ключу (cmdbar помечает поля data-key). */
const fieldValue = (page, key) => page.evaluate(([key]) => {
  const f = document.querySelector(`.rcad-cmd-field[data-key="${key}"]`);
  if (!f) return null;
  const el = f.querySelector('input, select');
  return el ? el.value : null;
}, [key]);
/** Выбрать вариант в выпадающем списке поля. */
const setSelect = async (page, key, value) => {
  await page.selectOption(`.rcad-cmd-field[data-key="${key}"] select`, value);
  await page.waitForTimeout(140);
};
/** Ввести число в текстовое поле параметра и подтвердить Enter. */
const setField = async (page, key, v) => {
  const sel = `.rcad-cmd-field[data-key="${key}"] input`;
  await page.fill(sel, String(v));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(220);
};
const partBox = page => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const ids = new Set();
  for (const e of s.entities) if (e.meta && e.meta.loop === 0) for (const v of [e.p1, e.p2, e.c]) if (v != null) ids.add(v);
  const ps = s.points.filter(p => ids.has(p.id));
  const xs = ps.map(p => p.x), ys = ps.map(p => p.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
});

/** Отрезок (FX,FY)→(FX+len,FY) свободным инструментом; возвращает id. */
async function freeLine(page, FX, FY, len = 200) {
  await pickTool(page, 'line');
  await clickM(page, FX, FY);
  await clickM(page, FX + len, FY);
  return page.evaluate(([FX, FY]) => {
    const s = window.__viewer.sketchMode.sketch;
    const pts = new Map(s.points.map(p => [p.id, p]));
    let best = null, bd = Infinity;
    for (const e of s.entities) {
      if (e.type !== 'line') continue;
      const p = pts.get(e.p1);
      if (!p) continue;
      const d = Math.hypot(p.x - FX, p.y - FY);
      if (d < bd) { bd = d; best = e; }
    }
    return bd < 5 ? best.id : null;
  }, [FX, FY]);
}

/** Вертикальный отрезок (FX,FY)→(FX,FY+len); возвращает id. */
async function freeVLine(page, FX, FY, len = 200) {
  await pickTool(page, 'line');
  await clickM(page, FX, FY);
  await clickM(page, FX, FY + len);
  return page.evaluate(([FX, FY]) => {
    const s = window.__viewer.sketchMode.sketch;
    const pts = new Map(s.points.map(p => [p.id, p]));
    let best = null, bd = Infinity;
    for (const e of s.entities) {
      if (e.type !== 'line') continue;
      const p = pts.get(e.p1);
      if (!p) continue;
      const d = Math.hypot(p.x - FX, p.y - FY);
      if (d < bd) { bd = d; best = e; }
    }
    return bd < 5 ? best.id : null;
  }, [FX, FY]);
}

/* ============ 1. панель сопряжения: сторона и режим ============ */

async function scenarioPanel() {
  const page = await openSketch();
  const geo = await partBox(page);
  const FX = geo.x0 - 800, FY = geo.y0 + 100;
  await freeLine(page, FX, FY);
  await freeVLine(page, FX + 200, FY);
  await pickTool(page, 'fillet');
  // выбираем оба элемента: горизонтальный (клик по середине) и вертикальный
  await clickM(page, FX + 100, FY);
  await clickM(page, FX + 200, FY + 100);

  const keys = await page.evaluate(() => [...document.querySelectorAll('.rcad-cmd-field')]
    .map(f => f.dataset.key));
  check('панель сопряжения: есть поля R, Сторона и Режим',
    keys.includes('R') && keys.includes('side') && keys.includes('mode'),
    'поля: ' + keys.join(','));
  check('панель сопряжения: R — первое поле (общий селектор параметра)',
    keys[0] === 'R', 'первое: ' + keys[0]);
  check('панель сопряжения: сторона по умолчанию «внутрь»',
    (await fieldValue(page, 'side')) === 'in', String(await fieldValue(page, 'side')));
  check('панель сопряжения: режим по умолчанию «оба элемента»',
    (await fieldValue(page, 'mode')) === 'both', String(await fieldValue(page, 'mode')));
  await page.close();
}

/* ============ 2. сторона «наружу» — дуга с развёрткой > 180° ============ */

async function scenarioSide() {
  const page = await openSketch();
  const geo = await partBox(page);
  const FX = geo.x0 - 800, FY = geo.y0 + 100;
  await freeLine(page, FX, FY);
  await freeVLine(page, FX + 200, FY);
  await pickTool(page, 'fillet');
  await clickM(page, FX + 100, FY);
  await clickM(page, FX + 200, FY + 100);
  await setSelect(page, 'side', 'out');
  await setField(page, 'R', 20);

  let st = await state(page);
  const arcs = st.ents.filter(e => e.type === 'arc');
  check('сопряжение «наружу»: дуга построена', arcs.length === 1, 'дуг: ' + arcs.length);
  const sweep = arcs[0] ? Math.abs(arcs[0].sweep) : 0;
  check('сопряжение «наружу»: развёртка дуги > 180°',
    sweep > Math.PI + 0.01, (sweep * 180 / Math.PI).toFixed(1) + '°');

  // «внутрь» — короткая дуга
  const page2 = await openSketch();
  const geo2 = await partBox(page2);
  const GX = geo2.x0 - 800, GY = geo2.y0 + 100;
  await freeLine(page2, GX, GY);
  await freeVLine(page2, GX + 200, GY);
  await pickTool(page2, 'fillet');
  await clickM(page2, GX + 100, GY);
  await clickM(page2, GX + 200, GY + 100);
  await setField(page2, 'R', 20);
  const st2 = await state(page2);
  const arcs2 = st2.ents.filter(e => e.type === 'arc');
  const sweep2 = arcs2[0] ? Math.abs(arcs2[0].sweep) : 0;
  check('сопряжение «внутрь»: развёртка дуги ≤ 180°',
    arcs2.length === 1 && sweep2 <= Math.PI + 0.01,
    arcs2.length ? (sweep2 * 180 / Math.PI).toFixed(1) + '°' : 'дуг нет');
  await page.close();
  await page2.close();
}

/* ============ 3. режим «только одна дуга» ============ */

async function scenarioOneArc() {
  const page = await openSketch();
  const geo = await partBox(page);
  const FX = geo.x0 - 800, FY = geo.y0 + 100;
  const hId = await freeLine(page, FX, FY);
  const vId = await freeVLine(page, FX + 200, FY);
  const before = await state(page);
  const hBefore = before.ents.find(e => e.id === hId);
  const vBefore = before.ents.find(e => e.id === vId);

  await pickTool(page, 'fillet');
  await clickM(page, FX + 100, FY);
  await clickM(page, FX + 200, FY + 100);
  await setSelect(page, 'mode', 'one');
  const which = await fieldValue(page, 'which');
  check('панель сопряжения: в режиме «одна дуга» появляется выбор элемента',
    which === 'a', String(which));
  await setSelect(page, 'which', 'b');
  await setField(page, 'R', 20);

  const after = await state(page);
  const hAfter = after.ents.find(e => e.id === hId);
  const vAfter = after.ents.find(e => e.id === vId);
  check('«одна дуга»: выбранный (второй) элемент удалён', !vAfter, String(vAfter && vAfter.id));
  check('«одна дуга»: невыбранный (первый) элемент остался и не подрезан',
    !!hAfter && !!hBefore
    && Math.abs(hAfter.p1.x - hBefore.p1.x) < 0.01
    && Math.abs(hAfter.p2.x - hBefore.p2.x) < 0.01,
    hAfter && hBefore ? `p1 ${hAfter.p1.x.toFixed(1)}/${hBefore.p1.x.toFixed(1)}` : 'нет');
  check('«одна дуга»: дуга построена',
    after.ents.filter(e => e.type === 'arc').length === 1,
    'дуг: ' + after.ents.filter(e => e.type === 'arc').length);
  await page.close();
}

/* ============ 4. перепривязка размеров после смещения ============ */

/** Самое длинное ребро контура детали (loop 0) — его концы и середина. */
const partEdge = page => page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const pts = new Map(s.points.map(p => [p.id, p]));
  let best = null;
  for (const e of s.entities) {
    if (e.type !== 'line' || !e.meta || e.meta.loop !== 0) continue;
    const a = pts.get(e.p1), b = pts.get(e.p2);
    if (!a || !b) continue;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (!best || len > best.len) best = { len, a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } };
  }
  return best;
});

async function scenarioRebind() {
  const page = await openSketch();
  const edge = await partEdge(page);
  check('контур детали: найдено ребро для смещения', !!edge, edge ? `L=${edge.len.toFixed(0)}` : 'нет');

  // размер между концами самого длинного ребра контура
  await pickTool(page, 'dim');
  // Варианты размера собраны в общем dropdown тулбара (P1-2), а не в старом
  // поле панели «Тип».
  await page.click('.sk2d-tb button[data-id="dimVariants"]');
  await page.locator('.tmenu-item').filter({ hasText: 'Параллельный размер' }).click();
  await clickM(page, edge.a.x, edge.a.y);
  await clickM(page, edge.b.x, edge.b.y);
  await clickM(page, (edge.a.x + edge.b.x) / 2, edge.a.y - 120);
  let st = await state(page);
  check('размер: создан на контуре детали', st.dims.length >= 1, 'размеров: ' + st.dims.length);
  const dimBefore = st.dims[st.dims.length - 1];
  const valBefore = dimBefore ? dimBefore.measured : null;
  check('размер: измеряет длину ребра',
    valBefore != null && Math.abs(valBefore - edge.len) < 1,
    `измерено ${valBefore}, ребро ${edge.len.toFixed(1)}`);

  // смещение контура внутрь на 10 мм — геометрия пересоздаётся
  const midX = (edge.a.x + edge.b.x) / 2, midY = (edge.a.y + edge.b.y) / 2;
  await pickTool(page, 'offset');
  await clickM(page, midX, midY);             // выбрать контур
  const hasDist = await page.evaluate(() => !!document.querySelector('.rcad-cmd-field[data-key="dist"]'));
  check('смещение: панель параметров (Dl) появилась', hasDist, String(hasDist));
  if (hasDist) {
    await moveM(page, midX, midY + 200);      // сторона смещения — внутрь
    await setField(page, 'dist', 10);
    await clickM(page, midX, midY + 200);     // построить
  }
  await page.waitForTimeout(300);

  st = await state(page);
  check('размеры: после смещения размер НЕ исчез', st.dims.length >= 1, 'размеров: ' + st.dims.length);
  const dimAfter = st.dims[st.dims.length - 1];
  const valAfter = dimAfter ? dimAfter.measured : null;
  check('размеры: размер перестроился под новую геометрию',
    valAfter != null && valBefore != null && Math.abs(valAfter - valBefore) > 5
    && Math.abs(valAfter - valBefore) < 40,
    `было ${valBefore}, стало ${valAfter}`);
  await page.close();
}

/* ============ прогон ============ */

await scenarioPanel();
await scenarioSide();
await scenarioOneArc();
await scenarioRebind();

check('страница без ошибок JS', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await browser.close();
console.log(`\nитого: ${pass} ok, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
