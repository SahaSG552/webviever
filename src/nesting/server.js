// server.js — клиент серверного контурного раскроя wm-nesting (sparrow):
// POST /nesting/api/parts/json принимает nestingDocument + materials[] и
// отвечает placements с произвольным углом поворота и возможным mirror.
// Чистый ESM без DOM: fetch инжектируется (тесты) или берётся из globalThis;
// storage для настроек URL тоже инжектируется (в браузере — localStorage).
//
// Ошибки честные и различимые по err.code:
//   'network'  — fetch упал (сервис не запущен / нет сети), есть подсказка с URL
//   'http'     — HTTP != 200, err.status + err.body (тело ответа)
//   'timeout'  — не ответили за timeoutMs (AbortController + гонка с таймером)
//   'bad_json' — тело ответа не парсится как JSON
//   'bad_response' — JSON есть, но нет массива groups

import { nestingDocument } from './parts-json.js';
import { transformedOuter } from './export.js';

export const SERVER_URL_KEY = 'bv.nesting.server.url';
export const TIME_LIMIT_KEY = 'bv.nesting.server.time_limit_s';
// Дефолт — хост-порт 8091: 8090 занят отдельным проектом work-manager,
// сервисы живут независимо на своих портах.
export const DEFAULT_SERVER_URL = 'http://127.0.0.1:8091';
// Дефолт wm-nesting (params time_limit_s=30); сервер сам клампит в 0.5..120.
export const DEFAULT_TIME_LIMIT_S = 30;
export const SERVER_PATH = '/nesting/api/parts/json';

const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

/** Ошибка обращения к сервису раскроя с машиночитаемым code. */
export class NestingServerError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'NestingServerError';
    this.code = code;
    Object.assign(this, extra);
  }
}

/** Полный endpoint из базового URL сервиса (терпит уже полный путь). */
export function serverEndpoint(url) {
  const base = String(url || DEFAULT_SERVER_URL).replace(/\/+$/, '');
  return base.endsWith(SERVER_PATH) ? base : `${base}${SERVER_PATH}`;
}

/**
 * Настройки панели из storage: URL сервиса + бюджет времени.
 * Битые/отсутствующие значения -> дефолты, не падаем.
 */
export function loadServerSettings(storage) {
  let url = DEFAULT_SERVER_URL;
  let timeLimitS = DEFAULT_TIME_LIMIT_S;
  try {
    const rawUrl = storage && typeof storage.getItem === 'function' ? storage.getItem(SERVER_URL_KEY) : null;
    if (rawUrl && String(rawUrl).trim()) url = String(rawUrl).trim();
  } catch { /* битое хранилище — дефолт */ }
  try {
    const rawT = storage && typeof storage.getItem === 'function' ? storage.getItem(TIME_LIMIT_KEY) : null;
    const t = Number(rawT);
    if (rawT != null && rawT !== '' && Number.isFinite(t) && t > 0) timeLimitS = t;
  } catch { /* битое хранилище — дефолт */ }
  return { url, timeLimitS };
}

/** Сохранить URL и бюджет времени в storage (ошибки хранилища молчим). */
export function saveServerSettings(storage, { url, timeLimitS } = {}) {
  if (!storage || typeof storage.setItem !== 'function') return;
  try {
    if (url != null) storage.setItem(SERVER_URL_KEY, String(url));
    if (timeLimitS != null) storage.setItem(TIME_LIMIT_KEY, String(timeLimitS));
  } catch { /* хранилище недоступно — настройки просто не сохранились */ }
}

/**
 * Параметры групп (groupParts: params из material-params) -> materials[]
 * серверного контракта: key/name/matArt/thickness/sheets[{w,h}]/trim_mm/kerf/rotation.
 */
export function materialsFromGroups(groups) {
  return (groups || [])
    .filter((g) => g && g.key)
    .map((g) => {
      const p = g.params || {};
      return {
        key: g.key,
        name: p.name || '',
        matArt: p.matArt || '',
        thickness: Number(p.thickness) || 0,
        sheets: (p.sheets || [])
          .map((s) => ({ w: Number(s && s.w) || 0, h: Number(s && s.h) || 0 }))
          .filter((s) => s.w > 0 && s.h > 0),
        trim_mm: Number(p.trimMm ?? p.trim_mm) || 0,
        kerf: Number(p.kerf) || 0,
        tex: Number(p.tex) || 0,
        pack_axis: p.packAxis || 'optimal',
        spacing: Number(p.spacing) || 0,
        rotation: p.rotation || 'free',
        ...(p.postprocessor ? { postprocessor: p.postprocessor } : {}),
      };
    });
}

function isNestingDocument(doc) {
  return Boolean(doc) && doc.version === 1 && doc.units === 'mm'
    && Array.isArray(doc.parts)
    && doc.parts.every((p) => !(p && p.panel));
}

/**
 * Payload POST /nesting/api/parts/json: nestingDocument (collectDrawing или
 * уже готовый документ) + materials[] из групп + params.time_limit_s.
 * @param {object} doc результат collectDrawing или готовый nestingDocument
 * @param {Array} groups группы groupParts (параметры для materials[])
 * @param {object} [opts] {timeLimitS|time_limit_s|params:{time_limit_s}, materials}
 */
export function buildServerPayload(doc, groups, opts = {}) {
  const materials = Array.isArray(opts.materials) ? opts.materials : materialsFromGroups(groups);
  const rawLimit = opts.timeLimitS ?? opts.time_limit_s ?? opts.params?.time_limit_s;
  const timeLimitS = Number(rawLimit);
  const budget = Number.isFinite(timeLimitS) && timeLimitS > 0 ? timeLimitS : DEFAULT_TIME_LIMIT_S;
  const document = isNestingDocument(doc)
    ? { ...doc, params: { ...(doc.params || {}) } }
    : nestingDocument(doc, {
      materials,
      kerf: opts.kerf,
      spacing: opts.spacing,
      sheet_margin: opts.sheet_margin,
    });
  document.materials = materials;
  document.params = { ...(document.params || {}), time_limit_s: budget };
  const strategies = Array.isArray(opts.strategies) ? opts.strategies.filter(Boolean) : null;
  if (strategies && strategies.length) document.params.strategies = strategies;
  // per-group (воркспейс): spacing/kerf/margin текущего запроса в params —
  // сервер читает entry.spacing, fallback — params.spacing (service.py).
  for (const [k, v] of [['kerf', opts.kerf], ['spacing', opts.spacing], ['sheet_margin', opts.sheet_margin]]) {
    const n = Number(v);
    if (v != null && v !== '' && Number.isFinite(n)) document.params[k] = n;
  }
  return document;
}

/**
 * POST payload на сервер, ответ — как есть (после проверки наличия groups,
 * ничего молча не нормализуем).
 * @param {object} payload результат buildServerPayload
 * @param {object} [opts] {url, timeoutMs=120000, fetchImpl}
 */
export async function solveOnServer(payload, opts = {}) {
  const url = String(opts.url || DEFAULT_SERVER_URL).replace(/\/+$/, '');
  const endpoint = serverEndpoint(url);
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  const timeoutMs = Number(opts.timeoutMs ?? 120000) || 120000;
  if (typeof fetchImpl !== 'function') {
    throw new NestingServerError('network',
      `fetch недоступен в этой среде — некому обратиться к wm-nesting по адресу ${url}. Запущен ли wm-nesting на ${url}?`);
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timedOut = false;
  let timer = null;
  let rejectTimeout;
  const timeoutPromise = new Promise((_, reject) => { rejectTimeout = reject; });
  const timeoutError = () => new NestingServerError('timeout',
    `wm-nesting не ответил за ${timeoutMs} мс (${endpoint}). Попробуйте больший бюджет времени или проверьте, что сервис запущен.`);
  timer = setTimeout(() => {
    timedOut = true;
    try { controller?.abort(); } catch { /* noop */ }
    rejectTimeout(timeoutError());
  }, timeoutMs);
  if (timer && typeof timer.unref === 'function') timer.unref();

  let res;
  try {
    // Гонка с таймером: честный timeout даже если реализация fetch
    // игнорирует signal и никогда не резолвится.
    const fetchPromise = Promise.resolve().then(() => fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: controller ? controller.signal : undefined,
    }));
    fetchPromise.catch(() => {}); // таймер мог выиграть гонку — поздний reject не должен быть unhandled
    res = await Promise.race([fetchPromise, timeoutPromise]);
  } catch (err) {
    if (timedOut || err?.code === 'timeout' || err?.name === 'AbortError') {
      throw err?.code === 'timeout' ? err : timeoutError();
    }
    const detail = err && err.message ? err.message : String(err);
    throw new NestingServerError('network',
      `Не удалось обратиться к wm-nesting по адресу ${url}: ${detail}. Запущен ли wm-nesting на ${url}?`, { cause: err });
  } finally {
    if (timer) clearTimeout(timer);
  }

  const status = res ? Number(res.status) : 0;
  const ok = res && typeof res.ok === 'boolean' ? res.ok : status >= 200 && status < 300;
  if (!ok) {
    let body = '';
    try {
      if (res && typeof res.text === 'function') body = await res.text();
    } catch { /* тело недоступно — статус уже есть */ }
    throw new NestingServerError('http',
      `wm-nesting ответил HTTP ${status || '?'} на ${endpoint}${body ? `: ${String(body).slice(0, 500)}` : ''}`,
      { status, body: String(body) });
  }

  let data;
  try {
    if (res && typeof res.json === 'function') data = await res.json();
    else if (res && typeof res.text === 'function') data = JSON.parse(await res.text());
    else throw new Error('empty response');
  } catch (err) {
    throw new NestingServerError('bad_json',
      `wm-nesting вернул битый JSON (${endpoint}): ${err && err.message ? err.message : String(err)}`, { cause: err });
  }
  if (!data || !Array.isArray(data.groups)) {
    throw new NestingServerError('bad_response',
      `wm-nesting вернул ответ без массива groups (${endpoint}).`);
  }
  return data;
}

// --- Серверный результат -> внутренние листы панели -------------------------
// Лист = группа placement'ов по (group, sheet_n, sheet{w,h}); offset {0,0}
// (trim уже внутри серверных координат), anchor:'origin' (см. export.js).

function partAreaOf(part) {
  if (part && Number(part.area) > 0) return Number(part.area);
  const bw = Number(part?.blank?.blankW) || Number(part?.size?.w) || 0;
  const bh = Number(part?.blank?.blankH) || Number(part?.size?.h) || 0;
  return bw * bh;
}

// Матчинг серверного placement -> наша деталь: серверный group key считается
// сервером из полей детали и может отличаться от нашего ключа группы
// (нормализация имени/артикула разная) — скорим по ключу, артикулу,
// part_id, pos, desig и выбираем лучшую деталь по всем группам.
function matchServerPart(groups, serverGroup, pl) {
  let best = null;
  for (const g of groups || []) {
    const instancesByPart = new Map();
    for (const inst of g.instances || []) {
      if (!instancesByPart.has(inst.part)) instancesByPart.set(inst.part, []);
      instancesByPart.get(inst.part).push(inst);
    }
    for (const part of g.parts || []) {
      let score = 0;
      if (serverGroup && serverGroup.key && g.key === serverGroup.key) score += 4;
      if (pl.part_id != null && String(pl.part_id) === String(part.part_id ?? '')) score += 3;
      if (pl.pos != null && part.pos != null && String(pl.pos) === String(part.pos)) score += 3;
      if (pl.desig && part.desig && String(pl.desig) === String(part.desig)) score += 2;
      if (serverGroup && serverGroup.matArt && part.matArt && String(serverGroup.matArt) === String(part.matArt)) score += 2;
      if (serverGroup && serverGroup.material && part.material
        && String(serverGroup.material) === String(part.material).split(/[\r\n]/)[0]) score += 1;
      if (!best || score > best.score) {
        best = { score, group: g, part, instances: instancesByPart.get(part) || [] };
      }
    }
  }
  return best;
}

/**
 * Ответ сервера {groups:[{key,placements,stats,...}], unplaced,...} ->
 * внутренний результат панели {sheets, unplaced, source:'server', server:{...}}.
 * Placement несёт ссылку part (служебная, в JSON её срезает nestingResultJson).
 */
export function serverResultToSheets(data, groups) {
  const sheets = [];
  const sheetByKey = new Map();
  for (const sg of (data && data.groups) || []) {
    const trimMm = Number(sg.trim_mm) || 0;
    for (const pl of sg.placements || []) {
      const sw = Number(pl.sheet?.w) || Number((sg.sheets || [])[0]?.w) || 0;
      const sh = Number(pl.sheet?.h) || Number((sg.sheets || [])[0]?.h) || 0;
      const sheetKey = `${sg.key}|${pl.sheet_n ?? 0}|${sw}x${sh}`;
      let sheet = sheetByKey.get(sheetKey);
      if (!sheet) {
        sheet = {
          groupKey: sg.key,
          materialName: sg.material || sg.matArt || sg.key,
          format: { w: sw, h: sh },
          offset: { x: 0, y: 0 },
          trimMm,
          placements: [],
          usedArea: 0,
          wastePct: 100,
          sheetNo: sheets.length + 1,
        };
        sheetByKey.set(sheetKey, sheet);
        sheets.push(sheet);
      }
      const matched = matchServerPart(groups, sg, pl);
      const part = matched ? matched.part : null;
      const instIdx = Number(pl.instance) || 0;
      const instanceId = (matched && matched.instances[instIdx]?.instanceId)
        || (matched && matched.instances[0]?.instanceId)
        || `srv:${sg.key}:${pl.part_id}:${instIdx}`;
      const rotation = Number(pl.rotation) || 0;
      const placement = {
        instanceId,
        part_id: pl.part_id != null ? String(pl.part_id) : (part?.part_id ?? ''),
        pos: pl.pos ?? part?.pos ?? null,
        x: Number(pl.x) || 0,
        y: Number(pl.y) || 0,
        rot: rotation,
        rotation,
        mirror: pl.mirror === true || pl.mirror === 1 || pl.mirror === '1',
        anchor: 'origin',
        part,
      };
      // w/h — габариты повёрнутого контура (для подписи масштаба превью)
      if (part) {
        const pts = transformedOuter(part, placement, { x: 0, y: 0 });
        if (pts.length) {
          const xs = pts.map(([x]) => x);
          const ys = pts.map(([, y]) => y);
          placement.w = r2(Math.max(...xs) - Math.min(...xs));
          placement.h = r2(Math.max(...ys) - Math.min(...ys));
        }
      }
      if (matched && sheet.groupKey === sg.key && matched.group.key !== sg.key && sheets.indexOf(sheet) >= 0 && sheet.placements.length === 0) {
        sheet.groupKey = matched.group.key;
      }
      sheet.placements.push(placement);
      sheet.usedArea = r2(sheet.usedArea + partAreaOf(part));
    }
  }
  for (const sheet of sheets) {
    const usableW = Math.max(0, (Number(sheet.format.w) || 0) - 2 * (Number(sheet.trimMm) || 0));
    const usableH = Math.max(0, (Number(sheet.format.h) || 0) - 2 * (Number(sheet.trimMm) || 0));
    const usable = usableW * usableH;
    sheet.wastePct = usable > 0
      ? Math.min(100, Math.max(0, r2(100 * (1 - sheet.usedArea / usable))))
      : 100;
  }
  const unplaced = ((data && data.unplaced) || []).map((u) => ({
    part_id: u.part_id != null ? String(u.part_id) : '',
    ...(u.pos != null ? { pos: u.pos } : {}),
    ...(u.instance != null ? { instance: u.instance } : {}),
    reason: u.reason || 'not placed by server',
  }));
  return {
    source: 'server',
    sheets,
    unplaced,
    server: {
      sheets_used: data?.sheets_used ?? sheets.length,
      parts_placed: data?.parts_placed ?? sheets.reduce((n, s) => n + s.placements.length, 0),
      parts_total: data?.parts_total ?? null,
      utilization: data?.utilization ?? null,
    },
  };
}
