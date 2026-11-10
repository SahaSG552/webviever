/**
 * E2E-проверка итерации 47 — «паз с профилем»: нарисованное сечение.
 *
 *   1. траектория → прямой паз (операция детали);
 *   2. нарисованный замкнутый контур → СЕЧЕНИЕ операции (паз с профилем);
 *   3. траектория операции сечением не затирается, у сечения свой мир;
 *   4. панель «Сущности»: поле «Профиль» (библиотека), w/d только читаемые;
 *   5. «Сохранить в библиотеку» — сечение попадает в localStorage и опознаётся;
 *   6. выбор профиля из библиотеки перестраивает сечение;
 *   7. «Применить» — в модели ptype 1 с нужным сечением и траекторией.
 *
 * Запуск:  node tools/sketch.profile.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { existsSync, readFileSync } from 'node:fs';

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

const proj = (x, y) => page.evaluate(([x, y]) => window.__viewer.sketchMode.view.project({ x, y }), [x, y]);
/* клик должен попадать в холст: поверх него лежат служебные DOM-блоки
   (панель назначения, кнопки навигации) — они перехватывают события мыши */
const atPoint = (px, py) => page.evaluate(([px, py]) => {
  const el = document.elementFromPoint(px, py);
  return el ? el.tagName + '.' + (typeof el.className === 'string' ? el.className : '') : 'null';
}, [px, py]);
const clickM = async (x, y) => {
  const p = await proj(x, y);
  const tag = await atPoint(p.x, p.y);
  if (!/^CANVAS/.test(tag)) throw new Error(`клик (${x.toFixed(1)},${y.toFixed(1)}) перекрыт: ${tag}`);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(160);
};
const rightM = async (x, y) => {
  const p = await proj(x, y);
  const tag = await atPoint(p.x, p.y);
  if (!/^CANVAS/.test(tag)) throw new Error(`ПКМ (${x.toFixed(1)},${y.toFixed(1)}) перекрыт: ${tag}`);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForTimeout(350);
};
const pickTool = async id => {
  await page.click(`.rcad-palette button[data-id="${id}"]`);
  await page.waitForTimeout(220);
};
const clearSel = () => page.evaluate(() => window.__viewer.sketchMode.setSelection([]));
const activeOp = () => page.evaluate(() => window.__viewer.sketchMode.activeOp());
const activeEntity = () => page.evaluate(() => window.__viewer.sketchMode.activeEntity());
const selection = () => page.evaluate(() => window.__viewer.sketchMode.selection);

/* узел детали в модели (uid 577) — его панель с операциями */
const panelOf = (idx = null) => page.evaluate(i => {
  const model = window.__viewer.model;
  const walk = n => {
    if (!n) return null;
    if (String(n.uid) === '577') return n;
    for (const c of (n.children || [])) { const r = walk(c); if (r) return r; }
    return null;
  };
  const n = walk(model && model.root);
  const cuts = (n && n.panel && n.panel.cuts) || [];
  return { cuts: cuts.length, cut: i == null ? null : (cuts[i] || null) };
}, idx);

/* ── кадр: пустое место и масштаб ─────────────────────────────────────────────
   Шаг сечения должен быть заметно больше радиуса привязки (8 px): иначе
   соседние вершины сечения слипаются в одну точку и контур рвётся.
   Поэтому масштабируем так, чтобы 1 мм ≈ 3.5 px. */
const pxPerMm = async () => {
  const a = await proj(0, 0);
  const b = await proj(100, 0);
  return Math.hypot(b.x - a.x, b.y - a.y) / 100;
};
for (let i = 0; i < 5; i++) {
  const cur = await pxPerMm();
  if (!cur || Math.abs(cur - 3.5) / 3.5 < 0.03) break;
  /* view.zoom(f): f > 1 — ОТДАЛИТЬ, f < 1 — приблизить */
  await page.evaluate(f => window.__viewer.sketchMode.view.zoom(f), cur / 3.5);
  await page.waitForTimeout(120);
}
const SCALE = await pxPerMm();
const geo = await page.evaluate(() => {
  const s = window.__viewer.sketchMode.sketch;
  const xs = s.points.map(p => p.x), ys = s.points.map(p => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys) };
});
const st = await page.evaluate(() => window.__viewer.sketchMode.view.state());
/* центр кадра — в пустое место слева от детали */
const target = { x: geo.x0 - 220, y: geo.y0 + 220 };
await page.evaluate(([dx, dy]) => window.__viewer.sketchMode.view.pan(dx, dy),
  [-(target.x - st.cx) * SCALE, (target.y - st.cy) * SCALE]);
await page.waitForTimeout(250);
const B = await page.evaluate(() => window.__viewer.sketchMode.view.bounds());
check('кадр: масштаб достаточен для точного сечения', SCALE > 2.5, `px/мм=${SCALE.toFixed(2)}`);

const TR = { x: B.left + 40, y: B.bottom + 40 };          // траектория операции
/* сечение — ниже верхней границы: над кадром лежит панель назначения сущности */
const SEC = { x: B.left + 40, y: B.top - 80 };
/* сечение — пятиугольник «прямоугольник со скошенным углом»: не квадрат,
   значит профиль нестандартный (прямоугольник у Базиса — обычный паз) */
const SEC_PTS = [
  { x: SEC.x, y: SEC.y },
  { x: SEC.x + 48, y: SEC.y },
  { x: SEC.x + 48, y: SEC.y + 12 },
  { x: SEC.x + 24, y: SEC.y + 12 },
  { x: SEC.x + 24, y: SEC.y + 6 }
];
const SEC_W = 48, SEC_D = 12;

/* =============== 1. траектория → прямой паз =============== */
await pickTool('line');
await clickM(TR.x, TR.y);
await clickM(TR.x + 150, TR.y);
await pickTool('line');
await clickM(TR.x + 150, TR.y);
await clickM(TR.x + 150, TR.y + 150);
await page.waitForTimeout(250);
await clearSel();

await pickTool('assign');
await clickM(TR.x + 75, TR.y);
await page.waitForTimeout(350);
const variants = await page.evaluate(() => [...document.querySelectorAll('.rcad-skopt-btn')].map(b => b.textContent.trim()));
check('назначение: для траектории доступен прямой паз',
  variants.includes('Прямой паз') && !variants.includes('Выборка'), JSON.stringify(variants));
await page.click('.rcad-skopt-btn:has-text("Прямой паз")').catch(async () => {
  const btns = await page.$$('.rcad-skopt-btn');
  for (const b of btns) {
    if ((await b.textContent()).trim() === 'Прямой паз') { await b.click(); break; }
  }
});
await page.waitForTimeout(300);
const before = await panelOf();
const inputs = await page.$$('.rcad-cmd-in');
check('назначение: у паза поля ширины и глубины', inputs.length >= 2, String(inputs.length));
await inputs[0].fill('6');
await inputs[1].fill('8');
await inputs[0].press('Enter');
await page.waitForTimeout(450);
const after = await panelOf();
check('паз: запись добавлена в panel.cuts', after.cuts === before.cuts + 1, `${before.cuts} → ${after.cuts}`);
const CUT = after.cuts - 1;
const slot = (await panelOf(CUT)).cut;
check('паз: ptype 3 (прямой паз по траектории)',
  slot && String(slot.ptype) === '3' && slot.traj && slot.traj.elems.length === 2,
  slot ? `ptype=${slot.ptype} траектория=${slot.traj ? slot.traj.elems.length : 0}` : 'нет записи');
check('паз: операция стала активной сущностью', await activeEntity() === 'cut:' + CUT,
  await activeEntity());

/* =============== 2. нарисованное сечение → паз с профилем =============== */
await pickTool('line');
for (let i = 0; i < SEC_PTS.length; i++) {
  const a = SEC_PTS[i];
  const b = SEC_PTS[(i + 1) % SEC_PTS.length];
  await clickM(a.x, a.y);
  await clickM(b.x, b.y);
}
await page.waitForTimeout(300);
await clearSel();

/* клик по отрезку сечения выбирает ВЕСЬ замкнутый контур (цепь по вершине) */
await pickTool('select');
await clickM(SEC_PTS[0].x + 16, SEC_PTS[0].y);
await page.waitForTimeout(250);
const sel = await selection();
check('сечение: клик по отрезку выбрал весь замкнутый контур', sel.length === 5, `выбрано: ${sel.length}`);
check('сечение: выделение свободной геометрии не отняло активную операцию',
  await activeEntity() === 'cut:' + CUT, await activeEntity());

/* контекстное меню операции: «Изменить сущность: Паз с профилем» */
await rightM(TR.x + 75, TR.y);
const menu = await page.evaluate(() => {
  const m = document.querySelector('.rcad-ctxmenu');
  if (!m) return null;
  return [...m.querySelectorAll('.rcad-ctxmenu-item')].map(b => ({ text: b.textContent.trim(), disabled: !!b.disabled }));
});
const profItem = (menu || []).find(i => i.text.includes('Паз с профилем'));
check('контекстное меню: есть пункт «Изменить сущность: Паз с профилем»', !!profItem,
  JSON.stringify((menu || []).map(i => i.text)));
check('контекстное меню: пункт активен (контур сечения выделен)', !!profItem && !profItem.disabled,
  profItem ? `disabled=${profItem.disabled}` : 'нет пункта');

await page.click('.rcad-ctxmenu-item:has-text("Паз с профилем")').catch(async () => {
  const btns = await page.$$('.rcad-ctxmenu-item');
  for (const b of btns) {
    if ((await b.textContent()).includes('Паз с профилем')) { await b.click(); break; }
  }
});
await page.waitForTimeout(500);

const op = await activeOp();
check('назначение сечения: вид операции — паз с профилем', op && op.kind === 'profileGroove',
  op ? op.kind : 'нет операции');
check('назначение сечения: в параметрах есть выбор профиля, w/d и грань',
  op && op.fields.map(f => f.key).join(',') === 'profile,w,d,side',
  op ? op.fields.map(f => f.key).join(',') : '');
check('назначение сечения: сечение операции — нарисованный контур (5 отрезков)',
  op && op.profile && op.profile.length === 5 && op.profile.every(e => e.t === 'line'),
  op && op.profile ? op.profile.map(e => e.t).join(',') : 'нет сечения');
const wf = op && op.fields.find(f => f.key === 'w');
const df = op && op.fields.find(f => f.key === 'd');
check('назначение сечения: ширина/глубина — из габарита сечения, только читаемые',
  wf && df && wf.readonly === true && df.readonly === true
    && Math.abs(wf.value - SEC_W) < 0.01 && Math.abs(df.value - SEC_D) < 0.01,
  wf && df ? `w=${wf.value} d=${df.value} readonly=${wf.readonly}` : '');

/* роли и миры: сечение — своя роль и свой мир, траектория не задела */
const roles = await page.evaluate(() => window.__viewer.sketchMode.sketch.entities
  .filter(e => e.meta && e.meta.role)
  .map(e => ({ role: e.meta.role, idx: e.meta.idx, kind: e.meta.kind })));
check('назначение сечения: у траектории роль «cut», у сечения — «profile»',
  roles.filter(r => r.role === 'cut' && r.idx === CUT).length === 2
  && roles.filter(r => r.role === 'profile' && r.idx === CUT).length === 5,
  JSON.stringify(roles.filter(r => r.idx === CUT)));
const worlds = await page.evaluate(() => {
  const w = window.__viewer.sketchMode.pointWorlds();
  const out = new Set();
  for (const v of Object.values(w || {})) {
    if (typeof v === 'string') out.add(v);
    else if (Array.isArray(v)) for (const x of v) out.add(x);
    else if (v && typeof v.forEach === 'function') v.forEach(x => out.add(x));
  }
  return [...out];
});
check('назначение сечения: у сечения отдельный мир (cut:N:prof)',
  worlds.includes('cut:' + CUT + ':prof'), JSON.stringify(worlds));

/* =============== 3. «Применить» — сечение в модели =============== */
await page.evaluate(() => window.__viewer.sketchMode.applyEdits());
await page.waitForTimeout(700);
const c1 = (await panelOf(CUT)).cut;
check('«Применить»: тип 1 (паз с профилем)', c1 && String(c1.ptype) === '1',
  c1 ? `ptype=${c1.ptype}` : 'нет записи');
check('«Применить»: сечение — нарисованный контур (5 отрезков)',
  c1 && c1.prof && c1.prof.elems && c1.prof.elems.length === 5
    && c1.prof.elems.every(e => e.t === 'line'),
  c1 && c1.prof ? c1.prof.elems.map(e => e.t).join(',') : 'нет профиля');
check('«Применить»: траектория операции не затирана сечением',
  c1 && c1.traj && c1.traj.elems.length === 2,
  c1 && c1.traj ? `отрезков: ${c1.traj.elems.length}` : 'нет траектории');
check('«Применить»: ширина/глубина — из габарита нарисованного сечения',
  c1 && Math.abs(c1.w - SEC_W) < 0.01 && Math.abs(c1.d - SEC_D) < 0.01,
  c1 ? `w=${c1.w} d=${c1.d}` : '');

/* =============== 4. панель «Сущности»: поле «Профиль» =============== */
const openEntities = async () => {
  const visible = await page.isVisible('.panel[data-pid="sk-entities"]').catch(() => false);
  if (!visible) {
    await page.click('.rcad-palette button[data-id="entities"]');
    await page.waitForTimeout(450);
  }
};
await openEntities();
const profileSelect = async () => {
  const sels = await page.$$('.panel[data-pid="sk-entities"] select.rcad-tree-field');
  for (const s of sels) {
    const vals = await s.evaluate(el => [...el.options].map(o => o.value));
    if (vals.includes('rect-10x10')) return s;
  }
  return null;
};
let profSel = await profileSelect();
check('панель «Сущности»: поле «Профиль» со списком библиотеки', !!profSel,
  `select'ов: ${(await page.$$('.panel[data-pid="sk-entities"] select.rcad-tree-field')).length}`);
if (profSel) {
  const opts = await profSel.evaluate(el => [...el.options].map(o => o.value));
  const val = await profSel.evaluate(el => el.value);
  check('панель «Сущности»: в списке 7 встроенных профилей',
    opts.filter(o => /^(rect|fillet|chamfer|corner)-/.test(o)).length === 7, opts.join(','));
  check('панель «Сущности»: нарисованное сечение ещё не опознано (значение пустое)', val === '',
    `value=${val}`);
}

/* =============== 5. «Сохранить в библиотеку» =============== */
await page.click('.panel[data-pid="sk-entities"] button.rcad-tree-btn:has-text("Сохранить в библиотеку")')
  .catch(() => {});
await page.waitForTimeout(400);
const nameInput = await page.$('input.rcad-dim-edit');
check('кнопка «Сохранить в библиотеку»: имя спрашивается на холсте', !!nameInput, '');
if (nameInput) {
  await nameInput.fill('Профиль E2E');
  await nameInput.press('Enter');
  await page.waitForTimeout(500);
}
const lib = await page.evaluate(() => {
  try { return JSON.parse(localStorage.getItem('bazis-sketch-profiles/v1') || 'null'); } catch { return null; }
});
const libRec = lib && (lib.profiles || []).find(p => p.name === 'Профиль E2E');
check('библиотека: сечение сохранено в localStorage',
  !!libRec && libRec.prof && libRec.prof.elems.length === 5 && libRec.source === 'user',
  libRec ? `элементов: ${libRec.prof.elems.length} source=${libRec.source}` : JSON.stringify(lib));

/* сохранённое сечение опознаётся — поле «Профиль» показывает его */
profSel = await profileSelect();
if (profSel) {
  const opts = await profSel.evaluate(el => [...el.options].map(o => o.value));
  const val = await profSel.evaluate(el => el.value);
  check('панель «Сущности»: сохранённый профиль в списке и выбран',
    !!libRec && opts.includes(libRec.id) && val === libRec.id,
    `value=${val} id=${libRec ? libRec.id : ''}`);
} else {
  check('панель «Сущности»: сохранённый профиль в списке и выбран', false, 'поля «Профиль» нет');
}

/* =============== 6. выбор профиля из библиотеки =============== */
if (profSel) {
  await profSel.selectOption('fillet-6');
  await page.waitForTimeout(500);
}
const op2 = await activeOp();
check('выбор профиля: сечение перестроено по библиотеке (прямая, дуга, прямая)',
  op2 && op2.profile && op2.profile.map(e => e.t).join(',') === 'line,arc,line',
  op2 && op2.profile ? op2.profile.map(e => e.t).join(',') : 'нет сечения');
const w2 = op2 && op2.fields.find(f => f.key === 'w');
const d2 = op2 && op2.fields.find(f => f.key === 'd');
check('выбор профиля: ширина/глубина — из габарита профиля (6×6)',
  w2 && d2 && Math.abs(w2.value - 6) < 1e-6 && Math.abs(d2.value - 6) < 1e-6,
  w2 && d2 ? `w=${w2.value} d=${d2.value}` : '');

/* =============== 7. «Применить» — в модели профиль из библиотеки =============== */
await page.evaluate(() => window.__viewer.sketchMode.applyEdits());
await page.waitForTimeout(700);
const c2 = (await panelOf(CUT)).cut;
check('«Применить»: тип 1 сохранён', c2 && String(c2.ptype) === '1', c2 ? `ptype=${c2.ptype}` : '');
check('«Применить»: сечение — профиль из библиотеки (прямая, дуга, прямая)',
  c2 && c2.prof && c2.prof.elems.map(e => e.t).join(',') === 'line,arc,line',
  c2 && c2.prof ? c2.prof.elems.map(e => e.t).join(',') : 'нет профиля');
const arc = c2 && c2.prof && c2.prof.elems.find(e => e.t === 'arc');
check('«Применить»: у дуги есть углы a1/a2 (формат XML Базиса)',
  arc && arc.a1 !== undefined && arc.a2 !== undefined && Number.isFinite(Number(arc.a1)),
  arc ? `a1=${arc.a1} a2=${arc.a2} r=${arc.r}` : 'нет дуги');
check('«Применить»: траектория операции на месте',
  c2 && c2.traj && c2.traj.elems.length === 2,
  c2 && c2.traj ? `отрезков: ${c2.traj.elems.length}` : 'нет траектории');
check('«Применить»: ширина/глубина — 6×6',
  c2 && Math.abs(c2.w - 6) < 1e-6 && Math.abs(c2.d - 6) < 1e-6, c2 ? `w=${c2.w} d=${c2.d}` : '');

/* =============== 8. библиотека профилей: управление записями =============== */
const ENT = '.panel[data-pid="sk-entities"]';
const libRows = async () => page.evaluate(sel => {
  return [...document.querySelectorAll(sel + ' .rcad-tree-item')].map(r => ({
    label: (r.querySelector('.rcad-tree-label') || {}).textContent || '',
    buttons: [...r.querySelectorAll('button.rcad-tree-btn')].map(b => b.textContent.trim())
  }));
}, ENT);
const libRow = name => libRows().then(rows => rows.find(r => r.label === name) || null);
const libState = () => page.evaluate(() => {
  try { return JSON.parse(localStorage.getItem('bazis-sketch-profiles/v1') || 'null'); }
  catch { return null; }
});
const libNames = st => (st && st.profiles ? st.profiles.map(p => p.name) : []);

check('панель «Сущности»: блок «Библиотека профилей» есть',
  (await libRows()).some(r => r.label === 'Библиотека профилей'),
  JSON.stringify((await libRows()).map(r => r.label)));

/* — переименование — */
const RENAMED = 'Профиль E2E (переименован)';
const rowBefore = await libRow('Профиль E2E');
check('библиотека: у пользовательского профиля кнопки правки и удаления',
  !!rowBefore && rowBefore.buttons.length === 2, JSON.stringify(rowBefore));
if (rowBefore) {
  const row = page.locator(ENT + ' .rcad-tree-item')
    .filter({ has: page.locator('.rcad-tree-label', { hasText: 'Профиль E2E' }) }).last();
  await row.locator('button.rcad-tree-btn').nth(0).click();
  await page.waitForTimeout(250);
  /* поле имени лежит в строке действий: после правки метка заменена полем,
     поэтому ищем поле напрямую, а не по строке с прежним именем */
  const inp = page.locator(ENT + ' .rcad-tree-actions input.rcad-tree-field');
  check('переименование: в строке появилось поле имени', await inp.count() === 1, '');
  if (await inp.count() === 1) {
    await inp.fill(RENAMED);
    await inp.press('Enter');
    await page.waitForTimeout(500);
  }
  const st = await libState();
  check('переименование: имя записи в библиотеке изменено',
    libNames(st).includes(RENAMED) && !libNames(st).includes('Профиль E2E'),
    JSON.stringify(libNames(st)));
  const rowAfter = await libRow(RENAMED);
  check('переименование: новое имя видно в панели', !!rowAfter, JSON.stringify(rowAfter));
}

/* — выгрузка библиотеки — */
let dlPath = null;
try {
  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    page.click(ENT + ' button.rcad-tree-btn:has-text("Экспорт")')
  ]);
  dlPath = await dl.path();
  const snap = JSON.parse(readFileSync(dlPath, 'utf8'));
  check('экспорт: файл предложен bazis-sketch-profiles.json',
    dl.suggestedFilename() === 'bazis-sketch-profiles.json', dl.suggestedFilename());
  check('экспорт: снимок — версия 1 с пользовательскими профилями',
    snap && snap.v === 1 && Array.isArray(snap.profiles) && snap.profiles.some(p => p.name === RENAMED),
    JSON.stringify(snap && snap.profiles ? snap.profiles.map(p => p.name) : snap));
} catch (e) {
  check('экспорт: файл предложен bazis-sketch-profiles.json', false, String(e).slice(0, 120));
}

/* — удаление (два шага) — */
const delRow = page.locator(ENT + ' .rcad-tree-item')
  .filter({ has: page.locator('.rcad-tree-label', { hasText: RENAMED }) }).last();
if (await delRow.count() === 1) {
  const del = delRow.locator('button.rcad-tree-btn').nth(1);
  await del.click();
  await page.waitForTimeout(250);
  const armed = (await del.textContent()).trim();
  check('удаление: первый клик только спрашивает подтверждение', armed === 'Удалить?', armed);
  await del.click();
  await page.waitForTimeout(500);
  const st = await libState();
  check('удаление: запись убрана из библиотеки', !libNames(st).includes(RENAMED), JSON.stringify(libNames(st)));
  check('удаление: строка профиля исчезла из панели', !(await libRow(RENAMED)), '');
} else {
  check('удаление: строка профиля найдена в панели', false, 'строки нет');
}

/* — загрузка библиотеки — */
if (dlPath) {
  try {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.click(ENT + ' button.rcad-tree-btn:has-text("Импорт")')
    ]);
    await chooser.setFiles(dlPath);
    await page.waitForTimeout(700);
    const st = await libState();
    check('импорт: профиль вернулся в библиотеку', libNames(st).includes(RENAMED), JSON.stringify(libNames(st)));
    check('импорт: дублей не появилось',
      libNames(st).filter(n => n === RENAMED).length === 1, JSON.stringify(libNames(st)));
  } catch (e) {
    check('импорт: профиль вернулся в библиотеку', false, String(e).slice(0, 120));
  }
}

/* Известная ошибка 3D-стороны (main.js → showInfo): пока открыт 2D-редактор,
   панель #info снята с DOM, и отложенный пересчёт узла пишет в null. */
const KNOWN_ERR = /Cannot set properties of null \(setting 'innerHTML'\)/;
const realErrors = pageErrors.filter(e => !KNOWN_ERR.test(e || ''));
const knownErrors = pageErrors.length - realErrors.length;
check('нет ошибок страницы', realErrors.length === 0,
  (knownErrors ? 'известных (main.js showInfo): ' + knownErrors + '; ' : '') + realErrors.slice(0, 2).join(' | '));

await browser.close();
console.log('\nИТОГО: ' + pass + ' ok, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
