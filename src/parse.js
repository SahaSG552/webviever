// parse.js — model.xml (БАЗИС) → JS-объект
import { sketchFromXml } from './sketch/persist.js';
export function parseBazisXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const root = doc.documentElement;
  if (!root || root.nodeName !== 'bazis') throw new Error('Не <bazis> корень: ' + (root && root.nodeName));
  const model = {
    file: root.getAttribute('file') || '',
    article: null,
    stats: null,
    root: null
  };
  const artEl = root.querySelector(':scope > article');
  if (artEl) model.article = attrs(artEl);
  const statsEl = root.querySelector(':scope > stats');
  if (statsEl) {
    model.stats = attrs(statsEl);
    model.stats.errors = [...statsEl.querySelectorAll('error')].map(e => e.textContent);
  }
  const rootEl = root.querySelector(':scope > node');
  if (rootEl) model.root = parseNode(rootEl);
  return model;
}

function attrs(el) {
  const o = {};
  for (const a of el.attributes) o[a.name] = a.value;
  return o;
}
function num(s) { const v = parseFloat(s); return Number.isFinite(v) ? v : 0; }
function boolOf(v) { return v === true || v === 1 || v === '1' || v === 'true' || v === 'yes'; }
function vec3(s) { if (!s) return null; const p = s.split(';').map(num); return { x: p[0], y: p[1], z: p[2] }; }
function vec2(s) { if (!s) return null; const p = s.split(';').map(num); return { x: p[0], y: p[1] }; }
function quat(s) { if (!s) return null; const p = s.split(';').map(num); return { x: p[0], y: p[1], z: p[2], w: p[3] }; }

function parseNode(el) {
  const n = attrs(el);
  // Подавление обработок — атрибутом узла (пишет modelxml.js): 'cut:3,hole:2'
  // → node.features.suppressed.
  if (typeof n.suppressed === 'string' && n.suppressed) {
    n.features = { ...(n.features || {}), suppressed: n.suppressed.split(',').map(s => s.trim()).filter(Boolean) };
  }
  delete n.suppressed;
  n.pos = vec3(n.pos) || null;
  n.quat = quat(n.quat);
  n.gmin = vec3(n.gmin);
  n.gmax = vec3(n.gmax);
  n.gsize = vec3(n.gsize);
  n.gabmin = vec3(n.gabmin);
  n.gabmax = vec3(n.gabmax);
  n.children = [];

  const notesEl = el.querySelector(':scope > notes');
  if (notesEl) n.notes = notesEl.textContent;
  const propsEl = el.querySelector(':scope > props');
  if (propsEl) n.props = [...propsEl.querySelectorAll('p')].map(p => ({ n: p.getAttribute('n'), v: p.getAttribute('v') }));
  const addmEl = el.querySelector(':scope > addm');
  if (addmEl) n.addm = [...addmEl.querySelectorAll('m')].map(m => attrs(m));

  const panelEl = el.querySelector(':scope > panel');
  if (panelEl) {
    const p = attrs(panelEl);
    p.thickness = num(p.thickness) || 16;
    p.highZ = num(p.highZ); p.lowZ = num(p.lowZ);
    p.contour = parseContour(panelEl.querySelector(':scope > contour'));
    p.sketch = sketchFromXml(panelEl.querySelector(':scope > sketch')) || undefined;
    const bend = panelEl.querySelector(':scope > bend');
    if (bend) p.bend = parseContour(bend);
    const buttsEl = panelEl.querySelector(':scope > butts');
    if (buttsEl) p.butts = [...buttsEl.querySelectorAll('butt')].map(b => {
      const r = attrs(b); r.len = num(r.len); r.thick = num(r.thick); r.width = num(r.width);
      r.allow = num(r.allow); r.clip = boolOf(r.clip); r.over = num(r.over); r.elem = num(r.elem);
      r.cutIndex = r.cutIndex === undefined ? -1 : num(r.cutIndex);
      return r;
    });
    const cutsEl = panelEl.querySelector(':scope > cuts');
    if (cutsEl) p.cuts = [...cutsEl.querySelectorAll('cut')].map(c => {
      const r = attrs(c);
      r.w = num(r.w); r.d = num(r.d); r.ang = num(r.ang); r.r = num(r.r);
      r.off = num(r.off); r.off2 = num(r.off2); r.thick = num(r.thick); r.front = num(r.front);
      r.traj = parseContour(c.querySelector(':scope > traj'));
      r.prof = parseContour(c.querySelector(':scope > prof'));
      return r;
    });
    const plEl = panelEl.querySelector(':scope > plastics');
    if (plEl) p.plastics = [...plEl.querySelectorAll('plastic')].map(q => attrs(q));
    p.holes = parseHoles(panelEl);
    n.panel = p;
  }

  const fastEl = el.querySelector(':scope > fast');
  if (fastEl) {
    const f = attrs(fastEl);
    f.holes = parseHoles(fastEl);
    // fast.drill — форма сверления в СК крепежа {x,y,z,r,depth,axis,sign,mode}:
    // нативный writer .b3d пишет присадку только по drill (native-doc.js), а
    // model.xml несёт дыры как <h dx/dy/dz> — конвертируем при чтении
    // (зеркально нативному читателю; в XML drill не сериализуется).
    f.drill = fastDrillOf(f.holes);
    // Габарит тела формы, пишет modelxml.js атрибутом box
    // («minx;miny;minz;maxx;maxy;maxz») — без него writer теряет Min/Max def.
    if (typeof f.box === 'string' && f.box) {
      const p = f.box.split(';').map(num);
      if (p.length === 6) f.box = { min: { x: p[0], y: p[1], z: p[2] }, max: { x: p[3], y: p[4], z: p[5] } };
    }
    n.fast = f;
  }

  const bodyEl = el.querySelector(':scope > body');
  if (bodyEl) {
    const b = attrs(bodyEl);
    b.thick = num(b.thick); b.w = num(b.w); b.h = num(b.h); b.d = num(b.d); b.r = num(b.r);
    b.contour = parseContour(bodyEl.querySelector(':scope > contour'));
    b.prof = parseContour(bodyEl.querySelector(':scope > prof'));
    b.traj = parseContour(bodyEl.querySelector(':scope > traj'));
    // Вырез (класс 4006, node type="groove"): prof/traj вложены в <groove>
    const gr = bodyEl.querySelector(':scope > groove');
    if (gr) {
      b.groove = attrs(gr);
      const gp = parseContour(gr.querySelector(':scope > prof'));
      const gt = parseContour(gr.querySelector(':scope > traj'));
      if (gp) b.prof = gp;
      if (gt) b.traj = gt;
    }
    const line = bodyEl.querySelector(':scope > line');
    if (line) b.line = { p1: vec3(line.getAttribute('p1')), p2: vec3(line.getAttribute('p2')) };
    n.body = b;
  }

  const meshEl = el.querySelector(':scope > mesh');
  if (meshEl) n.mesh = [...meshEl.querySelectorAll('t')].map(t => ({
    v1: vec3(t.getAttribute('v1')), v2: vec3(t.getAttribute('v2')), v3: vec3(t.getAttribute('v3'))
  }));

  const chEl = el.querySelector(':scope > children');
  if (chEl) for (const c of chEl.querySelectorAll(':scope > node')) n.children.push(parseNode(c));

  // эластичность (секущие плоскости: место разрыва, в котором идёт растяжение)
  const elEl = el.querySelector(':scope > elastic');
  if (elEl) {
    const v3s = s => { if (!s) return null; const p = s.split(';').map(num); return { x: p[0], y: p[1], z: p[2] }; };
    n.elastic = {
      min: v3s(elEl.getAttribute('min')), max: v3s(elEl.getAttribute('max')), step: v3s(elEl.getAttribute('step')),
      // weight — доля изменения размера, приходящаяся на плоскость (по умолчанию 1)
      planes: [...elEl.querySelectorAll('plane')].map(p => ({
        axis: p.getAttribute('axis'), pos: num(p.getAttribute('pos')),
        weight: num(p.getAttribute('w')) || 1,
      })),
    };
  }

  // инфо-база: неизвестные теги узла сохраняем как есть (не теряем данные будущих выгрузок)
  const KNOWN = new Set(['notes', 'props', 'addm', 'panel', 'fast', 'body', 'mesh', 'children', 'elastic']);
  n.extra = [];
  for (const ch of el.children) {
    if (ch.tagName === 'node' || KNOWN.has(ch.tagName)) continue;
    const rec = { tag: ch.tagName, attrs: attrs(ch), text: ch.children.length ? null : (ch.textContent || '') };
    rec.kids = [...ch.children].map(k => ({ tag: k.tagName, attrs: attrs(k), text: k.children.length ? null : (k.textContent || '') }));
    n.extra.push(rec);
  }
  return n;
}

function parseHoles(parentEl) {
  const el = parentEl.querySelector(':scope > holes');
  if (!el) return [];
  return [...el.querySelectorAll('h')].map(h => {
    const r = attrs(h);
    r.x = num(r.x); r.y = num(r.y); r.z = num(r.z);
    r.dx = num(r.dx); r.dy = num(r.dy); r.dz = num(r.dz);
    r.d = num(r.d); r.depth = num(r.depth); r.r = num(r.r);
    r.fast = num(r.fast) || null;
    return r;
  });
}

/** Дыры <h> крепежа → форма сверления fast.drill (формат нативного слоя .b3d). */
function fastDrillOf(holes) {
  return (holes || []).map(h => {
    let axis = -1, sign = 1;
    for (let i = 0; i < 3; i++) {
      const c = [h.dx, h.dy, h.dz][i];
      if (Math.abs(c) > 0.5) { axis = i; sign = c > 0 ? 1 : -1; break; }
    }
    return { x: h.x, y: h.y, z: h.z, r: h.r > 0 ? h.r : h.d / 2, depth: h.depth, axis, sign, mode: num(h.mode) };
  });
}

function parseContour(el) {
  if (!el) return null;
  const c = { ccw: el.getAttribute('ccw') === '1', elems: [] };
  for (const e of el.querySelectorAll(':scope > e')) {
    const t = e.getAttribute('t');
    if (t === 'line') c.elems.push({ t, p1: vec2(e.getAttribute('p1')), p2: vec2(e.getAttribute('p2')) });
    else if (t === 'arc') c.elems.push({
      t, c: vec2(e.getAttribute('c')), p1: vec2(e.getAttribute('p1')), p2: vec2(e.getAttribute('p2')),
      dir: e.getAttribute('dir') === '1', r: num(e.getAttribute('r')), a1: e.getAttribute('a1'), a2: e.getAttribute('a2')
    });
    else if (t === 'circle') c.elems.push({ t, c: vec2(e.getAttribute('c')), r: num(e.getAttribute('r')) });
    else if (t === 'list') c.elems.push({ t, contour: parseContour(e.querySelector(':scope > contour')) });
  }
  return c;
}
