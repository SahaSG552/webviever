// src/draw/dxf.js — DXF (R12) одной детали: контур панели + её отверстия.
// Для ЧПУ/раскроя один-в-один в миллиметрах, локальная СК детали (как контур).
// Слои: CUT — наружный и внутренние контуры, HOLES — отверстия присадки (круги).

const fmt = (v) => String(Math.round((Number(v) || 0) * 10000) / 10000);
const deg = (v) => {
  let d = (v * 180) / Math.PI;
  d = ((d % 360) + 360) % 360;
  return d;
};

function entity(layer, kind, body) {
  return `0\n${kind}\n8\n${layer}\n${body}`;
}

function lineEnt(layer, x1, y1, x2, y2) {
  return entity(layer, 'LINE', `10\n${fmt(x1)}\n20\n${fmt(y1)}\n30\n0\n11\n${fmt(x2)}\n21\n${fmt(y2)}\n31\n0\n`);
}

function circleEnt(layer, cx, cy, r) {
  return entity(layer, 'CIRCLE', `10\n${fmt(cx)}\n20\n${fmt(cy)}\n30\n0\n40\n${fmt(r)}\n`);
}

function arcEnt(layer, e) {
  const r = Number(e.r) > 0 ? Number(e.r) : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
  let a1 = deg(Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x));
  let a2 = deg(Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x));
  // DXF ARC всегда идёт против часовой от startAngle к endAngle.
  // dir=false у элемента — дуга по часовой от p1 к p2 ⇒ в DXF меняем старт/конец.
  if (e.dir === false) { const t = a1; a1 = a2; a2 = t; }
  return entity(layer, 'ARC', `10\n${fmt(e.c.x)}\n20\n${fmt(e.c.y)}\n30\n0\n40\n${fmt(r)}\n50\n${fmt(a1)}\n51\n${fmt(a2)}\n`);
}

function contourEntities(contour, layer = 'CUT') {
  const out = [];
  for (const e of (contour && contour.elems) || []) {
    if (!e) continue;
    if (e.t === 'line' && e.p1 && e.p2) out.push(lineEnt(layer, e.p1.x, e.p1.y, e.p2.x, e.p2.y));
    else if (e.t === 'arc' && e.c && e.p1 && e.p2) out.push(arcEnt(layer, e));
    else if (e.t === 'circle' && e.c) out.push(circleEnt(layer, e.c.x, e.c.y, e.r));
    // 'list' (вложенные контуры скетча) в DXF плоско разворачивать не пытаемся:
    // боевые панели плоские, вложенные живут только в 2D-редакторе.
  }
  return out;
}

function holeEntities(panel, layer = 'HOLES') {
  const out = [];
  for (const h of (panel && panel.holes) || []) {
    if (!h) continue;
    const r = Number(h.r) > 0 ? Number(h.r) : (Number(h.d) > 0 ? Number(h.d) / 2 : 0);
    if (!(r > 0)) continue;
    out.push(circleEnt(layer, Number(h.x) || 0, Number(h.y) || 0, r));
  }
  return out;
}

function layerTable(names) {
  let s = '0\nTABLE\n2\nLAYER\n70\n' + names.length + '\n';
  for (const name of names) {
    s += '0\nLAYER\n2\n' + name + '\n70\n0\n62\n7\n6\nCONTINUOUS\n';
  }
  return s + '0\nENDTAB\n';
}

/**
 * DXF-текст одной панели.
 * @param {object} panel — panel модели вьювера ({ contour, holes, ... })
 * @returns {string}
 */
export function panelToDxf(panel) {
  const ents = [...contourEntities(panel && panel.contour), ...holeEntities(panel)];
  return (
    '0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1009\n0\nENDSEC\n' +
    '0\nSECTION\n2\nTABLES\n' +
    '0\nTABLE\n2\nLTYPE\n70\n1\n0\nLTYPE\n2\nCONTINUOUS\n70\n0\n3\nSolid line\n72\n65\n73\n0\n40\n0\n0\nENDTAB\n' +
    layerTable(['CUT', 'HOLES']) +
    '0\nENDSEC\n' +
    '0\nSECTION\n2\nENTITIES\n' +
    ents.join('') +
    '0\nENDSEC\n0\nEOF\n'
  );
}
