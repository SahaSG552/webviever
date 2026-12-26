import { sketchToXml } from './sketch/persist.js';
import { suppressedSet } from './ops/features.js';
// modelxml.js — модель (после правок в дереве) → model.xml в формате parse.js.
// Круг: parse → правки (имя/позиция/видимость/edgeColor/параметры) → serialize → снова открыть.
// Кодировка cp1251 (парсер читает windows-1251); символы вне cp1251 → '?' (как CP1251_FIX в bz_lib).
const E38 = String.fromCharCode(38);
const XA = s => String(s).split(E38).join(E38 + 'amp;').split('<').join(E38 + 'lt;').split('>').join(E38 + 'gt;').split('"').join(E38 + 'quot;');
const A = (k, v) => (v === null || v === undefined || v === '') ? '' : ' ' + k + '="' + XA(v) + '"';
const f = v => String(Math.round(v * 1000) / 1000);
const v3 = p => p ? f(p.x) + ';' + f(p.y) + ';' + f(p.z) : null;
const v2 = p => p ? f(p.x) + ';' + f(p.y) : null;

// производные ключи parse.js — в атрибуты не пишутся (собираются вручную)
const DERIVED = new Set(['pos', 'quat', 'gmin', 'gmax', 'gsize', 'gabmin', 'gabmax', 'children', 'panel', 'fast', 'body', 'mesh', 'notes', 'props', 'addm', 'contour', 'bend', 'butts', 'cuts', 'plastics', 'holes', 'elastic', 'extra', 'sketch', '_orderSynthetic']);

function passthrough(o) {
  let s = '';
  for (const k in o) {
    if (DERIVED.has(k)) continue;
    const v = o[k];
    if (typeof v === 'number') s += A(k, f(v));   // округление, как у Базиса
    else if (typeof v === 'string' || typeof v === 'boolean') s += A(k, v);
  }
  return s;
}

function serContour(c, ind, tag) {
  if (!c || !c.elems || !c.elems.length) return '';
  let s = ind + '<' + tag + A('ccw', c.ccw ? '1' : '0') + '>\n';
  for (const e of c.elems) {
    if (e.t === 'line') s += ind + ' <e t="line"' + A('p1', v2(e.p1)) + A('p2', v2(e.p2)) + '/>\n';
    else if (e.t === 'arc') s += ind + ' <e t="arc"' + A('c', v2(e.c)) + A('p1', v2(e.p1)) + A('p2', v2(e.p2)) + A('dir', e.dir ? '1' : '0') + A('r', f(e.r)) + A('a1', e.a1) + A('a2', e.a2) + '/>\n';
    else if (e.t === 'circle') s += ind + ' <e t="circle"' + A('c', v2(e.c)) + A('r', f(e.r)) + '/>\n';
    else if (e.t === 'list') s += ind + ' <e t="list">\n' + serContour(e.contour, ind + '  ', 'contour') + ind + ' </e>\n';
  }
  return s + ind + '</' + tag + '>\n';
}

/**
 * Атрибуты отверстия (<h>): 'fast' — UID крепежа (число), а НЕ производный
 * ключ узла (в DERIVED 'fast' значит объект <fast>), поэтому пишем его явно.
 */
function holeAttrs(h) {
  let s = '';
  for (const k in h) {
    if (k.startsWith('_')) continue;   // служебные: _part, _health, _lostParts
    if (DERIVED.has(k) && k !== 'fast') continue;
    const v = h[k];
    // Числа — с округлением до 0.001 (как экспортёр Базиса): иначе в XML
    // попадают хвосты float (477.99999999999994) и сверка с эталоном Базиса
    // расходится, хотя геометрия та же.
    if (typeof v === 'number') s += A(k, f(v));
    else if (typeof v === 'string' || typeof v === 'boolean') s += A(k, v);
  }
  return s;
}

function serHoles(arr, ind) {
  if (!arr || !arr.length) return '';
  let s = ind + '<holes>\n';
  for (const h of arr) s += ind + ' <h' + holeAttrs(h) + '/>\n';
  return s + ind + '</holes>\n';
}

/**
 * fast.drill (формат нативного .b3d: {x,y,z,r,depth,axis,sign,mode}) → записи
 * <h> формата model.xml (dx/dy/dz, d — диаметр), как у экспортёра Базиса.
 * Зеркало fastDrillOf из parse.js: ось/знак кодируются dx/dy/dz, r читается
 * из d/2. Без этого конвертации при восстановлении вкладки (снапшот XML)
 * форма сверления крепежа терялась целиком: serializer писал fast.holes,
 * а у фурнитуры из .b3d данные лежат в fast.drill.
 */
function drillToHoles(drill) {
  return (drill || []).map((d) => {
    const axis = d.axis === 0 || d.axis === 1 || d.axis === 2 ? d.axis : -1;
    const sign = Number(d.sign) < 0 ? -1 : 1;
    const dir = [0, 0, 0];
    if (axis >= 0) dir[axis] = sign;
    const r = Number(d.r) || 0;
    return {
      src: 'furn',
      x: Number(d.x) || 0, y: Number(d.y) || 0, z: Number(d.z) || 0,
      dx: dir[0], dy: dir[1], dz: dir[2],
      d: r * 2, r,
      depth: Number(d.depth) || 0,
      mode: Number(d.mode) || 0,
    };
  });
}

function serPanel(p, ind) {
  let s = ind + '<panel' + passthrough(p) + '>\n';
  s += serContour(p.contour, ind + ' ', 'contour');
  if (p.bend) s += serContour(p.bend, ind + ' ', 'bend');
  if (p.sketch) s += sketchToXml(p.sketch, ind + ' ');
  if (p.butts && p.butts.length) {
    s += ind + ' <butts>\n';
    for (const b of p.butts) s += ind + '  <butt' + passthrough(b) + '/>\n';
    s += ind + ' </butts>\n';
  }
  if (p.cuts && p.cuts.length) {
    s += ind + ' <cuts>\n';
    for (const c of p.cuts) {
      s += ind + '  <cut' + passthrough(c) + '>\n';
      s += serContour(c.traj, ind + '   ', 'traj');
      s += serContour(c.prof, ind + '   ', 'prof');
      s += ind + '  </cut>\n';
    }
    s += ind + ' </cuts>\n';
  }
  if (p.plastics && p.plastics.length) {
    s += ind + ' <plastics>\n';
    for (const q of p.plastics) s += ind + '  <plastic' + passthrough(q) + '/>\n';
    s += ind + ' </plastics>\n';
  }
  s += serHoles(p.holes, ind + ' ');
  return s + ind + '</panel>\n';
}

function serNode(n, ind) {
  // Подавление обработок (features.suppressed — массив cut:3/hole:2):
  // атрибут узла; массив через passthrough не проходит. Индексы честные
  // по порядку cuts/holes.
  const supAttr = (n.features && Array.isArray(n.features.suppressed) && n.features.suppressed.length)
    ? n.features.suppressed.map(String).join(',') : null;
  let s = ind + '<node' + passthrough(n)
    + A('pos', v3(n.pos)) + A('quat', n.quat ? v3(n.quat) + ';' + f(n.quat.w) : null)
    + A('gmin', v3(n.gmin)) + A('gmax', v3(n.gmax)) + A('gsize', v3(n.gsize))
    + A('gabmin', v3(n.gabmin)) + A('gabmax', v3(n.gabmax)) + A('suppressed', supAttr) + '>\n';
  if (n.notes) s += ind + ' <notes>' + XA(n.notes) + '</notes>\n';
  if (n.props && n.props.length) {
    s += ind + ' <props>\n';
    for (const p of n.props) s += ind + '  <p' + A('n', p.n) + A('v', p.v) + '/>\n';
    s += ind + ' </props>\n';
  }
  if (n.addm && n.addm.length) {
    s += ind + ' <addm>\n';
    for (const m of n.addm) s += ind + '  <m' + passthrough(m) + '/>\n';
    s += ind + ' </addm>\n';
  }
  if (n.panel) s += serPanel(n.panel, ind + ' ');
  if (n.elastic) {
    const e = n.elastic;
    const v3s = p => p ? f(p.x) + ';' + f(p.y) + ';' + f(p.z) : null;
    s += ind + ' <elastic' + A('min', v3s(e.min)) + A('max', v3s(e.max)) + A('step', v3s(e.step)) + '>\n';
    for (const p of (e.planes || [])) {
      const w = p.weight != null ? p.weight : (p.w != null ? p.w : 1);
      s += ind + '  <plane' + A('axis', p.axis) + A('pos', f(p.pos)) + A('w', f(w)) + '/>\n';
    }
    s += ind + ' </elastic>\n';
  }
  if (n.fast) {
    // Форма сверления: fast.holes (model.xml) либо fast.drill (нативный .b3d).
    // Габарит тела формы (fast.box/fastBox) — атрибут box: «minx;miny;minz;maxx;maxy;maxz»,
    // иначе при снапшоте вкладки он теряется и writer пишет нулевые Min/Max.
    const box = (n.fast && n.fast.box) || n.fastBox;
    const boxAttr = box && box.min && box.max ? A('box', v3(box.min) + ';' + v3(box.max)) : '';
    const fh = (n.fast.holes && n.fast.holes.length) ? n.fast.holes : drillToHoles(n.fast.drill);
    s += ind + ' <fast' + passthrough(n.fast) + boxAttr + '>\n' + serHoles(fh, ind + '  ') + ind + ' </fast>\n';
  }
  if (n.body) {
    const b = n.body;
    s += ind + ' <body' + passthrough(b) + '>\n';
    if (b.groove) {
      // Вырез (класс 4006): <groove gname gsign inside><prof/><traj/></groove>
      const g = { ...b.groove };
      if (g.inside === undefined || g.inside === null || g.inside === '') g.inside = '0';
      s += ind + '  <groove' + passthrough(g) + '>\n';
      s += serContour(b.prof, ind + '   ', 'prof');
      s += serContour(b.traj, ind + '   ', 'traj');
      s += ind + '  </groove>\n';
    } else {
      s += serContour(b.contour, ind + '  ', 'contour');
      s += serContour(b.prof, ind + '  ', 'prof');
      s += serContour(b.traj, ind + '  ', 'traj');
    }
    if (b.line) s += ind + '  <line' + A('p1', v3(b.line.p1)) + A('p2', v3(b.line.p2)) + '/>\n';
    s += ind + ' </body>\n';
  }
  if (n.mesh && n.mesh.length) {
    s += ind + ' <mesh>\n';
    for (const t of n.mesh) s += ind + '  <t' + A('v1', v3(t.v1)) + A('v2', v3(t.v2)) + A('v3', v3(t.v3)) + '/>\n';
    s += ind + ' </mesh>\n';
  }
  // инфо-база: неизвестные теги — обратно как были (не теряем данные)
  if (n.extra && n.extra.length) {
    for (const x of n.extra) {
      if (!x.kids || !x.kids.length) s += ind + ' <' + x.tag + passthrough({ ...x.attrs }) + '>' + XA(x.text || '') + '</' + x.tag + '>\n';
      else {
        s += ind + ' <' + x.tag + passthrough({ ...x.attrs }) + '>\n';
        for (const k of x.kids) s += ind + '  <' + k.tag + passthrough({ ...k.attrs }) + '>' + XA(k.text || '') + '</' + k.tag + '>\n';
        s += ind + ' </' + x.tag + '>\n';
      }
    }
  }
  if (n.children && n.children.length) {
    s += ind + ' <children>\n';
    for (const c of n.children) s += serNode(c, ind + '  ');
    s += ind + ' </children>\n';
  }
  return s + ind + '</node>\n';
}

export function serializeModel(model) {
  let s = '<?xml version="1.0" encoding="windows-1251"?>\n<bazis' + A('file', model.file || '') + '>\n';
  if (model.article) s += '<article' + passthrough(model.article) + '/>\n';
  if (model.root) s += serNode(model.root, '');
  return s + '</bazis>\n';
}

// UTF-16 → cp1251 байты (потери: вне cp1251 → '?')
export function cp1251(str) {
  const out = new Uint8Array(str.length * 2);
  let len = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.codePointAt(i);
    let b = 0x3F;
    if (c < 0x80) b = c;
    else if (c === 0x401) b = 0xA8;
    else if (c === 0x451) b = 0xB8;
    else if (c >= 0x410 && c <= 0x44F) b = c - 0x410 + 0xC0;
    else if (c >= 0xA0 && c <= 0xBF) b = c; // неразрывный пробел, тире и пр. из cp1252-совместимой зоны
    if (c > 0xFFFF) i++;
    out[len++] = b;
  }
  return out.subarray(0, len);
}
