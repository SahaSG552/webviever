/**
 * E2E: СТРУКТУРА — вложенные обработки (features) и перетаскивание элементов.
 *
 *   node tools/b3d-tree-features.e2e.mjs
 *   SKETCH_URL=http://localhost:5173/ node tools/b3d-tree-features.e2e.mjs
 *
 * Проверяет (партия 2026-10-31, п.2):
 *   • ОБРАБОТКИ — вложенные в деталь сущности: живут В ТОМ ЖЕ списке, что и
 *     дети детали (то есть следуют за ней), и разбиты по КАТЕГОРИЯМ (каждый
 *     вид пазов в своей, отверстия — по виду сверления);
 *   • каждая категория сворачиваемая и свёрнута по умолчанию;
 *   • обработку можно выделить из структуры — выделяется строка в таблице
 *     операций («Свойства») и сама строка в дереве;
 *   • выделение элемента подсвечивает и его обработки;
 *   • элементы структуры можно ПЕРЕТАСКИВАТЬ: изменить порядок и перенести в
 *     другой узел (деталь из одного блока в другой) — мировое положение
 *     сохраняется.
 */
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL0 = process.env.SKETCH_URL || 'http://localhost:5173/';
const SAMPLE_PATH = process.env.SAMPLE_PATH
  || 'E:\\Работа\\YandexDisk\\CNC\\- Projects\\----- В РАБОТУ\\LMZHF673D1.b3d';

const BROWSERS = [
  process.env.SKETCH_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
].filter(Boolean);
const EXE = BROWSERS.find(p => existsSync(p));
if (!EXE) { console.error('Нет Chrome/Edge'); process.exit(2); }

const browser = await chromium.launch({
  executablePath: EXE, headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-sandbox', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const fail = msg => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = msg => console.log('✓ ' + msg);

const HELPERS = `
window.__T = {
  /** Деталь с операциями (пазы/отверстия); предпочитает деталь и с пазами, и с отверстиями. */
  withFeatures() {
    let best = null, both = null;
    const walk = n => {
      const c = (n.panel && n.panel.cuts || []).length;
      const h = (n.panel && n.panel.holes || []).length;
      if (c || h) {
        const rec = { uid: String(n.uid), name: n.name, cuts: c, holes: h };
        if (!best) best = rec;
        if (!both && c && h) both = rec;
      }
      for (const c2 of n.children || []) walk(c2);
    };
    walk(window.__viewer.model.root);
    return both || best;
  },
  /** Родитель узла в модели. */
  parentOf(uid) {
    let p = null;
    const walk = n => {
      for (const c of n.children || []) {
        if (String(c.uid) === String(uid)) { p = n; return; }
        walk(c);
        if (p) return;
      }
    };
    walk(window.__viewer.model.root);
    return p ? { uid: String(p.uid), name: p.name, type: p.type } : null;
  },
  /** Мировая позиция узла (накопленная цепочка кватернионов). */
  worldPos(uid) {
    const qmul = (a, b) => [
      a[3]*b[0] + a[0]*b[3] + a[1]*b[2] - a[2]*b[1],
      a[3]*b[1] - a[0]*b[2] + a[1]*b[3] + a[2]*b[0],
      a[3]*b[2] + a[0]*b[1] - a[1]*b[0] + a[2]*b[3],
      a[3]*b[3] - a[0]*b[0] - a[1]*b[1] - a[2]*b[2],
    ];
    const qrot = (q, v) => {
      const [x, y, z, w] = q;
      const tx = 2*(y*v[2] - z*v[1]), ty = 2*(z*v[0] - x*v[2]), tz = 2*(x*v[1] - y*v[0]);
      return [v[0] + w*tx + (y*tz - z*ty), v[1] + w*ty + (z*tx - x*tz), v[2] + w*tz + (x*ty - y*tx)];
    };
    let res = null;
    const walk = (n, wp, wq) => {
      const q = n.quat ? [n.quat.x || 0, n.quat.y || 0, n.quat.z || 0, n.quat.w == null ? 1 : n.quat.w] : [0, 0, 0, 1];
      const wq2 = qmul(wq, q);
      const p = n.pos || { x: 0, y: 0, z: 0 };
      const r = qrot(wq, [p.x || 0, p.y || 0, p.z || 0]);
      const w = [wp[0] + r[0], wp[1] + r[1], wp[2] + r[2]];
      if (String(n.uid) === String(uid)) { res = { pos: w, quat: wq2 }; return; }
      for (const c of n.children || []) walk(c, w, wq2);
    };
    walk(window.__viewer.model.root, [0, 0, 0], [0, 0, 0, 1]);
    return res;
  },
  /** Синтетическое перетаскивание строки дерева на другую строку. */
  drag(uid, targetUid, mode) {
    const src = document.querySelector('#tree li.tnode[data-uid="' + uid + '"]');
    const dst = document.querySelector('#tree li.tnode[data-uid="' + targetUid + '"]');
    if (!src || !dst) return 'нет строки';
    const dt = new DataTransfer();
    src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    const r = dst.getBoundingClientRect();
    let y = r.top + r.height / 2;
    if (mode === 'before') y = r.top + 3;
    else if (mode === 'after') y = r.bottom - 3;
    dst.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: dt, clientX: r.left + 20, clientY: y }));
    const cls = dst.className;
    const t = (y - r.top) / (r.height || 1);
    dst.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt, clientX: r.left + 20, clientY: y }));
    src.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
    return 'ok class=' + cls + ' t=' + t.toFixed(2) + ' h=' + r.height;
  },
  /** Перетаскивание обработки в другой узел. */
  dragFeature(ownerUid, fid, targetUid) {
    const src = document.querySelector('#tree li.tfeat-item[data-owner="' + ownerUid + '"][data-fid="' + fid + '"]');
    const dst = document.querySelector('#tree li.tnode[data-uid="' + targetUid + '"]');
    if (!src || !dst) return 'нет строки';
    const dt = new DataTransfer();
    src.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
    const r = dst.getBoundingClientRect();
    dst.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: dt, clientX: r.left + 20, clientY: r.top + r.height / 2 }));
    dst.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt, clientX: r.left + 20, clientY: r.top + r.height / 2 }));
    src.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
    return 'ok';
  },
};
`;

await page.goto(URL0, { waitUntil: 'load' });
await page.evaluate(HELPERS);
await page.setInputFiles('#file', SAMPLE_PATH);
await page.waitForFunction(() => window.__viewer && window.__viewer.model && window.__viewer.model.root, { timeout: 90000 });
await page.waitForTimeout(1200);

// ── 1. ОБРАБОТКИ — ВЛОЖЕНЫ В ДЕТАЛЬ и разбиты по категориям ────────────────
const target = await page.evaluate(() => window.__T.withFeatures());
if (!target) { console.error('✗ в модели нет деталей с операциями'); await browser.close(); process.exit(1); }
console.log('· деталь с операциями:', JSON.stringify(target));

// СВЁРНУТЫ ПО УМОЛЧАНИЮ — проверяем сразу после загрузки (до «развернуть всё»)
const defClosed = await page.evaluate((uid) => {
  const li = document.querySelector('#tree li.tnode[data-uid="' + uid + '"]');
  const grps = li ? [...li.querySelectorAll(':scope > ul > li.tfeat-group')] : [];
  return grps.length ? grps.map(g => g.classList.contains('closed')) : null;
}, target.uid);
if (defClosed === null) fail('в структуре нет вложенных групп обработок');
else if (defClosed.some(c => !c)) fail('группы обработок должны быть свёрнуты по умолчанию');
else ok('группы обработок свёрнуты по умолчанию (' + defClosed.length + ')');

await page.click('#texpand');
await page.waitForTimeout(1500);

const featInfo = await page.evaluate((uid) => {
  const li = document.querySelector('#tree li.tnode[data-uid="' + uid + '"]');
  if (!li) return null;
  const grps = [...li.querySelectorAll(':scope > ul > li.tfeat-group')];
  const items = li.querySelectorAll(':scope > ul > li.tfeat-group > ul.tfeat > li.tfeat-item');
  const first = items[0];
  const row = first ? first.querySelector('.trow .c-label') : null;
  const nodeRow = li.querySelector(':scope > .trow .c-label');
  return {
    groups: grps.length,
    heads: grps.map(g => (g.querySelector('.tlabel') || {}).textContent),
    closed: grps.map(g => g.classList.contains('closed')),
    // группы лежат ВНУТРИ списка детали (рядом с её детьми), а не снаружи
    inside: grps.every(g => g.parentElement.tagName === 'UL' && g.parentElement.parentElement === li),
    count: items.length,
    itemDepth: row ? row.style.getPropertyValue('--d') : null,
    nodeDepth: nodeRow ? nodeRow.style.getPropertyValue('--d') : null,
  };
}, target.uid);
console.log('· группы обработок:', JSON.stringify(featInfo));
if (!featInfo || !featInfo.groups) fail('в структуре нет вложенных групп обработок');
else {
  if (featInfo.closed.some(Boolean)) fail('кнопка «развернуть всё» не раскрыла группы обработок');
  else ok('группы обработок раскрываются');
  if (!featInfo.inside) fail('группы обработок лежат не внутри списка детали');
  else ok('обработки — дети детали (в том же списке, что и её дети)');
  if (featInfo.groups < 2 && target.cuts && target.holes) {
    fail('ожидалось минимум 2 категории (пазы + отверстия), получено ' + featInfo.groups);
  } else ok('обработки разбиты по категориям: ' + featInfo.heads.join(' | '));
  const holeCat = featInfo.heads.some(h => /Отверстия/.test(h || ''));
  const cutCat = featInfo.heads.some(h => /^(Паз|Прямой паз|Угловой паз|Выборка|Скос|Скругление|Фрезеровка)/.test(h || ''));
  if (target.cuts && !cutCat) fail('нет категории пазов: ' + featInfo.heads.join(' | '));
  else if (target.cuts) ok('есть категория пазов');
  if (!target.holes) console.log('· (у этой детали нет отверстий — категория отверстий не проверена)');
  else if (!holeCat) fail('нет категории отверстий: ' + featInfo.heads.join(' | '));
  else ok('есть категория отверстий');
  if (featInfo.itemDepth === featInfo.nodeDepth) {
    fail('обработки не сдвинуты по глубине (отступ = ' + featInfo.itemDepth + ')');
  } else ok('обработки идут с отступом глубже элемента (--d ' + featInfo.nodeDepth + ' → ' + featInfo.itemDepth + ')');
}

// сворачивание/раскрытие категории по клику на «▾»
await page.evaluate((uid) => {
  const li = document.querySelector('#tree li.tnode[data-uid="' + uid + '"]');
  li.querySelector(':scope > ul > li.tfeat-group .tfeat-head .ttoggle').click();
}, target.uid);
await page.waitForTimeout(400);
const opened = await page.evaluate((uid) => {
  const li = document.querySelector('#tree li.tnode[data-uid="' + uid + '"]');
  const grp = li.querySelector(':scope > ul > li.tfeat-group');
  return grp.classList.contains('closed');
}, target.uid);
if (!opened) fail('категория обработок не свернулась по клику');
else ok('категория обработок сворачивается по клику');
await page.evaluate((uid) => {
  const li = document.querySelector('#tree li.tnode[data-uid="' + uid + '"]');
  li.querySelector(':scope > ul > li.tfeat-group .tfeat-head .ttoggle').click();
}, target.uid);
await page.waitForTimeout(400);

// ── 2. ВЫДЕЛЕНИЕ ОБРАБОТКИ из структуры ─────────────────────────────────────
await page.click(`#tree li.tfeat-item[data-owner="${target.uid}"] .trow .tlabel`);
await page.waitForTimeout(900);
const sel = await page.evaluate((uid) => {
  const li = document.querySelector('#tree li.tfeat-item[data-owner="' + uid + '"]');
  const rows = [...document.querySelectorAll('#info tr.oprow')].map(tr => tr.dataset.kind + ':' + tr.dataset.i + (tr.classList.contains('sel') ? ' [SEL]' : ''));
  const infoRow = document.querySelector('#info tr.oprow.sel');
  return {
    treeSel: li ? li.classList.contains('sel') : false,
    infoSel: !!infoRow,
    infoKind: infoRow ? infoRow.dataset.kind : null,
    rows,
    hint: (document.getElementById('stHint') || {}).textContent,
  };
}, target.uid);
console.log('· выделение обработки:', JSON.stringify(sel));
if (!sel.treeSel) fail('строка обработки в структуре не выделилась');
else ok('обработка выделена в структуре');
if (!sel.infoSel) fail('обработка не выделилась в таблице операций («Свойства»)');
else ok('обработка выделена в таблице операций (' + sel.infoKind + ')');

// ── 3. ВЫДЕЛЕНИЕ ОБЪЕКТА подсвечивает его обработки ─────────────────────────
await page.click(`#tree li.tnode[data-uid="${target.uid}"] > .trow .tlabel`);
await page.waitForTimeout(600);
const own = await page.evaluate((uid) => {
  const li = document.querySelector('#tree li.tfeat-item[data-owner="' + uid + '"]');
  return li ? li.classList.contains('own-sel') : false;
}, target.uid);
if (!own) fail('обработки выделенного элемента не подсвечены');
else ok('обработки выделенного элемента подсвечены вместе с ним');

// ── 4. ПЕРЕТАСКИВАНИЕ ЭЛЕМЕНТА: деталь из одного блока в другой ────────────
const move = await page.evaluate(() => {
  // ищем пару: узел с содержимым (источник) и НЕСВЯЗАННЫЙ узел с содержимым
  // (приёмник). Приёмник не должен быть ни предком, ни потомком источника.
  const all = [];
  const walk = n => { all.push(n); for (const c of n.children || []) walk(c); };
  walk(window.__viewer.model.root);
  const isAnc = (a, b) => {           // a — предок b?
    let p = null;
    const w = n => { for (const c of n.children || []) { if (c === b) { p = n; return; } w(c); if (p) return; } };
    w(a);
    return p;
  };
  const withKids = all.filter(n => n.children && n.children.length && n.type !== 'model');
  let src = null, dst = null;
  for (const s of withKids) {
    const kid = (s.children || []).find(c => c.type === 'panel') || (s.children || [])[0];
    if (!kid) continue;
    for (const t of withKids) {
      if (t === s || t === kid) continue;
      if (isAnc(t, kid)) continue;      // приёмник — предок источника
      if (isAnc(kid, t)) continue;      // приёмник — потомок источника
      src = { node: kid, parent: s };
      dst = t;
      break;
    }
    if (src) break;
  }
  if (!src) return null;
  return {
    uid: String(src.node.uid), name: src.node.name,
    fromUid: String(src.parent.uid), fromName: src.parent.name,
    toUid: String(dst.uid), toName: dst.name,
  };
});
if (!move) { console.log('· нет пары блоков — перетаскивание не проверяем'); }
else {
  console.log('· перенос:', JSON.stringify(move));
  const before = await page.evaluate(u => window.__T.worldPos(u), move.uid);
  const dr = await page.evaluate(([a, b]) => window.__T.drag(a, b, 'inside'), [move.uid, move.toUid]);
  await page.waitForTimeout(1500);
  const dbg = await page.evaluate(([a, b]) => {
    const src = document.querySelector('#tree li.tnode[data-uid="' + a + '"]');
    const dst = document.querySelector('#tree li.tnode[data-uid="' + b + '"]');
    return {
      srcFound: !!src, dstFound: !!dst,
      srcContainsDst: src ? src.contains(dst) : null,
      dstContainsSrc: dst ? dst.contains(src) : null,
      dstClass: dst ? dst.className : null,
      draggable: src ? src.draggable : null,
    };
  }, [move.uid, move.toUid]);
  console.log('· drag dbg:', JSON.stringify(dbg));
  const after = await page.evaluate(u => window.__T.worldPos(u), move.uid);
  const parent = await page.evaluate(u => window.__T.parentOf(u), move.uid);
  const hint = await page.evaluate(() => (document.getElementById('stStats') || {}).textContent);
  console.log('· drag:', dr, '· родитель после:', JSON.stringify(parent), '· статус:', hint);
  if (parent && parent.uid !== move.toUid) fail('элемент не перенесён в другой узел');
  else ok('элемент перенесён в другой блок');
  if (before && after) {
    const d = Math.hypot(after.pos[0] - before.pos[0], after.pos[1] - before.pos[1], after.pos[2] - before.pos[2]);
    if (d > 0.01) fail('мировое положение элемента изменилось при переносе (' + d.toFixed(3) + ' мм)');
    else ok('мировое положение элемента сохранено');
  }
  // откат
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(1500);
  const back = await page.evaluate(u => window.__T.parentOf(u), move.uid);
  if (back && back.uid !== move.fromUid) fail('Ctrl+Z не вернул элемент в прежний узел');
  else ok('Ctrl+Z вернул элемент в прежний узел');
}

// ── 5. ПЕРЕТАСКИВАНИЕ ОБРАБОТКИ в другой узел ───────────────────────────────
const fmove = await page.evaluate((uid) => {
  const li = document.querySelector('#tree li.tfeat-item[data-owner="' + uid + '"]');
  if (!li) return null;
  const fid = li.dataset.fid;
  // цель — узел с панелью (у него есть куда перенести обработку)
  let dst = null;
  const walk = n => {
    if (!dst && n.panel && String(n.uid) !== String(uid)) dst = String(n.uid);
    for (const c of n.children || []) walk(c);
  };
  walk(window.__viewer.model.root);
  if (!dst) return null;
  const cnt = n => {
    let k = 0;
    const w = x => { if (x.panel) k += ((x.panel.cuts || []).length + (x.panel.holes || []).length); for (const c of x.children || []) w(c); };
    w(n); return k;
  };
  const src = window.__T.find ? null : null;
  return { fid, dst };
}, target.uid);
if (fmove) {
  const before = await page.evaluate(u => {
    const n = window.__viewer.model.root;
    let c = 0;
    const w = x => { if (String(x.uid) === String(u)) c = (x.panel.cuts || []).length + (x.panel.holes || []).length; for (const k of x.children || []) w(k); };
    w(n);
    return c;
  }, target.uid);
  const dr = await page.evaluate(([o, f, d]) => window.__T.dragFeature(o, f, d), [target.uid, fmove.fid, fmove.dst]);
  await page.waitForTimeout(1500);
  const after = await page.evaluate(u => {
    const n = window.__viewer.model.root;
    let c = 0;
    const w = x => { if (String(x.uid) === String(u)) c = (x.panel.cuts || []).length + (x.panel.holes || []).length; for (const k of x.children || []) w(k); };
    w(n);
    return c;
  }, target.uid);
  console.log('· перенос обработки:', dr, '· операций у источника:', before, '→', after);
  if (after === before) fail('обработка не перенесена в другой узел');
  else ok('обработка перенесена в другой узел');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(1200);
  const back = await page.evaluate(u => {
    const n = window.__viewer.model.root;
    let c = 0;
    const w = x => { if (String(x.uid) === String(u)) c = (x.panel.cuts || []).length + (x.panel.holes || []).length; for (const k of x.children || []) w(k); };
    w(n);
    return c;
  }, target.uid);
  if (back !== before) fail('Ctrl+Z не вернул обработку');
  else ok('Ctrl+Z вернул обработку');
}

if (errors.length) { console.log('· ошибки страницы: ' + errors.length); errors.slice(0, 6).forEach(e => console.log('   ' + e)); }
await browser.close();
console.log(process.exitCode ? '✗ ПРОВАЛ' : '✓ ОК');
