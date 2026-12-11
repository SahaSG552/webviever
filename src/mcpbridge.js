// mcpbridge.js — WS-клиент к viewer-mcp: ?mcp=ПОРТ → ws://localhost:ПОРТ, команды → __viewer/__fileops.
// Все op уже покрыты кодом вьювера; bridge — тонкая маршрутизация. Ответ — JSON {id, result|error}.

let sock = null;

export function initMcpBridge(api) {
  const m = /[?&]mcp=(\d+)/.exec(location.search);
  if (!m) return;
  const port = +m[1];
  const connect = () => {
    // VIEWER_MCP_TOKEN: токен берём из адреса вкладки (?mcp=PORT&token=...) —
    // мост примет WS только с ним; без токена — обычное подключение
    let url = 'ws://localhost:' + port;
    try {
      const tok = new URLSearchParams(location.search).get('token');
      if (tok) url += '/?token=' + encodeURIComponent(tok);
    } catch (e) { /* без location — не критично */ }
    try { sock = new WebSocket(url); } catch (e) { setTimeout(connect, 3000); return; }
    sock.onopen = () => {
      // Режим агента: диалоги скриптов не блокируют прогон (confirm — флаг на окне,
      // меняется op-ом set_dialogs). Версия протокола — сервер выбирает самую свежую вкладку.
      window.__bridgeDialogs = { block: false, confirm: false };
      const v = 3;
      try { sock.send(JSON.stringify({ t: 'hello', v })); } catch (e) {}
      console.info('[mcp] подключён к :' + port);
    };
    sock.onclose = () => { sock = null; setTimeout(connect, 2000); };
    sock.onerror = () => { try { sock.close(); } catch (e) {} };
    sock.onmessage = async ev => {
      let msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg || msg.t !== 'cmd') return;
      const { id, op, args } = msg;
      try {
        const result = await dispatch(op, args || {}, api);
        sock.send(JSON.stringify({ id, result }));
      } catch (e) {
        sock.send(JSON.stringify({ id, error: e.message || String(e) }));
      }
    };
  };
  connect();
}

export async function dispatch(op, args, api) {
  switch (op) {
    case 'get_tree': return api.treeCompact(args && args.depth);
    case 'get_stats': { const m = api.model(); return { stats: m.stats, article: m.article, file: m.file }; }
    case 'history': return api.history(args && args.action);
    case 'select': { api.selectByUids(args.uids || []); return { ok: true, uids: args.uids }; }
    case 'set_visibility': { api.setVisByUids(args.uids || [], args.visible !== false); return { ok: true }; }
    case 'get_node': { const n = api.findNode(args.uid); if (!n) throw new Error('uid не найден: ' + args.uid); return api.nodeJson(n); }
    case 'edit_panel': { const n = api.findNode(args.uid); if (!n || !n.panel) throw new Error('панель не найдена: ' + args.uid); await api.editPanelPatch(n, args.patch || {}); return { ok: true, uid: args.uid }; }
    case 'open_sketch': { const n = api.findNode(args.uid); if (!n || !n.panel) throw new Error('панель не найдена: ' + args.uid); return api.openSketch(n, args.face); }
    case 'snapshot': return { png: await api.snapshot(args.w || 1280, args.h || 800) };
    case 'set_draft': return api.setDraft(args.on !== false);
    case 'set_edges': return api.setEdges(args.on !== false);
    case 'export_step': return { b64: await api.exportB64('step') };
    case 'export_stl': return { b64: await api.exportB64('stl') };
    case 'run_script': return api.runScript(args);
    case 'run_script_file': return api.runScriptFile(args);
    case 'script_logs': return api.scriptLogs();
    case 'script_source': return api.scriptSource(args);
    case 'preload_files': return api.preloadFiles(args);
    case 'gui_list': return api.guiList();
    case 'gui_click': return api.guiClick(args);
    case 'gui_set': return api.guiSetValue(args);
    case 'set_dialogs': return api.setDialogs(args);
    case 'list_fasteners': return api.listFasteners(args);
    case 'list_schemes': return api.listSchemes(args);
    case 'validate_scheme': return api.validateScheme(args);
    case 'plan_scheme': return api.planScheme(args);
    case 'describe_furniture': return api.describeFurniture(args);
    case 'recommend_furniture': return api.recommendFurniture(args);
    case 'check_furniture': return api.checkFurniture(args);
    case 'find_joints': return api.findJoints(args);
    case 'import_model_xml': return api.importModelB64(args.b64);
    case 'save_b3d': return api.saveB3d(args);
    case 'open_b3d': return api.openB3d(args);
    case 'get_diagnostics': return api.diagnostics(args);
    case 'brep_build': return api.brepBuild(args);
    case 'mount_scripts_dir_host': return api.mountScriptsDirHost(args);
    case 'ui_click': return api.uiClick(args);
    case 'replace_material': return api.replaceMaterial(args);
    case 'page_reload': return api.pageReload(args);
    // Диагностика моста: выполнить JS в контексте страницы (?mcp=… вкладки).
    // Ошибки обработчиков обычно видны только в консоли вкладки — мостом их
    // удобно собрать именно отсюда.
    case 'page_eval': return api.pageEval(args);
    default: throw new Error('Неизвестный op: ' + op);
  }
}
