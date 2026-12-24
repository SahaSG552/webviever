// edgeeditor.js — ПАКЕТНОЕ РЕДАКТИРОВАНИЕ КРОМОК (облицовки) деталей.
//
// Кромка принадлежит грани детали (наружный периметр или вырез) и ребру этой
// грани (БАЗИС: <butt elem cutIndex/>). Окно даёт три действия (БАЗИС §9.2
// «Замена облицовки» + назначение на рёбра):
//   • назначить кромку на рёбра выбранных граней (все / только периметр /
//     только вырезы);
//   • заменить облицовку у кромок (по текущему материалу или у всех);
//   • снять кромки.
//
//Материал выбирается из каталога (openMaterialPicker type:'3'), params
// подставляются автоматически. История выбранных материалов хранится в
// localStorage, сгруппирована по типам (ЛДСП / Стекло / etc.).

import { icon } from './ui/design/icons.js';
import { edgeGroups, assignButtsTo, replaceButts, clearButts, buttMaterials } from './sketch/edgeops.js';
import { edgeLen } from './sketch/edgeband.js';
import { closeMatEditor, openMaterialPicker } from './mateditor.js';
import { loadMaterials, edgeMaterialByName } from './materials.js';
import { pushModal } from './ui/modals.js';

let modal = null;
let unpushModal = null;

const MODES = [
  ['assign', 'Назначить на рёбра'],
  ['replace', 'Заменить облицовку'],
  ['clear', 'Снять кромки']
];
const SCOPES = [
  ['all', 'все грани'],
  ['outer', 'только наружный периметр'],
  ['holes', 'только вырезы']
];
const THICKS = ['0.4', '1', '2'];

const HISTORY_KEY = 'bv_edge_history_v1';

/* ───────────────────────────── История ───────────────────────────── */

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return { groups: [] };
    const h = JSON.parse(raw);
    if (!h.groups || !Array.isArray(h.groups)) return { groups: [] };
    return h;
  } catch { return { groups: [] }; }
}

function saveHistory(h) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(h)); } catch { /* quota */ }
}

function ensureGroup(history, name) {
  let g = history.groups.find(x => x.name === name);
  if (!g) {
    g = { id: 'grp_' + Date.now().toString(36), name, items: [] };
    history.groups.push(g);
  }
  return g;
}

function addToHistory(history, groupName, item) {
  const g = ensureGroup(history, groupName);
  // удалить дубликат (по mat+matArt)
  g.items = g.items.filter(x => !(x.mat === item.mat && x.matArt === item.matArt));
  g.items.unshift(item);
  saveHistory(history);
}

function removeFromHistory(history, groupId, itemIdx) {
  const g = history.groups.find(x => x.id === groupId);
  if (!g) return;
  g.items.splice(itemIdx, 1);
  saveHistory(history);
}

function removeGroup(history, groupId) {
  history.groups = history.groups.filter(x => x.id !== groupId);
  saveHistory(history);
}

/* ───────────────────────────── Последние параметры ───────────────────────────── */

const PARAMS_KEY = 'bv_edge_params_v1';

function loadLastParams() {
  try {
    const raw = localStorage.getItem(PARAMS_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return p && typeof p === 'object' ? p : null;
  } catch { return null; }
}

function saveLastParams(st) {
  try {
    localStorage.setItem(PARAMS_KEY, JSON.stringify({
      mode: st.mode, scope: st.scope,
      mat: st.mat, matArt: st.matArt, sign: st.sign,
      thick: st.thick, width: st.width,
      allow: st.allow, clip: st.clip, over: st.over
    }));
  } catch { /* quota */ }
}

/* ───────────────────────────── Диалог ───────────────────────────── */

/**
 * Открыть окно пакетного редактирования кромок.
 * @param {Array} nodes детали (узлы модели с panel)
 * @param {object} api {applyEdges(nodes, opts)}
 */
export function openEdgeEditor(nodes, api) {
  nodes = (nodes || []).filter(n => n && n.panel);
  if (!nodes.length) { alert('Выбери детали'); return; }
  closeEdgeEditor();
  closeMatEditor();

  let history = loadHistory();
  let db = null;
  loadMaterials().then(d => { db = d; }).catch(() => {});

  modal = document.createElement('div');
  modal.id = 'matmodal';
  modal.className = 'edge-modal';
  modal.innerHTML =
    '<div class="matbox">' +
    '<div class="mathead"><span>Кромки (' + nodes.length + ' пн.)</span><button class="matx" title="Закрыть" aria-label="Закрыть">' + icon('close', { size: 14 }) + '</button></div>' +
    '<div class="matmain">' +
      '<div class="mattree"></div>' +
      '<div class="matlist"></div>' +
      '<div class="edge-history"></div>' +
    '</div>' +
    '<div class="matwarn"></div>' +
    '<div class="matfoot"><span class="matcur"></span><button class="matapply" disabled>Применить</button></div>' +
    '</div>';
  document.body.appendChild(modal);
  unpushModal = pushModal(closeEdgeEditor);
  modal.querySelector('.matx').addEventListener('click', closeEdgeEditor);
  modal.addEventListener('pointerdown', e => { if (e.target === modal) closeEdgeEditor(); });

  const tree = modal.querySelector('.mattree');
  const form = modal.querySelector('.matlist');
  const histBox = modal.querySelector('.edge-history');
  const warn = modal.querySelector('.matwarn');
  const apply = modal.querySelector('.matapply');
  const cur = modal.querySelector('.matcur');

  const mats = [...new Set(nodes.flatMap(n => buttMaterials(n.panel)))].sort();
  const saved = loadLastParams() || {};
  const st = {
    mode: saved.mode || 'assign', scope: saved.scope || 'all',
    mat: saved.mat || mats[0] || 'Кромка 1×19',
    matArt: saved.matArt || '', sign: saved.sign || '',
    thick: saved.thick || '1', width: saved.width || '19',
    allow: saved.allow != null ? String(saved.allow) : (saved.thick || '1'),
    clip: saved.clip != null ? !!saved.clip : false,
    over: saved.over != null ? String(saved.over) : '0',
    from: '', sample: ''
  };
  // Припуск по умолчанию = толщина кромки, пока пользователь не меняет вручную
  let allowAuto = !saved.allow || String(saved.allow) === String(saved.thick || '1');

  /* --- список деталей --- */
  tree.innerHTML = '';
  for (const n of nodes) {
    const p = n.panel;
    const butts = p.butts || [];
    const groups = edgeGroups(p);
    const edgeCount = groups.reduce((s, g) => s + g.idx.length, 0);
    const d = document.createElement('div');
    d.className = 'matnode';
    d.textContent = (n.artPos || n.name || 'деталь') + ' · кромок ' + butts.length
      + ' · рёбер ' + edgeCount;
    d.title = butts.map(b => (b.mat || '') + ' ' + (b.thick || '') + '×' + (b.width || '')).join('; ');
    tree.appendChild(d);
  }

  /* --- форма --- */
  const formRow = (label, node) => {
    const r = document.createElement('div');
    r.className = 'matform-row';
    const l = document.createElement('span');
    l.className = 'matform-label';
    l.textContent = label;
    r.appendChild(l);
    const ctrl = document.createElement('div');
    ctrl.className = 'matform-ctrl';
    ctrl.appendChild(node);
    r.appendChild(ctrl);
    return r;
  };
  const mkSelect = (opts, value, onChange) => {
    const s = document.createElement('select');
    for (const [v, t] of opts) {
      const o = document.createElement('option');
      o.value = v; o.textContent = t;
      s.appendChild(o);
    }
    s.value = value;
    s.onchange = () => onChange(s.value);
    return s;
  };
  const mkInput = (value, onChange, type = 'text') => {
    const i = document.createElement('input');
    i.type = type;
    i.value = value;
    i.onchange = () => onChange(i.value);
    return i;
  };

  const modeSel = mkSelect(MODES, st.mode, v => { st.mode = v; render(); });
  const scopeSel = mkSelect(SCOPES, st.scope, v => { st.scope = v; render(); });
  const fromSel = mkSelect([['', 'все кромки'], ...mats.map(m => [m, m])], st.from, v => { st.from = v; render(); });
  const sampleSel = mkSelect([['', '— нет —'], ...mats.map(m => [m, m])], st.sample, v => {
    st.sample = v;
    if (!v) return;
    for (const n of nodes) {
      const b = (n.panel.butts || []).find(x => String(x.mat || '') === v);
      if (!b) continue;
      st.mat = b.mat || st.mat;
      st.matArt = b.matArt || '';
      st.sign = b.sign || '';
      st.thick = String(b.thick || st.thick);
      st.width = String(b.width || st.width);
      if (allowAuto) st.allow = st.thick;
      if (typeof matIn !== 'undefined') matIn.value = st.mat;
      break;
    }
    render();
  });

  // Поле материала + кнопка выбора из каталога
  const matIn = mkInput(st.mat, v => { st.mat = v; render(); });
  const matRow = formRow('Материал', (() => {
    const wrap = document.createElement('div');
    wrap.style.display = 'flex';
    wrap.style.gap = '4px';
    wrap.style.alignItems = 'center';
    matIn.setAttribute('list', 'edgemats');
    wrap.appendChild(matIn);
    const matPickBtn = document.createElement('button');
    matPickBtn.type = 'button';
    matPickBtn.textContent = '…';
    matPickBtn.title = 'Выбрать кромку из каталога материалов';
    matPickBtn.onclick = async () => {
      const item = await openMaterialPicker({ type: '3', title: 'Выбор кромки', initial: { Thickness: Number(st.thick) } });
      if (!item) return;
      st.mat = item.Name || '';
      st.matArt = item.Article || '';
      st.sign = item.Sign || item.Article || item.Name || '';
      st.thick = String(item.Thickness > 0 ? item.Thickness : st.thick);
      st.width = String(item.Width > 0 ? item.Width : st.width);
      if (allowAuto) st.allow = st.thick;
      matIn.value = st.mat;
      askSaveToHistory({ mat: st.mat, matArt: st.matArt, sign: st.sign, thick: Number(st.thick), width: Number(st.width) });
      render();
    };
    wrap.appendChild(matPickBtn);
    return wrap;
  })());

  const thickSel = mkSelect(THICKS.map(t => [t, t + ' мм']), st.thick, v => { st.thick = v; render(); });
  const widthIn = mkInput(st.width, v => { st.width = v; render(); }, 'number');
  const allowIn = mkInput(st.allow, v => { st.allow = v; allowAuto = false; render(); }, 'number');
  const clipChk = document.createElement('input');
  clipChk.type = 'checkbox';
  clipChk.checked = st.clip;
  clipChk.onchange = () => { st.clip = clipChk.checked; render(); };
  const overIn = mkInput(st.over, v => { st.over = v; render(); }, 'number');

  const dl = document.createElement('datalist');
  dl.id = 'edgemats';
  for (const m of mats) { const o = document.createElement('option'); o.value = m; dl.appendChild(o); }
  form.appendChild(dl);

  const render = () => {
    // синхронизируем персистентные элементы форм с состоянием
    modeSel.value = st.mode;
    scopeSel.value = st.scope;
    fromSel.value = st.from;
    sampleSel.value = st.sample;
    thickSel.value = st.thick;
    widthIn.value = st.width;
    allowIn.value = st.allow;
    clipChk.checked = st.clip;
    overIn.value = st.over;
    matIn.value = st.mat;
    form.innerHTML = '';
    form.appendChild(dl);
    form.appendChild(formRow('Действие', modeSel));
    if (st.mode === 'assign') form.appendChild(formRow('Грани', scopeSel));
    if (st.mode === 'assign' || st.mode === 'replace') {
      form.appendChild(matRow);
      form.appendChild(formRow('Артикул', mkInput(st.matArt, v => { st.matArt = v; }, 'text')));
      form.appendChild(formRow('Толщина', thickSel));
      form.appendChild(formRow('Ширина', widthIn));
      form.appendChild(formRow('Припуск', allowIn));
      form.appendChild(formRow('Подрез', clipChk));
      form.appendChild(formRow('Свес', overIn));
      form.appendChild(unitNote('мм'));
      if (mats.length) form.appendChild(formRow('Образец', sampleSel));
    }
    if (st.mode === 'replace') form.appendChild(formRow('У кромок с материалом', fromSel));

    // сводка по деталям
    const lines = [];
    let edges = 0, will = 0, lenAssign = 0, lenReplace = 0;
    for (const n of nodes) {
      const p = n.panel;
      const groups = edgeGroups(p);
      const gs = st.scope === 'outer' ? groups.filter(g => g.loop === 0)
        : st.scope === 'holes' ? groups.filter(g => g.loop !== 0) : groups;
      const cnt = gs.reduce((s, g) => s + g.idx.length, 0);
      const len = gs.reduce((s, g) => s + g.len, 0);
      const have = (p.butts || []).length;
      const elems = (p.contour && p.contour.elems) || [];
      const repl = (p.butts || []).filter(b => !st.from || String(b.mat || '') === st.from);
      const replLen = repl.reduce((s, b) => s + (Number(b.len) || edgeLen(elems[b.elem])), 0);
      edges += cnt; will += have; lenAssign += len; lenReplace += replLen;
      lines.push((n.artPos || n.name || '?') + ': граней ' + gs.length + ', рёбер ' + cnt
        + ', кромок сейчас ' + have);
    }
    if (st.mode === 'clear') lines.push('Будет снято кромок: ' + will);
    else if (st.mode === 'assign') lines.push('Будет назначено кромок: ' + edges + ' · ' + lenAssign.toFixed(0) + ' мм (снимется прежних на этих рёбрах)');
    else lines.push('Будет заменено кромок: ' + will + ' · ' + lenReplace.toFixed(0) + ' мм' + (st.from ? ' (материал «' + st.from + '»)' : ' (все)'));
    // предупреждение: полоса кромки уже толщины панели (не закроет торец)
    const thin = [];
    const newWidth = Number(st.width) || 0;
    if (st.mode !== 'clear' && newWidth > 0) {
      for (const n of nodes) {
        const t = Number(n.panel.thickness) || 0;
        if (t && newWidth < t - 0.01) {
          thin.push((n.artPos || n.name || '?') + ': полоса ' + newWidth + ' мм < панели ' + t + ' мм');
        }
      }
    }
    if (thin.length) lines.push('! Полоса уже панели: ' + thin.slice(0, 4).join('; '));
    warn.innerHTML = lines.slice(0, 24).map(escapeHtml).join('<br>');
    cur.textContent = 'Деталей: ' + nodes.length;
    apply.disabled = false;
    renderHistory();
  };

  /* --- История --- */
  let histSort = { key: 'mat', dir: 1 };

  function renderHistory() {
    histBox.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'edge-hist-head';
    head.innerHTML = '<b>История кромок</b>';
    const addGrpBtn = document.createElement('button');
    addGrpBtn.textContent = '+ Группа';
    addGrpBtn.title = 'Создать новую группу';
    addGrpBtn.onclick = () => {
      const name = prompt('Название группы (например, «ЛДСП», «Стекло/Зеркало»):');
      if (!name || !name.trim()) return;
      ensureGroup(history, name.trim());
      saveHistory(history);
      renderHistory();
    };
    head.appendChild(addGrpBtn);
    histBox.appendChild(head);

    if (!history.groups.length) {
      const empty = document.createElement('div');
      empty.className = 'matempty';
      empty.textContent = 'Нет сохранённых кромок. Выберите кромку из каталога (кнопка «…») — её можно сохранить в группу.';
      histBox.appendChild(empty);
      return;
    }

    for (const g of history.groups) {
      const sec = document.createElement('div');
      sec.className = 'edge-hist-group';
      const gHead = document.createElement('div');
      gHead.className = 'edge-hist-group-head';
      const gName = document.createElement('span');
      gName.textContent = g.name + ' (' + g.items.length + ')';
      gName.style.fontWeight = 'bold';
      gHead.appendChild(gName);
      const delGrp = document.createElement('button');
      delGrp.textContent = '×';
      delGrp.title = 'Удалить группу';
      delGrp.style.marginLeft = '8px';
      delGrp.onclick = () => {
        if (confirm('Удалить группу «' + g.name + '» и все её кромки?')) {
          removeGroup(history, g.id);
          renderHistory();
        }
      };
      gHead.appendChild(delGrp);
      sec.appendChild(gHead);

      if (!g.items.length) {
        const empty = document.createElement('div');
        empty.className = 'matempty';
        empty.textContent = 'Пусто';
        sec.appendChild(empty);
        histBox.appendChild(sec);
        continue;
      }

      // таблица
      const table = document.createElement('table');
      table.className = 'edge-hist-table';
      const thead = document.createElement('thead');
      const hr = document.createElement('tr');
      const cols = [
        ['mat', 'Материал'], ['matArt', 'Артикул'], ['thick', 'Т'], ['width', 'Ш'], ['', '']
      ];
      for (const [key, label] of cols) {
        const th = document.createElement('th');
        th.textContent = label;
        if (key) {
          th.style.cursor = 'pointer';
          th.title = 'Сортировать';
          if (histSort.key === key) th.textContent += histSort.dir > 0 ? ' ▲' : ' ▼';
          th.onclick = () => {
            if (histSort.key === key) histSort.dir *= -1;
            else histSort = { key, dir: 1 };
            renderHistory();
          };
        }
        hr.appendChild(th);
      }
      thead.appendChild(hr);
      table.appendChild(thead);

      const tb = document.createElement('tbody');
      const items = [...g.items].sort((a, b) => {
        const va = String(a[histSort.key] || '');
        const vb = String(b[histSort.key] || '');
        return va.localeCompare(vb, 'ru') * histSort.dir;
      });
      items.forEach((item, idx) => {
        const originalIdx = g.items.indexOf(item);
        const tr = document.createElement('tr');
        tr.style.cursor = 'pointer';
        tr.title = 'Нажмите, чтобы подставить в форму';
        tr.onclick = () => {
          st.mat = item.mat || '';
          st.matArt = item.matArt || '';
          st.sign = item.sign || '';
          st.thick = String(item.thick || st.thick);
          st.width = String(item.width || st.width);
          if (allowAuto) st.allow = st.thick;
          matIn.value = st.mat;
          render();
        };
        for (const [key] of cols) {
          const td = document.createElement('td');
          if (key === '') {
            const del = document.createElement('button');
            del.textContent = '×';
            del.title = 'Удалить из истории';
            del.onclick = (e) => {
              e.stopPropagation();
              removeFromHistory(history, g.id, originalIdx);
              renderHistory();
            };
            td.appendChild(del);
          } else {
            td.textContent = item[key] != null ? String(item[key]) : '';
          }
          tr.appendChild(td);
        }
        tb.appendChild(tr);
      });
      table.appendChild(tb);
      sec.appendChild(table);
      histBox.appendChild(sec);
    }
  }

  function askSaveToHistory(item) {
    if (!history.groups.length) {
      const name = prompt('Сохранить кромку в новую группу?\nНазвание группы (например, «ЛДСП»):', 'ЛДСП');
      if (!name || !name.trim()) return;
      addToHistory(history, name.trim(), item);
      renderHistory();
      return;
    }
    // показать диалог выбора группы
    const dlg = document.createElement('div');
    dlg.className = 'edge-hist-pick';
    dlg.innerHTML =
      '<div class="matbox" style="max-width:360px">' +
      '<div class="mathead"><span>Сохранить в группу</span><button class="matx">×</button></div>' +
      '<div style="padding:12px">' +
      '<div style="margin-bottom:8px">Кромка: <b>' + escapeHtml(item.mat) + '</b> ' + item.thick + '×' + item.width + '</div>' +
      '<select class="edge-grp-sel" style="width:100%;margin-bottom:8px"></select>' +
      '<div style="display:flex;gap:8px">' +
      '<input class="edge-new-grp" placeholder="или новая группа…" style="flex:1"/>' +
      '<button class="edge-ok">OK</button>' +
      '</div></div></div>';
    document.body.appendChild(dlg);
    const sel = dlg.querySelector('.edge-grp-sel');
    for (const g of history.groups) {
      const o = document.createElement('option');
      o.value = g.name;
      o.textContent = g.name;
      sel.appendChild(o);
    }
    const close = () => dlg.remove();
    dlg.querySelector('.matx').onclick = close;
    dlg.addEventListener('pointerdown', e => { if (e.target === dlg) close(); });
    dlg.querySelector('.edge-ok').onclick = () => {
      const newName = dlg.querySelector('.edge-new-grp').value.trim();
      const groupName = newName || sel.value;
      if (!groupName) { close(); return; }
      addToHistory(history, groupName, item);
      close();
      renderHistory();
    };
  }

  apply.addEventListener('click', () => {
    const opts = {
      mode: st.mode,
      scope: st.scope,
      mat: st.mat,
      matArt: st.matArt,
      sign: st.sign,
      thick: Number(st.thick),
      width: Number(st.width),
      allow: Number(st.allow) || 0,
      clip: !!st.clip,
      over: Number(st.over) || 0,
      from: st.from
    };
    saveLastParams(st);
    closeEdgeEditor();
    api.applyEdges(nodes, opts);
  });

  render();
}

function unitNote(text) {
  const s = document.createElement('div');
  s.className = 'matempty';
  s.textContent = 'толщина и ширина кромки — в мм (БАЗИС: 0.4 / 1 / 2 мм, полоса 19 мм)';
  return s;
}

function escapeHtml(s) {
  return String(s).split('&').join('&amp;').split('<').join('&lt;');
}

export function closeEdgeEditor() {
  if (unpushModal) { unpushModal(); unpushModal = null; }
  if (modal) { modal.remove(); modal = null; }
}
