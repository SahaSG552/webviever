// ui.js — панель «Раскрой» (sk-nesting, фазы N2/N3 docs/agents/nesting-cam-plan.md).
//
// Панель временная (temp, префикс sk-) по конвенции panels-layout: создаётся
// только через addPanel(), знак — из PANEL_ICONS ('sk-nesting' -> 'grid'),
// цвета/метрики — только токены design/tokens.css. Открывается из меню
// «Экспорт» (window.__fileops.nesting); повторный вызов показывает панель
// и пересобирает группы по текущей модели.
//
// Параметры материала правятся прямо в панели и сразу пишутся в локальные
// переопределения (bv.nesting.materials.v1, material-params.js).
// ponytail: панель, однажды открытая в 3D, не прячется при входе в 2D-режим
// (sk-* панели механизм main3dPanelIds не трогает) — потолок осознанный,
// лечения без правки sketch/ui.js нет.

import { addPanel, setPanelVisible } from '../panels.js';
import { emptyState } from '../ui/design/empty.js';
import { collectDrawing } from '../draw/collect.js';
import { loadMaterials } from '../materials.js';
import { nestingDocument } from './parts-json.js';
import { createMaterialOverrides, resolveMaterialParams } from './material-params.js';
import { groupParts, instancePartMap } from './group.js';
import { solveNesting } from './solver.js';
import { sheetToDxf, nestingResultJson, transformedOuter } from './export.js';
import {
  buildServerPayload, solveOnServer, serverResultToSheets,
  loadServerSettings, saveServerSettings,
} from './server.js';

const PANEL_ID = 'sk-nesting';

const CSS = `
.bv-nest{font:var(--bv-fs)/var(--bv-lh) var(--bv-font-ui);color:var(--bv-ink);display:flex;flex-direction:column;height:100%}
.bv-nest .acts{display:flex;gap:var(--bv-sp-1);flex-wrap:wrap;align-items:center;padding:var(--bv-sp-2) var(--bv-sp-2) 0}
.bv-nest .body{overflow:auto;padding:var(--bv-sp-2);display:flex;flex-direction:column;gap:var(--bv-sp-2);flex:1;min-height:0}
.bv-nest button{height:var(--bv-control-h);padding:0 var(--bv-sp-3);background:var(--bv-bg-control);color:var(--bv-ink-2);
  border:1px solid var(--bv-line-strong);border-radius:var(--bv-r-sm);cursor:pointer;font:var(--bv-fs-sm)/1 var(--bv-font-ui)}
.bv-nest button:hover{background:var(--bv-bg-hover);color:var(--bv-ink)}
.bv-nest button.primary{background:var(--bv-accent);border-color:var(--bv-accent);color:var(--bv-accent-ink)}
.bv-nest button.primary:hover{color:var(--bv-accent-ink)}
.bv-nest button:disabled{opacity:var(--bv-disabled-opacity);cursor:default}
.bv-nest .stat{color:var(--bv-ink-3);font-size:var(--bv-fs-sm);padding:0 var(--bv-sp-2)}
.bv-nest fieldset{margin:0;padding:var(--bv-sp-2) var(--bv-sp-3);border:1px solid var(--bv-line);border-radius:var(--bv-r-sm);background:var(--bv-bg-raised);min-width:0}
.bv-nest legend{padding:0 var(--bv-sp-1);color:var(--bv-ink-2);font-size:var(--bv-fs-sm);font-weight:500}
.bv-nest .summary,.bv-nest .hint{color:var(--bv-ink-3);font-size:var(--bv-fs-sm)}
.bv-nest .row{display:flex;align-items:center;gap:var(--bv-sp-1);flex-wrap:wrap;margin-top:var(--bv-sp-1)}
.bv-nest label{display:inline-flex;align-items:center;gap:var(--bv-sp-1);color:var(--bv-ink-2);font-size:var(--bv-fs-sm)}
.bv-nest input[type=number],.bv-nest input[type=text],.bv-nest select{height:26px;background:var(--bv-bg-control);color:var(--bv-ink);
  border:1px solid var(--bv-line-input);border-radius:var(--bv-r-sm);padding:2px var(--bv-sp-1);font:var(--bv-fs-sm)/1 var(--bv-font-ui)}
.bv-nest input[type=number]:focus,.bv-nest input[type=text]:focus,.bv-nest select:focus{border-color:var(--bv-accent);outline:none}
.bv-nest input.sheet-w,.bv-nest input.sheet-h{width:64px}
.bv-nest input.trim,.bv-nest input.kerf{width:52px}
.bv-nest input.server-url{flex:1;min-width:180px}
.bv-nest input.time-limit{width:64px}
.bv-nest .server-status{color:var(--bv-ink-3);font-size:var(--bv-fs-sm)}
.bv-nest .server-status.err{color:var(--bv-danger)}
.bv-nest table{border-collapse:collapse;width:100%;font-size:var(--bv-fs-sm);font-variant-numeric:tabular-nums}
.bv-nest th,.bv-nest td{padding:2px var(--bv-sp-1);border-bottom:1px solid var(--bv-line);text-align:right;white-space:nowrap;color:var(--bv-ink-2)}
.bv-nest th:first-child,.bv-nest td:first-child{text-align:left}
.bv-nest tbody tr[data-sheet]{cursor:pointer}
.bv-nest tbody tr[data-sheet]:hover{background:var(--bv-bg-hover)}
.bv-nest tbody tr.sel{background:var(--bv-selected-bg);color:var(--bv-ink)}
.bv-nest .unplaced{color:var(--bv-danger);font-size:var(--bv-fs-sm)}
.bv-nest .preview{background:var(--bv-paper);border:1px solid var(--bv-paper-line);border-radius:var(--bv-r-sm);padding:var(--bv-sp-1)}
.bv-nest .preview svg{width:100%;height:auto;display:block}
.bv-nest svg .sheet-frame{fill:none;stroke:var(--bv-ink-2);stroke-width:6}
.bv-nest svg .trim-frame{fill:none;stroke:var(--bv-ink-3);stroke-width:3;stroke-dasharray:18 10}
.bv-nest svg .part-bg{fill:var(--bv-accent-weak);stroke:var(--bv-accent-line);stroke-width:2}
.bv-nest svg .part-line{fill:none;stroke:var(--bv-accent);stroke-width:2}
.bv-nest svg text{fill:var(--bv-paper-ink);font-family:var(--bv-font-mono);font-weight:600;text-anchor:middle}
`;

let styleAdded = false;
function ensureStyle() {
  if (styleAdded) return;
  styleAdded = true;
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.appendChild(st);
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));
const fmtArea = (mm2) => `${(mm2 / 1e6).toFixed(2)} м²`;
const SOURCE_LABEL = { db: 'из базы материалов', fallback: 'запасной 2440×1220 (в базе нет)', override: 'локально заданы' };
const ROTATION_LABEL = { free: 'свободно (0/90)', grain: 'по зерну (0/180)', fixed: 'фиксировано (0)' };

function safeStorage() {
  try { return window.localStorage; } catch { return null; }
}

function download(data, mime, name) {
  const blob = new Blob([data], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

let panel = null;

/**
 * Открыть (или показать) панель раскроя.
 * @param {object} [opts] {getModel: () => model|null}
 */
export function openNestingPanel(opts = {}) {
  ensureStyle();
  if (!panel) {
    const host = document.createElement('div');
    host.className = 'bv-nest';
    panel = createPanel(host, opts);
    addPanel(PANEL_ID, 'Раскрой', host, 'right', { temp: true, float: { w: 440, h: 640 } });
  } else if (opts.getModel) {
    panel.setGetModel(opts.getModel);
  }
  setPanelVisible(PANEL_ID, true);
  panel.refresh();
  return panel.api;
}

function createPanel(host, opts) {
  let getModel = typeof opts.getModel === 'function' ? opts.getModel : () => null;
  const store = createMaterialOverrides({ storage: safeStorage() });
  let db = null;
  let dbLoaded = false;
  let groups = [];
  let result = null;
  let selectedSheet = 0;
  let refreshSeq = 0;
  let drawingDoc = null;
  const storage = safeStorage();
  let { url: serverUrl, timeLimitS } = loadServerSettings(storage);
  let serverBusy = false;
  let serverStatus = '';
  let serverStatusErr = false;

  const api = {
    refresh: () => refresh(),
    get result() { return result; },
    get groups() { return groups; },
  };

  async function refresh() {
    const seq = ++refreshSeq;
    const model = getModel();
    if (!model || !model.root) {
      groups = [];
      drawingDoc = null;
      result = null;
      renderEmpty('Нет открытой модели', 'Сначала откройте модель — детали для раскроя берутся из неё.');
      return;
    }
    if (!dbLoaded) {
      dbLoaded = true;
      db = await loadMaterials().catch(() => null);
      if (seq !== refreshSeq) return;
    }
    const doc = collectDrawing(model);
    drawingDoc = doc;
    const parts = nestingDocument(doc).parts;
    if (!parts.length) {
      groups = [];
      result = null;
      renderEmpty('Нет листовых деталей', 'В текущей модели нет панелей для раскроя.');
      return;
    }
    const paramsByKey = new Map();
    for (const part of parts) {
      const p = resolveMaterialParams(part, db, store);
      if (!paramsByKey.has(p.key)) paramsByKey.set(p.key, p);
    }
    groups = groupParts(parts, paramsByKey);
    result = null;
    serverStatus = '';
    serverStatusErr = false;
    selectedSheet = 0;
    render();
  }

  function renderEmpty(title, hint) {
    host.innerHTML = '';
    host.appendChild(emptyState(document, { icon: 'grid', title, hint }));
  }

  function groupTitle(g) {
    const p = g.params;
    const name = p.name || p.key;
    return `${name}${p.matArt ? ` · ${p.matArt}` : ''} · ${Number(p.thickness) || 0} мм`;
  }

  function render() {
    const groupsHtml = groups.map((g, gi) => {
      const p = g.params;
      const sheets = (p.sheets || []).map((s, si) => `
        <span class="row" data-sheet-row>
          <label><input type="number" class="sheet-w" min="1" step="1" value="${s.w}" data-g="${gi}" data-si="${si}" aria-label="Ширина листа">×
          <input type="number" class="sheet-h" min="1" step="1" value="${s.h}" data-g="${gi}" data-si="${si}" aria-label="Высота листа">
          <button type="button" data-del-sheet="${gi}:${si}" title="Убрать формат">×</button></label>
        </span>`).join('');
      return `
      <fieldset class="bv-nest-group" data-key="${esc(p.key)}">
        <legend>${esc(groupTitle(g))}</legend>
        <div class="summary">Позиций: ${g.parts.length} · деталей: ${g.qty} · заготовки: ${fmtArea(g.blankArea)}</div>
        <div class="hint">Форматы листов (${esc(SOURCE_LABEL[p.sheetSource] || p.sheetSource)}):</div>
        ${sheets}
        <div class="row"><button type="button" data-add-sheet="${gi}">+ Формат</button></div>
        <div class="row">
          <label>Обрезка, мм <input type="number" class="trim" min="0" step="0.5" value="${p.trimMm}" data-trim="${gi}"></label>
          <label>Пропил (kerf), мм <input type="number" class="kerf" min="0" step="0.5" value="${p.kerf}" data-kerf="${gi}"></label>
          <label>Поворот <select data-rot="${gi}">
            ${Object.keys(ROTATION_LABEL).map((r) => `<option value="${r}"${r === p.rotation ? ' selected' : ''}>${ROTATION_LABEL[r]}</option>`).join('')}
          </select></label>
        </div>
      </fieldset>`;
    }).join('');

    host.innerHTML = `
      <div class="acts">
        <button type="button" data-a="refresh">Обновить детали</button>
        <button type="button" class="primary" data-a="calc">Рассчитать</button>
        <span class="stat" data-a="stat"></span>
      </div>
      <div class="body">
        <fieldset>
          <legend>Контурный раскрой на сервере (wm-nesting, sparrow)</legend>
          <div class="row"><label>Сервис <input type="text" class="server-url" data-server-url value="${esc(serverUrl)}" aria-label="URL сервиса раскроя"></label></div>
          <div class="row">
            <label>Бюджет времени, с <input type="number" class="time-limit" data-time-limit min="0.5" max="120" step="1" value="${esc(timeLimitS)}" aria-label="Бюджет времени на сервере, секунд"></label>
            <button type="button" class="primary" data-a="server-calc"${serverBusy ? ' disabled' : ''}>${serverBusy ? 'Запрос…' : 'Контурный раскрой на сервере'}</button>
          </div>
          <div class="row"><span class="server-status${serverStatusErr ? ' err' : ''}" data-a="server-stat" role="status">${esc(serverStatus)}</span></div>
          <div class="hint">Произвольный угол и зеркало; обрезка листа уже в серверных координатах. Бюджет клампится сервером (0.5–120 с).</div>
        </fieldset>
        ${groupsHtml}
        <div data-a="results"></div>
      </div>`;

    host.querySelector('[data-a=refresh]').addEventListener('click', () => refresh());
    host.querySelector('[data-a=calc]').addEventListener('click', calculate);
    bindServerControls();
    bindGroupEditors();
    if (result) renderResults();
  }

  function recomputeGroupParams(gi) {
    const g = groups[gi];
    if (!g || !g.parts.length) return;
    g.params = resolveMaterialParams(g.parts[0], db, store);
  }

  function bindGroupEditors() {
    host.querySelectorAll('[data-add-sheet]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gi = Number(btn.dataset.addSheet);
        const g = groups[gi];
        const base = (g.params.sheets && g.params.sheets[0]) || { w: 2440, h: 1220 };
        store.setMaterial(g.key, { sheets: [...(g.params.sheets || []), { ...base }] });
        recomputeGroupParams(gi);
        result = null;
        render();
      });
    });
    host.querySelectorAll('[data-del-sheet]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [gi, si] = btn.dataset.delSheet.split(':').map(Number);
        const g = groups[gi];
        const sheets = (g.params.sheets || []).filter((_, i) => i !== si);
        store.setMaterial(g.key, { sheets }); // пустой список -> fallback на базу (material-params)
        recomputeGroupParams(gi);
        result = null;
        render();
      });
    });
    host.querySelectorAll('.sheet-w,.sheet-h').forEach((input) => {
      input.addEventListener('change', () => {
        const gi = Number(input.dataset.g);
        const g = groups[gi];
        const fieldset = input.closest('.bv-nest-group');
        const sheets = [];
        let valid = true;
        fieldset.querySelectorAll('[data-sheet-row]').forEach((row) => {
          const w = Number(row.querySelector('.sheet-w').value);
          const h = Number(row.querySelector('.sheet-h').value);
          if (!(w > 0) || !(h > 0)) valid = false;
          else sheets.push({ w, h });
        });
        store.setMaterial(g.key, { sheets: valid ? sheets : [] });
        recomputeGroupParams(gi);
        result = null;
        render();
        if (!valid) setStat('Пустой/некорректный формат отклонён — взят формат из базы.');
      });
    });
    const numeric = (attr, field) => {
      host.querySelectorAll(`[data-${attr}]`).forEach((input) => {
        input.addEventListener('change', () => {
          const gi = Number(input.dataset[attr]);
          const g = groups[gi];
          const v = Number(input.value);
          if (Number.isFinite(v) && v >= 0) store.setMaterial(g.key, { [field]: v });
          recomputeGroupParams(gi);
          result = null;
          render();
        });
      });
    };
    numeric('trim', 'trimMm');
    numeric('kerf', 'kerf');
    host.querySelectorAll('[data-rot]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const gi = Number(sel.dataset.rot);
        const g = groups[gi];
        store.setMaterial(g.key, { rotation: sel.value });
        recomputeGroupParams(gi);
        result = null;
        render();
      });
    });
  }

  function setStat(msg) {
    const el = host.querySelector('[data-a=stat]');
    if (el) el.textContent = msg;
  }

  function calculate() {
    result = solveNesting(groups);
    selectedSheet = 0;
    renderResults();
    setStat(`Листов: ${result.sheets.length} · не размещено: ${result.unplaced.length}`);
  }

  function setServerStatus(msg, isErr = false) {
    serverStatus = msg;
    serverStatusErr = isErr;
    const el = host.querySelector('[data-a=server-stat]');
    if (el) {
      el.textContent = msg;
      el.className = `server-status${isErr ? ' err' : ''}`;
    }
  }

  function readServerInputs() {
    const urlInput = host.querySelector('[data-server-url]');
    const timeInput = host.querySelector('[data-time-limit]');
    if (urlInput && urlInput.value.trim()) serverUrl = urlInput.value.trim();
    const t = timeInput ? Number(timeInput.value) : NaN;
    if (Number.isFinite(t) && t > 0) timeLimitS = t;
    saveServerSettings(storage, { url: serverUrl, timeLimitS });
    return { url: serverUrl, timeLimitS };
  }

  function bindServerControls() {
    const urlInput = host.querySelector('[data-server-url]');
    const timeInput = host.querySelector('[data-time-limit]');
    if (urlInput) urlInput.addEventListener('change', () => readServerInputs());
    if (timeInput) timeInput.addEventListener('change', () => readServerInputs());
    const btn = host.querySelector('[data-a=server-calc]');
    if (btn) btn.addEventListener('click', () => { calculateServer(); });
  }

  function setServerBusy(busy) {
    serverBusy = busy;
    const btn = host.querySelector('[data-a=server-calc]');
    if (btn) {
      btn.disabled = busy;
      btn.textContent = busy ? 'Запрос…' : 'Контурный раскрой на сервере';
    }
    const calcBtn = host.querySelector('[data-a=calc]');
    if (calcBtn) calcBtn.disabled = busy;
  }

  async function calculateServer() {
    if (serverBusy) return;
    const { url, timeLimitS: budget } = readServerInputs();
    const doc = drawingDoc || (getModel() && getModel().root ? collectDrawing(getModel()) : null);
    if (!doc || !groups.length) {
      setServerStatus('Нет деталей для серверного расчёта — сначала обновите детали.', true);
      return;
    }
    setServerBusy(true);
    setServerStatus('Запрос…');
    try {
      const payload = buildServerPayload(doc, groups, { timeLimitS: budget });
      const data = await solveOnServer(payload, {
        url,
        timeoutMs: Math.max(120000, (budget + 30) * 1000),
      });
      result = serverResultToSheets(data, groups);
      selectedSheet = 0;
      renderResults();
      const placed = data.parts_placed ?? result.sheets.reduce((n, s) => n + s.placements.length, 0);
      const total = data.parts_total != null ? `/${data.parts_total}` : '';
      setServerStatus(`Сервер: листов ${data.sheets_used ?? result.sheets.length} · ${placed}${total} · не размещено: ${result.unplaced.length}`);
      setStat(`Листов: ${result.sheets.length} · не размещено: ${result.unplaced.length}`);
    } catch (e) {
      // Честная строка статуса, не падение панели (solveOnServer различает
      // сеть/HTTP/таймауты/битый JSON в тексте и err.code)
      setServerStatus(e && e.message ? e.message : String(e), true);
    } finally {
      setServerBusy(false);
    }
  }

  function sheetSvg(sheet) {
    const W = Number(sheet.format.w) || 0;
    const H = Number(sheet.format.h) || 0;
    if (!(W > 0) || !(H > 0)) return '';
    const off = sheet.offset || { x: 0, y: 0 };
    // Браузерные листы: trim — offset листа. Серверные: offset {0,0}, trim уже
    // в координатах placements, рамка обрезки — по sheet.trimMm.
    const trimX = sheet.trimMm != null ? Number(sheet.trimMm) || 0 : (Number(off.x) || 0);
    const trimY = sheet.trimMm != null ? Number(sheet.trimMm) || 0 : (Number(off.y) || 0);
    const index = instancePartMap(groups);
    const Y = (y) => H - y;
    const parts = (sheet.placements || []).map((pl) => {
      const part = pl.part || index.get(pl.instanceId);
      const outer = part ? transformedOuter(part, pl, off) : [];
      const pts = outer.map(([x, y]) => `${x},${Y(y)}`).join(' ');
      let bg = '';
      let cx;
      let cy;
      let labelSize;
      if (pl.anchor === 'origin') {
        // Серверный placement: (x,y) — origin повёрнутой детали, подложка-
        // прямоугольник не имеет смысла при произвольном угле; подпись —
        // в центр bbox фактической полилинии на листе.
        if (outer.length) {
          const xs = outer.map(([x]) => x);
          const ys = outer.map(([, y]) => y);
          const bx = Math.min(...xs);
          const by = Math.min(...ys);
          const bw = Math.max(...xs) - bx;
          const bh = Math.max(...ys) - by;
          cx = bx + bw / 2;
          cy = Y(by + bh / 2);
          labelSize = Math.max(16, Math.round(Math.min(bw, bh) / 8));
        } else {
          cx = (Number(pl.x) || 0) + (Number(pl.w) || 0) / 2;
          cy = Y((Number(pl.y) || 0) + (Number(pl.h) || 0) / 2);
          labelSize = 16;
        }
      } else {
        const rx = off.x + pl.x;
        const ry = Y(off.y + pl.y + pl.h);
        cx = rx + pl.w / 2;
        cy = ry + pl.h / 2;
        labelSize = Math.max(16, Math.round(Math.min(pl.w, pl.h) / 8));
        bg = `<rect class="part-bg" x="${rx}" y="${ry}" width="${pl.w}" height="${pl.h}"/>`;
      }
      return bg
        + (pts ? `<polyline class="part-line" points="${pts}"/>` : '')
        + `<text x="${cx}" y="${cy}" font-size="${labelSize}">${esc(pl.part_id)}</text>`;
    }).join('');
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Лист раскроя">`
      + `<rect class="sheet-frame" x="0" y="0" width="${W}" height="${H}"/>`
      + `<rect class="trim-frame" x="${trimX}" y="${trimY}" width="${W - 2 * trimX}" height="${H - 2 * trimY}"/>`
      + parts
      + '</svg>';
  }

  function renderResults() {
    const box = host.querySelector('[data-a=results]');
    if (!box || !result) return;
    const rows = result.sheets.map((s, i) => {
      const g = groups.find((x) => x.key === s.groupKey);
      const mat = g ? (g.params.name || g.params.matArt || s.groupKey) : (s.materialName || s.groupKey);
      const used = Math.round((100 - s.wastePct) * 10) / 10;
      return `<tr data-sheet="${i}" class="${i === selectedSheet ? 'sel' : ''}"><td>Лист ${s.sheetNo}</td>`
        + `<td>${esc(mat)}</td><td>${s.format.w}×${s.format.h}</td><td>${used}%</td><td>${s.wastePct}%</td></tr>`;
    }).join('');
    const unplaced = result.unplaced.length
      ? `<div class="unplaced">${result.unplaced.map((u) => `${esc(u.part_id)}: ${esc(u.reason)}`).join('<br>')}</div>`
      : '';
    const sheet = result.sheets[selectedSheet];
    box.innerHTML = `
      ${result.sheets.length ? `<table><thead><tr><th>Лист</th><th>Материал</th><th>Формат</th><th>Заполнение</th><th>Отход</th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="hint">Ни один лист не раскроен.</div>'}
      ${unplaced}
      ${sheet ? `<div class="preview">${sheetSvg(sheet)}</div>
      <div class="row">
        <button type="button" data-a="dxf">Скачать DXF листа</button>
        <button type="button" data-a="json">Скачать JSON</button>
      </div>` : ''}`;
    box.querySelectorAll('tr[data-sheet]').forEach((tr) => {
      tr.addEventListener('click', () => {
        selectedSheet = Number(tr.dataset.sheet);
        renderResults();
      });
    });
    const dxfBtn = box.querySelector('[data-a=dxf]');
    if (dxfBtn) {
      dxfBtn.addEventListener('click', () => {
        const index = instancePartMap(groups);
        download(sheetToDxf(sheet, index), 'application/dxf', `nesting-sheet-${sheet.sheetNo}.dxf`);
      });
    }
    const jsonBtn = box.querySelector('[data-a=json]');
    if (jsonBtn) {
      jsonBtn.addEventListener('click', () => {
        download(JSON.stringify(nestingResultJson(result, groups), null, 2), 'application/json', 'nesting-result.json');
      });
    }
  }

  return {
    setGetModel(fn) { getModel = fn; },
    refresh,
    api,
  };
}
