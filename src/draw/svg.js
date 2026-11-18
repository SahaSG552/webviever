// svg.js — рендер сцены листа в SVG (вектор, миллиметры листа).
// SVG используется и для предпросмотра, и для выгрузки одного листа/комплекта.

import { arcToCubics } from './scene.js';

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function num(v) {
  return (Math.round(v * 1000) / 1000);
}

function tagAttr(it) {
  return it && it.tag ? ` data-tag="${esc(it.tag)}"` : '';
}

function dashAttr(dash) {
  if (!dash) return '';
  const d = String(dash).split(/[\s,]+/).filter(Boolean).map(Number);
  if (!d.length) return '';
  return ` stroke-dasharray="${d.map(num).join(' ')}"`;
}

/** Один элемент сцены → SVG-строка. */
export function itemToSvg(it, opts = {}) {
  switch (it.t) {
    case 'line':
      return `<line x1="${num(it.x1)}" y1="${num(it.y1)}" x2="${num(it.x2)}" y2="${num(it.y2)}" stroke="${it.s}" stroke-width="${num(it.w)}"${dashAttr(it.dash)} stroke-linecap="${it.cap || 'butt'}"${tagAttr(it)}/>`;
    case 'poly': {
      const pts = it.pts.map(p => `${num(p.x)},${num(p.y)}`).join(' ');
      const tag = it.close || it.fill ? 'polygon' : 'polyline';
      const fill = it.fill ? ` fill="${it.fill}"` : ' fill="none"';
      return `<${tag} points="${pts}"${fill} stroke="${it.s}" stroke-width="${num(it.w)}"${dashAttr(it.dash)}${tagAttr(it)}/>`;
    }
    case 'cubic': {
      const d = `M ${num(it.p0.x)} ${num(it.p0.y)} C ${num(it.c1.x)} ${num(it.c1.y)} ${num(it.c2.x)} ${num(it.c2.y)} ${num(it.p.x)} ${num(it.p.y)}`;
      return `<path d="${d}" fill="none" stroke="${it.s}" stroke-width="${num(it.w)}"${dashAttr(it.dash)}/>`;
    }
    case 'arc': {
      const cub = arcToCubics(it.cx, it.cy, it.r, it.a1, it.a2);
      if (!cub.length) return '';
      let d = `M ${num(it.cx + it.r * Math.cos(it.a1))} ${num(it.cy + it.r * Math.sin(it.a1))}`;
      for (const c of cub) d += ` C ${num(c.c1.x)} ${num(c.c1.y)} ${num(c.c2.x)} ${num(c.c2.y)} ${num(c.p.x)} ${num(c.p.y)}`;
      return `<path d="${d}" fill="none" stroke="${it.s}" stroke-width="${num(it.w)}"${dashAttr(it.dash)}${tagAttr(it)}/>`;
    }
    case 'circle':
      return `<circle cx="${num(it.cx)}" cy="${num(it.cy)}" r="${num(it.r)}" fill="${it.fill || 'none'}" stroke="${it.s}" stroke-width="${num(it.w)}"${dashAttr(it.dash)}${tagAttr(it)}/>`;
    case 'rect':
      return `<rect x="${num(it.x)}" y="${num(it.y)}" width="${num(it.w)}" height="${num(it.h)}" fill="${it.fill || 'none'}" stroke="${it.s}" stroke-width="${num(it.lw)}"${dashAttr(it.dash)}${tagAttr(it)}/>`;
    case 'text': {
      const anchor = it.anchor === 'middle' ? 'middle' : (it.anchor === 'end' ? 'end' : 'start');
      const tr = it.rot ? ` transform="rotate(${num(it.rot)} ${num(it.x)} ${num(it.y)})"` : '';
      const weight = it.bold ? ' font-weight="500"' : '';
      const style = it.italic ? ' font-style="italic"' : '';
      const family = opts.family || 'Roboto, Arial, sans-serif';
      return `<text x="${num(it.x)}" y="${num(it.y)}" font-family="${family}" font-size="${num(it.size)}" fill="${it.color}" text-anchor="${anchor}"${weight}${style}${tr}${tagAttr(it)}>${esc(it.s)}</text>`;
    }
    case 'img':
      return `<image href="${esc(it.href)}" x="${num(it.x)}" y="${num(it.y)}" width="${num(it.w)}" height="${num(it.h)}" preserveAspectRatio="xMidYMid meet" opacity="${num(it.opacity)}"/>`;
    default:
      return '';
  }
}

/** Лист → SVG-документ. */
export function renderSvg(sheet, opts = {}) {
  const w = sheet.width, h = sheet.height;
  const font = opts.font || 'roboto';
  const family = font === 'jetbrains' ? 'JetBrains Mono, monospace' : font === 'gost' ? 'GOST 2.304-81 Type A, monospace' : font === 'robotomono' ? 'Roboto Mono, monospace' : 'Roboto, Arial, sans-serif';
  const body = (sheet.scene || []).map(item => itemToSvg(item, { ...opts, family })).join('\n');
  const bg = opts.background === false ? '' : `<rect width="${w}" height="${h}" fill="#fff"/>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${num(w)}mm" height="${num(h)}mm" viewBox="0 0 ${num(w)} ${num(h)}">
${bg}
${body}
</svg>`;
}
