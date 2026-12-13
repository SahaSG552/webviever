// workspace.js — полноэкранное окно «Раскрой» (workflow оригинала wm-nesting,
// адаптированный под источник WV-модель): этапы как у оригинала —
// детали (там DXF-инжест) -> материалы/листы+настройки поста -> расчёт карт
// (там jobs/стратегии) -> редактор размещений -> экспорт файлов станка.
// Старая док-панель sk-nesting (ui.js) удалена: вход только этот воркспейс
// (Production-кнопка и меню «Экспорт» зовут __fileops.nesting -> сюда).

import { collectDrawing } from '../draw/collect.js';
import { blankDims } from '../draw/spec.js';
import { loadMaterials } from '../materials.js';
import { nestingDocument, GRAIN_OF_TEX, rotationAllowOfTex } from './parts-json.js';
import { createMaterialOverrides, materialKeyOf } from './material-params.js';
import {
  createGroupsStore, materialsOfParts, effectiveMaterialParams,
  POSTPROCESSORS, NESTING_STRATEGIES, normalizeSheets,
  BAZIS_CRITERIA, BAZIS_SORTS, BAZIS_FIRST_CUTS, normalizeSaw,
} from './groups-store.js';
import { sheetDxfFiles, nestingResultJson } from './export.js';
import { raceGroupStrategies, BROWSER_STRATEGY_IDS, solveBazisGroup } from './strategies.js';
import { mountEditor, findSpot, recalcSheet, bazisSheetOk } from './editor.js';

export const NESTING_STAGES = ['Детали', 'Материалы и группы', 'Раскрой', 'Сохранение'];
export const nextStage = (s) => Math.min(NESTING_STAGES.length - 1, (Number(s) || 0) + 1);
export const prevStage = (s) => Math.max(0, (Number(s) || 0) - 1);

/* ---- этап 1: таблица деталей (сортировка/фильтры/правки) ----------------- */

export const TEX_OPTIONS = [
  { v: 0, label: 'По умолчанию' },
  { v: 1, label: 'Горизонтально' },
  { v: 2, label: 'Вертикально' },
  { v: 3, label: 'Произвольное' },
];

/** Поворот текстуры на 90° (обмен длины/ширины): горизонталь ↔ вертикаль. */
export const flipTex = (tex) => (Number(tex) === 1 ? 2 : Number(tex) === 2 ? 1 : (Number(tex) || 0));

/**
 * Габариты детали для таблицы: ПЕРВЫЙ размер (высота) — всегда вдоль текстуры.
 * Вертикаль (tex=2): вдоль Y ⇒ высота = size.h. Горизонталь (tex=1): вдоль X ⇒
 * высота = size.w (размеры меняются местами относительно вертикали).
 * Без текстуры (tex=0/3): габарит из модели как есть (высота = h, ширина = w).
 */
export function displayDimsOf(p) {
  const w = Number(p && p.size && p.size.w) || 0;
  const h = Number(p && p.size && p.size.h) || 0;
  return Number(p && p.tex) === 2 ? { first: h, second: w } : { first: w, second: h };
}

/** Стабильный ключ детали для выделения/переопределений: первый uid, иначе позиция. */
export const partKeyOf = (p) => String((p && p.uids && p.uids[0]) || (p && (p.pos ?? p.part_id)) || '');

/**
 * Заготовка детали по типу кроя группы:
 *  null    — как посчитал Базис по кромкам (clip/allow из файла);
 *  'finish' — чистовой: деталь идёт в раскрой в точный фактический размер;
 *  'rough'  — черновой: габарит минус толщина кромки по оклеенным сторонам.
 */
export function blankForCutType(part, cutType) {
  if (!part) return { blankW: 0, blankH: 0 };
  const size = part.size || { w: 0, h: 0 };
  if (cutType === 'finish') return { blankW: size.w, blankH: size.h };
  if (cutType !== 'rough') return part.blank || { blankW: size.w, blankH: size.h };
  const panel = {
    contour: part.contour,
    butts: (part.edges || []).map((e) => ({ ...e, clip: 1, allow: 0 })),
  };
  return blankDims(panel, size);
}

const PART_SORT = {
  pos: (p) => Number(p.pos) || 0,
  desig: (p) => p.desig || '',
  name: (p) => p.name || '',
  material: (p) => p.material || '',
  thickness: (p) => Number(p.thickness) || 0,
  w: (p) => Number(p.size && p.size.w) || 0,
  h: (p) => Number(p.size && p.size.h) || 0,
  first: (p) => displayDimsOf(p).first,
  second: (p) => displayDimsOf(p).second,
  blankW: (p) => Number(p.blank && p.blank.blankW) || 0,
  blankH: (p) => Number(p.blank && p.blank.blankH) || 0,
  qty: (p) => Number(p.qty) || 0,
};

export function sortPartsList(parts, key, dir = 1) {
  const f = PART_SORT[key] || PART_SORT.pos;
  return [...(parts || [])].sort((a, b) => {
    const x = f(a), y = f(b);
    const c = typeof x === 'string' || typeof y === 'string'
      ? String(x).localeCompare(String(y), 'ru')
      : (x - y || 0);
    return c * (dir < 0 ? -1 : 1);
  });
}

export function filterPartsList(parts, { text = '', materialKey = '' } = {}) {
  const t = String(text || '').trim().toLowerCase();
  return (parts || []).filter((p) => {
    if (materialKey && materialKeyOf(p) !== materialKey) return false;
    if (!t) return true;
    const hay = [p.pos, p.desig, p.name, p.material, p.matArt].map((v) => String(v ?? '').toLowerCase()).join(' ');
    return hay.includes(t);
  });
}

const PART_OVERRIDES_KEY = 'bv.nesting.part-overrides.v1';

export function loadPartOverrides(storage) {
  try {
    const raw = storage && storage.getItem(PART_OVERRIDES_KEY);
    const o = raw ? JSON.parse(raw) : null;
    return o && typeof o === 'object' ? o : {};
  } catch { return {}; }
}

export function savePartOverrides(storage, overrides) {
  try { if (storage) storage.setItem(PART_OVERRIDES_KEY, JSON.stringify(overrides || {})); } catch { /* без persistence */ }
}

function rot90Pt(x, y, H) { return { x: H - y, y: x }; }

/**
 * Применить переопределения деталей (текстура/обмен габарита) к списку parts.
 * swapWH = деталь повёрнута на 90° для раскроя: заготовка и контур
 * поворачиваются, текстура зеркалится (1↔2). Возвращает новые объекты.
 */
export function applyPartOverrides(parts, overrides = {}) {
  return (parts || []).map((p) => {
    const ov = overrides[partKeyOf(p)];
    if (!ov || (!ov.swapWH && ov.tex == null)) return p;
    const out = { ...p };
    let tex = ov.tex != null ? Number(ov.tex) || 0 : (Number(p.tex) || 0);
    if (ov.swapWH) {
      const outer = (((p.contours || [])[0] || {}).outer) || [];
      const H = outer.reduce((m, pt) => Math.max(m, Number(pt[1]) || 0), 0);
      const rotArr = ([x, y]) => { const q = rot90Pt(x, y, H); return [q.x, q.y]; };
      const rotPt = (pt) => (pt ? rot90Pt(pt.x, pt.y, H) : pt);
      out.contours = (p.contours || []).map((c) => ({ ...c, outer: (c.outer || []).map(rotArr) }));
      if (p.contour && p.contour.elems) {
        out.contour = {
          ...p.contour,
          elems: p.contour.elems.map((e) => {
            if (!e) return e;
            const n = { ...e };
            if (n.p1) n.p1 = rotPt(n.p1);
            if (n.p2) n.p2 = rotPt(n.p2);
            if (n.c) n.c = rotPt(n.c);
            return n;
          }),
        };
      }
      out.holes = (p.holes || []).map((h) => { const q = rot90Pt(h.x || 0, h.y || 0, H); return { ...h, x: q.x, y: q.y }; });
      out.size = { w: p.size && p.size.h, h: p.size && p.size.w };
      if (p.blank) out.blank = { blankW: p.blank.blankH, blankH: p.blank.blankW };
      tex = flipTex(tex);
    }
    out.tex = tex;
    out.grain = GRAIN_OF_TEX[tex] || 'default';
    out.rotation_allow = rotationAllowOfTex(tex);
    return out;
  });
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}));
const fmtArea = (mm2) => `${((Number(mm2) || 0) / 1e6).toFixed(2)} м²`;
const ROTATION_LABEL = { free: 'свободно (0/90)', grain: 'по зерну (0/180)', fixed: 'фиксировано (0)' };

const CSS = `
.bv-nest-ws{position:fixed;inset:0;z-index:1300;background:var(--bv-bg-app);color:var(--bv-ink);
  font:var(--bv-fs)/var(--bv-lh) var(--bv-font-ui);display:flex;flex-direction:column}
.bv-nest-ws[hidden]{display:none}
.bv-nest-ws .head{display:flex;align-items:center;gap:var(--bv-sp-4);padding:var(--bv-sp-3) var(--bv-sp-5);
  background:var(--bv-bg-header);border-bottom:1px solid var(--bv-line)}
.bv-nest-ws .head h1{font-size:var(--bv-fs-lg);font-weight:600;margin:0}
.bv-nest-ws .stepper{display:flex;gap:var(--bv-sp-1);flex:1;flex-wrap:wrap}
.bv-nest-ws .step{height:var(--bv-control-h);padding:0 var(--bv-sp-4);background:transparent;color:var(--bv-ink-3);
  border:1px solid var(--bv-line);border-radius:var(--bv-r-sm);cursor:pointer;font:var(--bv-fs-sm)/1 var(--bv-font-ui)}
.bv-nest-ws .step.cur{background:var(--bv-selected-bg);color:var(--bv-ink);border-color:var(--bv-accent-line)}
.bv-nest-ws .body{flex:1;min-height:0;overflow:auto;padding:var(--bv-sp-5);display:flex;flex-direction:column;gap:var(--bv-sp-4)}
.bv-nest-ws .foot{display:flex;gap:var(--bv-sp-2);justify-content:space-between;align-items:center;
  padding:var(--bv-sp-3) var(--bv-sp-5);background:var(--bv-bg-header);border-top:1px solid var(--bv-line)}
.bv-nest-ws button{height:var(--bv-control-h);padding:0 var(--bv-sp-4);background:var(--bv-bg-control);color:var(--bv-ink-2);
  border:1px solid var(--bv-line-strong);border-radius:var(--bv-r-sm);cursor:pointer;font:var(--bv-fs-sm)/1 var(--bv-font-ui)}
.bv-nest-ws button:hover{background:var(--bv-bg-hover);color:var(--bv-ink)}
.bv-nest-ws button.primary{background:var(--bv-accent);border-color:var(--bv-accent);color:var(--bv-accent-ink)}
.bv-nest-ws button:disabled{opacity:var(--bv-disabled-opacity);cursor:default}
.bv-nest-ws input[type=number],.bv-nest-ws input[type=text],.bv-nest-ws select{height:26px;background:var(--bv-bg-control);
  color:var(--bv-ink);border:1px solid var(--bv-line-input);border-radius:var(--bv-r-sm);padding:2px var(--bv-sp-2);font:var(--bv-fs-sm)/1 var(--bv-font-ui)}
.bv-nest-ws input:focus,.bv-nest-ws select:focus{border-color:var(--bv-accent);outline:none}
.bv-nest-ws table{border-collapse:collapse;width:100%;font-size:var(--bv-fs-sm);font-variant-numeric:tabular-nums}
.bv-nest-ws th,.bv-nest-ws td{padding:var(--bv-sp-1) var(--bv-sp-2);border-bottom:1px solid var(--bv-line);text-align:right;color:var(--bv-ink-2);white-space:nowrap}
.bv-nest-ws th:first-child,.bv-nest-ws td:first-child{text-align:left}
.bv-nest-ws fieldset{margin:0;padding:var(--bv-sp-3) var(--bv-sp-4);border:1px solid var(--bv-line);border-radius:var(--bv-r-sm);background:var(--bv-bg-raised);min-width:0}
.bv-nest-ws legend{padding:0 var(--bv-sp-1);color:var(--bv-ink-2);font-size:var(--bv-fs-sm);font-weight:500}
.bv-nest-ws .row{display:flex;align-items:center;gap:var(--bv-sp-2);flex-wrap:wrap;margin-top:var(--bv-sp-2)}
.bv-nest-ws label{display:inline-flex;align-items:center;gap:var(--bv-sp-1);color:var(--bv-ink-2);font-size:var(--bv-fs-sm)}
.bv-nest-ws .hint,.bv-nest-ws .stat{color:var(--bv-ink-3);font-size:var(--bv-fs-sm)}
.bv-nest-ws .err{color:var(--bv-danger);font-size:var(--bv-fs-sm)}
.bv-nest-ws .warn{color:var(--bv-warn);font-size:var(--bv-fs-sm)}
.bv-nest-ws .cols{display:grid;grid-template-columns:1fr 1fr;gap:var(--bv-sp-4);align-items:start}
.bv-nest-ws .mat-card,.bv-nest-ws .grp-card{border:1px solid var(--bv-line);border-radius:var(--bv-r-sm);background:var(--bv-bg-raised);padding:var(--bv-sp-3);margin-bottom:var(--bv-sp-2)}
.bv-nest-ws .mat-card{cursor:grab}
.bv-nest-ws .mat-card.unconfigured{border-color:var(--bv-warn);background:var(--bv-warn-weak)}
.bv-nest-ws .grp-card.drop-ok{border-color:var(--bv-ok);background:var(--bv-bg-hover)}
.bv-nest-ws .badge{display:inline-block;padding:1px var(--bv-sp-2);border-radius:var(--bv-r-xs);font-size:var(--bv-fs-xs)}
.bv-nest-ws .badge.no{color:var(--bv-warn);border:1px solid var(--bv-warn)}
.bv-nest-ws .badge.yes{color:var(--bv-ok);border:1px solid var(--bv-ok)}
.bv-nest-ws .sheet-w,.bv-nest-ws .sheet-h{width:64px}
.bv-nest-ws .num-s{width:56px}
.bv-nest-ws .unplaced{color:var(--bv-danger);font-size:var(--bv-fs-sm)}
.bv-nest-ws th button.th-sort{border:0;background:transparent;padding:0;color:inherit;font:inherit;cursor:pointer;white-space:nowrap}
.bv-nest-ws th button.th-sort:hover{color:var(--bv-accent)}
.bv-nest-ws tbody tr.sel{background:var(--bv-selected-bg)}
.bv-nest-ws tbody tr.sel td{color:var(--bv-ink)}
.bv-nest-ws tbody tr[data-partkey]{cursor:pointer;user-select:none;-webkit-user-select:none}
.bv-nest-ws .mat-item{display:flex;align-items:center;justify-content:space-between;gap:var(--bv-sp-2);
  border:1px solid var(--bv-line);border-radius:var(--bv-r-sm);background:var(--bv-bg-control);
  padding:var(--bv-sp-1) var(--bv-sp-2);margin-bottom:var(--bv-sp-1);cursor:grab}
.bv-nest-ws .mat-item button{width:26px;height:26px;padding:0;flex:none}
.bv-nest-ws fieldset.drop-ok{border-color:var(--bv-ok)}
.bv-nest-ws .sheet-chip.sel{background:var(--bv-selected-bg);color:var(--bv-ink);border-color:var(--bv-accent-line)}
.bv-nest-ws .mat-section legend{font-weight:600}
.bv-nest-ws .grp-head{display:flex;align-items:center;gap:var(--bv-sp-2);flex-wrap:wrap;margin-bottom:var(--bv-sp-1)}
.bv-nest-ws .grp-toggle{width:26px;padding:0;flex:none}
.bv-nest-ws .tree-btn{border:0;background:transparent;padding:var(--bv-sp-1) var(--bv-sp-2);color:var(--bv-ink);cursor:pointer;font:500 var(--bv-fs-sm)/1.3 var(--bv-font-ui);text-align:left}
.bv-nest-ws .tree-btn:hover{background:var(--bv-bg-hover)}
.bv-nest-ws .tree-btn.sel{background:var(--bv-selected-bg);color:var(--bv-accent-ink)}
.bv-nest-ws .post-node{margin-left:var(--bv-sp-4)}
.bv-nest-ws .sheet-node{margin-left:var(--bv-sp-4)}
.bv-nest-ws .sheet-parts{margin:var(--bv-sp-1) 0 var(--bv-sp-1) var(--bv-sp-6);color:var(--bv-ink-2);font-size:var(--bv-fs-sm)}
.bv-nest-ws .tree-btn.drop-ok{outline:2px solid var(--bv-ok)}
.bv-nest-ws .nest3{display:flex;gap:var(--bv-sp-4);flex:1;min-height:0;align-items:stretch}
.bv-nest-ws .nest3-tree{width:340px;flex:none;overflow:auto}
.bv-nest-ws .nest3-main{flex:1;min-width:0;min-height:0;overflow:hidden;display:flex;flex-direction:column}
.bv-nest-ws .nest3-main .bv-nest-ed{flex:1;min-height:0}
.bv-nest-ws .chip-btn{width:100%;font-weight:600}
.bv-nest-ws .sheet-chip{margin-left:var(--bv-sp-5);width:calc(100% - var(--bv-sp-5))}
.bv-nest-ws .part-chip{margin-left:calc(var(--bv-sp-4) * 2);width:calc(100% - var(--bv-sp-4) * 2);color:var(--bv-ink-2);font-weight:400;cursor:grab}
`;

let styleAdded = false;
function ensureStyle(doc) {
  if (styleAdded) return;
  styleAdded = true;
  const st = doc.createElement('style');
  st.textContent = CSS;
  (doc.head || doc.body).appendChild(st);
}

function safeStorage(win) {
  try { return win.localStorage; } catch { return null; }
}

function downloadFile(win, data, mime, name) {
  const blob = new win.Blob([data], { type: mime });
  const a = win.document.createElement('a');
  a.href = win.URL.createObjectURL(blob);
  a.download = name;
  a.click();
  win.setTimeout(() => win.URL.revokeObjectURL(a.href), 4000);
}

// --- состяние модуля: переживает закрытие окна (не localStorage-настройки) --
let ws = null;

function createWorkspace(rootEl, opts) {
  const doc = rootEl.ownerDocument || document;
  const win = doc.defaultView || (typeof window !== 'undefined' ? window : globalThis);
  const storage = safeStorage(win);
  const state = {
    stage: 0,
    getModel: typeof opts.getModel === 'function' ? opts.getModel : () => null,
    // Пишет текстуру в модель (main: histOp). Нет у seed/тестов ⇒ локальный override.
    setPartTex: typeof opts.setPartTex === 'function' ? opts.setPartTex : null,
    seedParts: Array.isArray(opts.parts) ? opts.parts : null,
    db: null,
    dbLoaded: false,
    drawingDoc: null,
    doc: null,
    parts: [],
    overrides: createMaterialOverrides({ storage }),
    groupsStore: createGroupsStore({ storage }),
    materials: [],
    checkedGroups: new Set(),
    result: null,
    // этап 3: результат гонки по материалам (ключ материала -> {sheets,
    // unplaced, unplacedInstances, view}) — переключение без пересчёта.
    resultByMaterial: new Map(),
    strategyByMaterial: {},
    selMaterialKey: null,
    selSheetByMaterial: {},
    report: [],
    status: '',
    statusErr: false,
    busy: false,
    dirHandle: null,
    saveFormat: 'dxf',
    refreshSeq: 0,
    // этап 1: таблица деталей
    sortKey: 'pos',
    sortDir: 1,
    filterText: '',
    filterMaterial: '',
    selectedParts: new Set(),
    anchorPartKey: null,
    collapsedGroups: new Set(),
    bulkGroups: new Set(),
    treeOpen: new Set(),
    selInstanceId: null,
    selVariantByMaterial: {},
    seenGroupIds: new Set(),
    partOverrides: loadPartOverrides(storage),
  };
  // Серверный путь (server.js) из UI этапа 3 снят: расчёт — гонка браузерных
  // стратегий. Модуль server.js оставлен (может пригодиться), из UI не зовётся.
  let editorApi = null;
  let matSectionEls = new Map();

  function recomputeMaterials() {
    state.materials = materialsOfParts(state.parts, state.db, state.overrides, state.groupsStore);
    // чекбоксы этапа 3 по умолчанию: отмечены присвоенные группы
    const assigned = new Set(state.materials.filter((m) => m.groupId).map((m) => m.groupId));
    state.checkedGroups = new Set([...state.checkedGroups].filter((id) => assigned.has(id)));
    for (const id of assigned) state.checkedGroups.add(id);
  }

  async function refreshParts() {
    const seq = ++state.refreshSeq;
    const model = state.getModel();
    if (state.seedParts) {
      state.parts = applyPartOverrides(state.seedParts, state.partOverrides);
      state.doc = { version: 1, units: 'mm', params: {}, parts: state.parts };
      state.result = null;
      recomputeMaterials();
      recomputeMaterialsLight();
      render();
      return;
    }
    if (!model || !model.root) {
      state.parts = [];
      state.doc = null;
      state.drawingDoc = null;
      state.materials = [];
      state.result = null;
      render();
      return;
    }
    if (!state.dbLoaded) {
      state.dbLoaded = true;
      try { state.db = await loadMaterials(); } catch { state.db = null; }
      if (seq !== state.refreshSeq) return;
    }
    state.drawingDoc = collectDrawing(model);
    state.doc = nestingDocument(state.drawingDoc);
    state.parts = applyPartOverrides(state.doc.parts, state.partOverrides);
    state.doc = { ...state.doc, parts: state.parts };
    state.result = null;
    state.report = [];
    recomputeMaterials();
    recomputeMaterialsLight();
    render();
  }

  function nestingGroups() {
    // группы настроек (этап 2) с назначенными материалами (этап 3)
    const byId = new Map();
    for (const m of state.materials) {
      if (!m.groupId) continue;
      if (!byId.has(m.groupId)) {
        const g = state.groupsStore.groups().find((x) => x.id === m.groupId);
        byId.set(m.groupId, { id: m.groupId, group: g, materials: [] });
      }
      byId.get(m.groupId).materials.push(m);
    }
    return [...byId.values()];
  }

  /** Все материалы (для solver/export): только настроенные (есть группа). */
  function configuredMaterials() {
    return state.materials.filter((m) => m.configured && m.groupId);
  }

  // Этап 3: главное в иерархии — постпроцессор (сохранение дальше идёт
  // пакетно по постам в свою папку), внутри — материал → лист → детали.
  function postsTreeData() {
    const byPost = new Map();
    for (const [key, entry] of state.resultByMaterial) {
      if (!state.materials.some((m) => m.key === key)) continue;
      for (const v of entry?.variants || []) {
        const pid = v.postId || '';
        if (!byPost.has(pid)) byPost.set(pid, { postId: pid, postLabel: v.postLabel || pid || 'Без постпроцессора', mats: [] });
        byPost.get(pid).mats.push({ key, variant: v });
      }
    }
    return [...byPost.values()];
  }

  // Чипсы: пост → листы (по материалам, нумерация каждого с единицы) → детали.
  function postSectionInnerHtml(postId) {
    const post = postsTreeData().find((p) => p.postId === postId);
    if (!post) return '';
    const postNode = 'posttop:' + postId;
    const open = state.treeOpen.has(postNode);
    const totalSheets = post.mats.reduce((n, e) => n + (e.variant.sheets?.length || 0), 0);
    const sheetsHtml = open ? post.mats.flatMap(({ key, variant: v }) => {
      const m = state.materials.find((x) => x.key === key);
      const matName = m?.params?.name || v.sheets[0]?.materialName || key;
      return (v.sheets || []).map((s, i) => {
        const sheetNode = `${postNode}:sheet:${key}:${i}`;
        const sheetOpen = state.treeOpen.has(sheetNode);
        const parts = sheetOpen ? (s.placements || []).map((pl) => {
          const part = pl.part || {};
          const label = [part.pos ?? pl.part_id, part.name || part.desig || pl.part_id].filter((x) => x !== '' && x != null).join(' · ');
          const partSel = state.selInstanceId === pl.instanceId
            && state.selMaterialKey === key
            && (state.selVariantByMaterial[key] || '') === (v.postId || '')
            && (state.selSheetByMaterial[key] || 0) === i;
          return `<button type="button" class="tree-btn part-chip${partSel ? ' sel' : ''}" draggable="true" data-tree-part="${esc(pl.instanceId)}" data-mat="${esc(key)}" data-post="${esc(v.postId || '')}" data-idx="${i}">${esc(label)} · ${Math.round(pl.w || 0)}×${Math.round(pl.h || 0)}</button>`;
        }).join('') : '';
        const selected = state.selMaterialKey === key
          && (state.selVariantByMaterial[key] || '') === (v.postId || '')
          && (state.selSheetByMaterial[key] || 0) === i;
        return `<button type="button" class="tree-btn sheet-chip${selected ? ' sel' : ''}" data-tree-sheet="${esc(sheetNode)}" data-mat="${esc(key)}" data-post="${esc(v.postId || '')}" data-idx="${i}">${sheetOpen ? '▼' : '▶'} ${esc(matName)} · Лист ${s.sheetNo ?? i + 1} · ${s.format?.h}×${s.format?.w} · отход ${s.wastePct}%</button>${parts}`;
      });
    }).join('') : '';
    const text = `${post.postLabel} — материалов: ${post.mats.length}, листов: ${totalSheets}`;
    return `<legend data-post-stats>${esc(text)}</legend>
      <button type="button" class="tree-btn post-tree-btn chip-btn" data-tree-posttop="${esc(postNode)}" data-post="${esc(postId)}">${open ? '▼' : '▶'} ${esc(post.postLabel)}</button>
      ${sheetsHtml}`;
  }

  /** Глобальный результат (этап 4/экспорт) собирается из per-material записей. */
  function syncGlobalResult() {
    const sheets = [];
    const unplaced = [];
    for (const entry of state.resultByMaterial.values()) {
      const variants = entry.variants || [{ sheets: entry.sheets || [], unplaced: entry.unplaced || [] }];
      for (const v of variants) sheets.push(...(v.sheets || []));
      unplaced.push(...(variants[0]?.unplaced || entry.unplaced || []));
    }
    // Нумерация листов — per материал+пост с единицы (finalizeSheets солвера /
    // renumber редактора), глобально НЕ перенумеровываем.
    let orderName = '';
    try { orderName = state.getModel?.()?.root?.name || ''; } catch { orderName = ''; }
    state.result = { source: 'browser', sheets, unplaced, strategies: state.strategyByMaterial, orderName: orderName || undefined };
  }

  /** После правки редактора: обновить дерево секции поста без перерендера редактора. */
  function refreshPostSection(postId) {
    const sec = rootEl.querySelector(`[data-post-section="${String(postId || '').replace(/"/g, '')}"]`);
    if (!sec) return;
    sec.innerHTML = postSectionInnerHtml(postId || '');
  }

  function setStatus(msg, isErr = false) {
    state.status = msg;
    state.statusErr = isErr;
  }

  /**
   * Расчёт этапа 3: гонка ВЫБРАННЫХ стратегий группы по отмеченным группам,
   * всё в браузере (серверный путь из UI снят). Пустой выбор стратегий —
   * внутренний maxrects-фолбэк (raceGroupStrategies).
   */
  function calculateBrowserRace() {
    const mats = configuredMaterials().filter((m) => state.checkedGroups.has(m.groupId));
    if (!mats.length) { setStatus('Нет настроенных материалов в отмеченных группах.', true); render(); return; }
    const byMat = new Map();
    const strategyByMaterial = {};
    const report = [];
    for (const m of mats) {
      const ids = (m.params.strategies || []).filter((id) => BROWSER_STRATEGY_IDS.includes(id));
      // Каждый выбранный постпроцессор — отдельный раскрой: параметры постов
      // разные, варианты независимы (редактирование одного не трогает другой).
      const postIds = (m.params.postprocessors || []).length ? m.params.postprocessors : [null];
      const variants = postIds.map((postId) => {
        // Пост Filato/Selco — это БАЗИС-раскрой (solvers/bazis.py): полосы пилы,
        // лимиты и критерии сава группы; гонка стратегий — только без поста.
        const res = postId ? solveBazisGroup(m) : raceGroupStrategies(m, ids);
        const unplaced = res.unplaced.map((u) => ({ ...u, groupKey: m.key }));
        const unplacedInstances = unplaced.map((u) => {
          const inst = (m.instances || []).find((i) => i.instanceId === u.instanceId);
          return inst ? {
            placement: { instanceId: inst.instanceId, part_id: inst.part_id, x: 0, y: 0, w: inst.w, h: inst.h, rot: 0 },
            groupKey: m.key,
            part: inst.part,
          } : null;
        });
        const sheets = res.sheets.map((s) => ({ ...s, postId: postId || null, materialName: m.params.name || m.key }));
        return {
          postId: postId || null,
          postLabel: postId ? ((POSTPROCESSORS.find((p) => p.id === postId) || {}).label || postId) : 'Без постпроцессора',
          strategy: postId ? 'bazis' : res.strategy,
          sheets,
          unplaced,
          unplacedInstances,
          view: { sheets, unplaced, unplacedInstances, source: 'browser' },
        };
      });
      strategyByMaterial[m.key] = variants[0].strategy;
      const entry = {
        variants,
        sheets: variants[0].sheets,
        unplaced: variants[0].unplaced,
        unplacedInstances: variants[0].unplacedInstances,
        view: variants[0].view,
      };
      byMat.set(m.key, entry);
      for (const v of variants) {
        report.push(`${m.params.name || m.key} · ${v.postLabel}: стратегия ${v.strategy} — листов ${v.sheets.length}, не размещено ${v.unplaced.length}`);
      }
    }
    state.resultByMaterial = byMat;
    state.strategyByMaterial = strategyByMaterial;
    state.selMaterialKey = mats.find((m) => byMat.get(m.key)?.sheets.length)?.key || mats[0].key;
    state.selInstanceId = null;
    state.selSheetByMaterial = {};
    state.selVariantByMaterial = {};
    for (const m of mats) {
      const first = (byMat.get(m.key)?.variants || [])[0];
      state.selVariantByMaterial[m.key] = first ? (first.postId || '') : '';
    }
    state.treeOpen = new Set();
    state.report = report;
    syncGlobalResult();
    setStatus(`Листов: ${state.result.sheets.length} · не размещено: ${state.result.unplaced.length}`);
    render();
  }
  // ---- рендер стадий -------------------------------------------------------

  function render() {
    rootEl.innerHTML = `
      <div class="head">
        <h1>Раскрой</h1>
        <nav class="stepper" aria-label="Этапы раскроя">
          ${NESTING_STAGES.map((name, i) => `<button type="button" class="step${i === state.stage ? ' cur' : ''}" data-goto="${i}">${i + 1}. ${esc(name)}</button>`).join('')}
        </nav>
        <button type="button" data-close aria-label="Закрыть">✕</button>
      </div>
      <div class="body" data-body></div>
      <div class="foot">
        <button type="button" data-back ${state.stage === 0 ? 'disabled' : ''}>← Назад</button>
        <span class="stat" role="status">${esc(state.status)}</span>
        <button type="button" data-next class="primary" ${state.stage >= NESTING_STAGES.length - 1 ? 'disabled' : ''}>Далее →</button>
      </div>`;
    const body = rootEl.querySelector('[data-body]');
    if (state.stage === 0) renderStageParts(body);
    else if (state.stage === 1) renderStageMaterials(body);
    else if (state.stage === 2) renderStageNesting(body);
    else renderStageSave(body);
    rootEl.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', () => { state.stage = Number(b.dataset.goto); render(); }));
    rootEl.querySelector('[data-close]').addEventListener('click', close);
    rootEl.querySelector('[data-back]').addEventListener('click', () => { state.stage = prevStage(state.stage); render(); });
    const nextBtn = rootEl.querySelector('[data-next]');
    if (nextBtn) nextBtn.addEventListener('click', () => { state.stage = nextStage(state.stage); render(); });
  }

  // ---- этап 1: правки деталей (текстура в модель, обмен габарита — локально) --

  function persistPartOverrides() {
    savePartOverrides(storage, state.partOverrides);
  }

  /** Задать текстуру детали: в модель (если есть писатель), обмен габарита сбросить. */
  function setTexByKey(key, tex) {
    const p = state.parts.find((pp) => partKeyOf(pp) === key);
    const ov = { ...(state.partOverrides[key] || {}) };
    delete ov.swapWH;
    if (state.setPartTex && p && p.uids && p.uids.length) {
      delete ov.tex;
      state.setPartTex(p.uids, tex);
    } else {
      ov.tex = tex;
    }
    if (ov.tex == null && !ov.swapWH) delete state.partOverrides[key];
    else state.partOverrides[key] = ov;
    persistPartOverrides();
    refreshParts();
  }

  /** Обменять длину/ширину выбранных деталей (поворот на 90° для раскроя). */
  function swapSelectedDims() {
    if (!state.selectedParts.size) return;
    for (const key of state.selectedParts) {
      const ov = { ...(state.partOverrides[key] || {}) };
      ov.swapWH = !ov.swapWH;
      if (!ov.swapWH && ov.tex == null) delete state.partOverrides[key];
      else state.partOverrides[key] = ov;
    }
    persistPartOverrides();
    refreshParts();
  }

  function renderStageParts(body) {
    if (!state.parts.length) {
      const why = !state.seedParts && (!state.getModel() || !state.getModel()?.root)
        ? 'Нет открытой модели — детали берутся из текущей модели WV.'
        : 'В текущей модели нет листовых деталей.';
      body.innerHTML = `<div>
        <div class="row"><button type="button" data-refresh>Обновить из модели</button>
        <button type="button" disabled title="в следующей фазе: открытие DXF-файла как в оригинале">Файл DXF</button></div>
        <p class="hint">${esc(why)}</p></div>`;
      body.querySelector('[data-refresh]').addEventListener('click', () => refreshParts());
      return;
    }
    const visible = sortPartsList(
      filterPartsList(state.parts, { text: state.filterText, materialKey: state.filterMaterial }),
      state.sortKey, state.sortDir);
    const matKeys = [...new Set(state.parts.map((p) => materialKeyOf(p)))];
    const matLabel = (k) => {
      const m = state.materials.find((x) => x.key === k);
      if (!m) return k;
      const p = m.params;
      return `${p.name || k}${p.matArt ? ` · ${p.matArt}` : ''} · ${p.thickness} мм`;
    };
    const texOptions = (cur) => TEX_OPTIONS.map((o) =>
      `<option value="${o.v}"${Number(cur) === o.v ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
    const arrow = (key) => state.sortKey === key ? (state.sortDir > 0 ? ' ↑' : ' ↓') : '';
    const th = (key, label, title) => PART_SORT[key]
      ? `<th><button type="button" class="th-sort" data-sort="${key}"${title ? ` title="${esc(title)}"` : ''}>${esc(label)}${arrow(key)}</button></th>`
      : `<th>${esc(label)}</th>`;
    const rows = visible.map((p) => {
      const key = partKeyOf(p);
      const sel = state.selectedParts.has(key);
      return `<tr data-partkey="${esc(key)}"${sel ? ' class="sel"' : ''}>
      <td><input type="checkbox" data-sel="${esc(key)}"${sel ? ' checked' : ''} aria-label="Выбрать деталь"></td>
      <td>${esc(p.pos ?? '')}</td><td>${esc(p.desig || '')}</td><td>${esc(p.name || '')}</td>
      <td style="text-align:left">${esc(String(p.material || '').split(/[\r\n]/)[0])}</td>
      <td>${esc(p.thickness)}</td>
      <td>${Math.round(displayDimsOf(p).first)}</td><td>${Math.round(displayDimsOf(p).second)}</td>
      <td><select data-tex="${esc(key)}" aria-label="Направление текстуры">${texOptions(p.tex)}</select></td>
      <td>${esc(p.qty)}</td></tr>`;
    }).join('');
    const selCount = state.selectedParts.size;
    body.innerHTML = `
      <div class="row">
        <button type="button" data-refresh>Обновить из модели</button>
        <button type="button" disabled title="в следующей фазе: открытие DXF-файла как в оригинале">Файл DXF</button>
        <label>Поиск <input type="text" data-filter-text value="${esc(state.filterText)}" placeholder="поз./обозначение/имя/материал"></label>
        <label>Материал <select data-filter-material>
          <option value="">— все —</option>
          ${matKeys.map((k) => `<option value="${esc(k)}"${state.filterMaterial === k ? ' selected' : ''}>${esc(matLabel(k))}</option>`).join('')}
        </select></label>
        <span class="stat">Позиций: ${visible.length} из ${state.parts.length}</span>
      </div>
      <div class="row">
        <span class="stat">Выбрано: ${selCount}</span>
        <label>Текстура выбранным
          <select data-bulk-tex>${texOptions(0)}</select></label>
        <button type="button" data-bulk-apply ${selCount ? '' : 'disabled'}>Применить</button>
        <button type="button" data-swap ${selCount ? '' : 'disabled'} title="Поменять длину и ширину выбранных деталей (поворот на 90° для раскроя)">Поменять ширину ↔ высоту</button>
      </div>
      <table><thead><tr>
        <th><input type="checkbox" data-selall aria-label="Выбрать все видимые"></th>
        ${th('pos', 'Поз.')}${th('desig', 'Обозначение')}${th('name', 'Имя')}${th('material', 'Материал')}
        ${th('thickness', 'Толщ., мм')}${th('first', 'Высота, мм', 'Первый размер — всегда вдоль текстуры детали')}${th('second', 'Ширина, мм')}
        <th>Текстура</th>${th('qty', 'Кол-во')}
      </tr></thead>
      <tbody>${rows || '<tr><td colspan="10" class="hint">Ничего не найдено — измените фильтр.</td></tr>'}</tbody></table>`;
    body.querySelector('[data-refresh]').addEventListener('click', () => refreshParts());
    body.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
      const key = b.dataset.sort;
      if (state.sortKey === key) state.sortDir = -state.sortDir;
      else { state.sortKey = key; state.sortDir = 1; }
      render();
    }));
    const findInput = body.querySelector('[data-filter-text]');
    findInput.addEventListener('input', () => {
      state.filterText = findInput.value;
      render();
      const again = rootEl.querySelector('[data-filter-text]');
      if (again) { again.focus(); try { again.setSelectionRange(again.value.length, again.value.length); } catch { /* linkedom */ } }
    });
    body.querySelector('[data-filter-material]').addEventListener('change', (e) => {
      state.filterMaterial = e.target.value;
      render();
    });
    body.querySelectorAll('[data-sel]').forEach((cb) => cb.addEventListener('change', () => {
      if (cb.checked) state.selectedParts.add(cb.dataset.sel);
      else state.selectedParts.delete(cb.dataset.sel);
      render();
    }));
    const selAll = body.querySelector('[data-selall]');
    if (selAll) {
      const visKeys = visible.map((p) => partKeyOf(p));
      const selVis = visKeys.filter((k) => state.selectedParts.has(k)).length;
      selAll.checked = visKeys.length > 0 && selVis === visKeys.length;
      selAll.indeterminate = selVis > 0 && selVis < visKeys.length;
      selAll.addEventListener('change', () => {
        if (visKeys.length && selVis === visKeys.length) visKeys.forEach((k) => state.selectedParts.delete(k));
        else visKeys.forEach((k) => state.selectedParts.add(k));
        render();
      });
    }
    const tbody = body.querySelector('tbody');
    if (tbody) tbody.addEventListener('click', (e) => {
      if (e.target.closest && e.target.closest('input,select,button')) return;
      const tr = e.target.closest && e.target.closest('tr[data-partkey]');
      if (!tr) return;
      const key = tr.dataset.partkey;
      const idx = visible.findIndex((p) => partKeyOf(p) === key);
      if (idx < 0) return;
      if (e.shiftKey && state.anchorPartKey) {
        const a = visible.findIndex((p) => partKeyOf(p) === state.anchorPartKey);
        if (a >= 0) {
          const lo = Math.min(a, idx), hi = Math.max(a, idx);
          if (!(e.ctrlKey || e.metaKey)) state.selectedParts.clear();
          for (let i = lo; i <= hi; i++) state.selectedParts.add(partKeyOf(visible[i]));
          render();
          return;
        }
      }
      if (e.ctrlKey || e.metaKey) {
        if (state.selectedParts.has(key)) state.selectedParts.delete(key);
        else state.selectedParts.add(key);
      } else {
        state.selectedParts = new Set([key]);
      }
      state.anchorPartKey = key;
      render();
    });
    body.querySelectorAll('[data-tex]').forEach((sel) => sel.addEventListener('change', () => {
      setTexByKey(sel.dataset.tex, Number(sel.value));
    }));
    body.querySelector('[data-bulk-apply]').addEventListener('click', () => {
      const tex = Number(body.querySelector('[data-bulk-tex]').value);
      const keys = [...state.selectedParts];
      if (state.setPartTex) {
        // Одна запись истории на всё выбранное: собираем uid всех деталей.
        const uids = [];
        for (const key of keys) {
          const p = state.parts.find((pp) => partKeyOf(pp) === key);
          if (p && p.uids) uids.push(...p.uids);
          const ov = { ...(state.partOverrides[key] || {}) };
          delete ov.swapWH; delete ov.tex;
          if (ov.swapWH || ov.tex != null) state.partOverrides[key] = ov;
          else delete state.partOverrides[key];
        }
        if (uids.length) state.setPartTex(uids, tex);
      } else {
        for (const key of keys) setTexByKey(key, tex);
        return;
      }
      persistPartOverrides();
      refreshParts();
    });
    body.querySelector('[data-swap]').addEventListener('click', swapSelectedDims);
  }

  function renderStageMaterials(body) {
    recomputeMaterialsLight();
    const groups = state.groupsStore.groups();
    // Все группы по умолчанию свёрнуты (при первом появлении в списке).
    for (const g of groups) {
      if (!state.seenGroupIds.has(g.id)) {
        state.seenGroupIds.add(g.id);
        state.collapsedGroups.add(g.id);
      }
    }
    // Материалы без группы — слева отдельной зоной (drop сюда снимает из группы).
    const matTitle = (m) => `${m.params.name || m.params.key}${m.params.matArt ? ` · ${m.params.matArt}` : ''} · ${m.params.thickness} мм`;
    const unconfigured = state.materials.filter((m) => !m.groupId);
    const matCards = unconfigured.map((m) => {
      const p = m.params;
      return `<div class="mat-card unconfigured" draggable="true" data-mat="${esc(m.key)}">
        <div><strong>${esc(matTitle(m))}</strong> <span class="badge no">не настроен</span></div>
        <div class="hint">Позиций: ${m.parts.length} · деталей: ${m.qty} · заготовки: ${fmtArea(m.blankArea)} ·`
        + ` листы: ${(p.sheets || []).map((s) => `${s.w}×${s.h}`).join(', ') || '—'} (${esc(p.sheetSource)})</div>
        <div class="row"><label>Текстура листа
          <select data-mat-tex="${esc(m.key)}" aria-label="Направление текстуры материала" title="Источник: ${esc(p.texSource || 'none')}">
            ${TEX_OPTIONS.map((o) => `<option value="${o.v}"${Number(p.tex) === o.v ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}
          </select></label>
          <span class="stat">${esc(p.texSource === 'db' ? 'из базы' : p.texSource === 'override' ? 'настройка' : 'нет')}</span></div>
        <div class="row"><label>В группу
          <select data-assign="${esc(m.key)}" aria-label="Назначить материал в группу">
            <option value="">— не настроен —</option>
            ${groups.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}
          </select></label></div>
        <div class="row">
          <button type="button" data-create-from-mat="${esc(m.key)}" title="Новая группа с параметрами этого материала (листы/kerf/trim из базы)">+ Группа по параметрам материала</button>
          ${groups.length ? `<label>на основе <select data-clone-src="${esc(m.key)}" aria-label="Группа-образец">
            ${groups.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}
          </select></label><button type="button" data-clone-for="${esc(m.key)}" title="Копия выбранной группы настроек для этого материала">+ Группа-копия</button>` : ''}
        </div>
      </div>`;
    }).join('');

    const groupCards = groups.map((g) => {
      const assigned = state.materials.filter((m) => m.groupId === g.id);
      const matTable = assigned.length ? `<table class="mat-table"><thead><tr>
          <th>Материал</th><th>Толщ., мм</th><th>Поз.</th><th>Деталей</th><th>Заготовка</th><th>Текстура листа</th><th></th>
        </tr></thead><tbody>
        ${assigned.map((m) => `<tr draggable="true" data-mat="${esc(m.key)}" title="Перетащите в другую группу или в «Без группы»">
          <td style="text-align:left"><strong>${esc(m.params.name || m.key)}</strong>${m.params.matArt ? ` · ${esc(m.params.matArt)}` : ''}</td>
          <td>${esc(m.params.thickness)}</td><td>${m.parts.length}</td><td>${m.qty}</td><td>${fmtArea(m.blankArea)}</td>
          <td><select data-mat-tex="${esc(m.key)}" aria-label="Направление текстуры материала">
            ${TEX_OPTIONS.map((o) => `<option value="${o.v}"${Number(m.params.tex) === o.v ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}
          </select></td>
          <td><button type="button" data-unassign="${esc(m.key)}" title="Убрать материал из группы" aria-label="Убрать из группы">×</button></td>
        </tr>`).join('')}
        </tbody></table>` : '<p class="hint">Пусто — перетащите материал сюда.</p>';
      const sheets = (g.sheets || []).map((s, si) => `
        <span class="row" data-sheet-row>
          <input type="number" class="sheet-h" min="1" step="1" value="${s.h}" data-g="${esc(g.id)}" data-si="${si}" aria-label="Высота листа">×
          <input type="number" class="sheet-w" min="1" step="1" value="${s.w}" data-g="${esc(g.id)}" data-si="${si}" aria-label="Ширина листа">
          <button type="button" data-del-sheet="${esc(g.id)}:${si}">×</button>
        </span>`).join('');
      const collapsed = state.collapsedGroups.has(g.id);
      return `<fieldset class="grp-card" data-group-card="${esc(g.id)}">
        <div class="grp-head">
          <input type="checkbox" data-grp-select="${esc(g.id)}"${state.bulkGroups.has(g.id) ? ' checked' : ''} aria-label="Выбрать группу для группового редактирования">
          <button type="button" class="grp-toggle" data-grp-toggle="${esc(g.id)}" aria-expanded="${collapsed ? 'false' : 'true'}" title="${collapsed ? 'Развернуть группу' : 'Свернуть группу'}">${collapsed ? '▶' : '▼'}</button>
          <input type="text" class="num-s grp-name" style="width:160px" value="${esc(g.name)}" data-grp-name="${esc(g.id)}" aria-label="Название группы">
          <span class="badge">Материалов: ${assigned.length}</span>
          <button type="button" data-del-group="${esc(g.id)}">Удалить группу</button>
        </div>
        ${collapsed ? '' : `
        <div class="row">
          <span class="stat">Постпроцессоры:</span>
          ${POSTPROCESSORS.map((pp) => `<label><input type="checkbox" data-grp-posts="${esc(g.id)}:${esc(pp.id)}"${(g.postprocessors || []).includes(pp.id) ? ' checked' : ''}> ${esc(pp.label)}</label>`).join('')}
        </div>
        <div class="hint">Настройки файлов постов — в разделе «Постпроцессоры и параметры цеха» выше.</div>
        <div class="row">
          <span class="stat">Стратегии раскроя:</span>
          ${NESTING_STRATEGIES.map((st) => `<label><input type="checkbox" data-grp-strats="${esc(g.id)}:${esc(st.id)}"${(g.strategies || []).includes(st.id) ? ' checked' : ''}> ${esc(st.label)}</label>`).join('')}
        </div>
        <div class="row">
          <label>Пропил kerf, мм <input type="number" class="num-s" min="0" step="0.5" value="${g.kerf ?? ''}" data-grp-kerf="${esc(g.id)}" placeholder="по материалу"></label>
          <label>Зазор, мм <input type="number" class="num-s" min="0" step="0.5" value="${g.spacing ?? ''}" data-grp-spacing="${esc(g.id)}" placeholder="0"></label>
          <label>Обрезка листа, мм <input type="number" class="num-s" min="0" step="0.5" value="${g.trimMm ?? ''}" data-grp-trim="${esc(g.id)}" placeholder="по материалу"></label>
          <label>Поворот <select data-grp-rot="${esc(g.id)}">
            <option value="">по материалу</option>
            ${Object.keys(ROTATION_LABEL).map((r) => `<option value="${r}"${r === g.rotation ? ' selected' : ''}>${ROTATION_LABEL[r]}</option>`).join('')}
          </select></label>
          <label>Крой <select data-grp-cuttype="${esc(g.id)}" title="Чистовой — деталь в точный размер; черновой — габарит минус кромка">
            <option value=""${!g.cutType ? ' selected' : ''}>по кромкам (Базис)</option>
            <option value="finish"${g.cutType === 'finish' ? ' selected' : ''}>Чистовой (точный размер)</option>
            <option value="rough"${g.cutType === 'rough' ? ' selected' : ''}>Черновой (минус кромка)</option>
          </select></label>
          <label>Раскрой <select data-grp-pack="${esc(g.id)}" title="Ось формирования раскроя: вдоль X, вдоль Y или оптимально (лучший из двух)">
            <option value="optimal"${(g.packAxis || 'optimal') === 'optimal' ? ' selected' : ''}>Оптимально</option>
            <option value="x"${g.packAxis === 'x' ? ' selected' : ''}>Вдоль X</option>
            <option value="y"${g.packAxis === 'y' ? ' selected' : ''}>Вдоль Y</option>
          </select></label>
        </div>
        <div class="hint">Материалы группы (перетащите между группами или в «Без группы»; × — убрать из группы):</div>
        ${matTable}
        <div class="hint">Форматы листов группы, высота × ширина (пусто — форматы материала из базы):</div>
        ${sheets}
        <div class="row"><button type="button" data-add-sheet="${esc(g.id)}">+ Формат</button></div>
        `}
      </fieldset>`;
    }).join('');

    const shop = state.groupsStore.getShop();
    const shopSaw = shop.saw; const shopEng = shop.engine;
    const allGroupsNow = state.groupsStore.groups();
    body.innerHTML = `
      <fieldset><legend>Постпроцессоры и параметры цеха</legend>
        <p class="hint">Настройте постпроцессоры и пилу один раз здесь, затем в карточках групп отметьте назначенные посты и стратегии — и на этап 3.</p>
        ${POSTPROCESSORS.map((pp) => {
          const ps = shop.posts[pp.id] || {};
          const assigned = allGroupsNow.filter((g) => (g.postprocessors || []).includes(pp.id)).length;
          return `<div class="row"><strong>${esc(pp.label)}</strong><span class="badge">назначен группам: ${assigned}</span>`
            + `<input type="text" style="width:190px" data-shop-tpl="${esc(pp.id)}" value="${esc(ps.fileNameTemplate || '')}" placeholder="{order}-{material}-{sheet}" aria-label="Шаблон имени файла ${esc(pp.label)}">`
            + `<input type="text" style="width:150px" data-shop-mat="${esc(pp.id)}" value="${esc(ps.material || '')}" placeholder="Материал в файле" aria-label="Материал в файле ${esc(pp.label)}">`
            + `<input type="text" style="width:140px" data-shop-out="${esc(pp.id)}" value="${esc(ps.outputDir || '')}" placeholder="Подпапка в выбранной" aria-label="Подпапка сохранения ${esc(pp.label)}">`
            + `<label><input type="checkbox" data-shop-ofl="${esc(pp.id)}"${ps.createOrderFolder ? ' checked' : ''}> папка заказа</label>`
            + `<label><input type="checkbox" data-shop-mfl="${esc(pp.id)}"${ps.createMaterialFolder ? ' checked' : ''}> папка материала</label></div>`;
        }).join('')}
        <div class="row">
          <span class="stat">Пила постов Filato/Selco (БАЗИС-раскрой):</span>
          <label>Полоса ≤ <input type="number" class="num-s" min="0" step="10" value="${esc(shopSaw.maxStripLen)}" data-shop-saw-num="maxStripLen" title="Макс. длина полосы, 0 — без лимита"></label>
          <label>Деталь ≤ <input type="number" class="num-s" min="0" step="10" value="${esc(shopSaw.maxPanelSize)}" data-shop-saw-num="maxPanelSize" title="Макс. размер детали, 0 — без лимита"></label>
          <label>Рез ≤ <input type="number" class="num-s" min="0" step="10" value="${esc(shopSaw.maxCutLen)}" data-shop-saw-num="maxCutLen" title="Макс. длина реза, 0 — без лимита"></label>
          <label>Повороты ≤ <input type="number" class="num-s" min="0" step="1" value="${esc(shopSaw.maxTurns ?? '')}" data-shop-saw-num="maxTurns" placeholder="∞" title="Бюджет поворотов на лист; пусто — без ограничения, 0 — запрещены"></label>
          <label>Вариантов <input type="number" class="num-s" min="1" step="1" value="${esc(shopSaw.variantsCount)}" data-shop-saw-num="variantsCount" title="Сколько сортировок перебрать (авто)"></label>
          <label>Склейка полос < <input type="number" class="num-s" min="0" step="5" value="${esc(shopSaw.glueWidth)}" data-shop-saw-num="glueWidth" title="Полосы уже — склеиваются в одну заготовку; 0 — выкл"></label>
          <label>Припуск <input type="number" class="num-s" min="0" step="1" value="${esc(shopSaw.glueAllowance)}" data-shop-saw-num="glueAllowance" title="Припуск склейки, мм"></label>
          <label>Сортировка <select data-shop-saw-sel="bazisSort">
            ${BAZIS_SORTS.map((o) => `<option value="${o.id}"${shopSaw.bazisSort === o.id ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}
          </select></label>
          <label>Первый рез <select data-shop-saw-sel="firstCut">
            ${BAZIS_FIRST_CUTS.map((o) => `<option value="${o.id}"${shopSaw.firstCut === o.id ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}
          </select></label>
        </div>
        <div class="row">
          <span class="stat">Критерии раскроя по порядку:</span>
          ${shopSaw.criteria.map((key, i) => `<label>${i + 1}. <select data-shop-crit="${i}" aria-label="Критерий ${i + 1}">
            ${BAZIS_CRITERIA.map((c) => `<option value="${c.id}"${c.id === key ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}
          </select></label>`).join('')}
        </div>
        <div class="row">
          <span class="stat">Движок стратегий:</span>
          <label>Seed <input type="number" class="num-s" min="0" step="1" value="${esc(shopEng.seed ?? 0)}" data-shop-eng-num="seed" title="Зерно генератора: одинаковый seed — воспроизводимый результат"></label>
          <label>Вариантов BLF/extreme <input type="number" class="num-s" min="0" step="1" value="${esc(shopEng.variantsCount ?? 0)}" data-shop-eng-num="variantsCount" title="Сколько раскладок с разным порядком деталей; 0 — по стратегии (BLF 3, Extreme 4)"></label>
          <label>Sparrow время, с <input type="number" class="num-s" min="0" step="1" value="${esc(shopEng.timeLimitS ?? 30)}" data-shop-eng-num="timeLimitS" title="Бюджет локального поиска Sparrow, секунд; 0 — без ограничения"></label>
          <label><input type="checkbox" data-shop-eng-rot${shopEng.allowRotation === false ? '' : ' checked'}> Гильотина: поворот на 90°</label>
        </div>
      </fieldset>
      <div class="row">
        <input type="text" data-new-group-name placeholder="Название группы" aria-label="Название новой группы">
        <button type="button" class="primary" data-create-group>+ Создать группу</button>
        <span class="hint">Приоритет: группа &gt; локальные настройки материала &gt; база. Без группы материал не кроится.</span>
      </div>
      ${state.bulkGroups.size ? `<fieldset><legend>Групповой редактор (${state.bulkGroups.size} групп)</legend>
        <div class="row">
          <label>Пропил, мм <input type="number" class="num-s" min="0" step="0.5" data-bulk2-kerf placeholder="не менять"></label>
          <label>Зазор, мм <input type="number" class="num-s" min="0" step="0.5" data-bulk2-spacing placeholder="не менять"></label>
          <label>Обрезка листа, мм <input type="number" class="num-s" min="0" step="0.5" data-bulk2-trim placeholder="не менять"></label>
          <label>Поворот <select data-bulk2-rot><option value="">не менять</option>
            ${Object.keys(ROTATION_LABEL).map((r) => `<option value="${r}">${ROTATION_LABEL[r]}</option>`).join('')}</select></label>
          <label>Крой <select data-bulk2-cut><option value="">не менять</option>
            <option value="finish">Чистовой (точный размер)</option>
            <option value="rough">Черновой (минус кромка)</option>
            <option value="bazis">По кромкам (Базис)</option></select></label>
          <label>Раскрой <select data-bulk2-pack><option value="">не менять</option>
            <option value="optimal">Оптимально</option><option value="x">Вдоль X</option><option value="y">Вдоль Y</option></select></label>
          <button type="button" data-bulk2-apply>Применить к выбранным</button>
        </div></fieldset>` : ''}
      <div class="cols">
        <div><fieldset data-drop-unconf><legend>Без группы — не кроятся</legend>${matCards || '<p class="hint">Все материалы распределены по группам.</p>'}</fieldset></div>
        <div>${groupCards || '<p class="hint">Групп пока нет — создайте группу и назначьте в неё материалы.</p>'}</div>
      </div>`;
    bindStageMaterials(body);
  }

  // Пересчёт заготовок по типу кроя группы (идемпотентно: считается от size).
  function applyGroupCutTypes() {
    const assignment = state.groupsStore.assignment();
    const byId = new Map(state.groupsStore.groups().map((g) => [g.id, g]));
    let changed = false;
    state.parts = state.parts.map((p) => {
      const g = byId.get(assignment[materialKeyOf(p)]);
      const blank = blankForCutType(p, (g && g.cutType) || null);
      if (blank.blankW === (p.blank && p.blank.blankW) && blank.blankH === (p.blank && p.blank.blankH)) return p;
      changed = true;
      return { ...p, blank };
    });
    if (changed && state.doc) state.doc = { ...state.doc, parts: state.parts };
  }

  // пересчёт materials без сброса чекбоксов (правки группы на этапе 2)
  function recomputeMaterialsLight() {
    applyGroupCutTypes();
    state.materials = materialsOfParts(state.parts, state.db, state.overrides, state.groupsStore);
  }

  function bindStageMaterials(body) {
    const upd = (id, patch) => { state.groupsStore.updateGroup(id, patch); recomputeMaterialsLight(); render(); };
    const updShop = (fn) => { fn(); recomputeMaterialsLight(); render(); };
    const shopPostField = (attr, field) => body.querySelectorAll(`[data-shop-${attr}]`).forEach((inp) => inp.addEventListener('change', () => {
      updShop(() => state.groupsStore.updateShopPost(inp.dataset[`shop${attr[0].toUpperCase()}${attr.slice(1)}`], { [field]: inp.value }));
    }));
    shopPostField('tpl', 'fileNameTemplate');
    shopPostField('mat', 'material');
    shopPostField('out', 'outputDir');
    const shopPostFlag = (attr, field) => body.querySelectorAll(`[data-shop-${attr}]`).forEach((cb) => cb.addEventListener('change', () => {
      updShop(() => state.groupsStore.updateShopPost(cb.dataset[attr === 'ofl' ? 'shopOfl' : 'shopMfl'], { [field]: cb.checked }));
    }));
    shopPostFlag('ofl', 'createOrderFolder');
    shopPostFlag('mfl', 'createMaterialFolder');
    body.querySelectorAll('[data-shop-saw-num]').forEach((inp) => inp.addEventListener('change', () => {
      const field = inp.dataset.shopSawNum;
      updShop(() => state.groupsStore.updateShopSaw({ [field]: inp.value === '' ? (field === 'maxTurns' ? null : 0) : Number(inp.value) }));
    }));
    body.querySelectorAll('[data-shop-saw-sel]').forEach((sel) => sel.addEventListener('change', () => {
      updShop(() => state.groupsStore.updateShopSaw({ [sel.dataset.shopSawSel]: sel.value }));
    }));
    body.querySelectorAll('[data-shop-crit]').forEach((sel) => sel.addEventListener('change', () => {
      const vals = [...body.querySelectorAll('[data-shop-crit]')].map((x) => x.value);
      if (new Set(vals).size !== vals.length) {
        setStatus('Критерии повторяются — у каждого своё место.', true);
        render();
        return;
      }
      updShop(() => state.groupsStore.updateShopSaw({ criteria: vals }));
    }));
    body.querySelectorAll('[data-shop-eng-num]').forEach((inp) => inp.addEventListener('change', () => {
      updShop(() => state.groupsStore.updateShopEngine({ [inp.dataset.shopEngNum]: inp.value === '' ? 0 : Number(inp.value) }));
    }));
    body.querySelector('[data-shop-eng-rot]')?.addEventListener('change', (cb) => {
      updShop(() => state.groupsStore.updateShopEngine({ allowRotation: cb.target.checked }));
    });
    body.querySelector('[data-create-group]').addEventListener('click', () => {
      const nameInput = body.querySelector('[data-new-group-name]');
      const name = nameInput && nameInput.value.trim() ? nameInput.value.trim() : 'Новая группа';
      const seedSheets = state.materials[0]?.params?.sheets || [];
      state.groupsStore.createGroup(name, { sheets: seedSheets.map((s) => ({ ...s })) });
      recomputeMaterialsLight();
      render();
    });
    body.querySelectorAll('[data-grp-select]').forEach((cb) => cb.addEventListener('change', () => {
      if (cb.checked) state.bulkGroups.add(cb.dataset.grpSelect);
      else state.bulkGroups.delete(cb.dataset.grpSelect);
      render();
    }));
    const bulk2Apply = body.querySelector('[data-bulk2-apply]');
    if (bulk2Apply) bulk2Apply.addEventListener('click', () => {
      const numVal = (sel) => {
        const inp = body.querySelector(sel);
        return inp && inp.value !== '' && Number.isFinite(Number(inp.value)) ? Number(inp.value) : undefined;
      };
      const patch = {};
      const kerf = numVal('[data-bulk2-kerf]'); if (kerf !== undefined) patch.kerf = kerf;
      const spacing = numVal('[data-bulk2-spacing]'); if (spacing !== undefined) patch.spacing = spacing;
      const trim = numVal('[data-bulk2-trim]'); if (trim !== undefined) patch.trimMm = trim;
      const rot = body.querySelector('[data-bulk2-rot]').value;
      if (rot) patch.rotation = rot;
      const cut = body.querySelector('[data-bulk2-cut]').value;
      if (cut) patch.cutType = cut === 'bazis' ? null : cut;
      const pack = body.querySelector('[data-bulk2-pack]').value;
      if (pack) patch.packAxis = pack;
      if (!Object.keys(patch).length) { setStatus('Заполните хотя бы один параметр группового редактора.', true); render(); return; }
      for (const gid of state.bulkGroups) state.groupsStore.updateGroup(gid, patch);
      recomputeMaterialsLight();
      setStatus(`Параметры применены к группам: ${state.bulkGroups.size}`);
      render();
    });
    body.querySelectorAll('[data-grp-toggle]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.grpToggle;
      if (state.collapsedGroups.has(id)) state.collapsedGroups.delete(id);
      else state.collapsedGroups.add(id);
      render();
    }));
    body.querySelectorAll('[data-create-from-mat]').forEach((b) => b.addEventListener('click', () => {
      const key = b.dataset.createFromMat;
      const m = state.materials.find((x) => x.key === key);
      if (!m) return;
      const p = m.params;
      const g = state.groupsStore.createGroup(p.name || 'Группа материала', {
        sheets: (p.sheets || []).map((s) => ({ ...s })),
        trimMm: p.trimMm, kerf: p.kerf, spacing: p.spacing,
        rotation: p.rotation, postprocessor: p.postprocessor || 'dxf',
      });
      if (g) state.groupsStore.assign(key, g.id);
      recomputeMaterialsLight();
      render();
    }));
    body.querySelectorAll('[data-clone-for]').forEach((b) => b.addEventListener('click', () => {
      const key = b.dataset.cloneFor;
      const sel = body.querySelector('[data-clone-src="' + key.replace(/"/g, '') + '"]');
      const srcId = sel ? sel.value : '';
      const src = state.groupsStore.groups().find((x) => x.id === srcId);
      if (!src) return;
      const g = state.groupsStore.createGroup(src.name + ' (копия)', {
        postprocessor: src.postprocessor, kerf: src.kerf, spacing: src.spacing,
        trimMm: src.trimMm, rotation: src.rotation, cutType: src.cutType,
        sheets: (src.sheets || []).map((s) => ({ ...s })),
      });
      if (g) state.groupsStore.assign(key, g.id);
      recomputeMaterialsLight();
      render();
    }));
    body.querySelectorAll('[data-unassign]').forEach((b) => b.addEventListener('click', () => {
      state.groupsStore.assign(b.dataset.unassign, null);
      recomputeMaterialsLight();
      render();
    }));
    const dropUnconf = body.querySelector('[data-drop-unconf]');
    if (dropUnconf) {
      dropUnconf.addEventListener('dragover', (e) => { e.preventDefault(); dropUnconf.classList.add('drop-ok'); });
      dropUnconf.addEventListener('dragleave', () => dropUnconf.classList.remove('drop-ok'));
      dropUnconf.addEventListener('drop', (e) => {
        e.preventDefault();
        dropUnconf.classList.remove('drop-ok');
        const key = e.dataTransfer?.getData('text/plain');
        if (key) { state.groupsStore.assign(key, null); recomputeMaterialsLight(); render(); }
      });
    }
    body.querySelectorAll('[data-grp-cuttype]').forEach((sel) => sel.addEventListener('change', () => upd(sel.dataset.grpCuttype, { cutType: sel.value || null })));
    body.querySelectorAll('[data-grp-pack]').forEach((sel) => sel.addEventListener('change', () => upd(sel.dataset.grpPack, { packAxis: sel.value || null })));
    body.querySelectorAll('[data-mat-tex]').forEach((sel) => sel.addEventListener('change', () => {
      state.overrides.setMaterial(sel.dataset.matTex, { tex: Number(sel.value) });
      recomputeMaterialsLight();
      render();
    }));
    body.querySelectorAll('[data-assign]').forEach((sel) => {
      sel.addEventListener('change', () => {
        state.groupsStore.assign(sel.dataset.assign, sel.value || null);
        recomputeMaterialsLight();
        render();
      });
    });
    body.querySelectorAll('[data-mat]').forEach((card) => {
      card.addEventListener('dragstart', (e) => {
        e.dataTransfer?.setData('text/plain', card.dataset.mat);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
      });
    });
    body.querySelectorAll('[data-group-card]').forEach((card) => {
      const gid = card.dataset.groupCard;
      card.addEventListener('dragover', (e) => { e.preventDefault(); card.classList.add('drop-ok'); });
      card.addEventListener('dragleave', () => card.classList.remove('drop-ok'));
      card.addEventListener('drop', (e) => {
        e.preventDefault();
        card.classList.remove('drop-ok');
        const key = e.dataTransfer?.getData('text/plain');
        if (key) { state.groupsStore.assign(key, gid); recomputeMaterialsLight(); render(); }
      });
    });
    body.querySelectorAll('[data-del-group]').forEach((b) => b.addEventListener('click', () => {
      state.groupsStore.removeGroup(b.dataset.delGroup);
      recomputeMaterialsLight();
      render();
    }));
    const numField = (attr, field) => body.querySelectorAll(`[data-grp-${attr}]`).forEach((inp) => {
      inp.addEventListener('change', () => {
        const v = inp.value === '' ? null : Number(inp.value);
        upd(inp.dataset[`grp${attr[0].toUpperCase()}${attr.slice(1)}`], { [field]: v });
      });
    });
    numField('kerf', 'kerf');
    numField('spacing', 'spacing');
    numField('trim', 'trimMm');
    body.querySelectorAll('[data-grp-name]').forEach((inp) => inp.addEventListener('change', () => {
      state.groupsStore.renameGroup(inp.dataset.grpName, inp.value);
      recomputeMaterialsLight();
      render();
    }));
    body.querySelectorAll('[data-grp-posts]').forEach((cb) => cb.addEventListener('change', () => {
      const [gid] = cb.dataset.grpPosts.split(':');
      const vals = [...body.querySelectorAll(`[data-grp-posts^="${gid}:"]`)].filter((x) => x.checked).map((x) => x.dataset.grpPosts.split(':')[1]);
      upd(gid, { postprocessors: vals });
    }));
    // приватные настройки выбранных постов (шаблон имени файла/материал в файле)
    const postField = (attr, field) => body.querySelectorAll(`[data-${attr}]`).forEach((inp) => inp.addEventListener('change', () => {
      const [gid, pid] = inp.dataset[attr === 'post-tpl' ? 'postTpl' : 'postMat'].split(':');
      const g = state.groupsStore.groups().find((x) => x.id === gid);
      if (!g || !pid) return;
      const cur = (g.postSettings || {})[pid] || {};
      upd(gid, { postSettings: { ...(g.postSettings || {}), [pid]: { ...cur, [field]: inp.value } } });
    }));
    postField('post-tpl', 'fileNameTemplate');
    postField('post-mat', 'material');
    // saw-числа пилы БАЗИСА (лимиты — пусто = 0/без лимита, maxTurns пусто = null/∞)
    const updSaw = (gid, patch) => {
      const g = state.groupsStore.groups().find((x) => x.id === gid);
      if (!g) return;
      upd(gid, { saw: { ...normalizeSaw(g.saw), ...patch } });
    };
    body.querySelectorAll('[data-saw-num]').forEach((inp) => inp.addEventListener('change', () => {
      const [gid, field] = inp.dataset.sawNum.split(':');
      const v = inp.value === '' ? (field === 'maxTurns' ? null : 0) : Number(inp.value);
      updSaw(gid, { [field]: v });
    }));
    body.querySelectorAll('[data-saw-sel]').forEach((sel) => sel.addEventListener('change', () => {
      const [gid, field] = sel.dataset.sawSel.split(':');
      updSaw(gid, { [field]: sel.value });
    }));
    body.querySelectorAll('[data-saw-crit]').forEach((sel) => sel.addEventListener('change', () => {
      const [gid] = sel.dataset.sawCrit.split(':');
      const vals = [...body.querySelectorAll(`[data-saw-crit^="${gid}:"]`)].map((x) => x.value);
      if (new Set(vals).size !== vals.length) {
        setStatus('Критерии повторяются — у каждого своё место.', true);
        render();
        return;
      }
      updSaw(gid, { criteria: vals });
    }));
    body.querySelectorAll('[data-post-out]').forEach((inp) => inp.addEventListener('change', () => {
      const [gid, pid] = inp.dataset.postOut.split(':');
      const g = state.groupsStore.groups().find((x) => x.id === gid);
      if (!g) return;
      const cur = (g.postSettings || {})[pid] || {};
      upd(gid, { postSettings: { ...(g.postSettings || {}), [pid]: { ...cur, outputDir: inp.value } } });
    }));
    const postFlag = (attr, field) => body.querySelectorAll(`[data-${attr}]`).forEach((cb) => cb.addEventListener('change', () => {
      const [gid, pid] = cb.dataset[attr === 'post-ofl' ? 'postOfl' : 'postMfl'].split(':');
      const g = state.groupsStore.groups().find((x) => x.id === gid);
      if (!g) return;
      const cur = (g.postSettings || {})[pid] || {};
      upd(gid, { postSettings: { ...(g.postSettings || {}), [pid]: { ...cur, [field]: cb.checked } } });
    }));
    postFlag('post-ofl', 'createOrderFolder');
    postFlag('post-mfl', 'createMaterialFolder');
    body.querySelectorAll('[data-eng-num]').forEach((inp) => inp.addEventListener('change', () => {
      const [gid, field] = inp.dataset.engNum.split(':');
      const g = state.groupsStore.groups().find((x) => x.id === gid);
      if (!g) return;
      upd(gid, { engine: { ...(g.engine || {}), [field]: inp.value === '' ? 0 : Number(inp.value) } });
    }));
    body.querySelectorAll('[data-eng-rot]').forEach((cb) => cb.addEventListener('change', () => {
      const g = state.groupsStore.groups().find((x) => x.id === cb.dataset.engRot);
      if (!g) return;
      upd(g.id, { engine: { ...(g.engine || {}), allowRotation: cb.checked } });
    }));
    body.querySelectorAll('[data-grp-strats]').forEach((cb) => cb.addEventListener('change', () => {
      const [gid] = cb.dataset.grpStrats.split(':');
      const vals = [...body.querySelectorAll(`[data-grp-strats^="${gid}:"]`)].filter((x) => x.checked).map((x) => x.dataset.grpStrats.split(':')[1]);
      upd(gid, { strategies: vals });
    }));
    body.querySelectorAll('[data-grp-rot]').forEach((sel) => sel.addEventListener('change', () => upd(sel.dataset.grpRot, { rotation: sel.value || null })));
    body.querySelectorAll('[data-add-sheet]').forEach((b) => b.addEventListener('click', () => {
      const g = state.groupsStore.groups().find((x) => x.id === b.dataset.addSheet);
      const base = (g.sheets && g.sheets[0]) || { w: 1220, h: 2440 };
      upd(g.id, { sheets: [...(g.sheets || []), { ...base }] });
    }));
    body.querySelectorAll('[data-del-sheet]').forEach((b) => b.addEventListener('click', () => {
      const [gid, si] = b.dataset.delSheet.split(':');
      const g = state.groupsStore.groups().find((x) => x.id === gid);
      upd(gid, { sheets: (g.sheets || []).filter((_, i) => i !== Number(si)) });
    }));
    body.querySelectorAll('.sheet-w,.sheet-h').forEach((inp) => inp.addEventListener('change', () => {
      const gid = inp.dataset.g;
      const fieldset = inp.closest('[data-group-card]');
      const sheets = [];
      fieldset.querySelectorAll('[data-sheet-row]').forEach((row) => {
        const w = Number(row.querySelector('.sheet-w').value);
        const h = Number(row.querySelector('.sheet-h').value);
        if (w > 0 && h > 0) sheets.push({ w, h });
      });
      upd(gid, { sheets });
    }));
  }

  function renderStageNesting(body) {
    recomputeMaterialsLight();
    const groups = nestingGroups();
    const groupRows = groups.map((ng) => {
      const mats = ng.materials;
      const sheetsText = [...new Map(mats.flatMap((m) => (m.params.sheets || []).map((s) => [`${s.h}x${s.w}`, s]))).values()]
        .map((s) => `${s.h}×${s.w}`).join(', ');
      const post = (mats[0]?.params.postprocessors || []).map((id) => (POSTPROCESSORS.find((p) => p.id === id) || {}).label).filter(Boolean).join(', ');
      const configured = mats.length > 0 && (mats[0].params.sheets || []).length > 0;
      return `<label style="display:flex;gap:var(--bv-sp-2);align-items:center">
        <input type="checkbox" data-group-check="${esc(ng.id)}" ${state.checkedGroups.has(ng.id) ? 'checked' : ''} ${configured ? '' : 'disabled'}>
        <span><strong>${esc(ng.group?.name || ng.id)}</strong> — материалов: ${mats.length}, листы: ${esc(sheetsText || '—')}, пост: ${esc(post || 'DXF')}</span>
        ${configured ? '' : '<span class="warn">не настроена</span>'}
      </label>`;
    }).join('');
    const unconfigured = state.materials.filter((m) => !m.groupId);
    // Серверный результат прошлых сессий игнорируем: карты рисуем только из
    // браузерной гонки (resultByMaterial); нет результата — кнопка ниже.
    const hasResult = Boolean(state.result && state.result.source !== 'server' && state.resultByMaterial?.size);
    const sectionKeys = hasResult
      ? [...state.resultByMaterial.keys()].filter((k) => state.materials.some((m) => m.key === k))
      : [];
    if (hasResult && !sectionKeys.includes(state.selMaterialKey)) {
      state.selMaterialKey = sectionKeys[0] || null;
    }
    const sections = postsTreeData().map((p) =>
      `<fieldset class="post-section" data-post-section="${esc(p.postId)}">${postSectionInnerHtml(p.postId)}</fieldset>`).join('');
    body.innerHTML = `
      <fieldset><legend>Группы к расчёту</legend>
        ${groupRows || '<p class="hint">Нет материалов с группой — этап 2.</p>'}
        ${unconfigured.length ? `<p class="warn">Без группы (не кроятся): ${unconfigured.map((m) => esc(m.params.name || m.key)).join(', ')}</p>` : ''}
        <div class="row">
          <button type="button" class="primary" data-calc-race>Рассчитать раскрой</button>
        </div>
        <p class="hint">По отмеченным группам в браузере: пост Filato/Selco — БАЗИС-раскрой (полосы пилы,
        лимиты и критерии сава группы); без поста — гонка выбранных стратегий (BLF/extreme по контурам,
        гильотина полосами, линейный полками, sparrow-lite — локальный поиск перестановок, не jagua-rs).</p>
        ${state.report.length ? `<div class="${state.statusErr ? 'err' : 'hint'}">${state.report.map((r) => esc(r)).join('<br>')}</div>` : ''}
      </fieldset>
      ${hasResult
        ? `<div class="nest3"><div class="nest3-tree" data-nest-tree>${sections}</div><div class="nest3-main" data-mat-editor></div></div>`
        : '<p class="hint">Рассчитайте раскрой — карты кроя появятся по каждому постпроцессору.</p>'}`;
    body.querySelectorAll('[data-group-check]').forEach((cb) => cb.addEventListener('change', () => {
      if (cb.checked) state.checkedGroups.add(cb.dataset.groupCheck);
      else state.checkedGroups.delete(cb.dataset.groupCheck);
    }));
    body.querySelector('[data-calc-race]').addEventListener('click', () => calculateBrowserRace());
    // Дерево результатов (чипсы): постпроцессор → листы → детали (делегирование).
    body.addEventListener('click', (e) => {
      const partBtn = e.target.closest?.('[data-tree-part]');
      if (partBtn) {
        const key = partBtn.dataset.mat;
        state.selMaterialKey = key;
        state.selVariantByMaterial[key] = partBtn.dataset.post || '';
        state.selSheetByMaterial[key] = Number(partBtn.dataset.idx) || 0;
        state.selInstanceId = partBtn.dataset.treePart;
        render();
        return;
      }
      const sheetBtn = e.target.closest?.('[data-tree-sheet]');
      if (sheetBtn) {
        const key = sheetBtn.dataset.mat;
        const node = sheetBtn.dataset.treeSheet;
        if (state.treeOpen.has(node)) state.treeOpen.delete(node);
        else state.treeOpen.add(node);
        state.selMaterialKey = key;
        state.selVariantByMaterial[key] = sheetBtn.dataset.post || '';
        state.selSheetByMaterial[key] = Number(sheetBtn.dataset.idx) || 0;
        state.selInstanceId = null;
        render();
        return;
      }
      const postBtn = e.target.closest?.('[data-tree-posttop]');
      if (postBtn) {
        const n = postBtn.dataset.treePosttop;
        if (state.treeOpen.has(n)) state.treeOpen.delete(n);
        else state.treeOpen.add(n);
        render();
      }
    });
    // Drag детали-чипса на чип листа (тот же материал+пост).
    body.addEventListener('dragstart', (e) => {
      const chip = e.target.closest?.('[data-tree-part]');
      if (!chip) return;
      e.dataTransfer?.setData('text/plain', chip.dataset.treePart);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    });
    // Перенос детали drag'ом на кнопку листа дерева (тот же материал+постпроцессор).
    body.addEventListener('dragover', (e) => {
      const b = e.target.closest?.('[data-tree-sheet]');
      if (b) { e.preventDefault(); b.classList.add('drop-ok'); }
    });
    body.addEventListener('dragleave', (e) => {
      const b = e.target.closest?.('[data-tree-sheet]');
      if (b) b.classList.remove('drop-ok');
    });
    body.addEventListener('drop', (e) => {
      const b = e.target.closest?.('[data-tree-sheet]');
      if (!b) return;
      e.preventDefault();
      b.classList.remove('drop-ok');
      const ids = String(e.dataTransfer?.getData('text/plain') || '').split(',').filter(Boolean);
      if (!ids.length) return;
      const key = b.dataset.mat;
      const post = b.dataset.post || '';
      const entry = state.resultByMaterial.get(key);
      const variant = entry?.variants?.find((v) => (v.postId || '') === post) || entry?.variants?.[0];
      if (!variant) return;
      const toSheet = variant.sheets[Number(b.dataset.idx) || 0];
      const fromSheet = variant.sheets.find((s) => ids.every((id) => (s.placements || []).some((p) => p.instanceId === id)));
      if (!toSheet || !fromSheet || fromSheet === toSheet) return;
      const g = state.materials.find((m) => m.key === key);
      const rotationMode = g?.params?.rotation || null;
      const moved = [];
      for (const id of ids) {
        const pl = (fromSheet.placements || []).find((p) => p.instanceId === id);
        if (!pl) continue;
        const spot = findSpot(pl.part || null, pl, toSheet, toSheet.placements, rotationMode);
        if (!spot) {
          setStatus(`Деталь ${pl.part_id} не помещается на выбранный лист`, true);
          render();
          return;
        }
        moved.push({ pl, spot });
      }
      if (post) {
        const instById = new Map((g?.instances || []).map((i) => [i.instanceId, i]));
        const partOfDrop = (pl) => pl.part || instById.get(pl.instanceId)?.part || null;
        const tentative = [
          ...toSheet.placements,
          ...moved.map(({ pl, spot }) => ({ ...pl, x: spot.x, y: spot.y, rot: spot.rot ?? pl.rot })),
        ];
        if (!bazisSheetOk(toSheet, tentative, g?.params?.saw || {}, partOfDrop)) {
          setStatus('Перемещение отклонено: нарушены правила пилы БАЗИСА (полосы/лимиты/повороты) для листа назначения.', true);
          render();
          return;
        }
      }
      for (const { pl, spot } of moved) {
        fromSheet.placements = fromSheet.placements.filter((p) => p !== pl);
        pl.x = spot.x; pl.y = spot.y;
        if (spot.rot != null) pl.rot = spot.rot;
        toSheet.placements.push(pl);
      }
      recalcSheet(fromSheet);
      recalcSheet(toSheet);
      syncGlobalResult();
      render();
    });
    if (hasResult && state.selMaterialKey) {
      const entry = state.resultByMaterial.get(state.selMaterialKey);
      const variant = entry?.variants?.find((v) => (v.postId || '') === (state.selVariantByMaterial[state.selMaterialKey] || ''))
        || entry?.variants?.[0];
      const host = body.querySelector('[data-mat-editor]');
      if (host && variant) {
        const matKey = state.selMaterialKey;
        const matForSaw = configuredMaterials().find((m) => m.key === matKey);
        editorApi = mountEditor(host, {
          result: variant.view,
          materialGroups: configuredMaterials(),
          initialSheetIndex: state.selSheetByMaterial[matKey] || 0,
          initialSelectedInstanceId: state.selInstanceId || null,
          hideSheetList: true,
          bazis: !!variant.postId,
          saw: matForSaw?.params?.saw || {},
          onSheetSelect: (idx) => {
            state.selSheetByMaterial[matKey] = idx;
          },
          onChange: () => {
            syncGlobalResult();
            refreshPostSection(variant.postId || '');
          },
        });
      }
    }
  }
  function saveSummary() {
    if (!state.result) return null;
    const byMat = new Map();
    for (const s of state.result.sheets) {
      const g = state.materials.find((m) => m.key === s.groupKey);
      const name = g?.params?.name || s.materialName || s.groupKey;
      const cur = byMat.get(name) || { name, sheets: 0, wasteSum: 0 };
      cur.sheets += 1;
      cur.wasteSum += Number(s.wastePct) || 0;
      byMat.set(name, cur);
    }
    const rows = [...byMat.values()].map((r) => ({ ...r, avgWaste: r.sheets ? Math.round((r.wasteSum / r.sheets) * 10) / 10 : 0 }));
    const avgWaste = state.result.sheets.length
      ? Math.round((state.result.sheets.reduce((a, s) => a + (Number(s.wastePct) || 0), 0) / state.result.sheets.length) * 10) / 10
      : 0;
    return { rows, avgWaste, totalSheets: state.result.sheets.length };
  }

  function renderStageSave(body) {
    const summary = saveSummary();
    const usedPosts = [...new Set(configuredMaterials().map((m) => m.params.postprocessor).filter(Boolean))];
    const postOptions = usedPosts.filter((p) => p !== 'dxf').map((pid) => {
      const pp = POSTPROCESSORS.find((p) => p.id === pid);
      return `<option value="${esc(pid)}" disabled>${esc(pp?.label || pid)} (на сервере)</option>`;
    }).join('');
    if (!summary) {
      body.innerHTML = `<p class="hint">Нет результата раскроя — рассчитайте карты на этапе 3.</p>`;
      return;
    }
    body.innerHTML = `
      <fieldset><legend>Сводка</legend>
        <table><thead><tr><th>Материал</th><th>Листов</th><th>Отход средний, %</th></tr></thead>
        <tbody>${summary.rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${r.sheets}</td><td>${r.avgWaste}</td></tr>`).join('')}</tbody></table>
        <p class="stat">Всего листов: ${summary.totalSheets} · средний отход: ${summary.avgWaste}% · не размещено: ${state.result.unplaced.length}</p>
      </fieldset>
      <fieldset><legend>Сохранение</legend>
        <div class="row">
          <label>Формат <select data-save-format aria-label="Формат сохранения">
            <option value="dxf"${state.saveFormat === 'dxf' ? ' selected' : ''}>DXF по листам</option>
            <option value="json"${state.saveFormat === 'json' ? ' selected' : ''}>JSON размещений</option>
            ${postOptions}
          </select></label>
          ${typeof win.showDirectoryPicker === 'function'
            ? `<button type="button" data-pick-dir>Выбрать папку</button><span class="stat">${state.dirHandle ? esc(state.dirHandle.name || 'папка выбрана') : 'файлы скачает браузер'}</span>`
            : '<span class="hint">Выбор папки недоступен в этом браузере — файлы скачает браузер.</span>'}
        </div>
        <p class="hint">Имена файлов — по шаблону поста группы (Filato/Selco), подпапки поста (output_dir/заказ/материал)
        создаются внутри выбранной папки. Сами файлы станка постов — следующий этап; здесь DXF по листам и JSON.</p>
        <div class="row"><button type="button" class="primary" data-save>Сохранить</button>
        <span class="err" data-save-err role="alert"></span></div>
      </fieldset>`;
    body.querySelector('[data-save-format]').addEventListener('change', (e) => { state.saveFormat = e.target.value; });
    const pickBtn = body.querySelector('[data-pick-dir]');
    if (pickBtn) pickBtn.addEventListener('click', async () => {
      try {
        state.dirHandle = await win.showDirectoryPicker({ mode: 'readwrite' });
        render();
      } catch { /* отмена — папка не выбрана */ }
    });
    body.querySelector('[data-save]').addEventListener('click', () => saveFiles(body));
  }

  async function saveFiles(body) {
    const errEl = body.querySelector('[data-save-err]');
    const files = [];
    if (state.saveFormat === 'json') {
      files.push({ name: 'nesting-result.json', mime: 'application/json', data: JSON.stringify(nestingResultJson(state.result, configuredMaterials()), null, 2) });
    } else {
      const mats = configuredMaterials();
      for (const f of sheetDxfFiles(state.result, mats)) {
        const g = mats.find((m) => m.key === f.sheet.groupKey);
        const ps = f.postId ? (g?.params?.postSettings || {})[f.postId] : null;
        const relParts = [
          ...(ps?.outputDir ? String(ps.outputDir).split(/[\\/]+/).filter(Boolean) : []),
          ...(ps?.createOrderFolder ? [state.result.orderName || 'Заказ'] : []),
          ...(ps?.createMaterialFolder && f.materialName ? [f.materialName] : []),
        ].map((p) => String(p).replace(/[\\/:*?"<>|]+/g, '-').trim()).filter(Boolean);
        files.push({ name: f.name, mime: 'application/dxf', data: f.dxf, relParts });
      }
    }
    if (!files.length) { if (errEl) errEl.textContent = 'Нет листов для сохранения.'; return; }
    try {
      if (state.dirHandle) {
        for (const f of files) {
          let dir = state.dirHandle;
          for (const part of f.relParts || []) dir = await dir.getDirectoryHandle(part, { create: true });
          const fh = await dir.getFileHandle(f.name, { create: true });
          const w = await fh.createWritable();
          await w.write(f.data);
          await w.close();
        }
        setStatus(`Сохранено файлов: ${files.length} в папку ${state.dirHandle.name || ''}`);
      } else {
        for (const f of files) downloadFile(win, f.data, f.mime, f.name);
        setStatus(`Скачано файлов: ${files.length}`);
      }
    } catch (e) {
      if (errEl) errEl.textContent = e && e.message ? e.message : String(e);
      return;
    }
    render();
  }

  function close() {
    rootEl.hidden = true;
  }

  // ESC закрывает окно (состояние этапов живёт в state — не теряется)
  const onKey = (e) => { if (e.key === 'Escape' && !rootEl.hidden) close(); };
  rootEl.addEventListener('keydown', onKey);
  if (typeof doc.addEventListener === 'function') doc.addEventListener('keydown', onKey);

  render();
  refreshParts();
  return { state, render, refreshParts, close };
}

/**
 * Открыть окно раскроя (или показать повторно — состояние этапов сохранено).
 * @param {object} [opts] {getModel: () => model|null, parts} parts — тестовый сид.
 */
export function openNestingWorkspace(opts = {}) {
  const doc = (typeof document !== 'undefined' ? document : null);
  if (!doc) return null;
  ensureStyle(doc);
  if (!ws) {
    const el = doc.createElement('div');
    el.className = 'bv-nest-ws';
    el.hidden = true;
    doc.body.appendChild(el);
    ws = createWorkspace(el, opts);
    ws.state.rootEl = el;
  } else if (opts.getModel) {
    ws.state.getModel = opts.getModel;
  }
  if (!ws.state.rootEl) ws.state.rootEl = doc.querySelector('.bv-nest-ws');
  const rootEl = ws.state.rootEl;
  rootEl.hidden = false;
  ws.refreshParts();
  return ws;
}

/** Совместимое имя старой панели — вход теперь воркспейс, не док-панель. */
export const openNestingPanel = openNestingWorkspace;

export function closeNestingWorkspace() {
  if (ws?.state?.rootEl) ws.state.rootEl.hidden = true;
}
