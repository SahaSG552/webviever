// agentpanel.js — панель «Агент»: бриф → задание агенту-сборщику через мост
// viewer-mcp (канал agent_task_put/agent_result_get, docs/agents/model-builder.md).
//
// Конвейер: пользователь пишет бриф (+ опционально заполняет структурные поля —
// из них собирается build-spec), панель кладёт задание в очередь моста; внешний
// агент забирает его (agent_task_next), задаёт уточняющие вопросы
// (agent_result_post status='question') или собирает модель. Панель опрашивает
// результаты и показывает их. Без моста (?mcp= в адресе) — старое поведение:
// промпт-пакет в clipboard.
import { getSelected } from './tree.js';

const LS = 'bv.agenttasks';
const MCP_PORT = (() => { const m = /[?&]mcp=(\d+)/.exec(location.search); return m ? +m[1] : null; })();

function loadTasks() { try { return JSON.parse(localStorage.getItem(LS) || '[]'); } catch (e) { return []; } }
function saveTasks(t) { try { localStorage.setItem(LS, JSON.stringify(t.slice(0, 20))); } catch (e) {} }

// HTTP-порт моста не равен WS-порту из ?mcp=: viewer-mcp слушает HTTP на
// WS_PORT+1 (VIEWER_HTTP_PORT). Определяем пробой, результат кэшируем.
let HTTP_PORT = null;
async function httpPort() {
  if (HTTP_PORT) return HTTP_PORT;
  for (const p of [MCP_PORT + 1, MCP_PORT]) {
    try {
      const r = await fetch('http://127.0.0.1:' + p + '/status', { signal: AbortSignal.timeout(1500) });
      if (r.ok) { HTTP_PORT = p; return p; }
    } catch (e) { /* пробуем следующий */ }
  }
  return null;
}

/** Мост доступен? (быстрый пинг) */
async function bridgeOk() {
  if (!MCP_PORT) return false;
  return (await httpPort()) != null;
}

/** Вызов инструмента моста через HTTP-канал. */
async function bridgeCall(name, args) {
  const port = await httpPort();
  if (port == null) throw new Error('мост недоступен');
  const r = await fetch('http://127.0.0.1:' + port + '/call', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, args: args || {} }),
    signal: AbortSignal.timeout(5000),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}

/**
 * Бриф → машиночитаемый build-spec (черновик v0.1, docs/agents/model-builder.md §build-spec).
 * Пустые поля не включаются — агент доуточнит вопросами.
 */
function buildSpecFromForm(f) {
  const spec = {};
  if (f.ptype) spec.product = { type: f.ptype };
  const dims = {};
  if (f.w) dims.w = +f.w;
  if (f.h) dims.h = +f.h;
  if (f.d) dims.d = +f.d;
  if (Object.keys(dims).length) spec.product.dimensions = dims;
  if (f.mount) spec.product.mount = f.mount;
  if (f.material) spec.corpus = { material: f.material, thickness: +f.thick || 16 };
  if (f.shelves) spec.shelves = { count: +f.shelves, depth: 'corpus' };
  if (f.fronts) spec.fronts = { kind: f.fronts, material: f.frontmat || null };
  if (f.back) spec.back = { type: f.back };
  if (f.load) spec.load = f.load;   // свободное поле: требования по весу/нагрузке
  return spec;
}

function mk(html) {
  const d = document.createElement('div');
  d.innerHTML = html;
  return d.firstElementChild;
}

export function mountAgentPanel(el, api) {
  el.innerHTML = '';
  const body = mk('<div class="agbody"></div>');

  // ── задание ──
  body.appendChild(mk('<div class="sec">Задание агенту-сборщику</div>'));
  const ta = mk('<textarea id="agenttask" placeholder="Например: ШВГ 600×1200×530 навесной, 2 полки, задняя стенка ХДФ, фасады распашные 19 МДФ…"></textarea>');
  body.appendChild(ta);

  // ── структурный бриф (необязательно) ──
  const brief = mk('<details class="agbrief"><summary>Структурный бриф (build-spec)</summary></details>');
  const FIELDS = [
    ['ptype', 'Тип изделия', 'ШВГ'],
    ['w', 'Ширина, мм', '600'], ['h', 'Высота, мм', '1200'], ['d', 'Глубина, мм', '530'],
    ['mount', 'Установка', 'навесной'],
    ['material', 'Материал корпуса', ''], ['thick', 'Толщина корпуса', '16'],
    ['shelves', 'Полок внутри', '2'],
    ['fronts', 'Фасады', 'распашные'], ['frontmat', 'Материал фасадов', '19 МДФ'],
    ['back', 'Задняя стенка', 'ХДФ'],
    ['load', 'Нагрузка/пожелания', ''],
  ];
  const grid = mk('<div class="aggrid"></div>');
  for (const [id, label, ph] of FIELDS) {
    const row = mk('<label class="agfield"><span></span><input id="agf-' + id + '" placeholder="' + ph + '"/></label>');
    row.querySelector('span').textContent = label;
    grid.appendChild(row);
  }
  brief.appendChild(grid);
  body.appendChild(brief);

  // ── кнопки ──
  const row = mk('<div class="agrow"></div>');
  const btnSend = mk('<button id="agentsend">Отправить агенту</button>');
  const btnCopy = mk('<button id="agentcopy" title="Промпт-пакет в clipboard (работает и без моста)">Скопировать промпт</button>');
  const stat = mk('<span id="agentstat"></span>');
  row.append(btnSend, btnCopy, stat);
  body.appendChild(row);

  // ── ответы агента ──
  const answers = mk('<div id="agentanswers"></div>');
  body.appendChild(answers);

  // ── история ──
  body.appendChild(mk('<div class="sec">История заданий</div>'));
  const histEl = mk('<div id="agenthist"></div>');
  body.appendChild(histEl);
  el.appendChild(body);

  const selectedCompact = () => {
    try { return getSelected().map(String); } catch (e) { return []; }
  };

  const renderHist = () => {
    const ts = loadTasks();
    histEl.innerHTML = '';
    if (!ts.length) return;
    for (const t of ts) {
      const d = mk('<div class="hitem"><span class="hname"></span><span class="hstat"></span></div>');
      d.querySelector('.hname').textContent = (t.task || '').slice(0, 60);
      d.querySelector('.hstat').textContent = t.status ? (' · ' + t.status) : '';
      d.title = t.task || '';
      d.addEventListener('click', () => { ta.value = t.task; });
      histEl.appendChild(d);
    }
  };
  renderHist();

  const setStatus = (s) => { stat.textContent = s; };

  const markTask = (id, status) => {
    if (!id) return;
    const ts = loadTasks();
    const hit = ts.find(t => t.id === id);
    if (hit) { hit.status = status; saveTasks(ts); renderHist(); }
  };

  // промпт-пакет (fallback/дублирование: старое поведение панели)
  const copyPrompt = async () => {
    const task = ta.value.trim();
    if (!task) { setStatus('Напиши задачу'); return; }
    const m = api.model();
    const f = {};
    for (const [id] of FIELDS) f[id] = (el.querySelector('#agf-' + id) || {}).value || '';
    const spec = buildSpecFromForm(f);
    const prompt =
      'Спроектируй модель для БАЗИС WebViewer (SKILL: skills/smlib-modeling/SKILL.md, build-spec: docs/agents/model-builder.md).\n' +
      'ЗАДАЧА: ' + task + '\n' +
      (Object.keys(spec).length ? 'BUILD-SPEC: ' + JSON.stringify(spec) + '\n' : '') +
      'КОНТЕКСТ МОДЕЛИ: ' + (m.file || 'новая') + ', stats=' + JSON.stringify(m.stats || {}) +
      ', выделено: ' + JSON.stringify(selectedCompact()) + '\n' +
      'ОТВЕТ: уточняющие вопросы или model.xml-фрагмент по SKILL + самопроверка (panelDebug, get_diagnostics).';
    try { await navigator.clipboard.writeText(prompt); setStatus('Промпт скопирован (' + prompt.length + ' симв.)'); }
    catch (e) { setStatus('Clipboard недоступен'); }
    const ts = loadTasks().filter(t => t.task !== task);
    ts.unshift({ task, at: Date.now(), status: 'clipboard' });
    saveTasks(ts);
    renderHist();
  };

  btnCopy.addEventListener('click', copyPrompt);

  btnSend.addEventListener('click', async () => {
    const task = ta.value.trim();
    if (!task) { setStatus('Напиши задачу'); return; }
    if (!(await bridgeOk())) {
      // моста нет — не теряем ввод: промпт в clipboard
      setStatus('Мост не подключён — промпт в clipboard');
      return copyPrompt();
    }
    const f = {};
    for (const [id] of FIELDS) f[id] = (el.querySelector('#agf-' + id) || {}).value || '';
    const spec = buildSpecFromForm(f);
    try {
      const r = await bridgeCall('agent_task_put', { task, spec: Object.keys(spec).length ? spec : null });
      setStatus('Задание ' + r.id + ' в очереди (мост :' + MCP_PORT + ') — ждёт агента');
      const ts = loadTasks().filter(t => t.task !== task);
      ts.unshift({ task, at: Date.now(), status: 'отправлено ' + r.id, id: r.id });
      saveTasks(ts);
      renderHist();
      pollResults();
    } catch (e) {
      setStatus('Ошибка отправки: ' + e.message);
    }
  });

  // ── опрос ответов агента и статуса очереди ──
  let polling = false;
  const renderAnswers = (results) => {
    answers.innerHTML = '';
    for (const r of results.slice(0, 5)) {
      const box = mk('<div class="aganswer ag-' + r.status + '"><b></b><div class="agsum"></div><ul class="agq"></ul></div>');
      box.querySelector('b').textContent = { done: '✓ агент: ', error: '✗ агент: ', question: '? уточнения: ' }[r.status] + r.id;
      box.querySelector('.agsum').textContent = r.summary || '';
      const ul = box.querySelector('.agq');
      for (const q of r.questions || []) {
        const li = mk('<li></li>');
        li.textContent = q;
        ul.appendChild(li);
      }
      answers.appendChild(box);
      if (r.status === 'done') markTask(r.id, r.status);
    }
  };
  // строка очереди: пользователь видит, что задание живёт — в очереди / взято агентом
  const qline = mk('<div id="agentqueue"></div>');
  answers.before(qline);
  const renderQueue = (info) => {
    const pend = (info.pending || []).map(p => p.id);
    const infl = info.inflight || [];
    if (!pend.length && !infl.length) { qline.textContent = ''; return; }
    const parts = [];
    if (pend.length) parts.push('в очереди: ' + pend.join(', '));
    if (infl.length) parts.push('агент работает: ' + infl.join(', '));
    qline.textContent = '⏳ ' + parts.join(' · ');
  };
  const pollResults = async () => {
    if (polling) return;
    polling = true;
    for (;;) {
      try {
        const r = await bridgeCall('agent_result_get', {});
        const results = (r && r.results) || [];
        if (results.length) renderAnswers(results);
        renderQueue(await bridgeCall('agent_task_list', {}));
      } catch (e) { break; }              // мост ушёл — опрос прекращается
      await new Promise(res => setTimeout(res, 3000));
    }
    polling = false;
  };
  if (MCP_PORT) pollResults();
}
