import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import { createMcpTools } from '../src/mcp/tools.js';
import { createMcpApi } from '../src/app/mcp-api.js';
import { dispatch } from '../src/mcpbridge.js';

function fixture() {
  const calls = { scripts: [], rebuild: 0, brep: 0 };
  const catalog = {
    groups: [{
      id: 'g0', name: 'Петли', class: 4,
      fasteners: [{
        id: 'g0-f0', name: 'Петля Blum CLIP top\rART-1', class: 4, type: 1,
        role: 'hinge', params: {}, dims: {}, table: [], furniture: [],
      }],
    }],
    schemes: [{
      id: 's0', name: 'Евровинт + Шкант -32', class: 13, type: null,
      params: { MinLength: 32, Thick1: 16, Thick2: 16 }, table: [{ length: 600, furnCount: 2 }],
      furniture: [{ name: 'Конфирмат 7х50\rART-2' }],
      positions: [{ name: 'Конфирмат 7х50\rART-2', position: 'g0-f0', class: 1 }],
    }],
  };
  const runtime = {
    addScriptFile(name, code) { calls.scripts.push({ name, code }); return name; },
    run(name) { calls.ran = name; return { ok: true, value: name }; },
  };
  const tools = createMcpTools({
    runtime,
    loadCatalog: async () => catalog,
    rebuildScene: async () => { calls.rebuild++; },
    buildAllBrep: async () => { calls.brep++; },
    getPanels: () => opts_panels(),
  });
  return { calls, tools, catalog };
}

/** Панели для find_joints: две детали под 90° (угол корпуса). */
function opts_panels() {
  const rect = (w, h) => ({ elems: [
    { t: 'line', p1: { x: 0, y: 0 }, p2: { x: w, y: 0 } },
    { t: 'line', p1: { x: w, y: 0 }, p2: { x: w, y: h } },
    { t: 'line', p1: { x: w, y: h }, p2: { x: 0, y: h } },
    { t: 'line', p1: { x: 0, y: h }, p2: { x: 0, y: 0 } },
  ] });
  return [
    { id: 'A', contour: rect(300, 200), thickness: 16, frame: { p: { x: 0, y: 0, z: 0 }, q: [0, 0, 0, 1] } },
    { id: 'B', contour: rect(200, 300), thickness: 18, frame: { p: { x: 0, y: 0, z: 0 }, q: [0, Math.SQRT1_2, 0, Math.SQRT1_2] } },
  ];
}

test('run_script: выполняет код через runtime и пересобирает сцену/BREP', async () => {
  const { calls, tools } = fixture();
  const result = await tools.run_script({ code: 'system.log("ok")', name: 'agent/build.js' });
  assert.equal(result.ok, true);
  assert.deepEqual(calls.scripts, [{ name: 'agent_build.js', code: 'system.log("ok")' }]);
  assert.equal(calls.ran, 'agent_build.js');
  assert.equal(calls.rebuild, 1);
  assert.equal(calls.brep, 1);
});

test('run_script: в ответе — журнал и ошибка скрипта, а не сырой value', async () => {
  const calls = { scripts: [], rebuild: 0, brep: 0 };
  const cyclic = {}; cyclic.self = cyclic;          // значение скрипта, на котором падает JSON.stringify
  const tools = createMcpTools({
    runtime: {
      addScriptFile(name, code) { calls.scripts.push({ name, code }); return name; },
      run() {
        return {
          ok: false, value: cyclic,
          error: { name: 'TypeError', message: 'нет API', at: 'a.js:1:1' },
          logs: [{ kind: 'run', text: 'run: a.js' }, { kind: 'error', text: 'TypeError: нет API' }],
        };
      },
    },
    loadCatalog: async () => ({ groups: [], schemes: [] }),
    rebuildScene: async () => { calls.rebuild++; },
    buildAllBrep: async () => { calls.brep++; },
  });
  const result = await tools.run_script({ code: 'boom()', name: 'a.js' });
  assert.equal(result.ok, false);
  assert.equal(result.error.message, 'нет API');
  assert.equal(result.log.length, 2);
  assert.equal(result.log[1].text, 'TypeError: нет API');
  assert.equal(calls.rebuild, 0, 'упавший скрипт сцену не пересобирает');
  // ответ обязан переживать JSON.stringify — иначе агент не увидит ни журнала, ни ошибки
  assert.doesNotThrow(() => JSON.stringify(result));
});

test('run_script: пустой код и неверное имя отклоняются', async () => {
  const { tools } = fixture();
  await assert.rejects(() => tools.run_script({ code: '  ' }), /нужен непустой code/);
  await assert.rejects(() => tools.run_script({ code: 'x', name: 'agent.txt' }), /оканчиваться/);
});

test('list_fasteners: поиск и фильтр по функциональной роли', async () => {
  const { tools } = fixture();
  const all = await tools.list_fasteners({});
  assert.equal(all.items.length, 1);
  assert.equal(all.items[0].role, 'hinge');
  assert.equal(all.items[0].title, 'Петля Blum CLIP top');
  assert.equal((await tools.list_fasteners({ role: 'dowel' })).items.length, 0);
});

test('list_schemes: возвращает состав схемы', async () => {
  const { tools } = fixture();
  const result = await tools.list_schemes({ query: 'шкант' });
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].positions[0].position, 'g0-f0');
});

test('validate_scheme: проверяет длину/толщину и считает количество', async () => {
  const { tools } = fixture();
  const ok = await tools.validate_scheme({ id: 's0', length: 600, thick1: 16, thick2: 16 });
  assert.equal(ok.applies.ok, true);
  assert.equal(ok.quantity, 2);
  const short = await tools.validate_scheme({ id: 's0', length: 10 });
  assert.equal(short.applies.ok, false);
  assert.equal(short.quantity, null);
});

test('plan_scheme: план — количество узлов, состав с ролями и параметры раскладки', async () => {
  const { tools } = fixture();
  const plan = await tools.plan_scheme({ id: 's0', length: 600, thick1: 16, thick2: 16 });
  assert.equal(plan.ok, true);
  assert.equal(plan.count, 2);
  assert.deepEqual(plan.row, { length: 600, furnCount: 2 });
  assert.equal(plan.composition.length, 1);
  assert.equal(plan.composition[0].role, 'screw');
  assert.equal(plan.composition[0].roleTitle, 'винт');
  assert.equal(plan.layout.minLength, 32);
  assert.equal(plan.layout.thick1, 16);
  assert.equal(plan.layout.mode, 'base');

  // стык короче минимального — план неприменим и количество не выдумывается
  const short = await tools.plan_scheme({ id: 's0', length: 10 });
  assert.equal(short.ok, false);
  assert.equal(short.count, null);
  assert.match(short.notes[0], /неприменима/);
});

test('plan_scheme: неизвестная схема — понятная ошибка', async () => {
  const { tools } = fixture();
  await assert.rejects(() => tools.plan_scheme({ id: 'нет' }), /Схема не найдена/);
});

test('find_joints: стыки деталей модели — с длиной и толщинами', async () => {
  const { tools } = fixture();
  const res = await tools.find_joints({});
  assert.equal(res.panels, 2);
  assert.equal(res.items.length, 1);
  assert.deepEqual(res.items[0].panels, ['A', 'B']);
  assert.equal(res.items[0].thick1, 16);
  assert.ok(res.items[0].length > 0);
  // фильтр по uid детали
  assert.equal((await tools.find_joints({ uid: 'A' })).items.length, 1);
  assert.equal((await tools.find_joints({ uid: 'Z' })).items.length, 0);
});

// ─────────────────── мост: маршрутизация op → API вьювера ───────────────────

test('mcpbridge.dispatch: новые op маршрутизируются в API вьювера', async () => {
  const calls = [];
  const api = {
    runScript: (args) => { calls.push(['run_script', args]); return { ok: true }; },
    listFasteners: (args) => { calls.push(['list_fasteners', args]); return { items: [] }; },
    listSchemes: (args) => { calls.push(['list_schemes', args]); return { items: [] }; },
    validateScheme: (args) => { calls.push(['validate_scheme', args]); return { applies: { ok: true } }; },
  };
  assert.deepEqual(await dispatch('run_script', { code: 'x' }, api), { ok: true });
  assert.deepEqual(await dispatch('list_fasteners', { role: 'hinge' }, api), { items: [] });
  assert.deepEqual(await dispatch('list_schemes', {}, api), { items: [] });
  assert.deepEqual(await dispatch('validate_scheme', { id: 's0' }, api), { applies: { ok: true } });
  assert.deepEqual(calls.map(c => c[0]), ['run_script', 'list_fasteners', 'list_schemes', 'validate_scheme']);
  const saved = await dispatch('save_b3d', {}, { saveB3d: () => ({ ok: true, bytes: 3, b64: 'AAEC' }) });
  assert.deepEqual(saved, { ok: true, bytes: 3, b64: 'AAEC' });
  await assert.rejects(() => dispatch('нет_такого', {}, api), /Неизвестный op/);
});

test('mcpbridge.dispatch: op скрипт-файла, журнала и GUI доходят до API', async () => {
  const calls = [];
  const api = {
    runScriptFile: a => { calls.push(['run_script_file', a]); return { ok: true }; },
    scriptLogs: () => { calls.push(['script_logs']); return [{ t: 'log', text: 'x' }]; },
    guiList: () => { calls.push(['gui_list']); return { controls: [] }; },
    guiClick: a => { calls.push(['gui_click', a]); return { ok: true }; },
    guiSetValue: a => { calls.push(['gui_set', a]); return { ok: true }; },
  };
  assert.deepEqual(await dispatch('run_script_file', { name: 'Sudden/Фасады_мастер.js' }, api), { ok: true });
  assert.deepEqual(await dispatch('gui_click', { text: 'Построить' }, api), { ok: true });
  assert.deepEqual(await dispatch('gui_set', { index: 2, value: '3867' }, api), { ok: true });
  assert.deepEqual((await dispatch('gui_list', {}, api)).controls, []);
  assert.deepEqual(await dispatch('script_logs', {}, api), [{ t: 'log', text: 'x' }]);
  assert.deepEqual(calls.map(c => c[0]), ['run_script_file', 'gui_click', 'gui_set', 'gui_list', 'script_logs']);
});

test('mcpbridge.dispatch: get_diagnostics — журнал диагностики из API', async () => {
  const calls = [];
  const api = { diagnostics: (a) => { calls.push(['get_diagnostics', a]); return { counts: { brep: 2 }, entries: [] }; } };
  const r = await dispatch('get_diagnostics', { sev: 'error' }, api);
  assert.deepEqual(r, { counts: { brep: 2 }, entries: [] });
  assert.deepEqual(calls, [['get_diagnostics', { sev: 'error' }]]);
});

test('mcp-api: diagnostics — живые counts/entries из журнала diag.js', async () => {
  const { diagAdd, diagClear, diagCounts } = await import('../src/diag.js');
  diagClear();
  diagAdd('brep', 'error', 'brep', 'тестовая ошибка BREP');
  diagAdd('import', 'warning', 'b3d', 'тестовое предупреждение импорта');
  const api = createMcpApi({});
  const r = await api.diagnostics({ sev: 'error' });
  assert.equal(r.counts.byCat.brep.errors, 1);
  assert.equal(r.counts.errors, 1);
  assert.equal(r.entries.length, 1);
  assert.equal(r.entries[0].msg, 'тестовая ошибка BREP');
  assert.equal(r.entries[0].cat, 'brep');
  // фильтр без sev — обе записи
  const all = await api.diagnostics({});
  assert.equal(all.entries.length, 2);
  assert.equal(all.counts.byCat.import.warnings, 1);
  diagClear();
  assert.deepEqual(diagCounts(), { errors: 0, warnings: 0, total: 0, byCat: {} });
});

// ─────────────────── mcp-api: зависимости скрипт-файла/GUI ───────────────────

test('mcp-api: run_script_file / script_logs / GUI-опсы пробрасываются в api', async () => {
  const calls = [];
  const api = createMcpApi({
    runtime: {
      run: n => { calls.push(['run', n]); return { ok: true, logs: ['l'] }; },
      lines: () => [{ t: 'log' }],
    },
    guiList: () => { calls.push(['guiList']); return [{ i: 0, kind: 'button', text: 'Построить' }]; },
    guiClick: a => { calls.push(['guiClick', a]); return { ok: true }; },
    guiSetValue: a => { calls.push(['guiSet', a]); return { ok: true }; },
  });
  const r1 = await api.runScriptFile({ name: 'Фасады_мастер.js' });
  assert.equal(r1.ok, true);
  assert.deepEqual(r1.attemptLogs, ['l']);
  assert.deepEqual(calls[0], ['run', 'Фасады_мастер.js']);
  assert.deepEqual(await api.scriptLogs(), [{ t: 'log' }]);
  await api.guiList();
  assert.deepEqual((await api.guiClick({ text: 'Построить' })), { ok: true });
  assert.deepEqual((await api.guiSetValue({ index: 1, value: '3867' })), { ok: true });
  await assert.rejects(() => api.guiSetValue({ index: 1 }), /нужно value/);
  // mount_scripts_dir_host: b64 → байты → панель (тот же конвейер, что пикер)
  const apiSave = createMcpApi({ saveB3d: () => ({ ok: true, name: 'x.b3d', b64: 'AAEC' }) });
  assert.deepEqual(apiSave.saveB3d(), { ok: true, name: 'x.b3d', b64: 'AAEC' });
  const api2 = createMcpApi({
    mountScriptsDirHost: (prefix, entries) => {
      calls.push(['mount', prefix, entries.map(e => ({ rel: e.rel, n: e.bytes.length }))]);
      return { prefix, mounts: [] };
    },
  });
  assert.deepEqual(
    await api2.mountScriptsDirHost({ prefix: 'E:/Скрипты', entries: [{ rel: 'a.js', b64: btoa('x') }] }),
    { prefix: 'E:/Скрипты', mounts: [] });
  assert.deepEqual(calls[calls.length - 1], ['mount', 'E:/Скрипты', [{ rel: 'a.js', n: 1 }]]);
  // без зависимостей — понятные ошибки, а не молчание
  const bare = createMcpApi({});
  await assert.rejects(() => bare.runScriptFile({ name: 'x.js' }), /Движок скриптов недоступен/);
  await assert.rejects(() => bare.guiList(), /guiList недоступен/);
  await assert.rejects(() => bare.uiClick({ bid: 'bv.filetb:Создать' }), /ui_click недоступен/);
  await assert.rejects(() => bare.mountScriptsDirHost({ path: 'x' }), /панель скриптов недоступна/);
});

test('mcp-api: page_eval — только в браузерной вкладке (в node — честная ошибка)', async () => {
  const api = createMcpApi({});
  // node без window/document: realm строить не из чего — ошибка, не падение
  await assert.rejects(() => api.pageEval({ code: 'return 1 + 2' }), /только в браузерной вкладке/);
  await assert.rejects(() => api.pageEval({ code: ' ' }), /нужен code/);
});

test('mcp-api: script_source — кусок исходника смонтированного скрипта', async () => {
  const api = createMcpApi({
    runtime: { sourceOf: n => (n === 'x.js' ? { name: 'x.js', text: 'ABCDEF' } : null) },
  });
  const r = await api.scriptSource({ name: 'x.js', offset: 2, limit: 3 });
  assert.deepEqual(r, { name: 'x.js', len: 6, text: 'CDE' });
  await assert.rejects(() => api.scriptSource({ name: 'нет.js' }), /не найден/);
  const bare = createMcpApi({});
  await assert.rejects(() => bare.scriptSource({ name: 'x.js' }), /Движок скриптов недоступен/);
});

// ─────────────────── сервер: инструменты объявляются по stdio ───────────────────

/** Кадр MCP stdio: заголовок Content-Length + тело. */
function frame(obj) {
  const body = JSON.stringify(obj);
  return 'Content-Length: ' + Buffer.byteLength(body) + '\r\n\r\n' + body;
}

test('viewer-mcp: сервер объявляет инструменты скриптов и фурнитуры', async () => {
  const port = 8900 + Math.floor(Math.random() * 90);
  const child = spawn(process.execPath, [path.resolve(import.meta.dirname, 'viewer-mcp.mjs')], {
    env: { ...process.env, VIEWER_WS_PORT: String(port) },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  try {
    const answer = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('сервер MCP не ответил')), 15000);
      child.stdout.on('data', chunk => {
        buf += chunk.toString('utf8');
        for (;;) {
          const m = /Content-Length:\s*(\d+)\r\n\r\n/.exec(buf);
          if (!m) return;
          const start = m.index + m[0].length;
          const len = +m[1];
          const body = buf.slice(start);
          if (Buffer.byteLength(body, 'utf8') < len) return;
          buf = buf.slice(start + len);
          let msg;
          try { msg = JSON.parse(body.slice(0, len)); } catch { continue; }
          if (msg.id === 2) { clearTimeout(timer); resolve(msg); return; }
        }
      });
      child.on('error', reject);
      child.stdin.write(frame({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }));
      child.stdin.write(frame({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }));
    });
    const names = answer.result.tools.map(t => t.name);
    for (const n of ['run_script', 'list_fasteners', 'list_schemes', 'validate_scheme',
      'run_script_file', 'script_logs', 'gui_list', 'gui_click', 'gui_set',
      'run_script_path', 'preload_dir', 'set_dialogs', 'mount_scripts_dir', 'ui_click',
      'script_source', 'get_diagnostics']) {
      assert.ok(names.includes(n), 'сервер должен объявлять инструмент ' + n);
    }
    // page_eval — произвольный JS во вкладке: по умолчанию НЕ объявляется
    // (аудит безопасности), включается только VIEWER_MCP_ALLOW_PAGE_EVAL=1.
    assert.ok(!names.includes('page_eval'), 'page_eval должен быть выключен по умолчанию');
  } finally {
    child.kill();
  }
});

test('viewer-mcp: page_eval объявляется и работает при VIEWER_MCP_ALLOW_PAGE_EVAL=1', async () => {
  const port = 8900 + Math.floor(Math.random() * 90);
  const child = spawn(process.execPath, [path.resolve(import.meta.dirname, 'viewer-mcp.mjs')], {
    env: { ...process.env, VIEWER_WS_PORT: String(port), VIEWER_MCP_ALLOW_PAGE_EVAL: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  try {
    const name = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('сервер MCP не ответил')), 15000);
      child.stdout.on('data', chunk => {
        buf += chunk.toString('utf8');
        for (;;) {
          const m = /Content-Length:\s*(\d+)\r\n\r\n/.exec(buf);
          if (!m) return;
          const start = m.index + m[0].length;
          const len = +m[1];
          const body = buf.slice(start);
          if (Buffer.byteLength(body, 'utf8') < len) return;
          buf = buf.slice(start + len);
          let msg;
          try { msg = JSON.parse(body.slice(0, len)); } catch { continue; }
          if (msg.id === 2) { clearTimeout(timer); resolve(msg.result.tools.map(t => t.name)); return; }
        }
      });
      child.on('error', reject);
      child.stdin.write(frame({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }));
      child.stdin.write(frame({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }));
    });
    assert.ok(name.includes('page_eval'), 'при явном флаге page_eval должен объявляться');
  } finally {
    child.kill();
  }
});

// ─────────────── сервер: HTTP-канал «панель Агент ⇄ внешний агент» ───────────────

/** POST /call к HTTP-каналу моста; возвращает result или кидает error. */
async function call(httpPort, name, args) {
  const r = await fetch(`http://127.0.0.1:${httpPort}/call`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, args: args || {} }),
    signal: AbortSignal.timeout(10000),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

test('viewer-mcp: агентский канал — put → next → result_post → result_get → list', async () => {
  const port = 8900 + Math.floor(Math.random() * 90);
  const child = spawn(process.execPath, [path.resolve(import.meta.dirname, 'viewer-mcp.mjs')], {
    env: { ...process.env, VIEWER_WS_PORT: String(port) },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const httpPort = port + 1;
  try {
    // объявление инструментов (stdio tools/list)
    const names = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('сервер MCP не ответил')), 15000);
      child.stdout.on('data', chunk => {
        buf += chunk.toString('utf8');
        for (;;) {
          const m = /Content-Length:\s*(\d+)\r\n\r\n/.exec(buf);
          if (!m) return;
          const start = m.index + m[0].length;
          const len = +m[1];
          const body = buf.slice(start);
          if (Buffer.byteLength(body, 'utf8') < len) return;
          buf = buf.slice(start + len);
          let msg;
          try { msg = JSON.parse(body.slice(0, len)); } catch { continue; }
          if (msg.id === 2) { clearTimeout(timer); resolve(msg.result.tools.map(t => t.name)); return; }
        }
      });
      child.stdin.write(frame({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }));
      child.stdin.write(frame({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }));
    });
    for (const n of ['agent_task_put', 'agent_task_next', 'agent_task_list', 'agent_result_post', 'agent_result_get']) {
      assert.ok(names.includes(n), 'сервер должен объявлять инструмент ' + n);
    }

    // пустая очередь: next без put — task:null
    assert.deepEqual(await call(httpPort, 'agent_task_next'), { task: null });

    // put с брифом и build-spec → очередь
    const put = await call(httpPort, 'agent_task_put', {
      task: 'ШВГ 600×1200×530 навесной, 2 полки',
      spec: { product: { type: 'wall', dimensions: { w: 600, h: 1200, d: 530 } }, shelves: { count: 2 } },
    });
    assert.ok(put.id, 'put возвращает id задания');
    const id = put.id;

    const list0 = await call(httpPort, 'agent_task_list');
    assert.equal(list0.pending.length, 1);
    assert.equal(list0.pending[0].id, id);

    // next → inflight (не теряется), повторный next — пусто
    const t = await call(httpPort, 'agent_task_next');
    assert.equal(t.task, 'ШВГ 600×1200×530 навесной, 2 полки');
    assert.deepEqual(t.spec.product.dimensions, { w: 600, h: 1200, d: 530 });
    assert.equal((await call(httpPort, 'agent_task_next')).task, null);
    assert.deepEqual((await call(httpPort, 'agent_task_list')).inflight, [id]);

    // результат question — панель покажет уточняющие вопросы
    await call(httpPort, 'agent_result_post', {
      id, status: 'question', summary: 'Нужны уточнения',
      questions: ['Материал корпуса: ЛДСП 16 или 18?'],
    });
    const got = await call(httpPort, 'agent_result_get', { id });
    assert.equal(got.result.status, 'question');
    assert.deepEqual(got.result.questions, ['Материал корпуса: ЛДСП 16 или 18?']);

    const list1 = await call(httpPort, 'agent_task_list');
    assert.equal(list1.pending.length, 0);
    assert.deepEqual(list1.inflight, []);
    assert.equal(list1.results.length, 1);
    assert.equal(list1.results[0].id, id);

    // результат done без вопросов
    await call(httpPort, 'agent_result_post', { id, status: 'done', summary: 'Модель собрана' });
    const got2 = await call(httpPort, 'agent_result_get', { id });
    assert.equal(got2.result.status, 'done');
  } finally {
    child.kill();
  }
});

// ── run_script_path: боевые скрипты лежат в cp1251 ────────────────────────────

test('viewer-mcp: run_script_path читает файл тем же декодером, что и движок (cp1251)', async () => {
  const port = 9000 + Math.floor(Math.random() * 90);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viewer-mcp-cp1251-'));
  const file = path.join(dir, 'battle.js');
  // «// привет» в cp1251 (не валидный UTF-8): при чтении как utf8 получилась бы
  // каша, движок читает такие файлы через decodeScriptBytes.
  fs.writeFileSync(file, Buffer.from([0x2f, 0x2f, 0x20, 0xef, 0xf0, 0xe8, 0xe2, 0xe5, 0xf2, 0x0a]));

  const child = spawn(process.execPath, [path.resolve(import.meta.dirname, 'viewer-mcp.mjs')], {
    env: { ...process.env, VIEWER_WS_PORT: String(port) },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let client = null;
  try {
    // сервер поднимает WS не мгновенно — подключаемся с повтором
    const connect = () => new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, [], { origin: `http://localhost:${port}` });
      ws.on('open', () => resolve(ws));
      ws.on('error', reject);
    });
    for (let i = 0; ; i++) {
      try { client = await connect(); break; }
      catch (e) { if (i > 40) throw e; await new Promise((r) => setTimeout(r, 100)); }
    }
    const gotCmd = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('вкладка не получила cmd')), 15000);
      client.send(JSON.stringify({ t: 'hello', v: 3 }));
      client.on('message', (raw) => {
        const m = JSON.parse(raw.toString('utf8'));
        if (m.t !== 'cmd') return;
        clearTimeout(timer);
        client.send(JSON.stringify({ id: m.id, result: { ok: true } }));
        resolve(m);
      });
      client.on('error', reject);
    });

    const answer = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('сервер MCP не ответил')), 15000);
      child.stdout.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        for (;;) {
          const m = /Content-Length:\s*(\d+)\r\n\r\n/.exec(buf);
          if (!m) return;
          const start = m.index + m[0].length;
          const len = +m[1];
          if (Buffer.byteLength(buf.slice(start), 'utf8') < len) return;
          const body = buf.slice(start, start + len);
          buf = buf.slice(start + len);
          const msg = JSON.parse(body);
          if (msg.id === 7) { clearTimeout(timer); resolve(msg); return; }
        }
      });
      child.stdin.write(frame({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'run_script_path', arguments: { path: file } } }));
    });

    const cmd = await gotCmd;
    assert.equal(cmd.op, 'run_script');
    assert.equal(cmd.args.name, 'battle.js');
    assert.ok(cmd.args.code.includes('привет'), `код должен быть декодирован из cp1251: ${JSON.stringify(cmd.args.code)}`);
    assert.ok(!answer.result.isError, JSON.stringify(answer.result));
  } finally {
    if (client) client.close();
    child.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
