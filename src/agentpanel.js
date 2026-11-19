// agentpanel.js — панель «Агент»: задача → промпт-пакет (контекст модели + формат
// ответа со структурой) в clipboard. История задач. Результат агента — через Файл → Открыть.
import { getSelected } from './tree.js';

const LS = 'bv.agenttasks';

function loadTasks() { try { return JSON.parse(localStorage.getItem(LS) || '[]'); } catch (e) { return []; } }
function saveTasks(t) { try { localStorage.setItem(LS, JSON.stringify(t.slice(0, 20))); } catch (e) {} }

// компакт дерева: top-2 уровня + счётчики (полное дерево MEBCOM — 6000 узлов, в промпт нельзя)
function treeCompact(root) {
  if (!root) return null;
  const kids = (root.children || []).map(c => ({
    uid: String(c.uid), type: c.type, name: (c.artPos || '') + ' ' + (c.name || ''),
    kids: (c.children || []).length
  }));
  return { kids, totalTop: kids.length };
}

import { emptyState } from './ui/design/empty.js';

export function mountAgentPanel(el, api) {
  el.innerHTML =
    '<div class="agbody">' +
    '<div class="sec">Задача агенту (smlibpy-mcp + SKILL)</div>' +
    '<textarea id="agenttask" placeholder="Например: полка 600×300×16 с 2 пазами 4×10 по лицу…"></textarea>' +
    '<div class="agrow"><button id="agentcopy">Собрать промпт</button><span id="agentstat"></span></div>' +
    '<div class="sec">История задач</div>' +
    '<div id="agenthist"></div>' +
    '</div>';
  const ta = el.querySelector('#agenttask');
  const stat = el.querySelector('#agentstat');
  const histEl = el.querySelector('#agenthist');
  const renderHist = () => {
    const ts = loadTasks();
    histEl.innerHTML = '';
    if (!ts.length) {
      histEl.appendChild(emptyState(document, {
        icon: 'agent',
        title: 'Задач пока нет',
        hint: 'Соберите промпт из задачи — история появится здесь.',
      }));
      return;
    }
    for (const t of ts) {
      const d = document.createElement('div');
      d.className = 'hitem';
      d.title = t.task;
      d.innerHTML = '<span class="hname"></span>';
      d.querySelector('.hname').textContent = (t.task || '').slice(0, 60);
      d.addEventListener('click', () => { ta.value = t.task; });
      histEl.appendChild(d);
    }
  };
  renderHist();
  el.querySelector('#agentcopy').addEventListener('click', async () => {
    const task = ta.value.trim();
    if (!task) { stat.textContent = 'Напиши задачу'; return; }
    const m = api.model();
    const sel = getSelected();
    const prompt =
      'Спроектируй деталь со структурой для БАЗИС WebViewer (SKILL: skills/smlib-modeling/SKILL.md).\n' +
      'ЗАДАЧА: ' + task + '\n' +
      'КОНТЕКСТ МОДЕЛИ: ' + (m.file || 'без имени') + ', ' +
      'article=' + JSON.stringify(m.article || {}) + ', ' +
      'stats=' + JSON.stringify(m.stats || {}) + ', ' +
      'структура(top): ' + JSON.stringify(treeCompact(m.root)) + ', ' +
      'выделено: ' + JSON.stringify(sel) + '\n' +
      'ОТВЕТ: (1) python-скрипт smlibpy, (2) фрагмент <node> model.xml по SKILL, (3) проверки: объём по формуле, bbox инструментов.';
    try { await navigator.clipboard.writeText(prompt); stat.textContent = 'Промпт скопирован (' + prompt.length + ' симв.)'; }
    catch (e) { stat.textContent = 'Clipboard недоступен'; }
    const ts = loadTasks().filter(t => t.task !== task);
    ts.unshift({ task, at: Date.now() });
    saveTasks(ts);
    renderHist();
  });
}
