// src/app/mcp-api.js — API вьювера для MCP-моста (?mcp=ПОРТ → tools/viewer-mcp.mjs).
//
// Вынесено из src/main.js (П4 «Фасады»): композиционный корень не должен
// знать про прикладные модули MCP. Здесь — только сборка объекта api из
// явно переданных зависимостей; ни DOM, ни three.js в этом файле нет.

import { createMcpTools } from '../mcp/tools.js';
import { markRenderDirty } from '../render-scheduler.js';
import { panelsOfModel } from '../furn/joints.js';
import { worldFrame } from '../geom/world.js';
import { initMcpBridge } from '../mcpbridge.js';
import { createRealm } from '../scripts/realm.js';
import { diagList, diagCounts } from '../diag.js';

/** Ленивый eval-realm для page_eval: создаётся один раз при первом вызове. */
let pageEvalRealm = null;
function ensurePageEvalRealm() {
  if (pageEvalRealm) return pageEvalRealm;
  const realm = createRealm({ document });
  pageEvalRealm = { realm, win: window, doc: document };
  return pageEvalRealm;
}

/**
 * Собрать api для MCP-моста.
 * @param {object} d зависимости вьювера:
 *   getModel, findNode, selectByUids, setVisByUids, openSketchFor,
 *   partVisibleFace, editNode, renderer, scene, getActiveCam, controls,
 *   setDraft, setDraftBaseVisible, getModelGroup, collectBrepItems,
 *   exportStepWorld, exportMeshWorld, loadText, runtime, loadCatalog,
 *   rebuildScene, buildAllBrep, worldFrame
 */
export function createMcpApi(d = {}) {
  const {
    getModel, findNode, selectByUids, setVisByUids, openSketchFor,
    partVisibleFace, editNode, renderer, scene, getActiveCam, controls,
    setDraft, setDraftBaseVisible, getModelGroup, collectBrepItems,
    exportStepWorld, exportMeshWorld, loadText, runtime, loadCatalog,
    rebuildScene, buildAllBrep, panelDebug,
    scriptRun, scriptLogs, guiList, guiClick, guiSetValue, uiClickBid,
    mountScriptsDirHost, saveB3d, openB3d, hist,
    applyMaterialFn, loadMaterialsDb,
  } = d;

  const mcpTools = createMcpTools({
    runtime,
    loadCatalog,
    rebuildScene: () => rebuildScene(),
    buildAllBrep,
    getPanels: () => {
      const model = getModel();
      return model && model.root ? panelsOfModel(model.root, worldFrame) : [];
    },
  });

  return {
    model: () => getModel(),
    findNode,
    selectByUids,
    setVisByUids,
    // Дерево для агента: уровни от корня (по умолчанию 2 — панели лежат внутри
    // блоков/ветки модели, и на одном верхнем уровне их не видно). Узлы
    // сверх MAX_TREE_NODES не разворачиваются — признак truncated.
    treeCompact: (depth = 2) => {
      const model = getModel();
      const root = model && model.root;
      if (!root) return null;
      const MAX_TREE_NODES = 5000;
      const maxDepth = Math.max(1, Math.min(8, Number(depth) || 2));
      let total = 0, truncated = false;
      const pack = (n, level) => {
        const kids = n.children || [];
        const out = { uid: String(n.uid), type: n.type, name: (n.artPos || '') + ' ' + (n.name || ''), kids: kids.length };
        if (level < maxDepth && kids.length) {
          out.children = [];
          for (const c of kids) {
            if (total >= MAX_TREE_NODES) { truncated = true; break; }
            total++;
            out.children.push(pack(c, level + 1));
          }
        }
        return out;
      };
      const kids = [];
      for (const c of root.children || []) {
        if (total >= MAX_TREE_NODES) { truncated = true; break; }
        total++;
        kids.push(pack(c, 1));
      }
      return { kids, totalTop: kids.length, total, truncated, depth: maxDepth, file: model.file, stats: model.stats };
    },
    nodeJson: n => ({
      uid: n.uid, type: n.type, name: n.name, artPos: n.artPos, desig: n.desig, pos: n.pos, quat: n.quat,
      gsize: n.gsize, visible: n.visible,
      children: (n.children || []).map(c => String(c.uid)),
      panel: n.panel ? { thickness: n.panel.thickness, mat: n.panel.mat, matArt: n.panel.matArt, matColor: n.panel.matColor, front: n.panel.front, tex: n.panel.tex, cuts: n.panel.cuts, holes: n.panel.holes, butts: n.panel.butts, contour: n.panel.contour } : null,
      fast: n.fast || null, body: n.body || null
    }),
    openSketch: (n, face) => {
      openSketchFor(n, face || 'top');
      return { ok: true, uid: String(n.uid), face: face || 'top' };
    },
    // ВИДИМАЯ ГРАНЬ ДЕТАЛИ ПО КАМЕРЕ ('top' | 'bottom') — для 2D-редактора:
    // сторона скетча выбирается так же, как деталь видит пользователь в 3Д.
    partVisibleFace: n => {
      const model = getModel();
      return partVisibleFace(n, model && model.root, getActiveCam(), controls);
    },
    editPanelPatch: async (n, patch) => {
      // patch: { thickness?, cuts?, holes?, mat?, matArt?, matColor?, front?, tex? }
      editNode(n, 'MCP-правка панели ' + (n.artPos || n.uid), nn => {
        for (const k of ['thickness', 'mat', 'matArt', 'matColor', 'front', 'tex']) if (patch[k] != null) nn.panel[k] = patch[k];
        if (patch.cuts) nn.panel.cuts = patch.cuts;
        if (patch.holes) nn.panel.holes = patch.holes;
      });
      // histOp → rebuild уже внутри editNode (async); дождаться можно только через reshow
      await new Promise(r => setTimeout(r, 300));
    },
    snapshot: (w, h) => {
      const cam = getActiveCam();
      // Размер берём в CSS-пикселях (getSize), а НЕ из domElement.width/height:
      // там уже размер × pixelRatio, и setSize умножал его ещё раз — холст
      // становился в pixelRatio² раз больше окна и оставался пустым.
      const size = { x: 0, y: 0 };
      renderer.getSize(size);
      const oldAspect = size.x / size.y;
      const k = (w && h) ? (w / h) / oldAspect : 1;
      if (w && h) {
        renderer.setSize(w, h, false);
        if (cam.isPerspectiveCamera) { cam.aspect = w / h; cam.updateProjectionMatrix(); }
        else if (cam.isOrthographicCamera) { cam.right = cam.left + (cam.right - cam.left) * k; cam.updateProjectionMatrix(); }
      }
      renderer.render(scene, cam);
      const url = renderer.domElement.toDataURL('image/png');
      if (w && h) {
        renderer.setSize(size.x, size.y, false);
        if (cam.isPerspectiveCamera) { cam.aspect = oldAspect; cam.updateProjectionMatrix(); }
        else if (cam.isOrthographicCamera) { cam.right = cam.left + (cam.right - cam.left) / k; cam.updateProjectionMatrix(); }
        markRenderDirty();   // setSize очищает холст — без кадра 3D-окно пустое
      }
      return url; // data:image/png;base64,...
    },
    setDraft,
    // БАЗОВЫЙ слой чертёжных элементов (габаритные рамки, параллельные линии):
    // виден по умолчанию; этим выключается совсем.
    setDraftBase: on => {
      const n = setDraftBaseVisible(getModelGroup(), !!on);
      return { ok: true, visible: n };
    },
    exportB64: async format => {
      const items = collectBrepItems();
      if (!items.length) throw new Error('Нет BREP-панелей для экспорта');
      if (format === 'step') { const { step } = await exportStepWorld(items); return btoa(unescape(encodeURIComponent(step))); }
      const { data } = await exportMeshWorld(format, items);
      // По кускам: spread большого массива в String.fromCharCode роняет стек
      // («Maximum call stack size exceeded») на любой реальной модели.
      if (typeof data === 'string') return btoa(unescape(encodeURIComponent(data)));
      const bytes = new Uint8Array(data);
      const CH = 0x8000;
      let s = '';
      for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode(...bytes.subarray(i, i + CH));
      return btoa(s);
    },
    runScript: mcpTools.run_script,
    // История правок для агента: откат/повтор шага и признак несохранённых правок.
    history: (action) => {
      if (!hist) throw new Error('история недоступна');
      if (action === 'undo') hist.undo();
      else if (action === 'redo') hist.redo();
      return { ok: true, idx: hist.idx, length: hist.length, dirty: hist.isDirty() };
    },
    // GUI скриптов для агента: смонтированный скрипт по имени, журнал, контролы.
    runScriptFile: async args => {
      if (!runtime || typeof runtime.run !== 'function') throw new Error('Движок скриптов недоступен');
      const name = String(args && args.name || '').trim();
      if (!name) throw new Error('run_script_file: нужно имя смонтированного скрипта (.js)');
      const res = runtime.run(name);
      return { ok: !!res.ok, error: res.error || null, attemptLogs: res.logs || [] };
    },
    scriptLogs: async () => {
      if (!runtime || typeof runtime.lines !== 'function') throw new Error('Движок скриптов недоступен');
      return runtime.lines();
    },
    // Исходник СМОНТИРОВАННОГО скрипта во вкладке (диагностика расхождений
    // версий: папка на диске изменилась, в виртуальной ФС — старый снимок).
    scriptSource: async args => {
      if (!runtime || typeof runtime.sourceOf !== 'function') throw new Error('Движок скриптов недоступен');
      const name = String((args && args.name) || '');
      const src = name ? runtime.sourceOf(name) : null;
      if (!src) throw new Error('скрипт не найден: ' + (name || '<пусто>'));
      const text = String(src.text || '');
      const off = Math.max(0, Number(args && args.offset) || 0);
      const len = Math.min(Number(args && args.limit) || 30000, 100000);
      return { name: src.name || name, len: text.length, text: text.slice(off, off + len) };
    },
    preloadFiles: async args => {      if (!runtime || typeof runtime.addFile !== 'function') throw new Error('Движок скриптов недоступен');
      const files = Array.isArray(args && args.files) ? args.files : [];
      let n = 0;
      for (const f of files) {
        if (!f || typeof f.path !== 'string' || typeof f.b64 !== 'string') continue;
        const bin = atob(f.b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        runtime.addFile(f.path, bytes);
        n++;
      }
      return { ok: true, count: n };
    },
    setDialogs: args => {
      if (typeof window === 'undefined' || !window.__bridgeDialogs) {
        throw new Error('set_dialogs: мост не подключён (window.__bridgeDialogs нет)');
      }
      if (args && 'block' in args) window.__bridgeDialogs.block = !!args.block;
      if (args && 'confirm' in args) window.__bridgeDialogs.confirm = !!args.confirm;
      return { ok: true, dialogs: { ...window.__bridgeDialogs } };
    },
    guiList: async () => {
      if (typeof guiList !== 'function') throw new Error('guiList недоступен');
      return { controls: guiList() };
    },
    guiClick: async args => {
      if (typeof guiClick !== 'function') throw new Error('guiClick недоступен');
      return guiClick(args && (args.index != null ? args.index : args.text));
    },
    guiSetValue: async args => {
      if (typeof guiSetValue !== 'function') throw new Error('guiSetValue недоступен');
      const spec = args && (args.index != null ? args.index : args.text);
      if (!args || !('value' in args)) throw new Error('gui_set: нужно value');
      return guiSetValue(spec, args.value);
    },
    // Журнал диагностики открытого документа (панель «Диагностика»):
    // counts — сводка по категориям, entries — строки с фильтром cat/sev.
    diagnostics: async args => ({ counts: diagCounts(), entries: diagList(args || {}) }),
    // BREP-самопроверка панелей (для агента-сборщика): volume/valid/cutFails/
    // holeFails из BREP-воркера. uids — список панелей; пусто — все панели модели.
    brepBuild: async args => {
      if (typeof panelDebug !== 'function') throw new Error('brep_build: BREP-воркер недоступен');
      const model = getModel();
      const root = model && model.root;
      if (!root) throw new Error('brep_build: модель не открыта');
      const want = args && Array.isArray(args.uids) && args.uids.length ? args.uids.map(String) : null;
      const nodes = [];
      const walk = n => {
        if (!n) return;
        if (n.type === 'panel' && n.panel) nodes.push(n);
        for (const c of n.children || []) walk(c);
      };
      walk(root);
      const items = [];
      for (const n of nodes.filter(n => !want || want.includes(String(n.uid)))) {
        try {
          const r = await panelDebug(n.panel);
          items.push({ uid: String(n.uid), name: n.name || '', ...r });
        } catch (e) {
          items.push({ uid: String(n.uid), name: n.name || '', buildErr: String(e.message).slice(0, 120) });
        }
      }
      return { count: items.length, items };
    },
    saveB3d: (args) => {
      if (typeof saveB3d !== 'function') throw new Error('save_b3d недоступен');
      return saveB3d(args && args.mode);
    },
    // Открыть .b3d в текущей вкладке (base64) — как «Открыть файл».
    openB3d: async args => {
      if (typeof openB3d !== 'function') throw new Error('open_b3d недоступен');
      const b64 = String((args && args.b64) || '');
      if (!b64) throw new Error('open_b3d: нужен b64');
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      await openB3d(bytes, args && args.name);
      return { ok: true, bytes: bytes.length };
    },
    mountScriptsDirHost: async args => {
      if (typeof mountScriptsDirHost !== 'function') throw new Error('mount_scripts_dir: панель скриптов недоступна');
      const entries = (args && args.entries || []).map(e => ({
        rel: e.rel,
        bytes: Uint8Array.from(atob(e.b64), c => c.charCodeAt(0)),
      }));
      return mountScriptsDirHost(args && args.prefix, entries);
    },
    uiClick: async args => {
      if (typeof uiClickBid !== 'function') throw new Error('ui_click недоступен');
      return uiClickBid(args);
    },
    // Замена материала панели/панелей (задача «Материалы», M1). args:
    //   uid | uids — панели; mat — имя материала из public/db/materials.json
    //   (опц. art — артикул); all — расширить на все панели с тем же
    //   исходным материалом. Смена толщины мигрирует обработки панели;
    //   диалог пересчёта смежных в headless-режиме не показывается.
    replaceMaterial: async args => {
      const a = args || {};
      if (typeof applyMaterialFn !== 'function' || typeof loadMaterialsDb !== 'function') {
        throw new Error('replace_material недоступен (нет зависимостей вьювера)');
      }
      const db = await loadMaterialsDb();
      const F = db.F;
      const wantName = String(a.mat || '').trim().toLowerCase();
      if (!wantName) throw new Error('replace_material: нужен mat (имя материала)');
      const row = (db.rows || []).find(r => {
        const n = String(r[F.NAME] || '').trim().toLowerCase();
        if (n !== wantName) return false;
        if (a.art != null && String(r[F.ARTICLE] || '').trim() !== String(a.art).trim()) return false;
        return true;
      });
      if (!row) throw new Error('материал не найден в БД: ' + a.mat + (a.art ? ' / ' + a.art : ''));
      const targets = [];
      const uids = a.uids || (a.uid != null ? [a.uid] : []);
      for (const u of uids) {
        const n = findNode(u);
        if (n && n.panel) targets.push(n);
      }
      if (!targets.length) throw new Error('replace_material: панели не найдены (uid/uids)');
      await applyMaterialFn(targets, row, db, { expand: !!a.all, silent: true });
      return {
        ok: true,
        panels: targets.length,
        mat: String(row[F.NAME] || ''),
        thick: parseFloat(row[F.THICKNESS]) || 0,
      };
    },
    // Перезагрузить вкладку вьювера: агент правит код src/, а вкладка держит
    // старые модули — без reload последующие вызовы идут по старой логике.
    pageReload: () => {
      if (typeof window === 'undefined') throw new Error('page_reload: доступен только в браузерной вкладке');
      setTimeout(() => window.location.reload(), 50);
      return { ok: true, reloaded: true };
    },
    listFasteners: mcpTools.list_fasteners,
    listSchemes: mcpTools.list_schemes,
    validateScheme: mcpTools.validate_scheme,
    planScheme: mcpTools.plan_scheme,
    describeFurniture: mcpTools.describe_furniture,
    recommendFurniture: mcpTools.recommend_furniture,
    checkFurniture: mcpTools.check_furniture,
    findJoints: mcpTools.find_joints,
    importModelB64: b64 => {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      loadText(new TextDecoder('windows-1251').decode(bytes), 'mcp-import');
      return { ok: true };
    },
    // Выполнить JS в контексте вкладки (диагностика UI, который мостом
    // недоступен: оверлеи, подписки, консольные ошибки). Только локальный мост.
    pageEval: async args => {
      const code = String((args && args.code) || '');
      if (!code.trim()) throw new Error('page_eval: нужен code');
      if (typeof window === 'undefined' || typeof document === 'undefined') {
        throw new Error('page_eval: доступен только в браузерной вкладке вьювера');
      }
      // CSP главного документа без 'unsafe-eval' → AsyncFn/eval строится в
      // realm-документе (realm.html, своя CSP с unsafe-eval), а родительские
      // window/document подставляются параметрами — диагностика видит вьювер.
      const rt = ensurePageEvalRealm();
      await rt.realm.ready;
      const g = rt.realm.global();
      const AsyncFn = Object.getPrototypeOf(g.eval('(async function(){})')).constructor;
      let value;
      try {
        value = await (new AsyncFn('window', 'document', 'globalThis', code))(rt.win, rt.doc, rt.win);
      } catch (e) { return { ok: false, error: (e && e.stack) || String(e) }; }
      if (value === undefined) return { ok: true, result: null };
      try { return { ok: true, result: JSON.parse(JSON.stringify(value)) }; }
      catch (e) { return { ok: true, result: String(value) }; }
    }
  };
}

/**
 * Собрать api и подключить мост (?mcp=ПОРТ). Без параметра в адресе мост
 * не подключается — вьювер работает как обычно.
 */
export function initMcpApi(deps = {}) {
  return initMcpBridge(createMcpApi(deps));
}
