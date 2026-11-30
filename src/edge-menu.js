// src/edge-menu.js — контекстное меню кромки (ПКМ по торцу детали в 3D).
//
// Флоу (как в БАЗИС «Облицовка кромки», research/bazis-refs/edges.md):
// ПКМ по торцу → меню с наименованием текущей кромки / «Без кромки»,
// правкой параметров (толщина / припуск с величиной / подрез) и командами
// Заменить / Удалить (область: только эта кромка или все кромки детали).
// Выбор материала — база материалов в режиме кромки (openMaterialPicker
// type 3, показаны только кромочные). При мультивыборе выделение не
// снимается: операции применяются ко всем выделенным деталям.
//
// Модуль без three.js: геометрия уже построена (edge-view), сюда приходят
// только данные узлов и api главного окна.

import { facesOfPanel } from './sketch/contours.js';
import { assignButtsTo, replaceButts, clearButts } from './sketch/edgeops.js';

const el = (tag, cls, text) => {
  const d = document.createElement(tag);
  if (cls) d.className = cls;
  if (text != null) d.textContent = text;
  return d;
};

/** butt-запись полосы под курсором (или null — торец без кромки). */
function buttAt(panel, edge) {
  if (!edge || edge.missing) return null;
  const ci = edge.cutIndex == null ? -1 : Number(edge.cutIndex);
  return (panel.butts || []).find(b =>
    Number(b.elem) === Number(edge.elem) &&
    Number(b.cutIndex == null ? -1 : b.cutIndex) === ci) || null;
}

/** cutIndex элемента контура по грани (для назначения на торец без кромки). */
function cutIndexOfElem(panel, elem) {
  for (const f of facesOfPanel(panel)) {
    if ((f.idx || []).some(i => Number(i) === Number(elem))) return f.cutIndex;
  }
  return -1;
}

/**
 * Открыть меню кромки.
 * @param {object} opts
 * @param {number} opts.x opts.y — экранная точка меню
 * @param {object|null} opts.edge — userData.edge полосы под курсором
 * @param {Array<object>} opts.nodes — узлы-детали (первый — под курсором)
 * @param {object} opts.api { pickEdgeMaterial, histOp, refreshNodeEdges, setStats }
 */
export function openEdgeMenu({ x, y, edge, nodes, api }) {
  const old = document.getElementById('vmenu');
  if (old) old.remove();
  const m = el('div');
  m.id = 'vmenu';
  m.classList.add('bv-edge-menu');
  m.style.left = Math.min(x, window.innerWidth - 290) + 'px';
  m.style.top = Math.min(y, window.innerHeight - 300) + 'px';
  document.body.appendChild(m);

  const close = () => { m.remove(); document.removeEventListener('click', hide, true); document.removeEventListener('keydown', onKey, true); };
  const hide = (ev) => { if (!m.contains(ev.target)) close(); };
  const onKey = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); close(); } };

  const node0 = nodes[0];
  const panel0 = node0 && node0.panel;
  const clicked = buttAt(panel0, edge);
  const multi = nodes.length > 1;

  // ── заголовок ──────────────────────────────────────────────────────────
  const head = el('div', 'tmenu-note tmenu-head');
  if (clicked) {
    const dims = [clicked.thick, clicked.width].filter(v => Number(v) > 0).join('×');
    head.textContent = 'Кромка: ' + (clicked.mat || '—') + (dims ? ` (${dims})` : '');
  } else {
    head.textContent = 'Без кромки';
  }
  m.appendChild(head);
  const sub = el('div', 'tmenu-note tmenu-sub',
    multi ? `Выделено деталей: ${nodes.length}` : (node0 && node0.name) || '');
  m.appendChild(sub);

  // ── область применения ────────────────────────────────────────────────
  let scope = 'one';   // 'one' | 'all'
  const scopeRow = el('div', 'tmenu-scope');
  const mkScope = (val, label) => {
    const b = el('button', 'tmenu-scope-btn', label);
    b.addEventListener('click', () => {
      scope = val;
      scopeRow.querySelectorAll('.tmenu-scope-btn').forEach(x => x.classList.remove('is-active'));
      b.classList.add('is-active');
      syncParamInputs();
    });
    scopeRow.appendChild(b);
    return b;
  };
  mkScope('one', multi ? 'Эта кромка' : 'Только эта');
  mkScope('all', multi ? 'Все кромки выделенных' : 'Все кромки детали');
  m.appendChild(scopeRow);

  // ── параметры кромки ──────────────────────────────────────────────────
  const paramsBox = el('div', 'tmenu-params');
  const inThick = el('input', 'tmenu-input');
  inThick.type = 'number'; inThick.min = '0'; inThick.step = '0.5'; inThick.title = 'Толщина кромки, мм';
  const chkAllow = el('input'); chkAllow.type = 'checkbox'; chkAllow.title = 'Припуск на прифуговку';
  const inAllow = el('input', 'tmenu-input tmenu-input-sm');
  inAllow.type = 'number'; inAllow.min = '0'; inAllow.step = '0.5'; inAllow.title = 'Величина припуска, мм';
  const chkClip = el('input'); chkClip.type = 'checkbox'; chkClip.title = 'Подрезать деталь на толщину кромки';

  const paramRow = (label, ...kids) => {
    const r = el('div', 'tmenu-row');
    const l = el('span', 'tmenu-label', label);
    r.appendChild(l);
    for (const k of kids) r.appendChild(k);
    return r;
  };
  paramsBox.appendChild(paramRow('Толщина', inThick, el('span', 'tmenu-unit', 'мм')));
  paramsBox.appendChild(paramRow('Припуск', chkAllow, inAllow, el('span', 'tmenu-unit', 'мм')));
  paramsBox.appendChild(paramRow('Подрез', chkClip));
  m.appendChild(paramsBox);

  const allButts = () => nodes.flatMap(n => (n.panel && n.panel.butts) || []);
  const sampleButt = () => clicked || allButts()[0] || null;

  const syncParamInputs = () => {
    const b = scope === 'one' ? clicked : sampleButt();
    const has = scope === 'all' ? allButts().length > 0 : !!b;
    paramsBox.style.display = has ? '' : 'none';
    if (has) {
      inThick.value = Number(b && b.thick) || 0;
      chkAllow.checked = Number(b && b.allow) > 0;
      inAllow.value = chkAllow.checked ? Number(b.allow) : 1;
      inAllow.disabled = !chkAllow.checked;
      chkClip.checked = !!(b && (b.clip === 1 || b.clip === '1' || b.clip === true));
    }
  };
  chkAllow.addEventListener('change', () => { inAllow.disabled = !chkAllow.checked; });
  scopeRow.querySelector('.tmenu-scope-btn').classList.add('is-active');
  syncParamInputs();

  // ── операции (одна запись истории на команду) ─────────────────────────
  const targetsOf = (node) => {
    // 'one' — кромка под курсором; в остальных узлах мультивыбора — та же
    // грань/ребро по cutIndex+elem, если есть, иначе ничего
    const b = buttAt(node.panel, edge);
    return b ? [{ elem: b.elem, cutIndex: b.cutIndex == null ? -1 : Number(b.cutIndex) }] : [];
  };
  const allTargets = (node) => {
    // все кромки узла — как пары (elem, cutIndex)
    return [...new Set((node.panel.butts || []).map(b =>
      Number(b.elem) + '/' + Number(b.cutIndex == null ? -1 : b.cutIndex)))]
      .map(k => { const [elem, ci] = k.split('/').map(Number); return { elem, cutIndex: ci }; });
  };

  const commit = (label, mutate) => {
    const snaps = nodes.map(n => ({ n, before: JSON.stringify(n.panel.butts || []) }));
    close();
    api.histOp(label, async () => {
      for (const s of snaps) { mutate(s.n); api.refreshNodeEdges(s.n); }
      api.setStats(label);
    }, async () => {
      for (const s of snaps) { s.n.panel.butts = JSON.parse(s.before); api.refreshNodeEdges(s.n); }
    });
  };

  const applyParams = () => {
    const thick = parseFloat(inThick.value);
    const allow = chkAllow.checked ? (parseFloat(inAllow.value) || 0) : 0;
    const clip = chkClip.checked ? 1 : 0;
    commit('Кромка: параметры (' + (scope === 'one' ? 'одна' : 'все') + ')', (n) => {
      const keys = scope === 'one'
        ? new Set(targetsOf(n).map(t => t.elem + '/' + (t.cutIndex == null ? -1 : t.cutIndex)))
        : null;
      for (const b of (n.panel.butts || [])) {
        if (keys && !keys.has(Number(b.elem) + '/' + Number(b.cutIndex == null ? -1 : b.cutIndex))) continue;
        if (thick > 0) b.thick = thick;
        b.allow = allow;
        b.clip = clip;
      }
    });
  };

  const replaceMaterial = (targetsAll) => {
    api.pickEdgeMaterial().then(item => {
      if (!item) return;
      const mat = {
        mat: item.Name || item.name || 'Кромка',
        matArt: item.Article || item.article || '',
        sign: item.Sign || item.Article || item.Name || '',
        thick: parseFloat(item.Thickness) || undefined,
        width: parseFloat(item.Width) || undefined,
      };
      commit('Кромка → ' + mat.mat, (n) => {
        if (targetsAll || scope === 'all') {
          replaceButts(n.panel, { mat: mat.mat, matArt: mat.matArt, sign: mat.sign, thick: mat.thick, width: mat.width });
        } else {
          const t = targetsOf(n)[0];
          if (!t) return;
          assignButtsTo(n.panel, [t], { ...mat, thick: mat.thick || 1, width: mat.width || 19 });
        }
      });
    }).catch(() => {});
  };

  const assignNew = (allElems) => {
    api.pickEdgeMaterial().then(item => {
      if (!item) return;
      const mat = {
        mat: item.Name || item.name || 'Кромка',
        matArt: item.Article || item.article || '',
        sign: item.Sign || item.Article || item.Name || '',
        thick: parseFloat(item.Thickness) || 1,
        width: parseFloat(item.Width) > 0 ? parseFloat(item.Width) : 19,
      };
      commit('Кромка: назначить → ' + mat.mat, (n) => {
        let targets;
        if (allElems || scope === 'all') {
          // все элементы контура → cutIndex по грани (наружный/вырез)
          targets = facesOfPanel(n.panel).flatMap(f =>
            (f.idx || []).map(i => ({ elem: i, cutIndex: f.cutIndex })));
        } else {
          const ei = edge && Number.isFinite(Number(edge.elem)) ? Number(edge.elem) : null;
          if (ei == null) return;
          targets = [{ elem: ei, cutIndex: cutIndexOfElem(n.panel, ei) }];
        }
        assignButtsTo(n.panel, targets, mat);
      });
    }).catch(() => {});
  };

  const removeEdges = () => {
    const n1 = scope === 'one' ? nodes.filter(n => targetsOf(n).length) : nodes;
    if (!n1.length) { api.setStats('На этих торцах кромки нет'); return; }
    commit('Кромка: удалить (' + (scope === 'one' ? 'одна' : 'все') + ')', (n) => {
      if (scope === 'all') clearButts(n.panel);
      else {
        const keys = new Set(targetsOf(n).map(t => Number(t.elem) + '/' + Number(t.cutIndex == null ? -1 : t.cutIndex)));
        n.panel.butts = (n.panel.butts || []).filter(b =>
          !keys.has(Number(b.elem) + '/' + Number(b.cutIndex == null ? -1 : b.cutIndex)));
      }
    });
  };

  // ── кнопки ────────────────────────────────────────────────────────────
  const btn = (label, fn, cls) => {
    const d = el('div', 'tmenu-item' + (cls ? ' ' + cls : ''), label);
    d.addEventListener('click', (ev) => { ev.stopPropagation(); fn(); });
    m.appendChild(d);
  };
  const hasButts = allButts().length > 0;
  const applyBtn = el('button', 'tmenu-apply', 'Применить параметры');
  applyBtn.addEventListener('click', (ev) => { ev.stopPropagation(); applyParams(); });
  paramsBox.appendChild(applyBtn);

  if (clicked || edge && !edge.missing) {
    btn('Заменить материал…', () => replaceMaterial(false));
    if (multi && hasButts) btn('Заменить у всех выделенных…', () => replaceMaterial(true));
    btn('Удалить кромку', () => removeEdges());
  } else {
    btn('Назначить материал…', () => assignNew(false));
    btn('На все торцы детали…', () => assignNew(true));
  }

  document.addEventListener('click', hide, true);
  document.addEventListener('keydown', onKey, true);
  return m;
}
