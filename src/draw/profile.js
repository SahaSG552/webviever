// profile.js — ЧЕРТЁЖ ПРОФИЛЯ: проекция (вид сбоку) + схема сечения.
//
// Профиль в БАЗИС — протяжка сечения вдоль оси: сечение — это контур в
// локальных XY, длина — протяжка вдоль Z (у экструзии body.thick, знак задаёт
// направление). На чертеже показываем:
//   • проекцию — прямоугольник «длина × высота сечения» с размерами;
//   • сечение — контур в масштабе с размерами W × H и параметрами.

import { line, rect, text, textWidth, circle, poly } from './scene.js';
import { fmtNum, sheetSize } from './format.js';
import { drawFrame, drawTitleBlock, frameRect } from './sheets.js';
import { contourBBox } from '../ops/edit.js';

/** Контур сечения → линии/дуги на листе. */
function drawSection(scene, contour, xf, o) {
  const elems = (contour && contour.elems) || [];
  for (const e of elems) {
    if (e.t === 'line') {
      const p1 = xf(e.p1), p2 = xf(e.p2);
      scene.push(line(p1.x, p1.y, p2.x, p2.y, { w: o.lw, s: o.color }));
    } else if (e.t === 'arc') {
      const r = e.r > 0 ? e.r : Math.hypot(e.p1.x - e.c.x, e.p1.y - e.c.y);
      let a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
      let a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
      if (e.dir) { while (a2 <= a1 + 1e-12) a2 += Math.PI * 2; }
      else { while (a2 >= a1 - 1e-12) a2 -= Math.PI * 2; }
      const n = Math.max(1, Math.ceil(Math.abs(a2 - a1) / (Math.PI / 2)));
      const step = (a2 - a1) / n;
      const k = (4 / 3) * Math.tan(step / 4);
      let a0 = a1;
      const p0 = { x: e.c.x + r * Math.cos(a0), y: e.c.y + r * Math.sin(a0) };
      let cur = xf(p0);
      for (let i = 0; i < n; i++) {
        const a = a0 + step, b = a0 + step * 2;
        const p1 = { x: e.c.x + r * Math.cos(a), y: e.c.y + r * Math.sin(a) };
        const p2 = { x: e.c.x + r * Math.cos(b), y: e.c.y + r * Math.sin(b) };
        const c1 = { x: p0.x + (-r * Math.sin(a0)) * k, y: p0.y + (r * Math.cos(a0)) * k };
        const c2 = { x: p1.x + (r * Math.sin(a)) * k, y: p1.y - (r * Math.cos(a)) * k };
        scene.push({
          t: 'cubic', p0: cur, c1: xf(c1), c2: xf(c2), p: xf(p2),
          w: o.lw, s: o.color
        });
        cur = xf(p2);
        a0 = b;
      }
    } else if (e.t === 'circle') {
      const c = xf(e.c);
      const r = (e.r || 0) * o.k;
      scene.push(circle(c.x, c.y, r, { w: o.lw, s: o.color }));
    }
  }
}

/** Линейный размер с текстом (в мм листа). */
function dim(scene, x1, y1, x2, y2, label, size, o) {
  const horizontal = Math.abs(y2 - y1) < 1e-6;
  scene.push(line(x1, y1, x2, y2, { w: o.dimW, s: '#333' }));
  const arrow = (fx, fy, tx, ty) => {
    const dx = tx - fx, dy = ty - fy;
    const L = Math.hypot(dx, dy) || 1;
    const ux = dx / L, uy = dy / L;
    const A = size * 0.8;
    scene.push(line(tx, ty, tx - ux * A - uy * A * 0.28, ty - uy * A + ux * A * 0.28, { w: o.dimW, s: '#333' }));
    scene.push(line(tx, ty, tx - ux * A + uy * A * 0.28, ty - uy * A - ux * A * 0.28, { w: o.dimW, s: '#333' }));
  };
  arrow(x1, y1, x2, y2); arrow(x2, y2, x1, y1);
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  if (horizontal) scene.push(text(mx, my - size * 0.5, label, { size, anchor: 'middle', color: '#111' }));
  else scene.push(text(mx - size * 0.6, my, label, { size, anchor: 'middle', color: '#111', rot: -90 }));
}

/**
 * Листы чертежей профилей: по одному листу на профиль.
 * На листе — проекция (слева) и сечение (справа) + параметры.
 */
export function buildProfileSheets(doc, format, opts = {}) {
  const sheets = [];
  const profiles = opts.profiles || doc.profiles;
  if (!profiles.length) return sheets;
  const s = sheetSize(format);
  const f = frameRect(format);
  const headerH = format.header.enabled ? format.header.height : 0;
  const gap = 1.5;
  const bandH = format.titleBlock.enabled ? format.titleBlock.height : 0;
  const small = format.text.table;

  profiles.forEach((p, pi) => {
    const scene = [];
    drawFrame(scene, format);
    const box = p.contour ? contourBBox(p.contour) : { x0: 0, y0: 0, x1: 0, y1: 0 };
    const sw = Math.max(1, box.x1 - box.x0);           // ширина сечения
    const sh = Math.max(1, box.y1 - box.y0);           // высота сечения
    const len = Math.max(1, p.length || 0);

    const top = f.y + headerH + 2;
    const bottom = f.y + f.h - gap - bandH - 2;
    const areaH = bottom - top;

    // левая половина — проекция (длина × высота сечения)
    const projW = (f.w - gap * 2) * 0.58;
    const projArea = { x: f.x + gap + 2, y: top + 6, w: projW, h: areaH - 18 };
    // масштаб проекции (с запасом на размерные линии)
    const k = Math.min(projArea.w / len, projArea.h / sh);
    const pw = len * k, ph = sh * k;
    const px = projArea.x + (projArea.w - pw) / 2;
    const py = projArea.y + (projArea.h - ph) / 2 - 4;
    scene.push(rect(px, py, pw, ph, { lw: format.line.thin, s: '#111' }));
    // осевая линия (середина высоты сечения) — пунктир
    scene.push(line(px, py + ph / 2, px + pw, py + ph / 2, {
      w: format.line.thin * 0.8, s: '#888', dash: '4 2'
    }));
    scene.push(text(projArea.x, top, 'Проекция (вид сбоку)', { size: format.text.size, bold: true, color: '#111' }));
    dim(scene, px, py + ph + 6, px + pw, py + ph + 6, fmtNum(len, format.locale), format.text.dim,
      { dimW: format.line.dim });
    dim(scene, px + pw + 6, py, px + pw + 6, py + ph, fmtNum(sh, format.locale), format.text.dim,
      { dimW: format.line.dim });

    // правая половина — сечение (сверху) и параметры (под ним)
    const secX = f.x + gap + 2 + projW + 10;
    const secW = f.x + f.w - gap - 4 - secX;
    const secArea = { x: secX, y: top + 6, w: secW, h: (areaH - 18) * 0.55 };
    scene.push(text(secArea.x, top, 'Сечение', { size: format.text.size, bold: true, color: '#111' }));
    const k2 = Math.min(secArea.w * 0.82 / sw, secArea.h * 0.8 / sh);
    const cw = sw * k2, ch = sh * k2;
    const cx0 = secArea.x + (secArea.w - cw) / 2;
    const cy0 = secArea.y + (secArea.h - ch) / 2;
    const xf = p => ({ x: cx0 + (p.x - box.x0) * k2, y: cy0 + (box.y1 - p.y) * k2 });
    drawSection(scene, p.contour, xf, { lw: format.line.thin, s: '#111', k: k2, color: '#111' });
    dim(scene, cx0, cy0 + ch + 5, cx0 + cw, cy0 + ch + 5, fmtNum(sw, format.locale), format.text.dim,
      { dimW: format.line.dim });
    dim(scene, cx0 + cw + 5, cy0, cx0 + cw + 5, cy0 + ch, fmtNum(sh, format.locale), format.text.dim,
      { dimW: format.line.dim });

    // параметры профиля
    const rows = [
      ['Обозначение', p.desig || '—'],
      ['Наименование', p.name || '—'],
      ['Длина', fmtNum(p.length, format.locale) + ' мм'],
      ['Сечение', fmtNum(sw, format.locale) + ' × ' + fmtNum(sh, format.locale) + ' мм'],
      ['Кол-во', String(p.qty || 1) + ' шт'],
      ['Материал', p.material || '—']
    ];
    let ty = secArea.y + secArea.h + 8;
    for (const [key, val] of rows) {
      scene.push(text(secArea.x, ty, key + ':', { size: small, color: '#555' }));
      const tx = secArea.x + textWidth(key + ': ', small) + 1;
      let fs = small;
      const maxW = secArea.w - (tx - secArea.x);
      while (fs > 1.2 && textWidth(String(val), fs) > maxW) fs -= 0.1;
      scene.push(text(tx, ty, String(val), { size: fs, color: '#111' }));
      ty += small * 1.5;
    }

    drawTitleBlock(scene, format, {
      pos: p.pos || pi + 1,
      partNo: p.desig || p.name,
      size: `${fmtNum(sw, format.locale)}×${fmtNum(sh, format.locale)}`,
      thickness: p.length,
      qty: p.qty || 1,
      material: p.material,
      name: p.name
    }, 'band');

    sheets.push({
      kind: 'profile',
      name: `Профиль ${p.desig || p.name || pi + 1}`,
      title: `Чертёж профиля — ${p.name || p.desig || ''}`.trim(),
      width: s.w,
      height: s.h,
      scene,
      profile: p
    });
  });

  return sheets;
}
