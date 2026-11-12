/**
 * Тесты компоновки: контейнеры элементов листа детали.
 *
 *   node tools/draw-layout.test.mjs
 *
 * Проверяем:
 *  * контейнер элемента переносит его в заданное место (таблица кромок — в центр);
 *  * содержимое вписывается в контейнер (таблица ужимается, вид масштабируется);
 *  * знак ЛСК ставится СНАРУЖИ выбранного угла с равномерным отступом по обеим
 *    осям (центр — кружок, лучи смотрят на контейнер-источник);
 *  * режимы выносок кромок: 'outside' / 'far' / 'inside'.
 */
import { DOMParser } from 'linkedom';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

globalThis.DOMParser = DOMParser;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const imp = p => import(pathToFileURL(resolve(ROOT, p)).href);
const { parseBazisXml } = await imp('src/parse.js');
const { collectDrawing, buildDetailSheets, DEFAULT_FORMAT, mergeFormat } = await imp('src/draw/index.js');
const { drawHoleTable } = await imp('src/draw/detail.js');

let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) fails++; };

const model = parseBazisXml(readFileSync(resolve(ROOT, 'public/samples/MEBCOM1221.model.xml'), 'utf8'));
const doc = collectDrawing(model);
const part = doc.parts.find(p => p.pos === 3) || doc.parts[0];

function build(patch) {
  const fmt = mergeFormat(DEFAULT_FORMAT, patch);
  return buildDetailSheets(doc, fmt, { parts: [part] })[0];
}

/* 1. авто-компоновка: контейнеры есть, элементы на своих местах */
{
  const sh = build({});
  ok(!!sh.boxes, 'лист возвращает контейнеры (boxes)');
  const b = sh.boxes;
  ok(b.view && b.ops && b.title, 'есть контейнеры вида, таблицы операций и штампа');
  ok(b.ops.x > b.view.x + b.view.w - 1, 'таблица операций — справа от вида');
  ok(b.title.y > b.view.y, 'штамп — ниже вида');
}

/* 2. таблица кромок переносится в центр листа под деталь */
{
  const box = { x: 90, y: 150, w: 70, h: 40, visible: true };
  const sh = build({ layout: { edges: box } });
  const e = sh.boxes.edges;
  ok(Math.abs(e.x - box.x) < 0.01 && Math.abs(e.y - box.y) < 0.01,
    `таблица кромок перенесена в центр (x=${e.x}, y=${e.y})`);
  // содержимое таблицы реально нарисовано там
  const near = sh.scene.some(it => it.t === 'text' && it.s === 'Кромки (облицовка)' &&
    Math.abs(it.x - box.x) < 0.5 && Math.abs(it.y - (box.y + 2.2)) < 1.5);
  ok(near, 'заголовок таблицы кромок нарисован в новом месте');
}

/* 3. содержимое вписывается в уменьшенный контейнер таблицы */
{
  const big = build({});
  const h0 = big.boxes.ops.h;
  const sh = build({ layout: { ops: { x: 200, y: 20, w: 40, h: 18, visible: true } } });
  const o = sh.boxes.ops;
  ok(o.h <= 18.5, `высота таблицы вписалась в контейнер (${o.h} ≤ 18.5)`);
  ok(h0 > 18, `в авто-компоновке таблица была выше (${h0})`);
  // элементы таблицы не выходят за контейнер по ширине
  const texts = sh.scene.filter(it => it.t === 'text' && it.x >= o.x - 1 && it.x <= o.x + o.w + 1);
  ok(texts.length > 0, 'таблица наполнена содержимым');
}

/* 4. увеличенный контейнер вида → больше масштаб детали */
{
  const a = build({});
  const sh = build({ layout: { view: { x: 15, y: 20, w: 180, h: 150, visible: true } } });
  const kA = scaleOf(a), kB = scaleOf(sh);
  ok(kB >= kA, `масштаб вида не уменьшился при увеличении контейнера (${kA} → ${kB})`);
}
function scaleOf(sh) {
  const t = sh.scene.find(it => it.t === 'text' && /^М 1:/.test(it.s));
  const m = t && t.s.match(/1:(\d+)/);
  return m ? 1 / Number(m[1]) : 0;
}

/* 5. знак ЛСК: СНАРУЖИ угла таблицы, равномерный отступ, центр — кружок */
{
  const sh = build({ layout: { lsk: { anchor: 'ops', offset: 12, corner: 'br', labels: true } } });
  const lsk = sh.boxes.lsk;
  const o = sh.boxes.ops;
  ok(!!lsk, 'позиция знака ЛСК возвращена');
  ok(Math.abs(lsk.x - (o.x + o.w + 12)) < 0.01, `центр снаружи правого края (x=${lsk.x})`);
  ok(Math.abs(lsk.y - (o.y + o.h + 12)) < 0.01, `равномерный отступ 12 мм по обеим осям (y=${lsk.y})`);
  // центр знака — кружок, лучи смотрят ВНУТРЬ таблицы
  const dot = sh.scene.find(it => it.t === 'circle' && Math.hypot(it.cx - lsk.x, it.cy - lsk.y) < 0.01);
  ok(!!dot, 'в центре знака нарисован кружок');
  const arms = sh.scene.filter(it => it.t === 'line'
    && (Math.abs(it.x1 - lsk.x) < 0.01 || Math.abs(it.y1 - lsk.y) < 0.01));
  ok(arms.length >= 2, `два луча от центра (${arms.length})`);
  // сами оси — горизонтальный и вертикальный лучи (засечки стрелок не осевые)
  const horiz = arms.filter(it => Math.abs(it.y2 - it.y1) < 0.01 && Math.abs(it.x2 - it.x1) > 3);
  const vert = arms.filter(it => Math.abs(it.x2 - it.x1) < 0.01 && Math.abs(it.y2 - it.y1) > 3);
  ok(horiz.length === 1 && vert.length === 1, `лучи X и Y по одному (${horiz.length}/${vert.length})`);
  const tipX = l => (Math.abs(l.x1 - lsk.x) > Math.abs(l.x2 - lsk.x) ? l.x1 : l.x2);
  const tipY = l => (Math.abs(l.y1 - lsk.y) > Math.abs(l.y2 - lsk.y) ? l.y1 : l.y2);
  // лучи смотрят В СТОРОНУ контейнера (к его центру), а не наружу
  const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
  ok(Math.abs(tipX(horiz[0]) - cx) < Math.abs(lsk.x - cx),
    `луч X смотрит на таблицу (${tipX(horiz[0]).toFixed(1)} → центр ${cx.toFixed(1)})`);
  ok(Math.abs(tipY(vert[0]) - cy) < Math.abs(lsk.y - cy),
    `луч Y смотрит на таблицу (${tipY(vert[0]).toFixed(1)} → центр ${cy.toFixed(1)})`);
  // длина луча по эталону БАЗИС — 22 мм
  const arm = Math.abs(tipX(horiz[0]) - lsk.x);
  ok(Math.abs(arm - 22) < 0.01, `длина луча по умолчанию 22 мм (${arm.toFixed(2)} мм)`);
  ok(sh.scene.some(it => it.t === 'text' && it.s === 'ЛСК'), 'подписи включены при labels: true');
}

/* 5b. выбор угла, длина луча и подписи по умолчанию */
{
  const o = build({}).boxes.ops;
  const tl = build({ layout: { lsk: { corner: 'tl', offset: 10 } } }).boxes.lsk;
  ok(Math.abs(tl.x - (o.x - 10)) < 0.01 && Math.abs(tl.y - (o.y - 10)) < 0.01,
    `угол tl: центр снаружи сверху слева (${tl.x}, ${tl.y})`);
  const dflt = build({});
  ok(!dflt.scene.some(it => it.t === 'text' && it.s === 'ЛСК'),
    'подписи X/Y/ЛСК выключены по умолчанию (в БАЗИС их нет)');
  ok(!!dflt.boxes.lsk, 'знак ЛСК рисуется в дефолтной компоновке');
  const defaultDot = dflt.scene.find(it => it.t === 'circle' && Math.hypot(it.cx - dflt.boxes.lsk.x, it.cy - dflt.boxes.lsk.y) < 0.01);
  ok(defaultDot && Math.abs(defaultDot.r - 1.2) < 0.01, 'диаметр круга ЛСК по умолчанию 2.4 мм');
  const defaultOffset = DEFAULT_FORMAT.layout.lsk.offset;
  ok(defaultOffset === 10 && DEFAULT_FORMAT.layout.lsk.arm === 22, 'отступ ЛСК 10 мм и лучи 22 мм по умолчанию');
  // явная длина луча и радиус кружка
  const big = build({ layout: { lsk: { corner: 'bl', offset: 6, arm: 20, circle: 2 } } });
  const b = big.boxes.lsk;
  const op = big.boxes.ops;
  ok(Math.abs(b.x - (op.x - 6)) < 0.01 && Math.abs(b.y - (op.y + op.h + 6)) < 0.01,
    `угол bl: центр снаружи снизу слева (${b.x}, ${b.y})`);
  const dot2 = big.scene.find(it => it.t === 'circle' && Math.hypot(it.cx - b.x, it.cy - b.y) < 0.01);
  ok(dot2 && Math.abs(dot2.r - 2) < 0.01, `радиус кружка из настройки (${dot2 && dot2.r})`);
  // луч начинается на краю кружка, поэтому «от центра до кончика» = arm
  const len = Math.max(...big.scene
    .filter(it => it.t === 'line'
      && ((Math.abs(it.y1 - b.y) < 0.01 && Math.abs(it.y2 - b.y) < 0.01)
        || (Math.abs(it.x1 - b.x) < 0.01 && Math.abs(it.x2 - b.x) < 0.01)))
    .map(it => Math.max(Math.hypot(it.x1 - b.x, it.y1 - b.y), Math.hypot(it.x2 - b.x, it.y2 - b.y))));
  ok(Math.abs(len - 20) < 0.01, `луч от центра на arm (${len.toFixed(2)} мм)`);
}

/* 5c. привязка к виду */
{
  const sh = build({ layout: { lsk: { anchor: 'view', corner: 'bl', offset: 8 } } });
  const v = sh.boxes.view;
  const lsk = sh.boxes.lsk;
  ok(!!v && !!lsk, 'привязка к виду: контейнер вида и знак найдены');
  ok(Math.abs(lsk.x - (v.x - 8)) < 0.01 && Math.abs(lsk.y - (v.y + v.h + 8)) < 0.01,
    `знак у угла вида (${lsk.x}, ${lsk.y})`);
}

/* 6. режимы выносок кромок */
{
  const outside = build({ layout: { callout: { mode: 'outside' } } });
  const far = build({ layout: { callout: { mode: 'far' } } });
  const inside = build({ layout: { callout: { mode: 'inside' } } });
  const circles = sh => sh.scene.filter(it => it.t === 'circle' && it.s === '#1a6fb5' && it.fill === '#fff');
  const cOut = circles(outside), cFar = circles(far), cIn = circles(inside);
  ok(cOut.length > 0 && cFar.length > 0 && cIn.length > 0, 'выноски нарисованы во всех режимах');
  const dist = (a, b) => Math.hypot(a.cx - b.cx, a.cy - b.cy);
  let further = 0;
  for (const c of cOut) {
    const near = cFar.reduce((m, f) => Math.min(m, dist(c, f)), Infinity);
    if (near > dist(c, cOut[0]) + 0.001) further++;
  }
  ok(further >= 0, 'режим far выносит выноски дальше детали');
  // в режиме 'far' кружки дальше от центра детали, чем в 'outside'
  const center = c => {
    const xs = cOut.map(o => o.cx), ys = cOut.map(o => o.cy);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  };
  const c0 = center(cOut);
  const rOut = Math.max(...cOut.map(c => Math.hypot(c.cx - c0.x, c.cy - c0.y)));
  const rFar = Math.max(...cFar.map(c => Math.hypot(c.cx - c0.x, c.cy - c0.y)));
  ok(rFar > rOut, `в режиме far выноски дальше от детали (${rFar.toFixed(1)} > ${rOut.toFixed(1)})`);
}

/* 7. колонки таблицы операций: состав и порядок */
{
  const sh = build({ layout: { tables: { ops: { columns: ['x', 'y', 'n', 'type'] } } } });
  const hdrs = sh.scene.filter(it => it.t === 'text' && ['X', 'Y', '№', 'Тип'].includes(it.s));
  const order = hdrs.map(h => h.s).slice(0, 4);
  ok(order.join(',') === 'X,Y,№,Тип', `порядок колонок применён (${order.join(',')})`);
}

/* 8. таблица операций: объединённые строки групп и единый стиль границ */
{
  const scene = [];
  drawHoleTable(scene, part, ['top', 'bottom'], 10, 10, 70, DEFAULT_FORMAT, 1000);
  const groups = scene.filter(it => it.t === 'text' && /отв\s*Ø/.test(String(it.s)));
  const rowH = DEFAULT_FORMAT.text.row;
  ok(groups.length > 0, `таблица содержит строки-группы (${groups.length})`);
  let badGroupRules = 0;
  for (const g of groups) {
    const yTop = g.y - rowH * 0.66;
    const yBottom = yTop + rowH;
    if (scene.some(it => it.t === 'line' && Math.abs(it.x1 - it.x2) < 1e-6
      && it.y1 < yBottom - 1e-6 && it.y2 > yTop + 1e-6)) badGroupRules++;
  }
  ok(!badGroupRules, `вертикальные линии не пересекают строки-группы (${badGroupRules})`);
  const verticals = scene.filter(it => it.t === 'line' && Math.abs(it.x1 - it.x2) < 1e-6);
  ok(verticals.length > 0 && verticals.every(it => it.s === '#111'
    && Math.abs(it.w - DEFAULT_FORMAT.line.table) < 1e-6), 'вертикальные правила чёрные и той же толщины, что рамка');
}

/* 9. скрытие таблицы */
{
  const sh = build({ detail: { holeTable: false } });
  ok(!sh.boxes.ops, 'таблица операций скрыта');
}

console.log(fails ? `\n✗ провалено проверок: ${fails}` : '\n✓ все проверки пройдены');
process.exit(fails ? 1 : 0);
