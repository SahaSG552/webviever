// pdf.js — рендер листов в PDF (pdf-lib): векторная графика + встроенный шрифт
// с кириллицей (Roboto, подмножество глифов собирает pdf-lib).
//
// Модуль не тянет DOM: байты шрифта передаются снаружи (браузер — fetch,
// node — fs). Это позволяет проверять выгрузку в тестах без браузера.

import { PDFDocument, rgb, degrees } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { arcToCubics } from './scene.js';

const MM = 72 / 25.4;   // мм → пункты

function hexColor(hex) {
  if (!hex) return rgb(0, 0, 0);
  let h = String(hex).replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h, 16);
  if (!isFinite(n)) return rgb(0, 0, 0);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

function dashArray(dash) {
  if (!dash) return undefined;
  const d = String(dash).split(/[\s,]+/).filter(Boolean).map(Number);
  return d.length ? d.map(v => v * MM) : undefined;
}

/** Текст → SVG-путь не нужен: рисуем шрифтом. Ширина — по метрикам шрифта. */
function drawText(page, it, ctx) {
  const selected = ctx.fonts?.[ctx.fontFamily] || ctx.fonts?.roboto || {};
  const font = it.bold ? (selected.fontBold || selected.font || ctx.fontBold) : (selected.font || ctx.font);
  if (!font) return;
  const size = it.size * MM;
  const w = font.widthOfTextAtSize(it.s, size);
  // Сдвиг выравнивания — ВДОЛЬ повёрнутой базовой линии. Раньше он вычитался
  // только из X: у вертикальных размеров (rot=-90) текст уезжал влево от
  // размерной линии и не центрировался по ней после выгрузки в PDF.
  const rad = it.rot ? -it.rot * Math.PI / 180 : 0;
  const shift = it.anchor === 'middle' ? -w / 2 : it.anchor === 'end' ? -w : 0;
  const x = it.x * MM + shift * Math.cos(rad);
  const y = (ctx.pageH - it.y) * MM + shift * Math.sin(rad);
  const opts = { x, y, size, font, color: hexColor(it.color) };
  if (it.rot) opts.rotate = degrees(-it.rot);
  page.drawText(it.s, opts);
}

/** Один элемент сцены → PDF. */
export function itemToPdf(page, it, ctx) {
  const X = v => v * MM;
  const Y = v => (ctx.pageH - v) * MM;
  switch (it.t) {
    case 'line':
      page.drawLine({
        start: { x: X(it.x1), y: Y(it.y1) },
        end: { x: X(it.x2), y: Y(it.y2) },
        thickness: it.w * MM,
        color: hexColor(it.s),
        dashArray: dashArray(it.dash)
      });
      break;
    // ВНИМАНИЕ: pdf-lib в drawSvgPath сам переворачивает ось Y (scale(1,-1)),
    // потому что SVG-путь считается «сверху вниз», а PDF — «снизу вверх».
    // Поэтому координаты пути отдаём в СИСТЕМЕ ЛИСТА (Y вниз от верхнего края),
    // а сдвиг задаём через x/y опции: итог = (x + px, y - py).
    // Если заранее перевернуть Y (как делается для line/circle/rect), элемент
    // уедет ЗА нижний край листа: в PDF остаются только «линейные» примитивы,
    // а полигоны (прямоугольник сечения торцевого сверления, контуры пазов) и
    // дуги контура пропадают. Отсюда был баг «торцевые сверления — линия».
    case 'poly': {
      const pts = it.pts.map(p => `${X(p.x)} ${(p.y * MM).toFixed(4)}`).join(' ');
      page.drawSvgPath(`M ${pts} ${it.close ? 'Z' : ''}`, {
        x: 0, y: ctx.pageH * MM,
        borderColor: hexColor(it.s),
        borderWidth: it.w * MM,
        color: it.fill ? hexColor(it.fill) : undefined,
        borderDashArray: dashArray(it.dash)
      });
      break;
    }
    case 'cubic':
      page.drawSvgPath(
        `M ${X(it.p0.x)} ${(it.p0.y * MM).toFixed(4)} C ${X(it.c1.x)} ${(it.c1.y * MM).toFixed(4)} ${X(it.c2.x)} ${(it.c2.y * MM).toFixed(4)} ${X(it.p.x)} ${(it.p.y * MM).toFixed(4)}`,
        {
          x: 0, y: ctx.pageH * MM,
          borderColor: hexColor(it.s), borderWidth: it.w * MM, borderDashArray: dashArray(it.dash)
        }
      );
      break;
    case 'arc': {
      const cub = arcToCubics(it.cx, it.cy, it.r, it.a1, it.a2);
      if (!cub.length) break;
      let d = `M ${X(it.cx + it.r * Math.cos(it.a1))} ${((it.cy + it.r * Math.sin(it.a1)) * MM).toFixed(4)}`;
      for (const c of cub) {
        d += ` C ${X(c.c1.x)} ${(c.c1.y * MM).toFixed(4)} ${X(c.c2.x)} ${(c.c2.y * MM).toFixed(4)} ${X(c.p.x)} ${(c.p.y * MM).toFixed(4)}`;
      }
      page.drawSvgPath(d, {
        x: 0, y: ctx.pageH * MM,
        borderColor: hexColor(it.s), borderWidth: it.w * MM, borderDashArray: dashArray(it.dash)
      });
      break;
    }
    case 'circle':
      page.drawEllipse({
        x: X(it.cx), y: Y(it.cy),
        xScale: it.r * MM, yScale: it.r * MM,
        borderColor: hexColor(it.s), borderWidth: it.w * MM,
        color: it.fill ? hexColor(it.fill) : undefined,
        borderDashArray: dashArray(it.dash)
      });
      break;
    case 'rect':
      page.drawRectangle({
        x: X(it.x), y: Y(it.y + it.h),
        width: it.w * MM, height: it.h * MM,
        borderColor: hexColor(it.s), borderWidth: it.lw * MM,
        color: it.fill ? hexColor(it.fill) : undefined,
        borderDashArray: dashArray(it.dash)
      });
      break;
    case 'text':
      drawText(page, it, ctx);
      break;
    case 'img': {
      const img = ctx.images && ctx.images.get(it.href);
      if (img) {
        page.drawImage(img, { x: X(it.x), y: Y(it.y + it.h), width: it.w * MM, height: it.h * MM });
      }
      break;
    }
    default:
      break;
  }
}

/** data:image/png;base64,… → байты PNG. */
function dataUrlToBytes(href) {
  const i = String(href).indexOf(',');
  const b64 = i >= 0 ? String(href).slice(i + 1) : String(href);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i2 = 0; i2 < bin.length; i2++) out[i2] = bin.charCodeAt(i2);
  return out;
}

/**
 * Листы → PDF.
 * @param {Array} sheets листы (scene)
 * @param {object} opts {font: Uint8Array, fontBold: Uint8Array, title: string}
 */
export async function renderPdf(sheets, opts = {}) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const ctx = { font: null, fontBold: null, pageH: 0, images: new Map() };
  if (opts.font) ctx.font = await doc.embedFont(opts.font, { subset: true });
  if (opts.fontBold) ctx.fontBold = await doc.embedFont(opts.fontBold, { subset: true });
  else ctx.fontBold = ctx.font;
  ctx.fontFamily = opts.fontFamily || 'roboto';
  ctx.fonts = {};
  for (const [name, pair] of Object.entries(opts.fonts || {})) {
    ctx.fonts[name] = {
      font: pair.font ? await doc.embedFont(pair.font, { subset: true }) : null,
      fontBold: pair.fontBold ? await doc.embedFont(pair.fontBold, { subset: true }) : null
    };
    if (!ctx.fonts[name].fontBold) ctx.fonts[name].fontBold = ctx.fonts[name].font;
  }

  // растры (снимок 3D-сцены на титульном листе) — встраиваем один раз
  for (const sheet of sheets) {
    for (const it of sheet.scene || []) {
      if (it.t === 'img' && it.href && !ctx.images.has(it.href)) {
        try {
          ctx.images.set(it.href, await doc.embedPng(dataUrlToBytes(it.href)));
        } catch (e) {
          ctx.images.set(it.href, null);
        }
      }
    }
  }

  for (const sheet of sheets) {
    const page = doc.addPage([sheet.width * MM, sheet.height * MM]);
    ctx.pageH = sheet.height;
    for (const it of sheet.scene || []) itemToPdf(page, it, ctx);
  }
  if (opts.title) doc.setTitle(opts.title);
  if (opts.author) doc.setAuthor(opts.author);
  return doc.save();
}
