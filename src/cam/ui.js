// ui.js -- панель «CAM» (sk-cam, фаза N4 docs/agents/nesting-cam-plan.md).
//
// Конвенция panels-layout: только addPanel(), temp + префикс sk-, знак из
// PANEL_ICONS ('sk-cam' -> 'cam'), цвета/метрики -- только токены.
// Открывается из меню «Экспорт» (window.__fileops.cam), как sk-nesting.
//
// Деталь: выделенная в 3D панель (getSelectedNodes), иначе выбор из списка
// позиций документа; без выбора -- честная подсказка, операций нет.

import { addPanel, setPanelVisible } from '../panels.js';
import { emptyState } from '../ui/design/empty.js';
import { collectDrawing } from '../draw/collect.js';
import { primsToPoints } from '../sketch/geom2d.js';
import { camDocumentForNode } from './operations.js';
import { toolpathsForOperations, resolveCamParams, elemsToPrims, DEFAULT_CAM_PARAMS } from './toolpath.js';
import { emitGrbl } from './grbl.js';

const PANEL_ID = 'sk-cam';
const PARAMS_KEY = 'bv.cam.params.v1';

const CSS = `
.bv-cam{font:var(--bv-fs)/var(--bv-lh) var(--bv-font-ui);color:var(--bv-ink);display:flex;flex-direction:column;height:100%}
.bv-cam .body{overflow:auto;padding:var(--bv-sp-2);display:flex;flex-direction:column;gap:var(--bv-sp-2);flex:1;min-height:0}
.bv-cam button{height:var(--bv-control-h);padding:0 var(--bv-sp-3);background:var(--bv-bg-control);color:var(--bv-ink-2);
  border:1px solid var(--bv-line-strong);border-radius:var(--bv-r-sm);cursor:pointer;font:var(--bv-fs-sm)/1 var(--bv-font-ui)}
.bv-cam button:hover{background:var(--bv-bg-hover);color:var(--bv-ink)}
.bv-cam button.primary{background:var(--bv-accent);border-color:var(--bv-accent);color:var(--bv-accent-ink)}
.bv-cam button:disabled{opacity:var(--bv-disabled-opacity);cursor:default}
.bv-cam fieldset{margin:0;padding:var(--bv-sp-2) var(--bv-sp-3);border:1px solid var(--bv-line);border-radius:var(--bv-r-sm);background:var(--bv-bg-raised);min-width:0}
.bv-cam legend{padding:0 var(--bv-sp-1);color:var(--bv-ink-2);font-size:var(--bv-fs-sm);font-weight:500}
.bv-cam .hint,.bv-cam .stat{color:var(--bv-ink-3);font-size:var(--bv-fs-sm)}
.bv-cam .warn{color:var(--bv-danger);font-size:var(--bv-fs-sm)}
.bv-cam .row{display:flex;align-items:center;gap:var(--bv-sp-1);flex-wrap:wrap;margin-top:var(--bv-sp-1)}
.bv-cam label{display:inline-flex;align-items:center;gap:var(--bv-sp-1);color:var(--bv-ink-2);font-size:var(--bv-fs-sm)}
.bv-cam input[type=number],.bv-cam select{height:26px;background:var(--bv-bg-control);color:var(--bv-ink);
  border:1px solid var(--bv-line-input);border-radius:var(--bv-r-sm);padding:2px var(--bv-sp-1);font:var(--bv-fs-sm)/1 var(--bv-font-ui)}
.bv-cam input[type=number]:focus,.bv-cam select:focus{border-color:var(--bv-accent);outline:none}
.bv-cam input.p{width:58px}
.bv-cam select.part{flex:1;min-width:200px}
.bv-cam .ops label{display:flex;align-items:flex-start;gap:var(--bv-sp-2);padding:2px 0;color:var(--bv-ink)}
.bv-cam .skipped{color:var(--bv-ink-3);font-size:var(--bv-fs-sm)}
.bv-cam .skipped .rowline{padding:1px 0}
.bv-cam .preview{background:var(--bv-paper);border:1px solid var(--bv-paper-line);border-radius:var(--bv-r-sm);padding:var(--bv-sp-1)}
.bv-cam .preview svg{width:100%;height:auto;display:block}
.bv-cam svg .contour{fill:none;stroke:var(--bv-paper-ink);stroke-width:3}
.bv-cam svg .pocket{fill:none;stroke:var(--bv-ink-3);stroke-width:2}
.bv-cam svg .hole{fill:none;stroke:var(--bv-accent);stroke-width:2}
.bv-cam svg .tp{fill:none;stroke:var(--bv-accent);stroke-width:2;opacity:.75}
.bv-cam svg .tp-pocket{stroke:var(--bv-ink-2)}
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
const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

function safeStorage() {
  try { return window.localStorage; } catch { return null; }
}

function loadParams() {
  let saved = {};
  try { saved = JSON.parse(safeStorage()?.getItem(PARAMS_KEY) || '{}') || {}; } catch { saved = {}; }
  return {
    params: resolveCamParams({ ...DEFAULT_CAM_PARAMS, ...saved }),
    face: saved.face === 'top' || saved.face === 'bottom' ? saved.face : 'auto',
  };
}

function download(data, mime, name) {
  const blob = new Blob([data], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

const TYPE_LABEL = { 'contour-cut': 'Контур (раскрой)', drill: 'Сверление', pocket: 'Карман/выборка' };
const SIDE_LABEL = { top: 'верх', bottom: 'низ', both: 'сквозь', side: 'торец' };

function opLabel(op) {
  const side = SIDE_LABEL[op.side] || op.side || '';
  if (op.type === 'drill') return `${TYPE_LABEL[op.type]} Ø${op.d} · ${op.through ? 'сквозное' : `глубина ${op.depth}`} · ${side}`;
  return `${TYPE_LABEL[op.type] || op.type} · глубина ${op.depth} · ${side}`;
}

let panel = null;

/**
 * Открыть (или показать) панель CAM.
 * @param {object} [opts] {getModel: () => model|null, getSelectedNodes: () => node[]}
 */
export function openCamPanel(opts = {}) {
  ensureStyle();
  if (!panel) {
    const host = document.createElement('div');
    host.className = 'bv-cam';
    panel = createPanel(host, opts);
    addPanel(PANEL_ID, 'CAM', host, 'right', { temp: true, float: { w: 460, h: 640 } });
  } else {
    panel.setOpts(opts);
  }
  setPanelVisible(PANEL_ID, true);
  panel.refresh();
  return panel.api;
}

function createPanel(host, opts) {
  let getModel = typeof opts.getModel === 'function' ? opts.getModel : () => null;
  let getSelectedNodes = typeof opts.getSelectedNodes === 'function' ? opts.getSelectedNodes : () => [];
  const loaded = loadParams();
  let params = loaded.params;
  let face = loaded.face;
  let parts = [];
  let chosen = -1;
  let doc = null;
  let checked = new Set();
  let toolpaths = [];

  const api = {
    refresh: () => refresh(),
    get operations() { return doc ? doc.operations : []; },
    get toolpaths() { return toolpaths; },
  };

  function saveParams() {
    try { safeStorage()?.setItem(PARAMS_KEY, JSON.stringify({ ...params, face })); } catch { /* private mode */ }
  }

  function refresh() {
    const model = getModel();
    if (!model || !model.root) {
      parts = []; chosen = -1; doc = null; toolpaths = [];
      host.innerHTML = '';
      host.appendChild(emptyState(document, { icon: 'cam', title: 'Нет открытой модели', hint: 'Сначала откройте модель — операции строятся по её панелям.' }));
      return;
    }
    parts = collectDrawing(model).parts || [];
    if (!parts.length) {
      chosen = -1; doc = null; toolpaths = [];
      host.innerHTML = '';
      host.appendChild(emptyState(document, { icon: 'cam', title: 'Нет листовых деталей', hint: 'В текущей модели нет панелей для CAM.' }));
      return;
    }
    // выделенная панель в 3D определяет деталь; ручной выбор без выделения не сбрасываем
    const selUids = new Set((getSelectedNodes() || []).flatMap((n) => [n && n.uid, ...(n && n.uids || [])]).filter((v) => v != null).map(String));
    const selIdx = parts.findIndex((p) => (p.uids || []).some((u) => selUids.has(String(u))) || selUids.has(String(p.node && p.node.uid)));
    if (selIdx >= 0) chosen = selIdx;
    else if (chosen >= parts.length) chosen = -1;
    renderSkeleton();
    if (chosen >= 0) rebuildOps();
    else { doc = null; renderOpsArea(); }
  }

  function partLabel(p) {
    const name = p.desig || p.name || 'деталь';
    return `Поз ${p.pos} — ${name} · ${p.size.w}×${p.size.h} · ${p.thickness} мм`;
  }

  function renderSkeleton() {
    const options = parts.map((p, i) => `<option value="${i}"${i === chosen ? ' selected' : ''}>${esc(partLabel(p))}</option>`).join('');
    const field = (label, key, step) => `<label>${label} <input type="number" class="p" data-p="${key}" min="0" step="${step}" value="${params[key]}" aria-label="${label}"></label>`;
    host.innerHTML = `
      <div class="body">
        <fieldset>
          <legend>Деталь</legend>
          <div class="row"><select class="part" data-part aria-label="Деталь">${options}</select></div>
          <div class="hint" data-hint>${chosen >= 0 ? '' : 'Нет выделенной панели: выделите панель в 3D или выберите деталь в списке.'}</div>
          <div class="row"><label>Грань станка <select data-face aria-label="Грань станка">
            <option value="auto"${face === 'auto' ? ' selected' : ''}>Авто (свои стороны)</option>
            <option value="top"${face === 'top' ? ' selected' : ''}>Только верх</option>
            <option value="bottom"${face === 'bottom' ? ' selected' : ''}>Только низ</option>
          </select></label></div>
        </fieldset>
        <fieldset>
          <legend>Инструмент и режимы</legend>
          <div class="row">
            ${field('Ø инструмента, мм', 'toolD', '0.5')}
            ${field('Обороты', 'rpm', '100')}
            ${field('Подача XY', 'feedXY', '100')}
            ${field('Подача Z', 'feedZ', '50')}
            ${field('Stepdown, мм', 'stepdown', '0.5')}
            ${field('Безоп. высота, мм', 'safeZ', '1')}
          </div>
        </fieldset>
        <div data-ops></div>
        <div data-preview></div>
      </div>`;
    host.querySelector('[data-part]').addEventListener('change', (e) => {
      chosen = Number(e.target.value);
      renderSkeleton();
      rebuildOps();
    });
    host.querySelector('[data-face]').addEventListener('change', (e) => {
      face = e.target.value;
      saveParams();
      rebuildOps();
    });
    host.querySelectorAll('[data-p]').forEach((input) => {
      input.addEventListener('change', () => {
        params = resolveCamParams({ ...params, [input.dataset.p]: num(input.value, params[input.dataset.p]) });
        input.value = params[input.dataset.p];
        saveParams();
        refreshToolpaths();
      });
    });
  }

  function rebuildOps() {
    if (chosen < 0 || !parts[chosen]) { doc = null; return; }
    const part = parts[chosen];
    doc = camDocumentForNode(part.node, { face: face === 'auto' ? undefined : face, pos: part.pos });
    checked = new Set(doc.operations.map((o) => o.id));
    renderOpsArea();
    refreshToolpaths();
  }

  function checkedOps() {
    return doc ? doc.operations.filter((o) => checked.has(o.id)) : [];
  }

  function renderOpsArea() {
    const box = host.querySelector('[data-ops]');
    if (!box) return;
    if (!doc) { box.innerHTML = ''; return; }
    const ops = doc.operations.map((op) => `
      <label><input type="checkbox" data-op="${esc(op.id)}"${checked.has(op.id) ? ' checked' : ''}> <span>${esc(opLabel(op))}</span></label>`).join('');
    const skipped = doc.skipped.length ? `
      <fieldset class="skipped"><legend>Пропущено</legend>
      ${doc.skipped.map((s) => `<div class="rowline">${esc(s.kind === 'hole' ? `Отверстие · ${s.reason}` : s.reason)}</div>`).join('')}
      </fieldset>` : '';
    box.innerHTML = `
      <fieldset class="ops"><legend>Операции (${doc.operations.length})</legend>
        ${ops || '<div class="hint">Операций для выбранной грани нет.</div>'}
        <div class="row">
          <button type="button" class="primary" data-a="gcode">Скачать .gcode</button>
          <button type="button" data-a="json">Скачать операции JSON</button>
        </div>
        <div class="stat" data-stat></div>
      </fieldset>
      ${skipped}`;
    box.querySelectorAll('[data-op]').forEach((cb) => {
      cb.addEventListener('change', () => {
        if (cb.checked) checked.add(cb.dataset.op);
        else checked.delete(cb.dataset.op);
        refreshToolpaths();
      });
    });
    box.querySelector('[data-a=gcode]').addEventListener('click', downloadGcode);
    box.querySelector('[data-a=json]').addEventListener('click', downloadOpsJson);
    const any = checkedOps().length > 0;
    box.querySelector('[data-a=gcode]').disabled = !any;
    box.querySelector('[data-a=json]').disabled = !any;
  }

  function refreshToolpaths() {
    toolpaths = toolpathsForOperations(checkedOps(), params);
    renderPreview();
    const stat = host.querySelector('[data-stat]');
    if (stat) {
      const notes = toolpaths.flatMap((tp) => [
        ...(tp.report.offsetMode === 'flat-fallback' ? ['плоский офсет: дуги расплющены в полилинию'] : []),
        ...(tp.report.notes || []),
      ]);
      stat.innerHTML = notes.length ? notes.map((n) => `<span class="warn">${esc(n)}</span>`).join('<br>') : '';
    }
    const gcodeBtn = host.querySelector('[data-a=gcode]');
    if (gcodeBtn) gcodeBtn.disabled = !checkedOps().length;
    const jsonBtn = host.querySelector('[data-a=json]');
    if (jsonBtn) jsonBtn.disabled = !checkedOps().length;
  }

  const fileBase = () => `cam-pos${doc && doc.source.pos != null ? doc.source.pos : 'x'}`;

  function downloadGcode() {
    const tps = toolpathsForOperations(checkedOps(), params);
    const title = `CAM pos${doc.source.pos} ${doc.source.desig || doc.source.name} side=${face}`;
    download(emitGrbl(tps, { title, safeZ: params.safeZ }), 'text/plain', `${fileBase()}.gcode`);
  }

  function downloadOpsJson() {
    const out = {
      version: 1,
      frame: 'panel-local',
      units: 'mm',
      source: doc.source,
      face,
      params: { ...params },
      operations: checkedOps(),
      skipped: doc.skipped,
    };
    download(JSON.stringify(out, null, 2), 'application/json', `${fileBase()}-ops.json`);
  }

  // ---- превью (SVG, токены бумаги) ----
  const Y = (y) => -y;

  function elemsPath(elems) {
    let d = '';
    let started = false;
    for (const e of elems || []) {
      if (e.t === 'line') {
        d += started ? `L${e.p2.x},${Y(e.p2.y)}` : `M${e.p1.x},${Y(e.p1.y)}L${e.p2.x},${Y(e.p2.y)}`;
        started = true;
      } else if (e.t === 'arc') {
        const a1 = Math.atan2(e.p1.y - e.c.y, e.p1.x - e.c.x);
        const a2 = Math.atan2(e.p2.y - e.c.y, e.p2.x - e.c.x);
        const ccw = e.dir !== false && e.dir !== '0' && e.dir !== 0;
        let sweep = a2 - a1;
        while (ccw && sweep <= 0) sweep += Math.PI * 2;
        while (!ccw && sweep >= 0) sweep -= Math.PI * 2;
        const large = Math.abs(sweep) > Math.PI ? 1 : 0;
        d += `${started ? '' : `M${e.p1.x},${Y(e.p1.y)}`}A${e.r},${e.r} 0 ${large} ${ccw ? 1 : 0} ${e.p2.x},${Y(e.p2.y)}`;
        started = true;
      } else if (e.t === 'circle') {
        const x0 = e.c.x + e.r, y0 = e.c.y, x1 = e.c.x - e.r;
        d += `M${x0},${Y(y0)}A${e.r},${e.r} 0 1 1 ${x1},${Y(y0)}A${e.r},${e.r} 0 1 1 ${x0},${Y(y0)}`;
        started = true;
      }
    }
    return d ? d + 'Z' : '';
  }

  function toolpathPath(tp) {
    let d = '';
    let prev = null;
    for (const m of tp.moves) {
      if (m.mode === 'RAPID') { d += `M${m.x},${Y(m.y)}`; prev = { x: m.x, y: m.y }; continue; }
      if (m.arc && prev) {
        const a1 = Math.atan2(prev.y - m.cy, prev.x - m.cx);
        const a2 = Math.atan2(m.y - m.cy, m.x - m.cx);
        let sweep = m.ccw ? a2 - a1 : a1 - a2;
        while (sweep <= 0) sweep += Math.PI * 2;
        const steps = Math.max(2, Math.ceil(sweep / 0.25));
        for (let i = 1; i <= steps; i++) {
          const a = m.ccw ? a1 + sweep * (i / steps) : a1 - sweep * (i / steps);
          const r = Math.hypot(m.x - m.cx, m.y - m.cy) || Math.hypot(prev.x - m.cx, prev.y - m.cy);
          d += `L${(m.cx + r * Math.cos(a)).toFixed(3)},${Y(m.cy + r * Math.sin(a)).toFixed(3)}`;
        }
      } else {
        d += `L${m.x},${Y(m.y)}`;
      }
      prev = { x: m.x, y: m.y };
    }
    return d;
  }

  function renderPreview() {
    const box = host.querySelector('[data-preview]');
    if (!box) return;
    if (!doc || !checkedOps().length) { box.innerHTML = ''; return; }
    const contourOp = doc.operations.find((o) => o.type === 'contour-cut') || checkedOps()[0];
    const elems = (contourOp && contourOp.elems) || [];
    const pts = primsToPoints(elemsToPrims(elems), 1);
    if (pts.length < 2) { box.innerHTML = ''; return; }
    const x0 = Math.min(...pts.map((p) => p.x)), x1 = Math.max(...pts.map((p) => p.x));
    const y0 = Math.min(...pts.map((p) => p.y)), y1 = Math.max(...pts.map((p) => p.y));
    const margin = Math.max(params.toolD * 3, (x1 - x0) * 0.04, (y1 - y0) * 0.04, 5);
    const pockets = checkedOps().filter((o) => o.type === 'pocket')
      .map((o) => `<path class="pocket" d="${elemsPath(o.elems)}"/>`).join('');
    const holes = checkedOps().filter((o) => o.type === 'drill')
      .map((o) => `<circle class="hole" cx="${o.x}" cy="${Y(o.y)}" r="${o.r}"/>`).join('');
    const paths = toolpaths.map((tp) => `<path class="tp${tp.type === 'pocket' ? ' tp-pocket' : ''}" d="${toolpathPath(tp)}"/>`).join('');
    box.innerHTML = `<div class="preview"><svg viewBox="${x0 - margin} ${-y1 - margin} ${(x1 - x0) + margin * 2} ${(y1 - y0) + margin * 2}" role="img" aria-label="Превью траекторий">
      <path class="contour" d="${elemsPath(elems)}"/>${pockets}${holes}${paths}</svg></div>`;
  }

  return {
    setOpts(next = {}) {
      if (typeof next.getModel === 'function') getModel = next.getModel;
      if (typeof next.getSelectedNodes === 'function') getSelectedNodes = next.getSelectedNodes;
    },
    refresh,
    api,
  };
}
