// opseditor.js — редактор пазов и отверстий детали (тулбар «Редактирование» → «Пазы»).
//
// Слева — выделенные детали, справа — их обработки: пазы (ширина/глубина/смещение)
// и отверстия (Ø/глубина/X/Y). Правка идёт через api: главный модуль оборачивает
// её в запись истории и пересобирает BREP панели.

import { icon } from './ui/design/icons.js';
import { resizeCut, editHole } from './ops/edit.js';

let modal = null;

const esc = (s) => String(s == null ? '' : s).split('&').join('&amp;').split('<').join('&lt;').split('>').join('&gt;');

/**
 * @param {Array} nodes детали (n.panel)
 * @param {object} api {addCut, addHole, delCut, delHole, setCutSize, setHole}
 */
export function openOpsEditor(nodes, api) {
  nodes = (nodes || []).filter(n => n && n.panel);
  if (!nodes.length) { alert('Выбери деталь (детали)'); return; }
  closeOpsEditor();
  modal = document.createElement('div');
  modal.id = 'matmodal';
  modal.innerHTML =
    '<div class="matbox">' +
    '<div class="mathead"><span>Пазы и отверстия (' + nodes.length + ' дет.)</span>' +
    '<button class="matx" title="Закрыть" aria-label="Закрыть">' + icon('close', { size: 14 }) + '</button></div>' +
    '<div class="matmain"><div class="mattree"></div><div class="matlist"></div></div>' +
    '<div class="matfoot"><span class="matcur"></span>' +
    '<button class="mataddcut">+ паз</button><button class="mataddhole">+ отверстие</button></div>' +
    '</div>';
  document.body.appendChild(modal);

  const tree = modal.querySelector('.mattree');
  const list = modal.querySelector('.matlist');
  const cur = modal.querySelector('.matcur');
  let curIdx = 0;

  modal.querySelector('.matx').addEventListener('click', closeOpsEditor);
  modal.addEventListener('pointerdown', e => { if (e.target === modal) closeOpsEditor(); });
  modal.querySelector('.mataddcut').addEventListener('click', () => {
    api.addCut(nodes[curIdx]);
    render();
  });
  modal.querySelector('.mataddhole').addEventListener('click', () => {
    api.addHole(nodes[curIdx]);
    render();
  });

  function renderTree() {
    tree.innerHTML = '';
    nodes.forEach((n, i) => {
      const d = document.createElement('div');
      d.className = 'matnode' + (i === curIdx ? ' sel' : '');
      d.textContent = (n.artPos || '') + ' ' + (n.name || '');
      d.title = (n.artPos || '') + ' ' + (n.name || '');
      d.addEventListener('click', () => { curIdx = i; render(); });
      tree.appendChild(d);
    });
  }

  /** Числовое поле в строке: правка → api → перерисовка. */
  function numInput(val, onChange, title) {
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.step = '0.1';
    inp.value = (Math.round((Number(val) || 0) * 100) / 100);
    inp.title = title || '';
    inp.style.cssText = 'width:64px;background:var(--bv-bg-sunken);border:1px solid var(--bv-line-input);border-radius:var(--bv-r-sm);color:var(--bv-ink);padding:2px 5px;font-size:11px';
    inp.addEventListener('change', () => onChange(Number(inp.value)));
    return inp;
  }

  function delBtn(label, onClick) {
    const b = document.createElement('button');
    b.innerHTML = icon('close', { size: 13 });
    b.title = label;
    b.setAttribute('aria-label', label);
    b.style.cssText = 'background:none;border:none;color:var(--bv-ink-3);font-size:15px;cursor:pointer;padding:0 4px';
    b.addEventListener('click', onClick);
    return b;
  }

  function render() {
    renderTree();
    const n = nodes[curIdx];
    const p = n.panel;
    const th = Math.abs(p.thickness || 16);
    list.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'matwarn';
    head.style.cssText = 'color:var(--bv-ink-2);padding:6px 8px;font-size:11px';
    head.textContent = (n.artPos || '') + ' ' + (n.name || '') + ' · ' + (p.mat || '') + ' ' + p.thickness + ' мм';
    list.appendChild(head);

    const cuts = p.cuts || [];
    const holes = p.holes || [];
    const h1 = document.createElement('div');
    h1.className = 'matnode sel';
    h1.textContent = 'Пазы (' + cuts.length + ')';
    list.appendChild(h1);
    cuts.forEach((c, i) => {
      const row = document.createElement('div');
      row.className = 'matrow';
      row.style.gridTemplateColumns = '1fr 64px 64px 64px 20px';
      const nm = document.createElement('div');
      nm.className = 'matname';
      nm.textContent = (c.name || c.sign || ('Паз ' + (i + 1))) + (c.ptype ? ' [' + c.ptype + ']' : '');
      row.appendChild(nm);
      row.appendChild(numInput(c.w, v => { api.setCutSize(n, i, v, c.d); render(); }, 'Ширина паза'));
      row.appendChild(numInput(c.d, v => { api.setCutSize(n, i, c.w, v); render(); }, 'Глубина паза'));
      row.appendChild(numInput(c.off, v => { api.setCutOffset(n, i, v); render(); }, 'Смещение'));
      row.appendChild(delBtn('Удалить паз', () => { api.delCut(n, i); render(); }));
      list.appendChild(row);
    });

    const h2 = document.createElement('div');
    h2.className = 'matnode sel';
    h2.textContent = 'Отверстия (' + holes.length + ')';
    list.appendChild(h2);
    holes.forEach((h, i) => {
      const row = document.createElement('div');
      row.className = 'matrow';
      row.style.gridTemplateColumns = '1fr 64px 64px 64px 64px 20px';
      const nm = document.createElement('div');
      nm.className = 'matname';
      nm.textContent = '#' + (i + 1) + (h.fast != null ? ' (крепёж ' + h.fast + ')' : '') + (h.mode ? ' · ' + (h.mode === 1 ? 'сквозное' : 'глухое') : '');
      row.appendChild(nm);
      row.appendChild(numInput(h.d, v => { api.setHole(n, i, { dia: v }); render(); }, 'Ø'));
      row.appendChild(numInput(h.depth, v => { api.setHole(n, i, { depth: v }); render(); }, 'Глубина'));
      row.appendChild(numInput(h.x, v => { api.setHole(n, i, { x: v }); render(); }, 'X'));
      row.appendChild(numInput(h.y, v => { api.setHole(n, i, { y: v }); render(); }, 'Y'));
      row.appendChild(delBtn('Удалить отверстие', () => { api.delHole(n, i); render(); }));
      list.appendChild(row);
    });

    cur.textContent = 'пазов ' + cuts.length + ' · отверстий ' + holes.length + ' · толщина ' + th + ' мм';
  }

  render();
}

/** Перестроить профиль паза под новую ширину/глубину (для api.setCutSize). */
export function applyCutSize(cut, thk, w, d) {
  return resizeCut(cut, thk, w, d);
}

/** Правка отверстия (для api.setHole). */
export function applyHoleEdit(h, thk, opts) {
  return editHole(h, thk, opts);
}

export function closeOpsEditor() {
  if (modal) { modal.remove(); modal = null; }
}
