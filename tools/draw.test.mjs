/**
 * Тесты движка выгрузки чертежей (без браузера).
 *
 *   node tools/draw.test.mjs
 *   SKETCH_SAMPLE=MEBCOM1217.model.xml node tools/draw.test.mjs
 *
 * Проверяются инварианты комплекта: разбивка по листам, полнота позиций,
 * соответствие таблицы сверления модели, отсутствие NaN в геометрии,
 * знак ЛСК (кружок снаружи угла таблицы операций), сборка SVG и PDF.
 */
import { DOMParser } from 'linkedom';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.DOMParser = DOMParser;

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

const { parseBazisXml } = await import('../src/parse.js');
const { buildDrawing, drawingFileName, renderSvg, DEFAULT_FORMAT, mergeFormat } = await import('../src/draw/index.js');
const { renderPdf } = await import('../src/draw/pdf.js');
const { buildHoleTable } = await import('../src/ops/holetable.js');
const { collectDrawing } = await import('../src/draw/collect.js');
const { partSides } = await import('../src/draw/sheets.js');
const { collectWorld, wireView } = await import('../src/draw/wire.js');

let failed = 0;
const ok = (cond, msg, extra) => {
  if (cond) console.log('  ✓ ' + msg);
  else { console.error('  ✗ ' + msg + (extra ? ' — ' + extra : '')); failed++; }
};

const sample = process.env.SKETCH_SAMPLE || 'MEBCOM1221.model.xml';
const file = join(ROOT, 'public', 'samples', sample);
if (!existsSync(file)) { console.error('Нет образца: ' + file); process.exit(2); }
let model;
if (/\.b3d$/i.test(sample)) {
  const { readB3d } = await import('../src/b3d/readb3d.js');
  model = (await readB3d(new Uint8Array(readFileSync(file)))).model;
} else {
  const bytes = readFileSync(file);
  model = parseBazisXml(new TextDecoder('windows-1251').decode(bytes));
}

console.log('· образец: ' + sample);

/* --- перспективный BREP-каркас --- */
const brepNode = {
  uid: 'brep-hole-slot', type: 'panel', pos: { x: 0, y: 0, z: 0 },
  panel: { thickness: 10, contour: { elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 } },
    { t: 'line', p1: { x: 100, y: 0 }, p2: { x: 100, y: 60 } },
    { t: 'line', p1: { x: 100, y: 60 }, p2: { x: 0, y: 60 } },
    { t: 'line', p1: { x: 0, y: 60 }, p2: { x: 0, y: 0 } }
  ] }, holes: [{ x: 40, y: 30, d: 12 }], cuts: [] }, children: []
};
const plainWire = wireView({ root: brepNode }, { x: 0, y: 0, w: 100, h: 70 }, { cell: 2 });
// Плоская сетка панели с настоящим внутренним контуром отверстия (бублик).
const meshVerts = new Float64Array([
  0,0,0, 100,0,0, 100,60,0, 0,60,0,
  40,20,0, 60,20,0, 60,40,0, 40,40,0
]);
const meshTris = new Uint32Array([
  0,1,5, 0,5,4, 1,2,6, 1,6,5,
  2,3,7, 2,7,6, 3,0,4, 3,4,7
]);
const brepWire = wireView({ root: brepNode }, { x: 0, y: 0, w: 100, h: 70 }, {
  cell: 2, brepMeshes: new Map([[brepNode.uid, { verts: meshVerts, tris: meshTris }]])
});
ok(plainWire.opPolys.some(o => o.kind === 'hole'), 'в контурной перспективе операция отверстия отображается отдельно');
const brepWorld = collectWorld({ root: brepNode }, null, new Map([[brepNode.uid, { verts: meshVerts, tris: meshTris }]]));
ok(brepWorld.ops.length === 0, 'при BREP-сетке круговые условные обозначения операций отключаются');
ok(brepWorld.edges.length >= 4, 'BREP-сетка передаёт рёбра после вычитания, а не условный круг отверстия');
const brepOnlyWorld = collectWorld({ root: brepNode }, null, new Map([[brepNode.uid, { verts: meshVerts, tris: meshTris }]]));
const hasHoleBoundary = brepOnlyWorld.edges.some(e => Math.abs(e.a.x - 40) < 1e-8 && Math.abs(e.b.x - 40) < 1e-8);
ok(hasHoleBoundary, 'в BREP-перспективу попадает кромка внутреннего контура отверстия');
ok(brepWire.segments.length > 0, 'BREP-сетка проецируется в перспективный вид');

/* --- сбор данных --- */
const doc0 = collectDrawing(model);
ok(doc0.parts.length > 0, 'позиции деталей собраны: ' + doc0.parts.length);
const totalPanels = (function count(n) {
  let c = n && n.panel ? 1 : 0;
  for (const k of (n && n.children) || []) c += count(k);
  return c;
})(model.root);
ok(doc0.parts.length <= totalPanels, 'позиций не больше панелей (' + doc0.parts.length + ' ≤ ' + totalPanels + ')');
const sumQty = doc0.parts.reduce((a, p) => a + p.qty, 0);
ok(sumQty === totalPanels, 'сумма количеств = числу панелей (' + sumQty + ' = ' + totalPanels + ')');

/* --- комплект --- */
const fmt = mergeFormat(DEFAULT_FORMAT, {});
// This suite covers the established coordinate-layout invariants; flex has
// dedicated structural/intrinsic-size coverage in draw-layout.test.mjs.
const doc = buildDrawing(model, fmt, {});
ok(doc.sheets.length > 0, 'листы собраны: ' + doc.sheets.length);
const kinds = new Set(doc.sheets.map(s => s.kind));
// сборочный лист: в режиме «по блокам» (по умолчанию) — это 'overview',
// в одиночном режиме — 'title'
ok(kinds.has('title') || kinds.has('overview'), 'есть сборочный лист');
ok(kinds.has('spec'), 'есть лист спецификации');
ok(kinds.has('detail'), 'есть листы деталей');

/* --- структура «от большего к меньшему»: общий вид → сборки блоков → детали --- */
ok(doc.doc.blocks && doc.doc.blocks.length > 0, 'блоки собраны: ' + (doc.doc.blocks || []).length);
ok(doc.sheets[0] && doc.sheets[0].kind === 'overview', 'первый лист — общий вид');
ok(kinds.has('assembly'), 'есть схемы сборок блоков');
{
  let okOrder = true;
  for (const b of doc.doc.blocks) {
    const iA = doc.sheets.findIndex(s => s.kind === 'assembly' && s.block && s.block.pos === b.pos);
    if (iA < 0) { okOrder = false; continue; }
    const parts = doc.doc.parts.filter(p => b.positions.includes(p.pos));
    if (!parts.length) { okOrder = false; continue; }
    // чертежи деталей блока идут после схемы сборки
    const iD = doc.sheets.findIndex((s, i) => i > iA && s.kind === 'detail' && s.parts
      && s.parts.some(p => b.positions.includes(p.pos)));
    if (iD < 0) okOrder = false;
  }
  ok(okOrder, 'порядок: схема сборки блока → чертежи его деталей');
  const covered = new Set();
  for (const b of doc.doc.blocks) for (const p of b.positions) covered.add(p);
  ok(covered.size === doc.doc.parts.length, 'все позиции распределены по блокам: ' + covered.size);
}

/* --- структура комплекта: общий вид → ОБЩАЯ спецификация → (сборка блока →
 *     спецификация блока → детали блока) → чертежи профилей --- */
{
  const kinds = doc.sheets.map(s => s.kind);
  const iOv = kinds.indexOf('overview');
  const iSpec = kinds.indexOf('spec');
  ok(iOv === 0 && iSpec > iOv, 'общая спецификация — сразу после общей схемы');
  // спецификация блока — между схемой сборки блока и его деталями
  let okBlockSpec = true;
  for (const b of doc.doc.blocks) {
    const iA = doc.sheets.findIndex(s => s.kind === 'assembly' && s.block && s.block.pos === b.pos);
    const iS = doc.sheets.findIndex((s, i) => i > iA && s.kind === 'spec' && s.block && s.block.pos === b.pos);
    const iD = doc.sheets.findIndex((s, i) => i > iA && s.kind === 'detail' && s.parts
      && s.parts.some(p => b.positions.includes(p.pos)));
    if (iA < 0 || iS < 0 || iD < 0 || iS > iD) okBlockSpec = false;
  }
  ok(okBlockSpec, 'спецификация блока — между схемой сборки и деталями блока');
  // штампа нет на схеме сборки и на спецификации:
  // штамп — это прямоугольник во всю ширину листа у нижней границы
  const frameW = fmt.paper === 'A4' ? 297 : 420;
  const frameH = fmt.paper === 'A4' ? 210 : 297;
  const hasStamp = sh => sh.scene.some(it => it.t === 'rect'
    && it.w > frameW * 0.8 && it.y > frameH - 30);
  ok(!doc.sheets.filter(s => s.kind === 'assembly' || s.kind === 'spec').some(hasStamp),
    'на схеме сборки и спецификации штампа нет');
  // в шапке — только заказ и описание чертежа
  const head = doc.sheets[0].scene.filter(it => it.t === 'text').slice(0, 3).map(it => it.s);
  ok(!head.some(s => /Артикул|Изделие|Материал/.test(s)), 'в шапке нет артикула/изделия/материала');
  const numberedHeaders = doc.sheets.filter(s => s.scene.some(it => it.t === 'text'
    && String(it.s).startsWith('Лист ') && String(it.s).includes(' из ')));
  ok(!numberedHeaders.length, 'в шапке не печатается «Лист N из M»');
}

/* --- регрессия: на схеме сборки — только позиции СВОЕГО блока ---
 * Раньше «выход» из поддерева не срабатывал, и на листе блока рисовался
 * весь корпус целиком (выноски чужих позиций + чужая геометрия). */
{
  const callouts = sh => sh.scene.filter(it => it.t === 'circle' && it.fill === '#fff').length;
  let okSub = true;
  const bad = [];
  for (const sh of doc.sheets.filter(s => s.kind === 'assembly')) {
    const b = sh.block;
    if (!b) continue;
    const n = callouts(sh);
    if (n !== b.positions.length) { okSub = false; bad.push(`Поз ${b.pos}: выносок ${n} при ${b.positions.length} позициях`); }
  }
  ok(okSub, 'на схеме сборки только позиции своего блока' + (bad.length ? ' — ' + bad.join('; ') : ''));
  const ov = doc.sheets.find(s => s.kind === 'overview');
  ok(ov && callouts(ov) === doc.doc.blocks.length,
    'на общем виде выноски по числу блоков: ' + (ov ? callouts(ov) : 0));
}

const perSheet = fmt.detail.columns * fmt.detail.rows;
const detailSheets = doc.sheets.filter(s => s.kind === 'detail');
// деталь с двумя сторонами — ОБА вида на одном листе → листов по числу позиций
ok(detailSheets.length === doc0.parts.length,
  'листов деталей: ' + detailSheets.length + ' = позиций ' + doc0.parts.length + ' (две стороны — на одном листе)');
const byPos = new Map();
for (const sh of detailSheets) {
  for (const p of sh.parts || []) byPos.set(p.pos, (byPos.get(p.pos) || 0) + 1);
}
ok(byPos.size === doc0.parts.length, 'все позиции попали на листы деталей');
ok([...byPos.values()].every(v => v === 1), 'каждая позиция — ровно один лист');
ok([...byPos.keys()].every(p => p >= 1 && p <= doc0.parts.length), 'нумерация позиций сплошная 1..N');
const twoSideSheets = detailSheets.filter(s => (s.sides || []).length === 2);
// двусторонняя деталь = обработки с ОБЕИХ сторон (тогда оба вида на листе)
const twoSided = doc0.parts.filter(p => partSides(p).length === 2).length;
ok(twoSideSheets.length === twoSided,
  'двусторонних деталей — оба вида на одном листе: ' + twoSideSheets.length + ' из ' + twoSided);
// чертёж делается ТОЛЬКО на сторону с обработками: если обработки только
// с изнанки — лицевой вид на листе не рисуется
{
  const bad = [];
  for (const sh of detailSheets) {
    const p = (sh.parts || [])[0];
    if (!p) continue;
    const sides = partSides(p);
    const shown = sh.sides || ['top'];
    if (sides.length === 1 && shown.length === 2) {
      bad.push(`Поз ${p.pos}: показано ${shown.join('+')}, обработки только ${sides.join('+')}`);
    }
    if (!sides.includes(shown[0])) bad.push(`Поз ${p.pos}: показан бок ${shown[0]} без обработок`);
  }
  ok(!bad.length, 'чертёж только на сторону с обработками' + (bad.length ? ' — ' + bad.slice(0, 3).join('; ') : ''));
}

/* --- геометрия --- */
let nan = 0, outside = 0, total = 0;
for (const sh of doc.sheets) {
  for (const it of sh.scene) {
    total++;
    const vals = Object.values(it).filter(v => typeof v === 'number');
    if (vals.some(v => !isFinite(v))) nan++;
    const xs = [], ys = [];
    const push = (x, y) => { if (typeof x === 'number' && typeof y === 'number') { xs.push(x); ys.push(y); } };
    if (it.t === 'line') { push(it.x1, it.y1); push(it.x2, it.y2); }
    if (it.t === 'poly') for (const p of it.pts) push(p.x, p.y);
    if (it.t === 'cubic') { push(it.p0.x, it.p0.y); push(it.c1.x, it.c1.y); push(it.c2.x, it.c2.y); push(it.p.x, it.p.y); }
    if (it.t === 'circle') push(it.cx, it.cy);
    if (it.t === 'rect') push(it.x, it.y);
    if (it.t === 'text') push(it.x, it.y);
    if (it.t === 'img') push(it.x, it.y);
    if (xs.length && (Math.min(...xs) < -1 || Math.max(...xs) > sh.width + 1 || Math.min(...ys) < -1 || Math.max(...ys) > sh.height + 1)) outside++;
  }
}
ok(nan === 0, 'нет NaN в геометрии', nan + ' элементов');
ok(outside === 0, 'все элементы внутри листа', outside + ' вылезли');

/* --- торцевые сверления: проекция ПРЯМОУГОЛЬНИКОМ, не кругом (БАЗИС) ---
 * Регрессия: тип брался пересчётом holeType() по h без dx/dy/dz, из-за чего
 * торцевое отверстие (ось сверла в плоскости пласти) принималось за
 * «обратное» и рисовалось кругом, хотя таблица сверления писала «торц.». */
{
  const { holeType, HOLE } = await import('../src/ops/holetable.js');
  let checked = 0, bad = [];
  for (const sh of detailSheets) {
    const p = (sh.parts || [])[0];
    if (!p) continue;
    const thk = Math.abs(p.panel.thickness || 16);
    const ends = (p.panel.holes || []).filter(h => holeType(h, thk) === HOLE.END).length;
    if (!ends) continue;
    checked++;
    // на листе может быть 1 или 2 стороны — прямоугольник на каждую сторону
    const sides = (sh.sides || ['top']).length;
    const rects = sh.scene.filter(it => it.t === 'poly' && it.tag === 'endhole').length;
    if (rects !== ends * sides) bad.push(`Поз ${p.pos}: торцевых ${ends}×${sides} сторон, прямоугольников ${rects}`);
  }
  ok(checked > 0 && !bad.length,
    'торцевые сверления — прямоугольниками (' + checked + ' листов)' + (bad.length ? ' — ' + bad.slice(0, 3).join('; ') : ''));
}

/* --- знак ЛСК: КРУЖОК СНАРУЖИ угла таблицы операций (БАЗИС) ---
 * Регрессия: раньше знак ставился «у нижнего угла таблицы» с несимметричным
 * отступом (лучи могли смотреть наружу) и с подписями X/Y/ЛСК. По требованию:
 * центр — кружок, отступ от угла НАРУЖУ равномерный по обеим осям
 * (layout.lsk.offset; 40 px в редакторе при 3 px/мм = 13,3 мм), оба луча
 * смотрят НА таблицу, подписей по умолчанию нет (в БАЗИС их нет). */
{
  const L = fmt.layout.lsk;
  const arm = L.arm > 0 ? L.arm : fmt.text.table * 4.5;
  const corner = L.corner || 'bl';
  const left = corner === 'bl' || corner === 'tl';
  const below = corner === 'bl' || corner === 'br';
  let checked = 0; const bad = [];
  for (const sh of detailSheets) {
    const b = sh.boxes;
    if (!b || !b.lsk || !b.ops) continue;
    checked++;
    const tag = 'лист ' + (sh.name || '?');
    const o = b.ops && Number.isFinite(b.ops.contentX)
      ? { x: b.ops.contentX, y: b.ops.contentY, w: b.ops.contentW, h: b.ops.contentH }
      : b.ops;
    // каждый реально нарисованный знак: снаружи угла таблицы, равномерный
    // отступ по обеим осям; у обратной стороны база зеркальна по X
    const marks = b.lskAll && b.lskAll.length ? b.lskAll : [b.lsk];
    for (const p of marks) {
      const useLeft = p.face === 'bottom' ? !left : left;
      const ex = useLeft ? o.x - L.offset : o.x + o.w + L.offset;
      const ey = below ? o.y + o.h + L.offset : o.y - L.offset;
      if (Math.abs(p.x - ex) > 0.01 || Math.abs(p.y - ey) > 0.01)
        bad.push(`${tag} (${p.face || '?'}): центр (${p.x.toFixed(2)}; ${p.y.toFixed(2)}), ждали (${ex.toFixed(2)}; ${ey.toFixed(2)})`);
      if (!sh.scene.some(it => it.t === 'circle' &&
        Math.hypot(it.cx - p.x, it.cy - p.y) < 0.01 && Math.abs(it.r - L.circle) < 0.01))
        bad.push(`${tag} (${p.face || '?'}): кружка радиуса ${L.circle} в центре знака нет`);
      // два осевых луча длиной arm (засечки стрелок — диагональные, не считаются)
      const rays = sh.scene.filter(it => it.t === 'line' &&
        (((Math.abs(it.y1 - p.y) < 0.01 && Math.abs(it.y2 - p.y) < 0.01)) ||
         ((Math.abs(it.x1 - p.x) < 0.01 && Math.abs(it.x2 - p.x) < 0.01))) &&
        Math.abs(Math.max(Math.hypot(it.x1 - p.x, it.y1 - p.y),
          Math.hypot(it.x2 - p.x, it.y2 - p.y)) - arm) < 0.01);
      if (rays.length !== 2) bad.push(`${tag} (${p.face || '?'}): лучей ${rays.length}, ждали 2`);
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
      for (const l of rays) {
        const d1 = Math.hypot(l.x1 - p.x, l.y1 - p.y), d2 = Math.hypot(l.x2 - p.x, l.y2 - p.y);
        const tip = d1 > d2 ? { x: l.x1, y: l.y1 } : { x: l.x2, y: l.y2 };
        // Луч должен идти В СТОРОНУ таблицы: сравниваем направление
        // (проекция «центр знака → конец луча» на «центр знака → центр
        // таблицы»), а не расстояние до центра: при коротком луче конец может
        // остаться за пределами маленькой таблицы.
        const proj = (tip.x - p.x) * (cx - p.x) + (tip.y - p.y) * (cy - p.y);
        if (proj <= 0)
          bad.push(`${tag} (${p.face || '?'}): луч смотрит ОТ таблицы`);
      }
      // знак не должен вылезать за рамку листа (общий инвариант выше — тут точно)
      if (p.x - L.circle < 0 || p.y + L.circle > sh.height) bad.push(`${tag}: знак за листом`);
    }
    // подписей X / Y / ЛСК по умолчанию нет (в БАЗИС их нет)
    if (L.labels !== true && sh.scene.some(it => it.t === 'text' && /ЛСК/.test(String(it.s))))
      bad.push(`${tag}: есть подпись «ЛСК» (в БАЗИС её нет)`);
  }
  ok(checked > 0, 'листов со знаком ЛСК: ' + checked);
  ok(checked > 0 && !bad.length,
    'знак ЛСК — кружок снаружи угла таблицы, равномерный отступ, лучи на таблицу, без подписей' +
    (bad.length ? ' — ' + bad.slice(0, 3).join('; ') : ''));
  // boxes.lsk = фактически нарисованный знак (регрессия: у листа только с
  // изнанкой бокс сообщал незазеркаленный угол, где ничего не нарисовано)
  {
    const wrong = detailSheets.filter(sh => {
      const p = sh.boxes && sh.boxes.lsk;
      return p && !sh.scene.some(it => it.t === 'circle' &&
        Math.hypot(it.cx - p.x, it.cy - p.y) < 0.01);
    });
    ok(!wrong.length, 'boxes.lsk всегда указывает на нарисованный знак' +
      (wrong.length ? ` — расхождений ${wrong.length}` : ''));
  }
}

/* --- выноски на титульном листе: не пересекаются --- */
{
  const { wireView, layoutCalloutsLocal, segmentsIntersect } = await import('../src/draw/wire.js');
  const f0 = fmt.paper === 'A4' ? { w: 297, h: 210 } : { w: 420, h: 297 };
  const area = { x: 12, y: 26, w: f0.w - 24, h: f0.h - 26 - 15 - 4 };
  const wire = wireView(model, area, { margin: 7 });
  const byUid = new Map(doc0.parts.map(p => [String(p.node.uid), p]));
  const items = [];
  for (const l of wire.labels) {
    const p = byUid.get(String(l.node.uid));
    if (p) items.push({ pos: p.pos, center: l.center, box: l.box });
  }
  const co = layoutCalloutsLocal(items, wire.rect, area, { r: 1.9 });
  let cross = 0;
  for (let i = 0; i < co.length; i++) {
    for (let j = i + 1; j < co.length; j++) {
      if (segmentsIntersect(co[i].center, { x: co[i].x, y: co[i].y }, co[j].center, { x: co[j].x, y: co[j].y })) cross++;
    }
  }
  ok(items.length > 0, 'выноски построены: ' + co.length);
  ok(cross === 0, 'выноски не пересекаются', cross + ' пересечений');
}

/* --- перспектива: операции (отверстия/пазы) и размеры 3D --- */
{
  const { wireView } = await import('../src/draw/wire.js');
  const area = { x: 12, y: 26, w: 180, h: 150 };
  const wire = wireView(model, area, { margin: 7 });
  const holes = (wire.opPolys || []).filter(o => o.kind === 'hole').length;
  const grooves = (wire.opPolys || []).filter(o => o.kind === 'groove').length;
  ok(holes > 0, 'на перспективе видны отверстия: ' + holes);
  ok(grooves > 0, 'на перспективе видны пазы: ' + grooves);
  const dims = (wire.dimPolys || []).length;
  ok(dims > 0, 'на перспективе видны размеры 3D: ' + dims);
  // размеры 3D должны попасть на лист перспективы как подписи значений
  const ov = doc.sheets.find(s => s.kind === 'overview' || s.kind === 'assembly');
  if (ov) {
    const dimTexts = ov.scene.filter(it => it.t === 'text' && /^[\d.,]+$/.test(String(it.s)));
    ok(dimTexts.length > 0, 'на листе перспективы есть подписи размеров 3D: ' + dimTexts.length);
  }
}

/* --- блоки: перспектива только для узлов с несколькими деталями --- */
{
  const { collectBlocks } = await import('../src/draw/collect.js');
  const blocks = collectBlocks(model, doc0, { depth: fmt.title.blockDepth });
  const multi = blocks.filter(b => b.positions.length > 1).length;
  ok(multi === blocks.length, `все блоки — настоящие сборки (>1 детали): ${multi}/${blocks.length}`);
  const assemblies = doc.sheets.filter(s => s.kind === 'assembly');
  ok(assemblies.length === blocks.length,
    `сборочных листов = числу блоков (${assemblies.length}/${blocks.length})`);
}

/* --- таблица сверления соответствует модели --- */
let holeMismatch = 0, holeChecked = 0;
for (const p of doc0.parts) {
  const thk = Math.abs(p.panel.thickness || 16);
  const rows = buildHoleTable(p.panel.holes || [], thk);
  const modelHoles = (p.panel.holes || []).length;
  if (!modelHoles) continue;
  holeChecked++;
  if (rows.length !== modelHoles) holeMismatch++;
}
ok(holeChecked > 0, 'деталей с отверстиями: ' + holeChecked);
ok(holeMismatch === 0, 'строки таблицы сверления = отверстиям модели', holeMismatch + ' расхождений');

/* --- подписи не наезжают друг на друга (регресс по разметке размеров) --- */
{
  const { textWidth } = await import('../src/draw/scene.js');
  const bbox = it => {
    const w = textWidth(it.s, it.size);
    const h = it.size * 1.05;
    const asc = it.size * 0.8, desc = it.size * 0.25;
    // повёрнутые размерные подписи занимают вертикальную полосу, а не
    // горизонтальную: иначе проверка даёт ложные наложения.
    if (it.rot) {
      const x0 = it.rot > 0 ? it.x - desc : it.x - asc;
      return { x0, x1: x0 + h, y0: it.y - w / 2, y1: it.y + w / 2 };
    }
    if (!it.rot) {
      const x0 = it.anchor === 'middle' ? it.x - w / 2 : (it.anchor === 'end' ? it.x - w : it.x);
      return { x0, x1: x0 + w, y0: it.y - asc, y1: it.y + desc };
    }
    const x0 = it.rot > 0 ? it.x - desc : it.x - asc;
    return { x0, x1: x0 + h, y0: it.y - w / 2, y1: it.y + w / 2 };
  };
  let pairs = 0, sheetsBad = 0;
  for (const sh of doc.sheets) {
    if (sh.kind !== 'detail') continue;
    const boxes = sh.scene.filter(it => it.t === 'text' && it.s).map(it => ({ it, b: bbox(it) }));
    let n = 0;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        // текст с белой подложкой перекрывает то, что под ним — это не наложение
        if (boxes[i].it.bg || boxes[j].it.bg) continue;
        const a = boxes[i].b, b = boxes[j].b;
        if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.08 &&
            Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.08) n++;
      }
    }
    pairs += n;
    if (n) sheetsBad++;
  }
  ok(pairs === 0, 'подписи не наезжают друг на друга', pairs + ' пар на ' + sheetsBad + ' листах');
}

/* --- примечания типа сверления: после цепочки, а не поверх её линии --- */
{
  const { textWidth } = await import('../src/draw/scene.js');
  let notes = 0, under = 0, examples = [];
  for (const sh of doc.sheets) {
    if (sh.kind !== 'detail') continue;
    const dimLines = sh.scene.filter(it => it.t === 'line' && it.tag === 'dimension'
      && Math.abs(it.y1 - it.y2) < 0.01);
    for (const n of sh.scene.filter(it => it.t === 'text' && it.dim === 'holeType' && !it.rot)) {
      notes++;
      const w = textWidth(n.s, n.size);
      const lineY = n.y + fmt.detail.dimTextGap + n.size * 0.25;
      const crossed = dimLines.some(l => Math.abs(l.y1 - lineY) < 0.35
        && Math.min(l.x2, n.x + w / 2) - Math.max(l.x1, n.x - w / 2) > 0.05);
      if (crossed) { under++; if (examples.length < 3) examples.push(sh.name + ': ' + n.s); }
    }
  }
  if (notes) ok(under === 0, 'примечания типа сверления стоят после цепочки, а не на её линии',
    under + ' из ' + notes + (examples.length ? ' — ' + examples.join('; ') : ''));
  else console.log('  · примечаний типа сверления в образце нет — проверка пропущена');
}

/* --- SVG --- */
const svg = renderSvg(doc.sheets[doc.sheets.length - 1]);
ok(svg.startsWith('<?xml'), 'SVG начинается с XML-декларации');
ok(!/NaN|undefined/.test(svg), 'в SVG нет NaN/undefined');
ok((svg.match(/<(line|polyline|polygon|path|circle|text|rect)\b/g) || []).length > 50, 'SVG содержит геометрию');

/* --- PDF --- */
const fontPath = join(ROOT, 'public', 'fonts', 'Roboto_400Regular.ttf');
if (existsSync(fontPath)) {
  const font = new Uint8Array(readFileSync(fontPath));
  const pdf = await renderPdf(doc.sheets, { font, title: drawingFileName(doc.doc) });
  ok(pdf.length > 20000, 'PDF собран: ' + Math.round(pdf.length / 1024) + ' КБ');
  ok(new TextDecoder('latin1').decode(pdf.slice(0, 8)) === '%PDF-1.7', 'сигнатура PDF');

  // Вертикальные подписи: начало базовой линии должно стоять НА размерной
  // линии (x сцены), а не быть сдвинутым на половину ширины текста.
  {
    const { PDFDocument, decodePDFRawStream } = await import('pdf-lib');
    const parsed = await PDFDocument.load(pdf);
    const MM = 72 / 25.4;
    let checked = 0, shifted = 0, notCentered = 0;
    for (let pi = 0; pi < parsed.getPageCount(); pi++) {
      const sheet = doc.sheets[pi];
      const rotated = sheet ? sheet.scene.filter(it => it.t === 'text' && it.rot) : [];
      if (!rotated.length) continue;
      const contents = parsed.getPage(pi).node.Contents();
      let text = '';
      for (let ci = 0; ci < contents.size(); ci++) {
        text += new TextDecoder().decode(decodePDFRawStream(parsed.context.lookup(contents.get(ci))).decode());
      }
      const mats = [...text.matchAll(/(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) Tm/g)]
        .map(m => m.slice(1, 7).map(Number))
        .filter(m => Math.abs(m[0]) < 1e-3 && Math.abs(m[1] - 1) < 1e-3);
      if (mats.length !== rotated.length) continue;
      for (let i = 0; i < mats.length; i++) {
        const it = rotated[i], m = mats[i];
        checked++;
        if (Math.abs(m[4] - it.x * MM) > 0.02) shifted++;
        if (m[5] > (sheet.height - it.y) * MM - 0.2) notCentered++;
      }
    }
    ok(checked > 0, 'в PDF есть повёрнутые подписи: ' + checked);
    ok(shifted === 0, 'повёрнутые подписи PDF стоят на своей размерной линии', shifted + ' смещено');
    ok(notCentered === 0, 'повёрнутые подписи PDF центрированы по линии', notCentered + ' не по центру');
  }
} else {
  console.log('  · шрифта нет — PDF не проверяем');
}

/* --- кастомизация формата --- */
const a3 = buildDrawing(model, { paper: 'A3', orientation: 'landscape', detail: { twoSided: false } }, {});
ok(a3.sheets[0].width === 420 && a3.sheets[0].height === 297, 'A3 альбомный: ' + a3.sheets[0].width + '×' + a3.sheets[0].height);
ok(a3.sheets.filter(s => s.kind === 'detail').length === doc0.parts.length,
  'без двусторонней обработки — по одному листу на позицию');
const noTitle = buildDrawing(model, {
  title: { enabled: false, blocks: false }, spec: { enabled: false }, profiles: { enabled: false }
}, {});
ok(noTitle.sheets.every(s => s.kind === 'detail'), 'без титульного и спецификации остаются только детали');

console.log(failed ? `\n✗ провалено проверок: ${failed}` : '\n✓ все проверки пройдены');
process.exit(failed ? 1 : 0);

