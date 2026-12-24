// mateditor.js — окно замены материала (листовые из БД) + правка-всем при мультивыборе.
// Правила смены толщины (БАЗИС-практика): толщина детали = толщине листа; кромки должны
// покрывать новую толщину; глубинные обработки от противоположной пласти пересчитываются;
// сквозные сохраняются. BREP панели пересобирается, всё — одной записью истории.
import { icon } from './ui/design/icons.js';
import { createTree } from './ui/tree.js';
import { loadMaterials, searchSheets, thickList, rowGet, tcolorCss, groupTree, TYPENAMES } from './materials.js';
import { loadMaterialMap, resolveMaterial } from './mattex.js';
import { pushModal } from './ui/modals.js';

let modal = null;
let unpushModal = null;

export function openMatEditor(nodes, api, options = {}) {
  nodes = (nodes || []).filter(n => n && n.panel);
  if (!nodes.length) { alert('Выбери панель (панели)'); return; }
  closeMatEditor();
  modal = document.createElement('div');
  modal.id = 'matmodal';
  modal.innerHTML =
    '<div class="matbox">' +
    '<div class="mathead"><span>' + (options.title || ('Замена материала (' + nodes.length + ' пн.)')) + '</span><button class="matx" title="Закрыть" aria-label="Закрыть">' + icon('close', { size: 14 }) + '</button></div>' +
    '<div class="mattools"><input id="matq" placeholder="Поиск: имя или артикул…"/><select id="matth"><option value="">толщина…</option></select></div>' +
    '<div class="matmain"><div class="mattree"></div><div class="matsplitter"></div><div class="matlist"></div></div>' +
    '<div class="matwarn"></div>' +
    '<div class="matfoot"><label class="matall"><input type="checkbox" id="matall"/> во всём изделии <span id="matalln"></span></label>' +
    '<span class="matcur"></span><button class="matapply" disabled>Применить</button></div>' +
    '</div>';
  document.body.appendChild(modal);
  unpushModal = pushModal(closeMatEditor);
  modal.querySelector('.matx').addEventListener('click', closeMatEditor);
  modal.addEventListener('pointerdown', e => { if (e.target === modal) closeMatEditor(); });
  const q = modal.querySelector('#matq'), th = modal.querySelector('#matth');
  const list = modal.querySelector('.matlist'), warn = modal.querySelector('.matwarn');
  const apply = modal.querySelector('.matapply'), cur = modal.querySelector('.matcur');
  const tree = modal.querySelector('.mattree');
  const splitter = modal.querySelector('.matsplitter');
  let db = null, map = null, picked = null;
  // typeFilter — фильтр по типу из options. По умолчанию '2' (листовые
  // материалы), как и было в selType до рефакторинга. Для «Выбор кромки»
  // передаётся type='3'.
  const typeFilter = options.type || '2';
  let selType = typeFilter, selGroup = '';
  let selGroupIds = new Set(); // все ID групп включая потомков выбранной
  let treeInstance = null;

  // Drag-ресайз колонки дерева
  if (splitter) {
    let startX = 0, startWidth = 0, dragging = false;
    splitter.addEventListener('pointerdown', (e) => {
      dragging = true;
      startX = e.clientX;
      startWidth = tree.offsetWidth;
      splitter.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    splitter.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const newWidth = Math.max(120, Math.min(400, startWidth + e.clientX - startX));
      tree.style.width = newWidth + 'px';
    });
    splitter.addEventListener('pointerup', (e) => {
      dragging = false;
      splitter.releasePointerCapture(e.pointerId);
    });
  }

  loadMaterials().then(d => {
    db = d;
    th.innerHTML = '<option value="">толщина…</option>' + thickList(db).map(t => '<option>' + t + '</option>').join('');
    buildTree();
    cur.textContent = 'Сейчас: ' + nodes.map(n => (n.artPos || n.name || '') + ' ' + (n.panel.mat || '') + ' ' + (n.panel.thickness || '')).slice(0, 3).join(' · ') + (nodes.length > 3 ? ' (+' + (nodes.length - 3) + ')' : '');
    render();
  }).catch(() => { list.innerHTML = '<div class="matempty">БД не загрузилась: public/db/materials.json</div>'; });
  loadMaterialMap().then(m => { map = m; render(); }).catch(() => {});

  const buildTree = () => {
    if (!db) return;
    const roots = groupTree(db);
    // Фильтруем узлы по типу — показываем только группы нужного типа
    // и их потомков, которые могут содержать материалы нужного типа.
    const matchesFilter = (n) => {
      if (!typeFilter) return true;
      if (n.type === typeFilter) return true;
      return (n.children || []).some(matchesFilter);
    };
    const filterNodes = (list) => {
      const result = [];
      for (const n of list) {
        if (!matchesFilter(n)) continue;
        const filtered = { ...n, children: filterNodes(n.children || []) };
        result.push(filtered);
      }
      return result;
    };
    const filteredRoots = filterNodes(roots);

    // Собираем все ID групп включая потомков (для показа материалов из подгрупп)
    const collectGroupIds = (node, ids) => {
      ids.add(String(node.id));
      for (const child of (node.children || [])) collectGroupIds(child, ids);
    };

    // Строим узлы для единого компонента дерева
    const allNode = {
      id: '__all__',
      name: 'Все материалы',
      icon: 'material',
      children: [],
    };
    const nodes = typeFilter ? filteredRoots : [allNode, ...filteredRoots];

    if (treeInstance) {
      treeInstance.refresh();
    } else {
      treeInstance = createTree({
        container: tree,
        scope: 'mateditor-' + typeFilter,
        nodes,
        selectedId: selGroup || (selType === '' && selGroup === '' ? '__all__' : null),
        onSelect: (node) => {
          if (node.id === '__all__') {
            selType = ''; selGroup = ''; selGroupIds = new Set();
          } else {
            selGroup = node.id;
            selType = node.type || typeFilter;
            // Собираем ID выбранной группы и всех её потомков
            selGroupIds = new Set();
            collectGroupIds(node, selGroupIds);
          }
          render();
        },
      });
    }
    // Обновляем выбранный узел
    const selId = selGroup || (selType === '' && selGroup === '' ? '__all__' : null);
    if (selId && treeInstance) treeInstance.setSelected(selId);
    // Если группа уже выбрана — собираем ID потомков
    if (selGroup && selGroupIds.size === 0) {
      const findNode = (list, id) => {
        for (const n of list) {
          if (String(n.id) === String(id)) return n;
          const found = findNode(n.children || [], id);
          if (found) return found;
        }
        return null;
      };
      const node = findNode(filteredRoots, selGroup);
      if (node) collectGroupIds(node, selGroupIds);
    }
  };

  const render = () => {
    if (!db) return;
    // Фильтруем по всем ID групп (выбранная + потомки)
    let rows;
    if (selGroupIds.size > 0) {
      const s = (q.value || '').trim().toLowerCase();
      rows = db.rows.filter(r => {
        if (r.length <= Math.max(...Object.values(db.F))) return false;
        const gid = String(r[db.F.ID_GRM] || '');
        if (!selGroupIds.has(gid)) return false;
        if (selType && r[db.F.GROUP_TYPE] !== selType) return false;
        if (th.value && selType === '2' && r[db.F.THICKNESS] !== th.value) return false;
        if (!s) return true;
        return (r[db.F.NAME] || '').toLowerCase().includes(s) || (r[db.F.ARTICLE] || '').toLowerCase().includes(s);
      }).slice(0, 200);
    } else {
      rows = searchSheets(db, q.value, th.value, selType, selGroup);
    }
    list.innerHTML = '';
    if (!rows.length) { list.innerHTML = '<div class="matempty">Ничего не найдено</div>'; return; }
    for (const r of rows) {
      const d = document.createElement('div');
      d.className = 'matrow' + (picked === r ? ' sel' : '');
      const col = tcolorCss(rowGet(db, r, 'COLOR'));
      d.innerHTML = '<span class="csw"></span><span class="matname"></span><span class="matart"></span><span class="matth"></span>';
      const sw = d.querySelector('.csw');
      const tex = map ? resolveMaterial(map, rowGet(db, r, 'NAME')) : null;
      if (tex && tex.url) { sw.style.backgroundImage = 'url("' + tex.url + '")'; sw.style.backgroundSize = 'cover'; }
      else sw.style.background = col;
      d.querySelector('.matname').textContent = rowGet(db, r, 'NAME') || '';
      d.querySelector('.matart').textContent = rowGet(db, r, 'ARTICLE') || '';
      d.querySelector('.matth').textContent = rowGet(db, r, 'THICKNESS') || '';
      d.title = (rowGet(db, r, 'NAME') || '') + ' · ' + (rowGet(db, r, 'ARTICLE') || '');
      d.addEventListener('click', () => { picked = r; apply.disabled = false; render(); showWarn(); });
      list.appendChild(d);
    }
  };
  const showWarn = () => {
    if (!picked || !db) { warn.innerHTML = ''; return; }
    const nt = parseFloat(rowGet(db, picked, 'THICKNESS')) || 0;
    const lines = [];
    const diff = nodes.filter(n => Math.abs((parseFloat(n.panel.thickness) || 0) - nt) > 0.01);
    if (diff.length) {
      lines.push('Толщина изменится у ' + diff.length + ' пн.: ' + diff.slice(0, 4).map(n => (n.artPos || n.name || '') + ' ' + (n.panel.thickness || '?') + '→' + (rowGet(db, picked, 'THICKNESS') || '?')).join(', '));
      lines.push('Правила: толщина детали = толщине листа; кромки должны покрывать новую толщину; обработки от противоположной пласти пересчитаются; сквозные сохранятся.');
      for (const n of diff.slice(0, 6)) {
        for (const b of (n.panel.butts || [])) {
          if (b.thick && parseFloat(b.thick) < nt - 0.01) { lines.push('! Кромка ' + (n.artPos || n.name || '') + ' эл.' + (b.elem || '?') + ' (' + b.thick + ') тоньше панели (' + nt + ')'); break; }
        }
      }
      // предпросмотр миграции обработок (dry-run, без мутации)
      if (api.migratePreview) {
        const seen = new Set();
        for (const n of diff.slice(0, 4)) {
          for (const s of api.migratePreview(n.panel, parseFloat(n.panel.thickness) || 0, nt)) {
            if (!seen.has(s)) { seen.add(s); lines.push('↳ ' + s); }
          }
        }
      }
      // предпросмотр смежных деталей (наезжают при утолщении / отстают при утоньшении)
      if (api.neighborsPreview) {
        const seenN = new Set();
        for (const n of diff.slice(0, 4)) {
          for (const s of api.neighborsPreview(n, parseFloat(n.panel.thickness) || 0, nt)) {
            if (!seenN.has(s)) { seenN.add(s); lines.push('↔ ' + s); }
          }
        }
      }
    } else lines.push('Толщина совпадает — меняются только наименование/артикул/цвет.');
    lines.push('BREP пересоберётся у ' + nodes.length + ' пн. одной записью истории.');
    warn.innerHTML = lines.map(escapeHtml).join('<br>');
  };
  q.addEventListener('input', render);
  th.addEventListener('change', render);
  // «во всём изделии»: сколько ещё деталей модели с тем же материалом
  const allChk = modal.querySelector('#matall'), allN = modal.querySelector('#matalln');
  if (api.panelsByMat) {
    const oldMats = new Set(nodes.map(n => n.panel && n.panel.mat).filter(Boolean));
    const selSet = new Set(nodes);
    let extra = 0;
    for (const m of oldMats) for (const p of api.panelsByMat(m)) if (!selSet.has(p)) extra++;
    if (extra > 0) allN.textContent = '(ещё ' + extra + ' дет.)';
    else allChk.closest('.matall').style.display = 'none';
  } else allChk.closest('.matall').style.display = 'none';
  apply.addEventListener('click', () => {
    if (picked && db) { api.applyMaterial(nodes, picked, db, { expand: allChk.checked }); closeMatEditor(); }
  });
  setTimeout(() => q.focus(), 50);
}
function escapeHtml(s) { return String(s).split('&').join('&amp;').split('<').join('&lt;'); }
export function closeMatEditor() {
  if (unpushModal) { unpushModal(); unpushModal = null; }
  if (modal) { modal.remove(); modal = null; }
}

/**
 * Выбор одной строки материала/кромки для панели свойств скрипта.
 * Возвращает объект в форме `PropertyItem.Value` либо null.
 */
export function openMaterialPicker({ type = '2', title = 'Выбор материала', initial = null } = {}) {
  return new Promise((resolve) => {
    const fake = { panel: { thickness: initial && initial.Thickness }, name: '', artPos: '', uid: '' };
    let done = false;
    const finish = (val) => { if (done) return; done = true; closeMatEditor(); resolve(val); };
    openMatEditor([fake], {
      migratePreview: () => [],
      applyMaterial(nodes, picked, db) {
        const name = rowGet(db, picked, 'NAME') || '';
        const article = rowGet(db, picked, 'ARTICLE') || '';
        const thickness = parseFloat(rowGet(db, picked, 'THICKNESS')) || 0;
        if (type === '3') {
          const width = parseFloat(rowGet(db, picked, 'WIDTH')) || 19;
          const sign = rowGet(db, picked, 'EDGE_LABEL') || '';
          const tape = rowGet(db, picked, 'ISTAPE') === '1';
          finish({ Name: name, Article: article, Thickness: thickness, Width: width, Tape: tape ? 'Y' : 'N', Sign: sign, Clip: 1 });
        } else {
          finish({ Name: name, Article: article, Thickness: thickness, Width: -1 });
        }
      },
    }, { type, title });
    // Закрытие крестиком/фоном не вызывает applyMaterial — ловим исчезновение окна.
    const wait = setInterval(() => {
      if (!modal) { clearInterval(wait); finish(null); }
    }, 120);
    if (typeof wait.unref === 'function') wait.unref();
  });
}
