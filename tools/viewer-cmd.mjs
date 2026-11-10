#!/usr/bin/env node
/* viewer-cmd.mjs — командный канал во вьювер через тот же WS-мост, что и viewer-mcp.
 *
 * Вьювер подключается к нему сам: откройте страницу с ?mcp=<порт>.
 *
 * Режим «разовая команда»:
 *   node tools/viewer-cmd.mjs [--port 8765] [--wait 25] '<json-команда>'
 *   где <json-команда> = { "name": "get_tree", "arguments": {} } — как вызов MCP-инструмента.
 *   Можно передать массив команд — выполняются по порядку, ответы в том же порядке.
 *
 * Режим «демон» (--inbox <файл> [--out <файл>]): сервер живёт постоянно, команды читаются
 * построчно из inbox-файла, ответы пишутся в out-файл (по строке на команду).
 * Нужен, чтобы не переподключать мост на каждый вызов: вьювер в фоновой вкладке
 * переподключается с задержкой (throttling таймеров), а живой сервер её снимает.
 * ВАЖНО: держите inbox/out ВНЕ корня проекта (например, в %TEMP%) — запись в корень
 * включает вотчер Vite, и страница перезагружается, обрывая WS-соединение.
 *
 * Код возврата: 0 — ок, 1 — ошибка/таймаут.
 */
import { WebSocketServer } from 'ws';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};
const has = name => argv.includes('--' + name);
const PORT = +opt('port', process.env.VIEWER_WS_PORT || 8765);
const WAIT = +opt('wait', 25);
const INBOX = opt('inbox', null);
const OUT = opt('out', null);

const cmdJson = argv
  .filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--')))
  .pop();

if (!cmdJson && !INBOX) {
  console.error(
    'нужна команда: node tools/viewer-cmd.mjs \'{"name":"get_tree","arguments":{}}\'\n' +
      'или демон: node tools/viewer-cmd.mjs --inbox <файл> [--out <файл>]'
  );
  process.exit(1);
}

let cmds = [];
if (cmdJson) {
  let parsed;
  try { parsed = JSON.parse(cmdJson); } catch (e) {
    console.error('команда — не JSON: ' + e.message);
    process.exit(1);
  }
  cmds = (Array.isArray(parsed) ? parsed : [parsed]).filter(c => c && c.name);
}

const wss = new WebSocketServer({ port: PORT });
let viewer = null;
let nextId = 1;
const pending = new Map();
let onConnect = null;

const timer = INBOX
  ? null
  : setTimeout(() => {
      console.error('вьювер не подключился за ' + WAIT + ' c. Откройте http://localhost:5179/?mcp=' + PORT);
      process.exit(1);
    }, WAIT * 1000);

wss.on('connection', ws => {
  viewer = ws;
  console.error('[viewer-cmd] вьювер подключён');
  if (onConnect) onConnect();
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    if (m.error) p.reject(new Error(m.error)); else p.resolve(m.result);
  });
  ws.on('close', () => { if (viewer === ws) viewer = null; });
  ws.on('error', () => { if (viewer === ws) viewer = null; });
});

/** Ждём, пока вьювер подключится сам (мост переподключается каждые 2 c). */
function waitViewer(timeoutMs = WAIT * 1000) {
  if (viewer && viewer.readyState === 1) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('вьювер не подключился')), timeoutMs);
    onConnect = () => { clearTimeout(t); resolve(); };
  });
}

function call(op, args) {
  return new Promise((resolve, reject) => {
    if (!viewer || viewer.readyState !== 1) return reject(new Error('вьювер не подключён'));
    const id = nextId++;
    const t = setTimeout(() => { pending.delete(id); reject(new Error('таймаут: ' + op)); }, 30000);
    pending.set(id, {
      resolve: v => { clearTimeout(t); resolve(v); },
      reject: e => { clearTimeout(t); reject(e); }
    });
    viewer.send(JSON.stringify({ t: 'cmd', id, op, args: args || {} }));
  });
}

/** Выполняет список команд последовательно, возвращает массив результатов. */
async function run(list) {
  const out = [];
  for (const c of list) {
    try {
      out.push({ op: c.name, result: await call(c.name, c.arguments || {}) });
    } catch (e) {
      out.push({ op: c.name, error: e && e.message ? e.message : String(e) });
    }
  }
  return out;
}

/* ── демон-режим: команды из inbox, ответы в out ─────────────────────────── */
if (INBOX) {
  const inboxPath = path.resolve(INBOX);
  const outPath = OUT ? path.resolve(OUT) : null;
  fs.mkdirSync(path.dirname(inboxPath), { recursive: true });
  if (!fs.existsSync(inboxPath)) fs.writeFileSync(inboxPath, '');
  if (outPath) { fs.mkdirSync(path.dirname(outPath), { recursive: true }); if (!fs.existsSync(outPath)) fs.writeFileSync(outPath, ''); }

  let handled = 0;
  const appendOut = obj => {
    if (!outPath) return;
    fs.appendFileSync(outPath, JSON.stringify(obj) + '\n', 'utf8');
  };

  let lastSeen = -1;
  const pump = async () => {
    let lines = [];
    try { lines = fs.readFileSync(inboxPath, 'utf8').split(/\r?\n/); } catch (e) { return; }
    if (lines.length !== lastSeen) {
      lastSeen = lines.length;
      console.error('[viewer-cmd] inbox: строк=' + lines.length + ' обработано=' + handled + ' viewer=' + (viewer ? viewer.readyState : 'нет'));
    }
    // обрабатываем построчно по номеру: одинаковые команды должны выполняться повторно
    for (let i = handled; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      handled = i + 1;
      let list;
      try {
        const parsed = JSON.parse(line);
        list = (Array.isArray(parsed) ? parsed : [parsed]).filter(c => c && c.name);
      } catch (e) {
        appendOut({ error: 'команда — не JSON: ' + e.message, input: line });
        continue;
      }
      console.error('[viewer-cmd] выполняю: ' + line);
      try { await waitViewer(120000); } catch (e) {
        appendOut({ error: e.message, input: line });
        continue;
      }
      const results = await run(list);
      console.error('[viewer-cmd] готово: ' + JSON.stringify(results).slice(0, 200));
      appendOut({ input: line, results });
    }
  };

  const watcher = fs.watch(inboxPath, () => { pump().catch(e => appendOut({ error: String(e) })); });
  setInterval(() => { pump().catch(() => {}); }, 1000);
  console.error('[viewer-cmd] демон: inbox=' + inboxPath + (outPath ? ' out=' + outPath : ''));
  // живой сервер: ждём вьювера, чтобы можно было сразу слать команды
  try { await waitViewer(WAIT * 1000); console.error('[viewer-cmd] вьювер подключён'); } catch (e) { console.error('[viewer-cmd] ' + e.message); }
  await new Promise(() => {});
} else {
  /* ── разовая команда ───────────────────────────────────────────────────── */
  try {
    await waitViewer();
    const out = await run(cmds);
    if (timer) clearTimeout(timer);
    console.log(JSON.stringify(out.length === 1 ? out[0] : out, null, 1));
    const bad = out.find(o => o.error);
    process.exit(bad ? 1 : 0);
  } catch (e) {
    if (timer) clearTimeout(timer);
    console.error('ошибка: ' + (e && e.message ? e.message : e));
    process.exit(1);
  }
}
