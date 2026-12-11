#!/usr/bin/env node
// viewer-mcp.mjs — MCP-сервер (stdio JSON-RPC, без SDK) для БАЗИС WebViewer.
// Транспорт: stdio (MCP) ↔ WebSocket (вьювер на ws://localhost:PORT, открывается при ?mcp=PORT).
// Вьювер должен быть открыт с ?mcp=8765 (или --port). Команды проксируются как {t:'cmd',id,op,args}.
// ponytail: без @modelcontextprotocol/sdk — свой мини-хендлер initialize/tools/list/tools/call (~60 строк).

import { WebSocketServer } from 'ws';
import { createInterface } from 'node:readline';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import nodePath from 'node:path';
import { decodeScriptBytes } from '../src/scripts/encoding.js';

const PORT = +(process.env.VIEWER_WS_PORT || 8765);
const HTTP_PORT = +(process.env.VIEWER_HTTP_PORT || PORT + 1);
const TOOL_TIMEOUT = 60000;

// --- WS к вьюверу (ожидаем подключения вкладки) ---
let nextId = 1;
const pending = new Map();

// Вкладок-вьюверов может быть несколько (панель/DevTools/старые сессии).
// При подключении вкладка присылает {t:'hello', v} — версию протокола она берёт
// из ?v=N в адресе. callViewer идёт в самую свежую по версии и времени вкладку.
const helloAt = new WeakMap(); // ws → время hello
const helloV = new WeakMap();  // ws → версия протокола
let pinnedViewer = null;       // выбранная вкладка: preload и run должны идти в одну ФС

// Прилипание: пока выбранная вкладка жива, все команды — в неё. Новая вкладка
// перехватывает сессию только с большей версией протокола (или если прежняя умерла).
function pickViewer() {
  if (pinnedViewer && pinnedViewer.readyState === 1) {
    const pv = helloV.get(pinnedViewer) || 1;
    let better = null;
    for (const ws of wss.clients) {
      if (ws !== pinnedViewer && ws.readyState === 1 && (helloV.get(ws) || 1) > pv) { better = ws; break; }
    }
    if (!better) return pinnedViewer;
    pinnedViewer = better;
    console.error('[viewer-mcp] вкладка переключена: v=' + (helloV.get(better) || 1));
    return pinnedViewer;
  }
  let best = null;
  for (const ws of wss.clients) {
    if (ws.readyState !== 1) continue;
    if (!best) { best = ws; continue; }
    const bv = helloV.get(best) || 1, wv = helloV.get(ws) || 1;
    if (wv > bv || (wv === bv && (helloAt.get(ws) || 0) > (helloAt.get(best) || 0))) best = ws;
  }
  pinnedViewer = best;
  if (best) console.error('[viewer-mcp] вкладка выбрана: v=' + (helloV.get(best) || 1));
  return best;
}

// --- защита моста (см. аудит безопасности) ---
// Угрозы: CSRF-POST с сайта-злоумышленника (Origin не совпадёт), DNS-rebinding
// (Host будет чужой домен), WS-подключение сторонней вкладки (Origin всегда
// виден в браузере). Всё слушаем ТОЛЬКО на loopback. Канал агента из CLI
// (curl/скрипты) идёт без Origin и с Host=127.0.0.1 — сохраняет доступ.
const LOCAL_HOST = /^(127\.0\.0\.1|localhost)(:\d+)?$/i;
// вьювер может подниматься на разных dev-портах (5173/5175/5177/5182…) —
// ограничиваем по хосту, а не по порту; расширить: VIEWER_MCP_ORIGINS=https://myhost:443
const ORIGIN_OK = (o) => /^(http|app):\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(o || '');
const TOKEN = process.env.VIEWER_MCP_TOKEN || '';

function reqAllowed(req) {
  if (!LOCAL_HOST.test(req.headers.host || '')) return false;      // rebinding
  const origin = req.headers.origin || '';
  if (origin && !ORIGIN_OK(origin)) return false;                  // CSRF с чужого сайта
  if (TOKEN && req.headers['x-viewer-token'] !== TOKEN) return false;
  return true;
}

const wss = new WebSocketServer({ port: PORT, host: '127.0.0.1' });
// Origin первой вкладки сессии (см. connection) — сессия моста прибита к ней
let PIN_ORIGIN = null;
console.error('[viewer-mcp] ws://localhost:' + PORT + ' — откройте вьювер с ?mcp=' + PORT);

wss.on('connection', (ws, req) => {
  // Браузер всегда присылает Origin в WS-handshake: чужая вкладка отсекается здесь.
  // Токен — из query (?mcp=PORT&token=...); вкладка берёт его из location.search
  // (src/mcpbridge.js), агент CLI — из заголовка x-viewer-token (only HTTP).
  const urlToken = (() => { try { return new URL(req.url || '/', 'http://x').searchParams.get('token'); } catch (e) { return null; } })();
  if (!ORIGIN_OK(req.headers.origin)
    || (TOKEN && urlToken !== TOKEN)
    || (PIN_ORIGIN && req.headers.origin !== PIN_ORIGIN)) {
    console.error('[viewer-mcp] отказано в подключении: origin=' + (req.headers.origin || '—'));
    ws.close();
    return;
  }
  // Прилипание Origin: первая подключившаяся вкладка задаёт полный Origin —
  // страницы других localhost-портов этом же браузере сессию путать не могут
  if (!PIN_ORIGIN) PIN_ORIGIN = req.headers.origin;
  console.error('[viewer-mcp] вьювер подключён');
  ws.on('close', () => {
    // все вкладки ушли — сессия свободна: следующая может перебить Origin
    let live = 0;
    wss.clients.forEach((c) => { if (c.readyState === 1) live++; });
    if (!live) PIN_ORIGIN = null;
  });
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (m.t === 'hello') { helloAt.set(ws, Date.now()); helloV.set(ws, +m.v || 1); console.error('[viewer-mcp] hello v=' + m.v); return; }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.reject(new Error(m.error)); else p.resolve(m.result);
  });
});

function callViewer(op, args) {
  return new Promise((resolve, reject) => {
    const ws = pickViewer();
    if (!ws) return reject(new Error('Вьювер не подключён. Откройте http://localhost:5173/?mcp=' + PORT));
    const id = nextId++;
    const t = setTimeout(() => { pending.delete(id); reject(new Error('Таймаут: ' + op)); }, TOOL_TIMEOUT);
    pending.set(id, { resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
    ws.send(JSON.stringify({ t: 'cmd', id, op, args: args || {} }));
  });
}

// --- инструменты (все уже есть в коде вьювера) ---
const TOOLS = [
  { name: 'get_tree', description: 'Дерево модели: уровни от корня (depth, по умолчанию 2 — до панелей внутри блоков). У узла uid/type/name/kids (число детей), у вложенных — children', inputSchema: { type: 'object', properties: { depth: { type: 'number', minimum: 1, maximum: 8 } } } },
  { name: 'get_stats', description: 'Статистика модели + article', inputSchema: { type: 'object', properties: {} } },
  { name: 'select', description: 'Выделить узлы по uid', inputSchema: { type: 'object', properties: { uids: { type: 'array', items: { type: 'string' } } }, required: ['uids'] } },
  { name: 'set_visibility', description: 'Показать/скрыть узлы', inputSchema: { type: 'object', properties: { uids: { type: 'array', items: { type: 'string' } }, visible: { type: 'boolean' } }, required: ['uids', 'visible'] } },
  { name: 'get_node', description: 'Полные данные узла (panel/cuts/holes/contour)', inputSchema: { type: 'object', properties: { uid: { type: 'string' } }, required: ['uid'] } },
  { name: 'edit_panel', description: 'Правка panel-полей узла (cuts/holes/thickness…) с пересборкой BREP', inputSchema: { type: 'object', properties: { uid: { type: 'string' }, patch: { type: 'object' } }, required: ['uid', 'patch'] } },
  { name: 'open_sketch', description: 'Открыть 2D-редактор (скетч) панели', inputSchema: { type: 'object', properties: { uid: { type: 'string' }, face: { type: 'string', enum: ['top', 'bottom', 'side'] } }, required: ['uid'] } },
  { name: 'save_b3d', description: 'Сохранить текущую модель в .b3d (тот же путь, что «Сохранить»): bytes + verify + warnings + losses (что выбранный путь не записывает); mode=native (по умолчанию) или patch (патч исходного файла, нужен открытый .b3d); path — записать файл на диск хоста', inputSchema: { type: 'object', properties: { path: { type: 'string' }, mode: { type: 'string', enum: ['native', 'patch'] } } } },
  { name: 'open_b3d', description: 'Открыть .b3d в текущей вкладке вьювера (b64 — содержимое файла, name — имя для заголовка)', inputSchema: { type: 'object', properties: { b64: { type: 'string' }, name: { type: 'string' } }, required: ['b64'] } },
  { name: 'get_diagnostics', description: 'Журнал диагностики открытого документа (ошибки/предупреждения brep/import/save/script): counts — сводка по категориям, entries — строки. cat: brep|import|save|script|other; sev: error|warning; limit — сколько строк (по умолчанию 100)', inputSchema: { type: 'object', properties: { cat: { type: 'string', enum: ['brep', 'import', 'save', 'script', 'other'] }, sev: { type: 'string', enum: ['error', 'warning'] }, limit: { type: 'number' } } } },
  { name: 'brep_build', description: 'BREP-самопроверка панелей: volume/valid/cutFails/holeFails по каждой панели (uid — список; пусто — все панели модели). Инструмент самопроверки агента-сборщика: объём ≈ (площадь контура − вырезы) × толщина', inputSchema: { type: 'object', properties: { uids: { type: 'array', items: { type: 'string' } } } } },
  { name: 'snapshot', description: 'PNG-снимок сцены (base64)', inputSchema: { type: 'object', properties: { w: { type: 'number' }, h: { type: 'number' } } } },
  { name: 'export_step', description: 'Экспорт STEP выделенного/видимого (base64)', inputSchema: { type: 'object', properties: {} } },
  { name: 'export_stl', description: 'Экспорт STL выделенного/видимого (base64)', inputSchema: { type: 'object', properties: {} } },
  { name: 'history', description: 'История правок документа: action=undo|redo|status (по умолчанию status) → idx/length/dirty (есть несохранённые правки)', inputSchema: { type: 'object', properties: { action: { type: 'string', enum: ['undo', 'redo', 'status'] } } } },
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
  {
    name: 'script_source',
    description: 'Исходник смонтированного скрипта во вкладке (диагностика расхождений с папкой на диске; offset/limit — кусок)',
    inputSchema: { type: 'object', properties: { name: { type: 'string' }, offset: { type: 'number' }, limit: { type: 'number' } }, required: ['name'] },
  },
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
  {
    name: 'run_script_path',
    description: 'Прочитать .js с диска хоста и запустить во вьювере как скрипт (не нужна смонтированная папка скриптов)',
    inputSchema: { type: 'object', properties: { path: { type: 'string', description: 'Полный путь к .js на диске' } }, required: ['path'] },
  },
  {
    name: 'preload_dir',
    description: 'Файлы папки с диска хоста → виртуальная ФС вьювера (то, что скрипт читает из настоящих папок)',
    inputSchema: { type: 'object', properties: { path: { type: 'string' }, limit: { type: 'number' } }, required: ['path'] },
  },
  {
    name: 'set_dialogs',
    description: 'Диалоги скриптов в режиме агента: block=false — не блокировать; confirm=true/false — ответ на confirm',
    inputSchema: { type: 'object', properties: { block: { type: 'boolean' }, confirm: { type: 'boolean' } } },
  },
  {
    name: 'mount_scripts_dir',
    description: 'Подключить папку хоста как папку скриптов тем же путём, что пользователь (конвейер mounts.addFiles + панель: дерево, список папок, настройка папки)',
    inputSchema: { type: 'object', properties: { path: { type: 'string' }, prefix: { type: 'string' }, limit: { type: 'number' } }, required: ['path'] },
  },
  {
    name: 'ui_click',
    description: 'Клик по кнопке интерфейса вьювера по data-bid («bv.filetb:Создать») или подстроке title кнопки (тулбар/панели)',
    inputSchema: { type: 'object', properties: { bid: { type: 'string' }, title: { type: 'string' } } },
  },
  {
    name: 'page_reload',
    description: 'Перезагрузить вкладку вьювера: после правок кода src/ агент должен вызвать page_reload, иначе вкладка продолжает работать на старых модулях. Модель вкладки при этом теряется (загрузить заново)',
    inputSchema: { type: 'object', properties: {} },
  },
  // --- канал «панель Агент ⇄ внешний агент» (docs/agents/model-builder.md):
  // задания и результаты живут в памяти процесса моста ---
  {
    name: 'agent_task_put',
    description: 'Положить задание агенту-сборщику (панель «Агент» → очередь моста): task — текст брифа, spec — машиночитаемый build-spec (docs/agents/model-builder.md §build-spec), images — data-URL/png-b64 (до 8)',
    inputSchema: { type: 'object', properties: { task: { type: 'string' }, spec: { type: 'object' }, images: { type: 'array', items: { type: 'string' } }, id: { type: 'string' } }, required: ['task'] },
  },
  {
    name: 'agent_task_next',
    description: 'Взять следующее задание из очереди (FIFO; задание переходит в inflight). task:null — очередь пуста',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'agent_task_list',
    description: 'Состояние очереди заданий: pending / inflight / результаты',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'agent_result_post',
    description: 'Ответ агента на задание: status done|error|question (question — нужны уточнения, questions — список вопросов панель покажет пользователю)',
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, status: { type: 'string', enum: ['done', 'error', 'question'] }, summary: { type: 'string' }, questions: { type: 'array', items: { type: 'string' } } }, required: ['id', 'status'] },
  },
  {
    name: 'agent_result_get',
    description: 'Прочитать результат(-ы) агента (панель опрашивает после отправки задания); id — конкретное задание',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
  },
  {
    name: 'page_eval',
    description: 'Выполнить JS в контексте вкладки вьювера (диагностика: DOM, консольные ошибки, состояние). Не для постоянного использования.',
    inputSchema: { type: 'object', properties: { code: { type: 'string', description: 'Код; return-ом можно вернуть значение' } }, required: ['code'] },
  },
];

// page_eval — произвольный JS во вкладке вьювера. Полезен для диагностики,
// но это прямая эскалация: попадя в мост, атакующий получает и доступ к папкам,
// сохранённым во вкладке (см. аудит безопасности). Поэтому по умолчанию он
// выключен и включается только явным VIEWER_MCP_ALLOW_PAGE_EVAL=1 для процесса
// моста. Обычные e2e/агентные каналы page_eval не используют.
const ALLOW_PAGE_EVAL = process.env.VIEWER_MCP_ALLOW_PAGE_EVAL === '1';
// запись файлов на диск (save_b3d path=…): отключена по умолчанию —
// б64 возвращается агенту, файл пишет он
const ALLOW_WRITES = process.env.VIEWER_MCP_WRITES === '1';
const TOOLS_JSON = TOOLS
  .filter((t) => ALLOW_PAGE_EVAL || t.name !== 'page_eval')
  .map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));

// Диспетчер инструментов: общий для stdio-клиентов и HTTP-канала агента.
function walkDir(dir, base, limit, acc) {
  if (acc.length >= limit) return acc;
  // withFileTypes: симлинк внутри разрешённого корня мог бы вывести чтение
  // за VIEWER_MCP_ROOTS (обход гейта) — симлинки пропускаем
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (acc.length >= limit) break;
    if (ent.isSymbolicLink()) continue;
    const full = nodePath.join(dir, ent.name);
    if (ent.isDirectory()) walkDir(full, base, limit, acc);
    else if (ent.isFile()) acc.push({ path: full.replace(/\\/g, '/'), b64: readFileSync(full).toString('base64') });
  }
  return acc;
}

// Шлюз путей для run_script_path/preload_dir/mount_scripts_dir: по умолчанию
// мост (процесс пользователя) читает любые пути; VIEWER_MCP_ROOTS ограничивает
// корнями (список через ';') — защита от чтения ключей/секретов вне рабочих папок.
const ROOTS = (process.env.VIEWER_MCP_ROOTS || '').split(nodePath.delimiter).filter(Boolean)
  .map((r) => nodePath.resolve(r));
function assertRoot(p, tool) {
  if (!ROOTS.length) return;
  const full = nodePath.resolve(String(p || ''));
  if (!ROOTS.some((r) => full === r || full.startsWith(r + nodePath.sep))) {
    throw new Error(tool + ': путь вне разрешённых корней (VIEWER_MCP_ROOTS): ' + p);
  }
}

// --- канал «панель Агент ⇄ внешний агент» (см. docs/agents/model-builder.md) ---
// Панель вьювера кладёт задания (POST /call agent_task_put), внешний агент
// забирает (agent_task_next), отвечает (agent_result_post), панель читает
// ответ (agent_result_get). Очередь — в памяти процесса моста: живёт, пока
// жив мост; после перезапуска задания панель может переотправить (история
// задач в панели хранит их текст).

const agentQueue = [];          // pending: {id, task, spec, images, at}
const agentInflight = new Map(); // id → задание, взятое агентом
const agentResults = new Map(); // id → результат агента
let agentTaskSeq = 0;
const AGENT_QUEUE_MAX = 50;
const AGENT_IMAGES_MAX = 8;

function agentTaskPut(args) {
  const task = String((args && args.task) || '').trim();
  if (!task) throw new Error('agent_task_put: нужен task (текст задания)');
  if (agentQueue.length >= AGENT_QUEUE_MAX) throw new Error('agent_task_put: очередь переполнена (' + AGENT_QUEUE_MAX + ')');
  const images = Array.isArray(args && args.images) ? args.images.slice(0, AGENT_IMAGES_MAX) : [];
  const id = args && args.id ? String(args.id) : 'T' + (++agentTaskSeq);
  const item = {
    id,
    task,
    spec: (args && args.spec && typeof args.spec === 'object') ? args.spec : null,
    images,
    at: new Date().toISOString(),
  };
  agentQueue.push(item);
  return { ok: true, id, pending: agentQueue.length };
}

function agentTaskNext() {
  const item = agentQueue.shift();
  if (!item) return { task: null };
  agentInflight.set(item.id, item);
  return item;
}

function agentResultPost(args) {
  const id = String((args && args.id) || '');
  const item = agentInflight.get(id) || agentQueue.find(q => q.id === id);
  // повторный post по отвеченному заданию — обновление результата (агент дополнил ответ)
  if (!item && !agentResults.has(id)) throw new Error('agent_result_post: задание не найдено: ' + id);
  if (item) {
    agentInflight.delete(id);
    const qi = agentQueue.indexOf(item);
    if (qi >= 0) agentQueue.splice(qi, 1);
  }
  agentResults.set(id, {
    id,
    status: (args && (args.status === 'done' || args.status === 'error' || args.status === 'question')) ? args.status : 'done',
    summary: String((args && args.summary) || ''),
    questions: Array.isArray(args && args.questions) ? args.questions.map(String).slice(0, 20) : [],
    at: new Date().toISOString(),
  });
  // результаты держим последними 20 — панель читает и чистит сама
  while (agentResults.size > 20) agentResults.delete(agentResults.keys().next().value);
  return { ok: true, id };
}

function agentResultGet(args) {
  const id = args && args.id ? String(args.id) : null;
  if (id) {
    const r = agentResults.get(id);
    return { result: r || null };
  }
  return { results: [...agentResults.values()] };
}

function agentTaskList() {
  return {
    pending: agentQueue.map(q => ({ id: q.id, at: q.at, task: q.task.slice(0, 120) })),
    inflight: [...agentInflight.keys()],
    results: [...agentResults.values()].map(r => ({ id: r.id, status: r.status, summary: r.summary.slice(0, 120) })),
  };
}

async function runTool(name, args) {
  if (name === 'agent_task_put') return agentTaskPut(args);
  if (name === 'agent_task_next') return agentTaskNext();
  if (name === 'agent_result_post') return agentResultPost(args);
  if (name === 'agent_result_get') return agentResultGet(args);
  if (name === 'agent_task_list') return agentTaskList();
  if (name === 'page_eval' && !ALLOW_PAGE_EVAL) {
    throw new Error('page_eval отключён: запустите мост с VIEWER_MCP_ALLOW_PAGE_EVAL=1 (см. docs/VIEWER-MCP.md)');
  }
  if (name === 'save_b3d') {
    const r = await callViewer('save_b3d', { mode: args && args.mode });
    const b64 = r && r.b64;
    if (args && args.path && b64) {
      // запись на диск — чувствительнее чтения: гейтим корнями и отдельным флагом
      if (ROOTS.length) assertRoot(args.path, 'save_b3d');
      if (!ALLOW_WRITES) throw new Error('save_b3d: запись на диск отключена (VIEWER_MCP_WRITES=1) — файл возвращается b64');
      const p = nodePath.resolve(String(args.path));
      writeFileSync(p, Buffer.from(b64, 'base64'));
      return { ok: true, path: p, bytes: r.bytes, reused: r.reused, mode: r.mode, losses: r.losses || [], warnings: r.warnings || [], check: r.check };
    }
    return r;
  }
  if (name === 'run_script_path') {
    // Файл лежит на диске хоста — сервер сам читает и запускает код во вьювере
    // через run_script: у агента появляется полный прогон без смонтированных папок.
    const p = String(args.path || '').trim();
    if (!p) throw new Error('run_script_path: нужен path');
    assertRoot(p, 'run_script_path');
    // Боевые скрипты — в cp1251: читать как utf8 нельзя (26 из 183 не парсятся,
    // у 63 искажены строковые литералы). Декодер — тот же, что у движка.
    const code = decodeScriptBytes(readFileSync(p));
    return callViewer('run_script', { code, name: nodePath.basename(p) });
  }
  if (name === 'preload_dir') {
    // Папка с диска хоста → файлы в виртуальную ФС вьювера: те же данные,
    // что скрипт читал бы из настоящей ФС. Лимит — защита от огромных папок.
    const p = String(args.path || '').trim();
    if (!p) throw new Error('preload_dir: нужен path');
    assertRoot(p, 'preload_dir');
    const base = nodePath.resolve(p);
    const files = walkDir(base, base, Math.min(Number(args.limit) > 0 ? Number(args.limit) : 500, 2000), []);
    return callViewer('preload_files', { files });
  }
  if (name === 'mount_scripts_dir') {
    // Подключить папку хоста ТОЙ же дорогой, что пользователь («Подключить
    // папку скриптов»): сервер читает файлы, вьювер кладёт их через
    // panel.loadScriptFolderHost → mounts.addFiles (refresh/префиксы/дерево
    // панели — весь конвейер подключения, не прямой засыл в виртуальную ФС).
    const p = String(args.path || '').trim();
    if (!p) throw new Error('mount_scripts_dir: нужен path');
    assertRoot(p, 'mount_scripts_dir');
    const base = nodePath.resolve(p);
    const files = walkDir(base, base, Math.min(Number(args.limit) > 0 ? Number(args.limit) : 500, 2000), []);
    return callViewer('mount_scripts_dir_host', {
      prefix: args.prefix || p,
      entries: files.map(f => ({ rel: nodePath.relative(base, f.path).replace(/\\/g, '/'), b64: f.b64 })),
    });
  }
  return callViewer(name, args);
}

// --- HTTP-канал агента: POST /call {name,args} — без перекодировок ConPTY ---
// CORS: панель «Агент» (страница вьювера) дергает этот канал fetch-ом — ей нужно
// читать ответы. Отдаём Access-Control-Allow-Origin только разрешённым
// localhost-origin-ам (ORIGIN_OK) — чужим сайтам канал по-прежнему закрыт reqAllowed.
function corsHeaders(req, methods, headers) {
  const origin = req.headers.origin || '';
  const h = { 'content-type': 'application/json' };
  if (origin && ORIGIN_OK(origin)) {
    h['access-control-allow-origin'] = origin;
    h['vary'] = 'origin';
    if (methods) {
      h['access-control-allow-methods'] = methods.join(', ');
      if (headers) h['access-control-allow-headers'] = headers.join(', ');
    }
  }
  return h;
}
createServer((req, res) => {
  // Host/Origin/токен: CSRF и DNS-rebinding отсекаются до разбора тела
  if (!reqAllowed(req)) { res.writeHead(403); res.end(JSON.stringify({ error: 'forbidden' })); return; }
  if (req.method === 'GET' && req.url === '/status') {
    res.writeHead(200, corsHeaders(req));
    res.end(JSON.stringify({ connected: !!pickViewer(), port: PORT }));
    return;
  }
  if (req.method === 'OPTIONS') {
    // preflight для fetch-канала панели «Агент» (страница вьювера → мост)
    res.writeHead(204, corsHeaders(req, ['POST', 'OPTIONS'], ['content-type', 'x-viewer-token']));
    res.end();
    return;
  }
  if (req.method === 'POST' && req.url === '/call') {
    // лимит тела: локальный канал; 256 МБ — чтобы проходили open_b3d
    // с крупными моделями (b64 ≈ 4/3 от размера файла)
    let body = '';
    let tooBig = false;
    req.on('data', c => {
      body += c;
      if (body.length > 256 * 1024 * 1024) { tooBig = true; req.destroy(); }
    });
    req.on('close', () => { if (tooBig && !res.writableEnded) { /* уже destroyed */ } });
    req.on('end', async () => {
      if (tooBig) return;
      let name = '', args = {};
      try { const m = JSON.parse(body); name = m.name; args = m.args || {}; }
      catch (e) { res.writeHead(400); res.end(JSON.stringify({ error: 'bad json' })); return; }
      try {
        const result = await runTool(name, args);
        res.writeHead(200, corsHeaders(req));
        res.end(JSON.stringify({ result }));
      } catch (e) {
        res.writeHead(500, corsHeaders(req));
        res.end(JSON.stringify({ error: e.message }));
      }
    });
    return;
  }
  res.writeHead(404); res.end();
}).listen(HTTP_PORT, '127.0.0.1', () => console.error('[viewer-mcp] http://127.0.0.1:' + HTTP_PORT + ' — POST /call {name, args} (только loopback)'));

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
      const result = await runTool(name, args);
      send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(result) }] } });
    } catch (e) {
      send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'Ошибка: ' + e.message }], isError: true } });
    }
  } else if (id != null) {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + method } });
  }
}
