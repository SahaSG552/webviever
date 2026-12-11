// estimate.js — смета (priced estimate) по документу чертежа (collectDrawing).
//
// ЧЕСТНОСТЬ прежде всего: цены в актуальной базе материалов (LITE_MAIN.FDB →
// public/db/materials.json) есть почти только у фурнитуры (493/578, тип 4,
// MEASURE='шт'); у листовых — 1/2182 (погонная штанга, MEASURE='м'), у кромок —
// 0/2120. Поэтому отсутствующая цена — это unitPrice=null/total=null и пометка
// в ноте, а НЕ ноль и НЕ выдуманное число. Валюта и НДС в выгрузке базы не
// указаны (полей нет) — деньги ниже это просто числа из PRICE базы.
//
// Единицы цены берутся из MEASURE строки базы и ОБЯЗАНЫ совпасть с единицей
// сметы (панель — м² по заготовке, кромка/профиль — м, фурнитура — шт);
// несовпадение (цена за м² у профиля в метрах) — тоже «цена не применена».
// Коэффициенты COEF_EXC/COEF_CUT не применяются: их семантика в доках базы не
// зафиксирована, а COEF_MEASURE в публикации везде 1.0000.
//
// Резолверы не дублируем: кромка ищется существующим edgeMaterialByName
// (src/materials.js), нормализация имён материала — lookupKeys из mattex.js
// (тот же ключ, что у resolveMaterial в build.js/mattex.js). Цены фурнитуры
// в public/furniture.json нет вообще — там её даёт только поле цены локальной
// записи каталога, если оно задано; основной источник — тип 4 базы материалов.

import { edgeMaterialByName } from '../materials.js';
import { lookupKeys } from '../mattex.js';
import { blankDims } from './spec.js';

const num = (v) => {
  const n = Number(typeof v === 'string' ? v.replace(',', '.') : v);
  return Number.isFinite(n) ? n : 0;
};
const clean = (v) => String(v == null ? '' : v).split(/[\r\n]/)[0].replace(/\v/g, ' ').trim();
const normArt = (v) => String(v == null ? '' : v).trim().toLowerCase();
const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 10000) / 10000;
const measureNorm = (v) => String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, '').replace(/²/g, '2');

const AREA_MEASURES = new Set(['кв.м', 'м2', 'квм']);
const LINEAR_MEASURES = new Set(['м', 'п.м', 'пог.м', 'м.п', 'метр', 'пог']);
const PIECE_MEASURES = new Set(['шт', 'шт.', 'штука']);

/** Деньги для UI: null → «—», иначе рубли с копейками. */
export function fmtMoney(v) {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  return Number(v).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/* ─────────────────────── база материалов ─────────────────────── */

/**
 * Привести базу к виду {F, rows}: принимаем и сырой JSON публикации
 * ({fields, rows} из public/db/materials.json), и загруженную базу
 * из loadMaterials() ({F, rows}), и строки-объекты.
 */
export function normalizeDb(input) {
  if (!input) return null;
  if (Array.isArray(input)) return { F: null, rows: input };
  if (!Array.isArray(input.rows)) return null;
  if (input.F) return input;
  if (Array.isArray(input.fields)) {
    const F = {};
    input.fields.forEach((f, i) => { F[f] = i; });
    return { F, fields: input.fields, rows: input.rows };
  }
  return { F: null, rows: input.rows };
}

export function rowGet(db, row, name) {
  if (!row) return '';
  if (Array.isArray(row)) return db.F && db.F[name] != null ? row[db.F[name]] : '';
  return row[name] == null ? '' : row[name];
}

/** Индексы по ID_M / артикулу / нормализованному имени (ключи lookupKeys). */
export function buildIndex(db) {
  const byId = new Map();
  const byArticle = new Map();
  const byName = new Map();
  const push = (map, key, w) => {
    if (!key) return;
    const list = map.get(key);
    if (list) list.push(w);
    else map.set(key, [w]);
  };
  for (const row of db.rows) {
    if (!row) continue;
    const w = {
      row,
      article: normArt(rowGet(db, row, 'ARTICLE')),
      nameKeys: new Set(lookupKeys(rowGet(db, row, 'NAME'))),
      type: String(rowGet(db, row, 'GROUP_TYPE') ?? ''),
      price: num(rowGet(db, row, 'PRICE')),
    };
    const id = String(rowGet(db, row, 'ID_M') ?? '');
    if (id) byId.set(id, w);
    push(byArticle, w.article, w);
    for (const k of w.nameKeys) push(byName, k, w);
  }
  return { byId, byArticle, byName };
}

/**
 * Найти строку базы по артикулу/имени (+толщина как тай-брейк).
 * Равные по силе кандидаты с разными ценами — неоднозначно (row=null),
 * цену гадать нельзя.
 */
export function matchRow(db, idx, { name, article, thick, types }) {
  const art = normArt(article);
  const pool = new Map();
  for (const w of idx.byArticle.get(art) || []) if (!types || types.includes(w.type)) pool.set(w.row, w);
  for (const k of lookupKeys(name)) {
    for (const w of idx.byName.get(k) || []) if (!types || types.includes(w.type)) pool.set(w.row, w);
  }
  if (!pool.size) return { row: null, reason: 'notfound' };
  const nameKeys = new Set(lookupKeys(name));
  const th = num(thick);
  const score = (w) => {
    let s = 0;
    if (art && w.article === art) s += 4;
    if ([...nameKeys].some((k) => w.nameKeys.has(k))) s += 4;
    const rt = num(rowGet(db, w.row, 'THICKNESS'));
    if (th > 0 && rt > 0) s += Math.abs(rt - th) < 0.01 ? 2 : -2;
    return s;
  };
  const scored = [...pool.values()].map((w) => ({ w, s: score(w) })).filter((x) => x.s > 0);
  if (!scored.length) return { row: null, reason: 'notfound' };
  const topScore = Math.max(...scored.map((x) => x.s));
  const top = scored.filter((x) => x.s === topScore).map((x) => x.w);
  const prices = [...new Set(top.map((w) => w.price).filter((p) => p > 0))];
  if (prices.length > 1) return { row: null, reason: 'ambiguous' };
  top.sort((a, b) => String(rowGet(db, a.row, 'ID_M')).localeCompare(String(rowGet(db, b.row, 'ID_M'))));
  return { row: top[0].row };
}

/** Кромка — существующим резолвером edgeMaterialByName, цена — строкой базы по ID_M. */
function matchEdge(db, idx, butt) {
  try {
    const m = edgeMaterialByName(db, butt.mat, butt.matArt);
    if (m && m.id != null && String(m.id) !== '') {
      const w = idx.byId.get(String(m.id));
      if (w) return { row: w.row };
    }
  } catch { /* фолбэк — общий матч ниже */ }
  return matchRow(db, idx, {
    name: butt.mat || butt.sign || '',
    article: butt.matArt || '',
    thick: butt.thick,
    types: ['3'],
  });
}

/**
 * Цена из каталога фурнитуры (furniture.json цены не содержит — сработает
 * только для локальных записей с полем price/cost). Матч по артикулу/имени.
 */
function furniturePriceIndex(cat) {
  const byArticle = new Map();
  const byName = new Map();
  const visit = (f) => {
    if (!f || typeof f !== 'object') return;
    const price = ['price', 'PRICE', 'unitPrice', 'cost', 'COST'].map((k) => num(f[k])).find((p) => p > 0);
    if (price == null) return;
    const art = normArt(f.article ?? f.ARTICLE ?? String(f.name || '').split('\r').slice(1).join(' '));
    if (art && !byArticle.has(art)) byArticle.set(art, price);
    for (const k of lookupKeys(f.name || '')) if (!byName.has(k)) byName.set(k, price);
  };
  const walk = (x) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') {
      visit(x);
      for (const g of x.groups || []) walk(g.fasteners || []);
      for (const s of x.schemes || []) walk(s);
      walk(x.fasteners || []);
    }
  };
  walk(cat);
  return { byArticle, byName };
}

/* ─────────────────────── сборка сметы ─────────────────────── */

function makeLine(db, idx, kind, name, unit, qty, match, measures, info) {
  const line = { kind, name, unit, qty: r4(qty), unitPrice: null, total: null };
  const notes = [];
  if (info) notes.push(info);
  if (!db) {
    notes.push('база материалов не загружена');
  } else if (!match.row) {
    notes.push(match.reason === 'ambiguous'
      ? 'несколько материалов в базе подходят — цена не выбрана'
      : 'материал не найден в базе');
  } else {
    const price = num(rowGet(db, match.row, 'PRICE'));
    const measure = rowGet(db, match.row, 'MEASURE');
    if (!(price > 0)) {
      notes.push('цена не задана в базе');
    } else if (!measures.has(measureNorm(measure))) {
      notes.push(`в базе цена за «${clean(measure) || '—'}», смета считает в ${unit}`);
    } else {
      line.unitPrice = price;
      line.total = r2(price * line.qty);
    }
  }
  if (notes.length) line.note = notes.join(' — ');
  return line;
}

const matInfo = (name, article) => {
  const parts = [clean(name)];
  if (clean(article)) parts.push(clean(article));
  const s = parts.filter(Boolean).join(' · ');
  return s || '';
};

/**
 * Собрать смету по документу collectDrawing.
 *
 * @param {object} doc результат collectDrawing ({parts, profiles, hardware})
 * @param {object} [opts] {materialsDb, furnitureCatalog}
 *   materialsDb — сырой JSON public/db/materials.json или результат loadMaterials()
 * @returns {{lines: Array<{kind:string,name:string,unit:string,qty:number,unitPrice:number|null,total:number|null,note?:string}>,
 *            totals: {priced:number, unpriced:number}}}
 *   totals.priced — итог по оценённым строкам (сумма округлённых строк),
 *   totals.unpriced — число строк без цены.
 */
export function buildEstimate(doc, opts = {}) {
  const db = normalizeDb(opts.materialsDb);
  const idx = db ? buildIndex(db) : null;
  const furnPrices = opts.furnitureCatalog ? furniturePriceIndex(opts.furnitureCatalog) : null;
  const lines = [];
  const parts = (doc && doc.parts) || [];

  // Панели: площадь заготовки (blankDims) × qty, цена за м².
  for (const part of parts) {
    const panel = part.panel || (part.node && part.node.panel) || {};
    const qty = Math.max(1, num(part.qty) || 1);
    const blank = blankDims(panel, part.size || {});
    const bw = num(blank.blankW) > 0 ? num(blank.blankW) : num(part.size && part.size.w);
    const bh = num(blank.blankH) > 0 ? num(blank.blankH) : num(part.size && part.size.h);
    const area = (bw * bh) / 1e6 * qty;
    const name = clean(part.name) || clean(part.desig) || `Панель ${part.pos || ''}`.trim();
    const match = db
      ? matchRow(db, idx, { name: clean(part.material), article: part.matArt || '', thick: part.thickness, types: ['2'] })
      : { row: null };
    lines.push(makeLine(db, idx, 'panel', name, 'м²', area, match, AREA_MEASURES,
      matInfo(part.material, part.matArt)));
  }

  // Кромка: погонаж по всем панелям (длина × qty каждой позиции), цена за м.
  const edges = new Map();
  for (const part of parts) {
    const panel = part.panel || (part.node && part.node.panel) || {};
    const qty = Math.max(1, num(part.qty) || 1);
    for (const butt of panel.butts || []) {
      if (!butt) continue;
      const lenMm = num(butt.length ?? butt.len ?? butt.l);
      if (!(lenMm > 0)) continue;
      const key = `${normArt(butt.matArt || '')}|${clean(butt.mat || butt.sign || '').toLowerCase()}`;
      const agg = edges.get(key);
      if (agg) agg.lenMm += lenMm * qty;
      else edges.set(key, { lenMm: lenMm * qty, butt });
    }
  }
  for (const { lenMm, butt } of edges.values()) {
    const name = clean(butt.mat) || clean(butt.sign) || 'Кромка';
    const dims = [num(butt.thick) || '', num(butt.width) || ''].filter(Boolean).join('×');
    const match = db ? matchEdge(db, idx, butt) : { row: null };
    lines.push(makeLine(db, idx, 'edge', name, 'м', lenMm / 1000, match, LINEAR_MEASURES,
      matInfo(butt.matArt ? `${name}` : '', butt.matArt) + (dims ? (butt.matArt ? ' · ' : '') + dims + ' мм' : '')));
  }

  // Профили: длина × qty, цена за м (погонный материал базы, тип 2 + MEASURE='м').
  for (const p of (doc && doc.profiles) || []) {
    const qty = Math.max(1, num(p.qty) || 1);
    const name = clean(p.name) || clean(p.desig) || 'Профиль';
    const match = db
      ? matchRow(db, idx, { name: clean(p.material), article: p.matArt || p.article || '', types: ['2'] })
      : { row: null };
    lines.push(makeLine(db, idx, 'profile', name, 'м', num(p.length) / 1000 * qty, match, LINEAR_MEASURES,
      matInfo(p.material, p.matArt || p.article || '')));
  }

  // Фурнитура: qty × цена за шт (каталог, если цена задана локально; иначе тип 4 базы).
  for (const h of (doc && doc.hardware) || []) {
    const qty = Math.max(0, num(h.qty));
    const name = clean(h.name) || clean(h.material) || 'Фурнитура';
    const article = h.article || h.artPos || '';
    let line = null;
    if (furnPrices) {
      const art = normArt(article);
      const byKey = lookupKeys(h.name || h.material || '');
      const price = (art && furnPrices.byArticle.get(art)) || byKey.map((k) => furnPrices.byName.get(k)).find((p) => p > 0);
      if (price > 0) {
        line = { kind: 'hardware', name, unit: 'шт', qty: r4(qty), unitPrice: price, total: r2(price * qty) };
        const info = matInfo(h.material, article);
        if (info) line.note = info;
      }
    }
    if (!line) {
      const match = db
        ? matchRow(db, idx, { name: clean(h.name) || clean(h.material), article, types: ['4'] })
        : { row: null };
      line = makeLine(db, idx, 'hardware', name, 'шт', qty, match, PIECE_MEASURES,
        matInfo(h.material, article));
    }
    lines.push(line);
  }

  const priced = r2(lines.reduce((s, l) => s + (l.total == null ? 0 : l.total), 0));
  const unpriced = lines.filter((l) => l.total == null).length;
  return { lines, totals: { priced, unpriced } };
}
