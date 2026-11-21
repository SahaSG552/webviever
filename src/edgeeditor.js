// edgeeditor.js — ПАКЕТНОЕ РЕДАКТИРОВАНИЕ КРОМОК (облицовки) деталей.
//
// Кромка принадлежит грани детали (наружный периметр или вырез) и ребру этой
// грани (БАЗИС: <butt elem cutIndex/>). Окно даёт три действия (БАЗИС §9.2
// «Замена облицовки» + назначение на рёбра):
//   • назначить кромку на рёбра выбранных граней (все / только периметр /
//     только вырезы);
//   • заменить облицовку у кромок (по текущему материалу или у всех);
//   • снять кромки.
// Материал/толщина/ширина — как в БАЗИС: кромка 0.4 / 1 / 2 мм, полоса 19 мм.

import { icon } from './ui/design/icons.js';
import { edgeGroups, assignButtsTo, replaceButts, clearButts, buttMaterials } from './sketch/edgeops.js';
import { edgeLen } from './sketch/edgeband.js';
import { closeMatEditor } from './mateditor.js';

let modal = null;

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
  modal = document.createElement('div');
  modal.id = 'matmodal';
  modal.innerHTML =
    '<div class="matbox">' +
    '<div class="mathead"><span>Кромки (' + nodes.length + ' пн.)</span><button class="matx" title="Закрыть" aria-label="Закрыть">' + icon('close', { size: 14 }) + '</button></div>' +
    '<div class="matmain"><div class="mattree"></div><div class="matlist"></div></div>' +
    '<div class="matwarn"></div>' +
    '<div class="matfoot"><span class="matcur"></span><button class="matapply" disabled>Применить</button></div>' +
    '</div>';
  document.body.appendChild(modal);
  modal.querySelector('.matx').addEventListener('click', closeEdgeEditor);
  modal.addEventListener('pointerdown', e => { if (e.target === modal) closeEdgeEditor(); });

  const tree = modal.querySelector('.mattree');
  const form = modal.querySelector('.matlist');
  const warn = modal.querySelector('.matwarn');
  const apply = modal.querySelector('.matapply');
  const cur = modal.querySelector('.matcur');

  const mats = [...new Set(nodes.flatMap(n => buttMaterials(n.panel)))].sort();
  const st = { mode: 'assign', scope: 'all', mat: mats[0] || 'Кромка 1×19', thick: '1', width: '19', from: '', sample: '' };

  /* --- список деталей --- */
  tree.innerHTML = '';
  for (const n of nodes) {
    const p = n.panel;
    const butts = p.butts || [];
    const groups = edgeGroups(p);
    const d = document.createElement('div');
    d.className = 'matnode';
    d.textContent = (n.artPos || n.name || 'деталь') + ' · кромок ' + butts.length
      + ' · граней ' + groups.length;
    d.title = butts.map(b => (b.mat || '') + ' ' + (b.thick || '') + '×' + (b.width || '')).join('; ');
    tree.appendChild(d);
  }

  /* --- форма --- */
  const rowEl = (label, node) => {
    const r = document.createElement('div');
    r.className = 'matrow';
    const l = document.createElement('span');
    l.textContent = label;
    r.appendChild(l);
    r.appendChild(node);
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
  const matIn = mkInput(st.mat, v => { st.mat = v; render(); });
  const thickSel = mkSelect(THICKS.map(t => [t, t + ' мм']), st.thick, v => { st.thick = v; render(); });
  const widthIn = mkInput(st.width, v => { st.width = v; render(); }, 'number');
  const fromSel = mkSelect([['', 'все кромки'], ...mats.map(m => [m, m])], st.from, v => { st.from = v; render(); });
  const sampleSel = mkSelect([['', '— нет —'], ...mats.map(m => [m, m])], st.sample, v => {
    st.sample = v;
    if (!v) return;
    for (const n of nodes) {
      const b = (n.panel.butts || []).find(x => String(x.mat || '') === v);
      if (!b) continue;
      st.mat = b.mat || st.mat;
      st.thick = String(b.thick || st.thick);
      st.width = String(b.width || st.width);
      break;
    }
    render();
  });

  const dl = document.createElement('datalist');
  dl.id = 'edgemats';
  for (const m of mats) { const o = document.createElement('option'); o.value = m; dl.appendChild(o); }
  matIn.setAttribute('list', 'edgemats');
  form.appendChild(dl);

  const render = () => {
    form.innerHTML = '';
    form.appendChild(dl);
    form.appendChild(rowEl('Действие', modeSel));
    if (st.mode === 'assign') form.appendChild(rowEl('Грани', scopeSel));
    if (st.mode === 'assign' || st.mode === 'replace') {
      form.appendChild(rowEl('Материал', matIn));
      form.appendChild(rowEl('Толщина', thickSel));
      form.appendChild(rowEl('Ширина', widthIn));
      form.appendChild(unitNote('мм'));
      if (mats.length) form.appendChild(rowEl('Образец', sampleSel));
    }
    if (st.mode === 'replace') form.appendChild(rowEl('У кромок с материалом', fromSel));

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
    // предупреждение: кромка тоньше панели
    const thin = [];
    for (const n of nodes) {
      const t = Number(n.panel.thickness) || 0;
      for (const b of (n.panel.butts || [])) {
        if (st.mode !== 'clear' && t && Number(b.thick) < t - 0.01) {
          thin.push((n.artPos || n.name || '?') + ' эл.' + b.elem + ': кромка ' + b.thick + ' мм < панели ' + t + ' мм');
          break;
        }
      }
    }
    if (thin.length) lines.push('! Кромка тоньше панели: ' + thin.slice(0, 4).join('; '));
    warn.innerHTML = lines.slice(0, 24).map(escapeHtml).join('<br>');
    cur.textContent = 'Деталей: ' + nodes.length;
    apply.disabled = false;
  };

  apply.addEventListener('click', () => {
    const opts = {
      mode: st.mode,
      scope: st.scope,
      mat: st.mat,
      thick: Number(st.thick),
      width: Number(st.width),
      from: st.from
    };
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
  if (modal) { modal.remove(); modal = null; }
}
