#!/usr/bin/env node
// viewer-mcp.mjs — MCP-сервер (stdio JSON-RPC, без SDK) для БАЗИС WebViewer.
// Транспорт: stdio (MCP) ↔ WebSocket (вьювер на ws://localhost:PORT, открывается при ?mcp=PORT).
// Вьювер должен быть открыт с ?mcp=8765 (или --port). Команды проксируются как {t:'cmd',id,op,args}.
// ponytail: без @modelcontextprotocol/sdk — свой мини-хендлер initialize/tools/list/tools/call (~60 строк).

import { WebSocketServer } from 'ws';
import { createInterface } from 'node:readline';

const PORT = +(process.env.VIEWER_WS_PORT || 8765);
const TOOL_TIMEOUT = 60000;

// --- WS к вьюверу (ожидаем подключения вкладки) ---
let viewer = null;
const pending = new Map();
let nextId = 1;

const wss = new WebSocketServer({ port: PORT });
console.error('[viewer-mcp] ws://localhost:' + PORT + ' — откройте вьювер с ?mcp=' + PORT);

wss.on('connection', ws => {
  viewer = ws;
  console.error('[viewer-mcp] вьювер подключён');
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.reject(new Error(m.error)); else p.resolve(m.result);
  });
  ws.on('close', () => { if (viewer === ws) viewer = null; });
});

function callViewer(op, args) {
  return new Promise((resolve, reject) => {
    if (!viewer || viewer.readyState !== 1) return reject(new Error('Вьювер не подключён. Откройте http://localhost:5173/?mcp=' + PORT));
    const id = nextId++;
    const t = setTimeout(() => { pending.delete(id); reject(new Error('Таймаут: ' + op)); }, TOOL_TIMEOUT);
    pending.set(id, { resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
    viewer.send(JSON.stringify({ t: 'cmd', id, op, args: args || {} }));
  });
}

// --- инструменты (все уже есть в коде вьювера) ---
const TOOLS = [
  { name: 'get_tree', description: 'Дерево модели (top-2 уровня + counts)', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_stats', description: 'Статистика модели + article', inputSchema: { type: 'object', properties: {} } },
  { name: 'select', description: 'Выделить узлы по uid', inputSchema: { type: 'object', properties: { uids: { type: 'array', items: { type: 'string' } } }, required: ['uids'] } },
  { name: 'set_visibility', description: 'Показать/скрыть узлы', inputSchema: { type: 'object', properties: { uids: { type: 'array', items: { type: 'string' } }, visible: { type: 'boolean' } }, required: ['uids', 'visible'] } },
  { name: 'get_node', description: 'Полные данные узла (panel/cuts/holes/contour)', inputSchema: { type: 'object', properties: { uid: { type: 'string' } }, required: ['uid'] } },
  { name: 'edit_panel', description: 'Правка panel-полей узла (cuts/holes/thickness…) с пересборкой BREP', inputSchema: { type: 'object', properties: { uid: { type: 'string' }, patch: { type: 'object' } }, required: ['uid', 'patch'] } },
  { name: 'open_sketch', description: 'Открыть 2D-редактор (скетч) панели', inputSchema: { type: 'object', properties: { uid: { type: 'string' }, face: { type: 'string', enum: ['top', 'bottom', 'side'] } }, required: ['uid'] } },
  { name: 'snapshot', description: 'PNG-снимок сцены (base64)', inputSchema: { type: 'object', properties: { w: { type: 'number' }, h: { type: 'number' } } } },
  { name: 'export_step', description: 'Экспорт STEP выделенного/видимого (base64)', inputSchema: { type: 'object', properties: {} } },
  { name: 'export_stl', description: 'Экспорт STL выделенного/видимого (base64)', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'run_script',
    description: 'Выполнить JS агента в синхронном движке Базис и пересобрать сцену',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Исходный текст скрипта Базис' },
        name: { type: 'string', description: 'Имя файла скрипта (.js/.mjs)' },
      },
      required: ['code'],
    },
  },
  {
    name: 'list_fasteners',
    description: 'Список позиций фурнитуры и их функциональных ролей',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        role: { type: 'string' },
        limit: { type: 'number' },
      },
    },
  },
  {
    name: 'list_schemes',
    description: 'Список схем крепежа и их состава',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' }, limit: { type: 'number' } },
    },
  },
  {
    name: 'validate_scheme',
    description: 'Проверить применимость схемы к стыку и получить количество по таблице',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        length: { type: 'number' },
        width: { type: 'number' },
        thick1: { type: 'number' },
        thick2: { type: 'number' },
        saturate: { type: 'boolean' },
      },
    },
  },
  {
    name: 'plan_scheme',
    description: 'Рассчитать план установки схемы крепежа на стык: количество узлов, состав, параметры раскладки',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        length: { type: 'number' },
        width: { type: 'number' },
        thick1: { type: 'number' },
        thick2: { type: 'number' },
        saturate: { type: 'boolean' },
      },
    },
  },
  {
    name: 'find_joints',
    description: 'Найти стыки деталей в модели: пары деталей, соприкасающихся по общему отрезку',
    inputSchema: {
      type: 'object',
      properties: {
        uid: { type: 'string' },
        minLength: { type: 'number' },
        limit: { type: 'number' },
      },
    },
  },
  { name: 'import_model_xml', description: 'Загрузить model.xml (base64 cp1251 или utf8)', inputSchema: { type: 'object', properties: { b64: { type: 'string' } }, required: ['b64'] } },
  {
    name: 'run_script_file',
    description: 'Запустить уже смонтированный скрипт по имени (полный прогон: GUI, ФС, создание модели). Логи прогона — в ответе и в script_logs.',
    inputSchema: { type: 'object', properties: { name: { type: 'string', description: 'Имя/путь скрипта в движке, напр. Sudden/Фасады_мастер.js' } }, required: ['name'] },
  },
  { name: 'script_logs', description: 'Журнал движка скриптов (логи/alert/confirm последнего прогона)', inputSchema: { type: 'object', properties: {} } },
  { name: 'gui_list', description: 'Контролы открытого GUI-скрипта (индекс, тип, текст, значение)', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'gui_click',
    description: 'Клик по контролу GUI-скрипта по индексу (gui_list) или подстроке текста кнопки',
    inputSchema: { type: 'object', properties: { index: { type: 'number' }, text: { type: 'string' } } },
  },
  {
    name: 'gui_set',
    description: 'Ввести значение в поле GUI-скрипта (textedit/floatinput/combobox) по индексу или тексту',
    inputSchema: { type: 'object', properties: { index: { type: 'number' }, text: { type: 'string' }, value: { type: 'string' } }, required: ['value'] },
  },
];

const TOOLS_JSON = TOOLS.map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));

// --- stdio JSON-RPC (LSP-стиль: Content-Length заголовки как в MCP stdio) ---
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buf += chunk;
  for (;;) {
    const hi = buf.indexOf('\r\n\r\n');
    if (hi < 0) break;
    const header = buf.slice(0, hi);
    const m = /Content-Length:\s*(\d+)/i.exec(header);
    if (!m) { buf = buf.slice(hi + 4); continue; }
    const len = +m[1];
    const bodyStart = hi + 4;
    if (buf.length < bodyStart + len) break;
    const body = buf.slice(bodyStart, bodyStart + len);
    buf = buf.slice(bodyStart + len);
    handle(body);
  }
});

function send(obj) {
  const body = JSON.stringify(obj);
  process.stdout.write('Content-Length: ' + Buffer.byteLength(body) + '\r\n\r\n' + body);
}

async function handle(raw) {
  let msg; try { msg = JSON.parse(raw); } catch (e) { return; }
  const { id, method, params } = msg;
  if (method === 'initialize') {
    send({ jsonrpc: '2.0', id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'viewer-mcp', version: '0.1.0' } } });
  } else if (method === 'notifications/initialized') {
    /* no-op */
  } else if (method === 'tools/list') {
    send({ jsonrpc: '2.0', id, result: { tools: TOOLS_JSON } });
  } else if (method === 'tools/call') {
    const name = params && params.name, args = (params && params.arguments) || {};
    try {
      const result = await callViewer(name, args);
      send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(result) }] } });
    } catch (e) {
      send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'Ошибка: ' + e.message }], isError: true } });
    }
  } else if (id != null) {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + method } });
  }
}
