import { icon } from '../../ui/design/icons.js';
import * as M from '../model.js';
import { sideState, cutSide } from '../../ops/side.js';
import { openMaterialPicker } from '../../mateditor.js';

/**
 * Боковые панели редактора скетча: операции, кромки, детали, константы.
 * Каждая панель — функция, получающая коробку и контекст режима.
 */

const ENTITY_NAME = {
  line: 'Отрезок', polyline: 'Ломаная', arc: 'Дуга', circle: 'Окружность',
  ellipse: 'Эллипс', spline: 'Сплайн', rect: 'Прямоугольник'
};

function row(label, onClick) {
  const r = document.createElement('div');
  r.className = 'rcad-panel-row';
  const s = document.createElement('span');
  s.textContent = label;
  if (onClick) { s.style.cursor = 'pointer'; s.onclick = onClick; }
  r.appendChild(s);
  return r;
}

function numberInput(value, onChange, { step = '0.5', readOnly = false, title = '', className = '' } = {}) {
  const inp = document.createElement('input');
  inp.type = readOnly ? 'text' : 'number';
  if (!readOnly) inp.step = step;
  inp.value = value;
  inp.readOnly = readOnly;
  if (title) inp.title = title;
  if (className) inp.className = className;
  inp.onchange = () => onChange(Number(inp.value));
  return inp;
}

function heading(text) {
  const h = document.createElement('h4');
  h.textContent = text;
  return h;
}

function subHeading(text) {
  const h = document.createElement('h5');
  h.className = 'rcad-subhead';
  h.textContent = text;
  return h;
}

function unit(text) {
  const s = document.createElement('span');
  s.className = 'rcad-ops-unit';
  s.textContent = text;
  return s;
}

function empty(text) {
  const d = document.createElement('div');
  d.className = 'rcad-panel-empty';
  d.textContent = text;
  return d;
}

function button(label, title, onClick, cls) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'rcad-mini-btn' + (cls ? ' ' + cls : '');
  if (label === '×' || label === '✕') {
    b.innerHTML = icon('close', { size: 12 });
    b.setAttribute('aria-label', title || 'Удалить');
  } else b.textContent = label;
  if (title) b.title = title;
  b.onclick = onClick;
  return b;
}

function badge(text, title, cls) {
  const s = document.createElement('span');
  s.className = 'rcad-badge' + (cls ? ' ' + cls : '');
  s.textContent = text;
  if (title) s.title = title;
  return s;
}

/** Подпись-поле в строке панели (span — чтобы работали стили .rcad-panel-row). */
function label(text) {
  const s = document.createElement('span');
  s.textContent = text;
  return s;
}

const fmt = v => (v == null || !isFinite(v) ? '—' : String(+v.toFixed(1)));

/* ===================== таблица отверстий (БАЗИС) ===================== */

/**
 * Панель «Операции»: отверстия (таблица БАЗИС) и пазы (траектория + сечение).
 *
 * Таблица отверстий — по БАЗИС (Drawings.pdf §2.3.10): колонки
 * № / Ø / глубина / X / Y / тип; сортировка: сквозные → лицевые → обратные → торцевые;
 * у сквозного глубина не заполняется.
 */
export function buildOpsTable(box, ctx) {
  const { face, thick, sideName } = ctx;
  box.appendChild(heading('Операции: ' + (sideName(face) || face)));

  buildHoleTable(box, ctx);
  buildCutList(box, ctx);
}

/** Панель «Пазы» (отдельно от отверстий — как в панели-хабе редактирования). */
export function buildGapsPanel(box, ctx) {
  box.appendChild(heading('Пазы'));
  buildCutList(box, ctx);
}

/** Таблица отверстий: все отверстия панели, строки — в порядке БАЗИС. */
function buildHoleTable(box, ctx) {
  const rows = ctx.holeRows || [];
  box.appendChild(subHeading('Отверстия (' + rows.length + ')'));
  if (!rows.length) { box.appendChild(empty('нет отверстий')); return; }

  const table = document.createElement('table');
  table.className = 'rcad-table rcad-holes';
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  for (const [t, title] of [['№', 'номер'], ['Ø', 'диаметр'], ['Гл', 'глубина'], ['X', 'координата X'], ['Y', 'координата Y'], ['Тип', 'тип сверления']]) {
    const th = document.createElement('th');
    th.textContent = t;
    th.title = title;
    hr.appendChild(th);
  }
  thead.appendChild(hr);
  table.appendChild(thead);

  const tb = document.createElement('tbody');
  let lastType = null;
  for (const r of rows) {
    if (r.type !== lastType) {
      lastType = r.type;
      const gr = document.createElement('tr');
      gr.className = 'rcad-table-group';
      const td = document.createElement('td');
      td.colSpan = 6;
      td.textContent = r.title;
      gr.appendChild(td);
      tb.appendChild(gr);
    }
    // подзаголовок вида крепежа — «4отв Ø3×1» (как в БАЗИС)
    if (r.groupFirst && r.group) {
      const gr = document.createElement('tr');
      gr.className = 'rcad-table-subgroup';
      const td = document.createElement('td');
      td.colSpan = 6;
      td.textContent = r.group.label;
      td.title = 'группа отверстий одного вида крепежа — по ней строятся размерные цепочки';
      // клик по заголовку — выделить отверстия группы на чертеже
      const g = r.group;
      td.style.cursor = 'pointer';
      td.onclick = () => {
        const ids = [];
        for (const row of rows) {
          if (row.group !== g) continue;
          const e = ctx.holeEntity(row.i);
          if (e) ids.push(e.id);
        }
        ctx.setSelection(ids);
        ctx.draw();
      };
      gr.appendChild(td);
      tb.appendChild(gr);
    }
    tb.appendChild(holeRow(r, ctx));
  }
  table.appendChild(tb);
  box.appendChild(table);
}

function holeRow(r, ctx) {
  const tr = document.createElement('tr');
  /* ПРАВИЛО СТОРОНЫ (итерация A): своя/чужая сторона — по единому правилу
     (sideState). Чужая строка — только просмотр: полей ввода нет. */
  const onFace = sideState(r.ownSide, ctx.face).own;
  if (!onFace) tr.className = 'is-other';

  const tdN = document.createElement('td');
  tdN.className = 'rcad-td-num';
  tdN.textContent = String(r.n);
  tdN.title = 'выделить на чертеже';
  tdN.style.cursor = 'pointer';
  tdN.onclick = () => ctx.selectHole(r.i);
  tr.appendChild(tdN);

  const tdD = document.createElement('td');
  const ent = ctx.holeEntity(r.i);
  if (onFace && ent) {
    // в колонке Ø — диаметр (в скетче радиус)
    const inp = numberInput((ent.r * 2).toFixed(1), v => {
      if (v > 0) { ent.r = v / 2; ctx.applyHoleSize(r.i, v); }
    }, { step: '0.5', title: 'диаметр, мм', className: 'rcad-cell-in' });
    tdD.appendChild(inp);
  } else tdD.textContent = fmt(r.dia);
  tr.appendChild(tdD);

  const tdH = document.createElement('td');
  if (r.through) {
    tdH.appendChild(badge('скв', 'сквозное — глубина не задаётся', 'rcad-badge-through'));
  } else if (onFace) {
    const inp = numberInput(fmt(r.depth), v => {
      if (v > 0) ctx.editHole(r.i, { depth: v });
    }, { step: '0.5', title: 'глубина, мм', className: 'rcad-cell-in' });
    tdH.appendChild(inp);
  } else {
    tdH.textContent = fmt(r.depth);
  }
  tr.appendChild(tdH);

  const tdX = document.createElement('td');
  tdX.className = 'rcad-td-num';
  tdX.textContent = fmt(r.x);
  tr.appendChild(tdX);

  const tdY = document.createElement('td');
  tdY.className = 'rcad-td-num';
  tdY.textContent = fmt(r.y);
  tr.appendChild(tdY);

  const tdT = document.createElement('td');
  tdT.className = 'rcad-td-type';
  if (r.type === 'end') {
    tdT.appendChild(badge('торц', 'торцевое сверление — проекция прямоугольником', 'rcad-badge-end'));
  } else if (r.through) {
    tdT.appendChild(badge('скв', 'сквозное', 'rcad-badge-through'));
  } else if (!onFace) {
    tdT.appendChild(badge('др. сторона', 'операция на другой стороне — переключите сторону, чтобы править', 'rcad-badge-end'));
  } else {
    const b = button(r.label, 'сменить сторону сверления (лицевая ↔ обратная)',
      () => ctx.editHole(r.i, { flip: true }), 'rcad-badge-btn');
    tdT.appendChild(b);
  }
  tr.appendChild(tdT);
  return tr;
}

/* ===================== пазы: траектория и сечение ===================== */

function buildCutList(box, ctx) {
  const cuts = ctx.panel.cuts || [];
  box.appendChild(subHeading('Пазы (' + cuts.length + ')'));
  if (!cuts.length) { box.appendChild(empty('нет пазов')); return; }
  for (let i = 0; i < cuts.length; i++) {
    box.appendChild(cutBlock(i, ctx));
  }
}

function cutBlock(i, ctx) {
  const cut = (ctx.panel.cuts || [])[i];
  const info = ctx.grooveInfo(i);
  const blk = document.createElement('div');
  blk.className = 'rcad-cut';
  /* ПРАВИЛО СТОРОНЫ (итерация A): паз чужой стороны — только просмотр. */
  const own = sideState(cutSide(cut, ctx.thick), ctx.face).own;

  const head = document.createElement('div');
  head.className = 'rcad-cut-head';
  const title = document.createElement('span');
  title.className = 'rcad-cut-title';
  title.textContent = 'Паз ' + (i + 1) + (info.name ? ' · ' + info.name : '');
  title.style.cursor = 'pointer';
  title.onclick = () => ctx.selectCut(i);
  head.appendChild(title);
  head.appendChild(own
    ? badge(cut.front === 1 ? 'лиц.' : 'обр.', 'сторона паза: лицевая / обратная')
    : badge('др. сторона', 'паз на другой стороне — переключите сторону, чтобы править', 'rcad-badge-end'));
  blk.appendChild(head);

  // --- траектория: путь паза на пласти, правится на чертеже ---
  const traj = document.createElement('div');
  traj.className = 'rcad-cut-row';
  const tLbl = document.createElement('span');
  tLbl.textContent = 'Траектория';
  traj.appendChild(tLbl);
  const tVal = document.createElement('span');
  tVal.className = 'rcad-cut-val';
  tVal.textContent = info.hasTraj ? fmt(info.trajLen) + ' мм' : 'нет';
  tVal.title = 'длина пути паза по пласти';
  traj.appendChild(tVal);
  if (info.hasTraj) traj.appendChild(button('выделить', 'выделить траекторию на чертеже', () => ctx.selectCut(i)));
  blk.appendChild(traj);

  // --- сечение (профиль): правится в редакторе сечения (панель справа) ---
  const sec = document.createElement('div');
  sec.className = 'rcad-cut-row';
  const sLbl = document.createElement('span');
  sLbl.textContent = 'Сечение';
  sec.appendChild(sLbl);

  const ed = ctx.getCutEdit(i);
  let wIn = null, dIn = null;
  if (own) {
    wIn = numberInput(ed.w != null ? ed.w : fmt(info.w), v => ctx.setCutEdit(i, { w: v }), { title: 'ширина сечения, мм', className: 'rcad-cell-in' });
    dIn = numberInput(ed.d != null ? ed.d : fmt(info.d), v => ctx.setCutEdit(i, { d: v }), { title: 'глубина сечения, мм', className: 'rcad-cell-in' });
    sec.appendChild(wIn);
    sec.appendChild(dIn);
  } else {
    /* паз чужой стороны — сечение только для чтения */
    const wv = document.createElement('span');
    wv.className = 'rcad-cut-val';
    wv.textContent = fmt(ed.w != null ? ed.w : info.w);
    const dv = document.createElement('span');
    dv.className = 'rcad-cut-val';
    dv.textContent = fmt(ed.d != null ? ed.d : info.d);
    sec.appendChild(wv);
    sec.appendChild(dv);
  }
  blk.appendChild(sec);

  if (!info.hasTraj) {
    const note = document.createElement('div');
    note.className = 'rcad-panel-empty';
    note.textContent = 'траектории нет — сечение и есть путь паза, правится на чертеже';
    blk.appendChild(note);
    return blk;
  }

  /* РЕДАКТОР СЕЧЕНИЯ (подпроект B): отдельная панель справа — рисование,
     глубина и позиция. Мини-вид с перетаскиванием точек удалён. */
  const secBtn = document.createElement('button');
  secBtn.type = 'button';
  secBtn.className = 'rcad-tree-btn';
  secBtn.textContent = 'Сечение…';
  secBtn.title = 'Открыть редактор сечения (профиля) паза';
  secBtn.disabled = !own || !ctx.openSectionEditor;
  secBtn.onclick = () => ctx.openSectionEditor && ctx.openSectionEditor(i);
  const secRow = document.createElement('div');
  secRow.className = 'rcad-cut-row';
  secRow.appendChild(secBtn);
  blk.appendChild(secRow);
  return blk;
}

/* ===================== таблица кромок ===================== */

/**
 * Панель «Кромки»: облицовка кромки детали — ПО ГРАНЯМ (БАЗИС).
 *
 * Кромка принадлежит грани детали (наружный периметр или вырез) и ребру этой
 * грани (БАЗИС: <butt elem="…" cutIndex="…"/>). Поэтому таблица разбита по
 * граням: «Наружный периметр», «Вырез 1», … — видно, какие рёбра закромлены,
 * а какие нет (вырез в стороне, разрезавшей кромку, остаётся без неё).
 *
 * Правка: материал / толщина / ширина в строке, снятие кромки (×),
 * назначение кромки на все рёбра грани, снятие кромок грани.
 */
export function buildEdgesTable(box, ctx) {
  const faces = ctx.edgeFaces || [];
  const rows = ctx.edgeRows || [];

  // Последовательная нумерация кромок: сортируем все строки по elem
  // (порядок по контуру) и присваиваем #1, #2, #3… без пропусков.
  const seqNum = new Map();
  [...rows].sort((a, b) => Number(a.elem) - Number(b.elem))
    .forEach((r, i) => seqNum.set(r.i, i + 1));

  box.appendChild(heading('Кромки (' + rows.length + ')'));

  const toggle = document.createElement('label');
  toggle.className = 'rcad-check';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = !!ctx.showEdges();
  cb.onchange = () => ctx.setShowEdges(cb.checked);
  toggle.appendChild(cb);
  toggle.appendChild(document.createTextNode('показывать на чертеже'));
  box.appendChild(toggle);

  /* --- параметры новой кромки (те же, что у инструмента «Кромка») --- */
  const prm = (ctx.edgeParams ? ctx.edgeParams() : null) || { mat: '', thick: 1, width: 19 };
  box.appendChild(subHeading('Новая кромка'));
  const matRow = document.createElement('div');
  matRow.className = 'rcad-panel-row';
  matRow.appendChild(label('Материал'));
  const matIn = document.createElement('input');
  matIn.type = 'text';
  matIn.value = prm.mat || '';
  matIn.title = 'наименование материала кромки (БАЗИС хранит строку)';
  matIn.onchange = () => ctx.setEdgeParams({ mat: matIn.value });
  matRow.appendChild(matIn);
  matRow.appendChild(button('…', 'выбрать кромку из каталога материалов', async () => {
    const item = await openMaterialPicker({ type: '3', title: 'Выбор кромки', initial: { Thickness: prm.thick } });
    if (!item) return;
    matIn.value = item.Name || '';
    ctx.setEdgeParams({
      mat: item.Name || '',
      matArt: item.Article || '',
      sign: item.Sign || item.Article || item.Name || '',
      thick: item.Thickness > 0 ? item.Thickness : prm.thick,
      width: item.Width > 0 ? item.Width : prm.width,
    });
  }));
  box.appendChild(matRow);

  const dimRow = document.createElement('div');
  dimRow.className = 'rcad-panel-row';
  dimRow.appendChild(label('Т / Ш'));
  dimRow.appendChild(numberInput(prm.thick, v => ctx.setEdgeParams({ thick: v }),
    { step: '0.5', title: 'толщина кромки, мм', className: 'rcad-cell-in' }));
  dimRow.appendChild(unit('×'));
  dimRow.appendChild(numberInput(prm.width, v => ctx.setEdgeParams({ width: v }),
    { step: '1', title: 'ширина полосы кромки, мм', className: 'rcad-cell-in' }));
  dimRow.appendChild(unit('мм'));
  box.appendChild(dimRow);

  // припуск / свес / подрезка новой кромки (БАЗИС: allow/over/clip, Ф6)
  const advRow = document.createElement('div');
  advRow.className = 'rcad-panel-row';
  advRow.appendChild(label('Прип / Свес'));
  advRow.appendChild(numberInput(prm.allow != null ? prm.allow : 1, v => ctx.setEdgeParams({ allow: v }),
    { step: '0.5', title: 'припуск на обработку (allow), мм', className: 'rcad-cell-in' }));
  advRow.appendChild(unit('/'));
  advRow.appendChild(numberInput(prm.over != null ? prm.over : 0, v => ctx.setEdgeParams({ over: v }),
    { step: '0.5', title: 'свес за плоскости пласти (over), мм', className: 'rcad-cell-in' }));
  const clipCb = document.createElement('input');
  clipCb.type = 'checkbox';
  clipCb.checked = prm.clip !== false;
  clipCb.title = 'подрезка панели под кромку (clip)';
  const clipLab = document.createElement('label');
  clipLab.className = 'rcad-check';
  clipLab.appendChild(clipCb);
  clipLab.appendChild(document.createTextNode('подрезка'));
  clipCb.onchange = () => ctx.setEdgeParams({ clip: clipCb.checked });
  advRow.appendChild(clipLab);
  box.appendChild(advRow);

  /* --- ряд кнопок: выбрать / добавить / добавить всем / снять все --- */
  const btnRow = document.createElement('div');
  btnRow.className = 'rcad-panel-row';
  btnRow.style.flexWrap = 'wrap';
  btnRow.appendChild(button('выбрать…',
    'выбрать текущую кромку в редакторе (параметры → поля «Новая кромка»)',
    () => { if (ctx.openEdgeConfig2D) ctx.openEdgeConfig2D({ activateTool: false }); }));
  btnRow.appendChild(button('добавить',
    'включить режим нанесения кромки на рёбра контура (клик — назначить, повторный — снять, ESC — завершить)',
    () => { if (ctx.setTool) ctx.setTool('edge'); }));
  btnRow.appendChild(button('добавить всем',
    'назначить текущую кромку на все рёбра всех граней',
    () => { if (ctx.addEdgeToAllFaces) ctx.addEdgeToAllFaces(); }));
  btnRow.appendChild(button('снять все',
    'снять все кромки со всех граней детали',
    () => { if (ctx.clearAllEdges) ctx.clearAllEdges(); }));
  box.appendChild(btnRow);

  /* --- второй ряд: список граней детали --- */
  if (faces.length) {
    const gr = document.createElement('div');
    gr.className = 'rcad-panel-row';
    const sel = document.createElement('select');
    sel.title = 'грань детали: наружный периметр или вырез';
    for (const f of faces) {
      const o = document.createElement('option');
      o.value = String(f.loop);
      o.textContent = f.title + ' (' + f.rows.length + '/' + f.elems + ')';
      sel.appendChild(o);
    }
    gr.appendChild(sel);
    box.appendChild(gr);
  }

  if (!rows.length) { box.appendChild(empty('кромки не назначены')); return; }

  /* --- таблицы по граням --- */
  for (const f of faces) {
    if (!f.rows.length) continue;
    box.appendChild(subHeading(f.title + ' — ' + f.rows.length + ' из ' + f.elems + ' рёбер'));
    const table = document.createElement('table');
    table.className = 'rcad-table rcad-edges';
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const t of ['№', 'Материал', 'Т', 'Ш', 'Прип', 'Свес', 'Подр', 'Длина', '']) {
      const th = document.createElement('th');
      th.textContent = t;
      hr.appendChild(th);
    }
    thead.appendChild(hr);
    table.appendChild(thead);
    const tb = document.createElement('tbody');
    for (const r of f.rows) {
      const tr = document.createElement('tr');
      const c1 = document.createElement('td');
      c1.className = 'rcad-td-num';
      c1.textContent = String(seqNum.get(r.i) || (r.i + 1));   // последовательный №
      c1.title = '№ ' + (seqNum.get(r.i) || (r.i + 1)) + ' · ' + (r.face || 'грань')
        + ' · ребро ' + r.elem + ' — клик подсветит ребро на чертеже';
      // строка ↔ ребро (Ф6): клик по № — подсветка ребра на чертеже
      c1.style.cursor = 'pointer';
      c1.onclick = () => { if (ctx.selectEdge) ctx.selectEdge(r.i); };
      tr.appendChild(c1);
      const c2 = document.createElement('td');
      c2.className = 'rcad-td-mat';
      const mi = document.createElement('input');
      mi.type = 'text';
      mi.value = r.mat || '';
      mi.title = 'материал кромки';
      mi.onchange = () => ctx.setEdgeProp(r.i, 'mat', mi.value);
      c2.appendChild(mi);
      c2.appendChild(button('…', 'выбрать кромку из каталога', async () => {
        const item = await openMaterialPicker({ type: '3', title: 'Выбор кромки', initial: { Thickness: r.thick } });
        if (!item) return;
        mi.value = item.Name || '';
        if (ctx.setEdgeMaterial) ctx.setEdgeMaterial(r.i, item);
        else ctx.setEdgeProp(r.i, 'mat', item.Name || '');
      }));
      tr.appendChild(c2);
      const c3 = document.createElement('td');
      c3.className = 'rcad-td-num';
      c3.appendChild(numberInput(r.thick, v => ctx.setEdgeProp(r.i, 'thick', v),
        { step: '0.5', title: 'толщина кромки, мм', className: 'rcad-cell-in' }));
      tr.appendChild(c3);
      const c4 = document.createElement('td');
      c4.className = 'rcad-td-num';
      c4.appendChild(numberInput(r.width, v => ctx.setEdgeProp(r.i, 'width', v),
        { step: '1', title: 'ширина кромки, мм', className: 'rcad-cell-in' }));
      tr.appendChild(c4);
      // припуск / свес / подрезка (БАЗИС allow/over/clip, Ф6)
      const c4a = document.createElement('td');
      c4a.className = 'rcad-td-num';
      c4a.appendChild(numberInput(r.allow != null ? r.allow : 1, v => ctx.setEdgeProp(r.i, 'allow', v),
        { step: '0.5', title: 'припуск (allow), мм', className: 'rcad-cell-in' }));
      tr.appendChild(c4a);
      const c4b = document.createElement('td');
      c4b.className = 'rcad-td-num';
      c4b.appendChild(numberInput(r.over != null ? r.over : 0, v => ctx.setEdgeProp(r.i, 'over', v),
        { step: '0.5', title: 'свес (over), мм', className: 'rcad-cell-in' }));
      tr.appendChild(c4b);
      const c4c = document.createElement('td');
      const clipIn = document.createElement('input');
      clipIn.type = 'checkbox';
      clipIn.checked = r.clip !== false;
      clipIn.title = 'подрезка панели под кромку (clip)';
      clipIn.onchange = () => ctx.setEdgeProp(r.i, 'clip', clipIn.checked);
      c4c.appendChild(clipIn);
      tr.appendChild(c4c);
      const c5 = document.createElement('td');
      c5.className = 'rcad-td-num';
      c5.textContent = fmt(r.len);
      tr.appendChild(c5);
      const c6 = document.createElement('td');
      c6.appendChild(button('↧', 'взять кромку с этого ребра как образец', () => {
        ctx.setEdgeParams({ mat: r.mat, matArt: r.matArt, sign: r.sign, thick: r.thick, width: r.width });
      }));
      c6.appendChild(button('×', 'снять кромку с ребра', () => ctx.removeEdge(r.i)));
      tr.appendChild(c6);
      tb.appendChild(tr);
    }
    table.appendChild(tb);
    box.appendChild(table);
  }

  const sum = ctx.edgeSummary || { len: 0, mats: [] };
  const foot = document.createElement('div');
  foot.className = 'rcad-panel-foot';
  foot.textContent = 'Итого: ' + fmt(sum.len) + ' мм' + (sum.mats.length ? ' · ' + sum.mats.join(', ') : '');
  box.appendChild(foot);
}

/* ===================== панель-хаб «Редактирование детали» ===================== */

/**
 * Панель-хаб: кнопки редактирования материала, фурнитуры, кромок, пазов и
 * операций детали. Каждая кнопка открывает свою панель 2D-режима.
 */
export function buildEditHub(box, ctx) {
  box.appendChild(heading('Редактирование детали'));

  const m = (ctx.matFields ? ctx.matFields() : null) || {};
  const info = document.createElement('div');
  info.className = 'rcad-panel-foot';
  const matLine = document.createElement('div');
  matLine.textContent = (m.mat || 'материал не задан') + (m.thickness ? ' · ' + m.thickness + ' мм' : '');
  const cntLine = document.createElement('div');
  cntLine.textContent = 'кромок ' + (ctx.edgeRows || []).length
    + ' · пазов ' + ((ctx.panel && ctx.panel.cuts) || []).length
    + ' · отверстий ' + ((ctx.panel && ctx.panel.holes) || []).length;
  info.appendChild(matLine);
  info.appendChild(cntLine);
  box.appendChild(info);

  const items = [
    ['Материал', 'mat', 'материал, толщина, текстура и сторона детали'],
    ['Фурнитура', 'furn', 'фурнитура детали (крепёж)'],
    ['Кромки', 'edges', 'облицовка кромки по граням детали'],
    ['Пазы', 'gaps', 'пазы: траектория и сечение'],
    ['Операции', 'ops', 'отверстия детали'],
    ['Контур', 'contour', 'контур и вырезы детали']
  ];
  const list = document.createElement('div');
  list.className = 'rcad-hub';
  for (const [label, id, title] of items) {
    list.appendChild(button(label, title, () => ctx.openPanel(id), 'rcad-hub-btn'));
  }
  box.appendChild(list);
}

/* ===================== панель «Материал детали» ===================== */

/** Свойства материала детали (правятся в 2D-режиме, применяются в «Применить»). */
export function buildMatPanel(box, ctx) {
  box.appendChild(heading('Материал детали'));
  const m = (ctx.matFields ? ctx.matFields() : null) || {};
  const set = (k, v) => ctx.setMatField(k, v);

  const r1 = document.createElement('div');
  r1.className = 'rcad-panel-row';
  r1.appendChild(label('Наименование'));
  const i1 = document.createElement('input');
  i1.type = 'text';
  i1.value = m.mat || '';
  i1.onchange = () => set('mat', i1.value);
  r1.appendChild(i1);
  box.appendChild(r1);

  const r2 = document.createElement('div');
  r2.className = 'rcad-panel-row';
  r2.appendChild(label('Артикул'));
  const i2 = document.createElement('input');
  i2.type = 'text';
  i2.value = m.matArt || '';
  i2.onchange = () => set('matArt', i2.value);
  r2.appendChild(i2);
  box.appendChild(r2);

  const r3 = document.createElement('div');
  r3.className = 'rcad-panel-row';
  r3.appendChild(label('Толщина'));
  r3.appendChild(numberInput(m.thickness != null ? m.thickness : 16, v => set('thickness', v),
    { step: '0.5', title: 'толщина детали, мм', className: 'rcad-cell-in' }));
  r3.appendChild(unit('мм'));
  box.appendChild(r3);

  const r4 = document.createElement('div');
  r4.className = 'rcad-panel-row';
  r4.appendChild(label('Текстура'));
  const i4 = document.createElement('input');
  i4.type = 'text';
  i4.value = m.tex || '';
  i4.title = 'направление текстуры';
  i4.onchange = () => set('tex', i4.value);
  r4.appendChild(i4);
  box.appendChild(r4);

  const r5 = document.createElement('div');
  r5.className = 'rcad-panel-row';
  r5.appendChild(label('Лицевая сторона'));
  const s5 = document.createElement('select');
  for (const [v, t] of [['1', '1 (HighZ)'], ['0', '2 (LowZ)']]) {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = t;
    s5.appendChild(o);
  }
  s5.value = String(m.front == null ? 1 : m.front);
  s5.onchange = () => set('front', Number(s5.value));
  r5.appendChild(s5);
  box.appendChild(r5);

  box.appendChild(empty('изменения применяются кнопкой «Применить»'));
}

/* ===================== панель «Фурнитура детали» ===================== */

/** Фурнитура детали (список). Правка фурнитуры — в 3D-режиме (дерево модели). */
export function buildFurnPanel(box, ctx) {
  box.appendChild(heading('Фурнитура детали'));
  const rows = (ctx.furnRows ? ctx.furnRows() : null) || [];
  if (!rows.length) { box.appendChild(empty('фурнитура не назначена')); return; }
  for (const r of rows) {
    box.appendChild(row(r.title, () => ctx.selectFurniture && ctx.selectFurniture(r)));
  }
  box.appendChild(empty('правка фурнитуры — в 3D-режиме (дерево модели)'));
}

/**
 * Панель «Скетч»: состав скетча — геометрия, размеры, ограничения —
 * и СВОЙСТВА выделенного элемента с правкой по числу.
 *
 * Свойства элемента — как палитра свойств в AutoCAD и как панель свойств
 * в SOLIDCRAFT: у выделенного элемента показываем измеримые величины
 * (радиус, длина, угол, высота дуги), а правящие — вводим числом.
 */
export function buildDetails(box, ctx) {
  const { sk, isSolid, setSelection, draw } = ctx;

  box.appendChild(heading('Скетч'));

  /* --- свойства выделенного элемента --- */
  const sel = (ctx.selIds ? ctx.selIds() : []).filter(id => {
    const e = sk.entities.find(x => x.id === id);
    if (!e) return false;
    /* отверстия и пазы — операции модели: их правит таблица операций */
    return !(e.meta && (e.meta.role === 'hole' || e.meta.role === 'cut'));
  });
  if (sel.length === 1) {
    const p = ctx.elementProps ? ctx.elementProps(sel[0]) : null;
    if (p) buildElementProps(box, ctx, p);
  } else if (sel.length > 1) {
    box.appendChild(subHeading('Выбрано элементов: ' + sel.length + ' — свойства одного элемента не показаны'));
  }
  const ents = sk.entities.filter(e => isSolid(e));
  if (!ents.length) box.appendChild(empty('нет геометрии'));
  else {
    for (const e of ents) {
      const r = row((ENTITY_NAME[e.type] || e.type) + ' ' + e.id, () => { setSelection([e.id]); draw(); });
      box.appendChild(r);
    }
  }

  const allDims = sk.dims || [];
  const autoDims = allDims.filter(d => d && d.auto);
  const plainDims = allDims.filter(d => !d || !d.auto);
  if (plainDims.length) {
    box.appendChild(heading('Размеры'));
    for (const d of plainDims) {
      const label = d.text != null ? String(d.text) : 'размер';
      const r = row(label, () => { setSelection([]); ctx.setActiveDim(d.id); draw(); });
      box.appendChild(r);
    }
  }
  if (autoDims.length) {
    box.appendChild(heading('Авторазмеры (' + autoDims.length + ')'));
    for (const d of autoDims) {
      const label = (d.group || 'размер') + ' · ' + (d.text != null ? String(d.text) : '');
      const r = row(label, () => { setSelection([]); ctx.setActiveDim(d.id); draw(); });
      box.appendChild(r);
    }
  }

  const cons = sk.constraints || [];
  if (cons.length) {
    box.appendChild(heading('Ограничения (' + cons.length + ')'));
    for (const c of cons) {
      box.appendChild(row(c.type + ' · ' + (c.refs || []).join(' ')));
    }
  }
}

/**
 * Свойства выделенного элемента: измеримые величины + правящие поля.
 *
 * Правящие поля (ввод числа) — по правилам CAD:
 *  • «Радиус» дуги — центр на месте, концы едут по своим лучам (solidcraft:
 *    Path::ArcRadius);
 *  • «Радиус» окружности — центр на месте;
 *  • «Длина»/«Угол» отрезка — начало на месте.
 */
function buildElementProps(box, ctx, p) {
  box.appendChild(subHeading(p.title + ' — свойства'));
  const rows = [];
  if (p.type === 'line') {
    rows.push(['Длина', 'length', 'мм', true]);
    rows.push(['Угол', 'angle', '°', true]);
    rows.push(['ΔX', 'dx', 'мм', false]);
    rows.push(['ΔY', 'dy', 'мм', false]);
  } else if (p.type === 'arc') {
    rows.push(['Радиус', 'r', 'мм', true]);
    rows.push(['Диаметр', 'd', 'мм', false]);
    rows.push(['Длина дуги', 'length', 'мм', false]);
    rows.push(['Угол дуги', 'sweep', '°', false]);
    rows.push(['Высота', 'sagitta', 'мм', false]);
    rows.push(['Хорда', 'chord', 'мм', false]);
    rows.push(['Центр X', 'cx', 'мм', false]);
    rows.push(['Центр Y', 'cy', 'мм', false]);
  } else if (p.type === 'circle') {
    rows.push(['Радиус', 'r', 'мм', true]);
    rows.push(['Диаметр', 'd', 'мм', false]);
    rows.push(['Длина', 'length', 'мм', false]);
    rows.push(['Центр X', 'cx', 'мм', false]);
    rows.push(['Центр Y', 'cy', 'мм', false]);
  }
  const f2 = v => (v == null || !isFinite(v) ? '—' : String(+v.toFixed(2)));
  for (const [title, key, u, editable] of rows) {
    const r = document.createElement('div');
    r.className = 'rcad-panel-row';
    r.appendChild(label(title));
    if (editable) {
      r.appendChild(numberInput(+Number(p[key]).toFixed(2),
        v => ctx.setElementProp(p.id, key, v),
        { step: key === 'angle' ? '1' : '0.5', title: title + ' — введите значение', className: 'rcad-cell-in' }));
      r.appendChild(unit(u));
    } else {
      const s = document.createElement('span');
      s.className = 'rcad-cut-val';
      s.textContent = f2(p[key]);
      r.appendChild(s);
    }
    box.appendChild(r);
  }
}

/**
 * Панель «Ограничения» — наложенные ГЕОМЕТРИЧЕСКИЕ ограничения (константы:
 * горизонталь, вертикаль, параллель, перпендикуляр, касание, …).
 *
 * Итерация 45: до этого ограничения не были видны НИГДЕ — пользователь не мог
 * ни увидеть, ни снять наложенную константу. Здесь список с кнопкой «снять»
 * и кнопка «снять с выделенного».
 */
export function buildConsPanel(box, ctx) {
  const list = ctx.constraintsList();
  box.appendChild(heading('Ограничения (' + list.length + ')'));
  if (!list.length) {
    box.appendChild(empty('ограничений нет — выделите элемент и нажмите H/U/Q/W'));
  }
  for (const c of list) {
    const r = document.createElement('div');
    r.className = 'rcad-cut-row';
    const name = label(c.title);
    name.title = c.refs + (c.driving ? ' · ведущее' : ' · вспомогательное');
    r.appendChild(name);
    const refs = document.createElement('span');
    refs.className = 'rcad-cut-val';
    refs.textContent = c.refs;
    refs.title = 'Объекты ограничения';
    r.appendChild(refs);
    r.appendChild(button('×', 'Снять ограничение «' + c.title + '»', () => ctx.removeConstraint(c.id)));
    box.appendChild(r);
  }
  if (list.length) {
    box.appendChild(button('Снять с выделенного',
      'Снять все ограничения с выделенных элементов (Shift+X)',
      () => ctx.removeConstraintsOnSelection()));
  }
}

/**
 * Панель «Константы»: параметры панели, пользовательские константы и
 * именованные размеры с выражениями (БАЗИС: «константы», «выражения»).
 */
export function buildExpressions(box, ctx) {
  const { ext, thick } = ctx;
  box.appendChild(heading('Константы'));

  const params = document.createElement('div');
  params.className = 'rcad-params';
  for (const [name, value, axis] of [['Ширина', ext.w, 'w'], ['Высота', ext.h, 'h'], ['Толщина', thick, null]]) {
    const r = document.createElement('div');
    r.className = 'rcad-cut-row';
    const lbl = document.createElement('span');
    lbl.textContent = name;
    r.appendChild(lbl);
    if (axis && ctx.setPanelSize) {
      // Ф7: габарит детали правится — контур масштабируется по оси (шаг undo)
      const inp = numberInput(value, v => ctx.setPanelSize(axis, v),
        { step: '1', title: name + ' детали — введите значение и Enter', className: 'rcad-cell-in' });
      r.appendChild(inp);
      r.appendChild(unit('мм'));
    } else {
      const val = document.createElement('span');
      val.className = 'rcad-cut-val';
      val.textContent = fmt(value) + ' мм';
      val.title = 'Параметр панели — доступен в выражениях по имени';
      r.appendChild(val);
    }
    params.appendChild(r);
  }
  box.appendChild(params);
  const note = document.createElement('div');
  note.className = 'rcad-panel-empty';
  note.textContent = 'Параметры панели доступны в выражениях по имени: Ширина, Высота, Толщина';
  box.appendChild(note);

  /* --- пользовательские константы --- */
  const consts = ctx.consts();
  box.appendChild(subHeading('Константы (' + consts.length + ')'));
  if (!consts.length) box.appendChild(empty('нет констант — добавьте, чтобы ссылаться на них из выражений'));
  consts.forEach((c, i) => {
    const r = document.createElement('div');
    r.className = 'rcad-cut-row';
    const nameIn = document.createElement('input');
    nameIn.type = 'text';
    nameIn.className = 'rcad-name-in';
    nameIn.value = c.name || '';
    nameIn.placeholder = 'имя';
    nameIn.title = 'имя константы (в выражениях — по этому имени)';
    nameIn.onchange = () => ctx.setConst(i, { name: nameIn.value.trim() });
    const valIn = numberInput(c.value, v => ctx.setConst(i, { value: v }), { title: 'значение константы', className: 'rcad-cell-in' });
    r.appendChild(nameIn);
    r.appendChild(valIn);
    r.appendChild(button('×', 'удалить константу', () => ctx.removeConst(i)));
    box.appendChild(r);
  });
  box.appendChild(button('+ константа', 'добавить константу', () => ctx.addConst()));

  /* --- размеры: имя + выражение --- */
  // авторазмеры БАЗИС — аннотации, имен и выражений у них нет: в этот список не попадают
  const dims = (ctx.sk.dims || []).filter(d => !d || !d.auto);
  box.appendChild(subHeading('Размеры и выражения (' + dims.length + ')'));
  if (!dims.length) box.appendChild(empty('размеров нет — постройте размер инструментом «Размер»'));
  const values = ctx.exprValues();
  for (const d of dims) {
    const r = document.createElement('div');
    r.className = 'rcad-cut-row rcad-dim-row';

    const nameIn = document.createElement('input');
    nameIn.type = 'text';
    nameIn.className = 'rcad-name-in';
    nameIn.value = d.name || '';
    nameIn.placeholder = 'имя';
    nameIn.title = 'имя размера — на него ссылаются другие выражения';
    nameIn.onchange = () => ctx.setDimName(d.id, nameIn.value.trim());
    r.appendChild(nameIn);

    const exprIn = document.createElement('input');
    exprIn.type = 'text';
    exprIn.className = 'rcad-expr-in';
    exprIn.value = d.expr || '';
    exprIn.placeholder = 'выражение';
    exprIn.title = 'формула значения: например «Ширина/2 - 16». Можно ссылаться на константы и размеры';
    exprIn.onchange = () => ctx.setDimExpr(d.id, exprIn.value.trim());
    r.appendChild(exprIn);

    const val = document.createElement('span');
    val.className = 'rcad-cut-val';
    const shown = d.name && values[d.name] != null ? values[d.name] : null;
    val.textContent = shown != null ? fmt(shown) : (d.text != null ? String(d.text) : '—');
    val.title = shown != null ? 'вычислено по выражению' : 'текущее значение размера';
    r.appendChild(val);

    box.appendChild(r);
  }

  const errs = ctx.exprErrors();
  if (errs.length) {
    const e = document.createElement('div');
    e.className = 'rcad-panel-err';
    for (const m of errs) {
      const line = document.createElement('div');
      line.textContent = m;
      // клик по ошибке → источник (Ф7): подсветить размер на чертеже
      const mm = /«([^»]+)»/.exec(String(m));
      if (mm && ctx.exprFocus) {
        line.style.cursor = 'pointer';
        line.title = 'клик — показать размер «' + mm[1] + '» на чертеже';
        line.onclick = () => ctx.exprFocus(mm[1]);
      }
      e.appendChild(line);
    }
    box.appendChild(e);
  }
  const warns = ctx.exprWarnings ? ctx.exprWarnings() : [];
  if (warns.length) {
    const w = document.createElement('div');
    w.className = 'rcad-panel-warn';
    for (const m of warns) {
      const line = document.createElement('div');
      line.textContent = m;
      w.appendChild(line);
    }
    box.appendChild(w);
  }
}

/**
 * Панель «Размеры по БАЗИС»: автоматическая простановка размеров.
 *
 * Как в БАЗИС: сначала строятся РАЗМЕРНЫЕ ЦЕПОЧКИ к отверстиям (от края детали
 * через оси отверстий, с замыканием на противоположный край), затем —
 * ГАБАРИТНЫЕ размеры, внешним уровнем. Цепочки разводятся по уровням,
 * чтобы не пересекаться и не мешать чертежу.
 */
export function buildAutoDims(box, ctx) {
  const opts = ctx.autoDimOpts || {};
  box.appendChild(heading('Параметричные размеры'));

  const note = document.createElement('div');
  note.className = 'rcad-panel-empty';
  note.textContent = 'Параметричный размер управляет геометрией: изменили значение — '
    + 'сдвинулась связанная деталь. Единичный размер, цепочка или цепочка от базы.';
  box.appendChild(note);

  // --- режим постановки ---
  const modes = document.createElement('div');
  modes.className = 'rcad-panel-actions';
  const cur = ctx.dimChainMode ? ctx.dimChainMode() : 'single';
  const mk = (mode, label, title) => {
    const b = button(label, title, () => {
      if (ctx.startDimChain) ctx.startDimChain(mode);
      if (ctx.toast) ctx.toast(mode === 'single' ? 'Единичный размер: укажите две точки'
        : mode === 'base' ? 'Цепочка от базы: укажите точки и нажмите Enter'
          : 'Последовательная цепочка: укажите точки и нажмите Enter');
    });
    if (cur === mode) b.classList.add('rcad-btn-on');
    return b;
  };
  modes.appendChild(mk('single', 'Единичный', 'размер между двумя точками'));
  modes.appendChild(mk('chain', 'Цепочка', 'последовательная цепочка размеров'));
  modes.appendChild(mk('base', 'От базы', 'размеры от общей базовой точки'));
  box.appendChild(modes);

  // --- стиль размеров (Ф5г): высота текста, стрелки, точность, префикс/суффикс ---
  if (ctx.getDimStyle && ctx.setDimStyle) {
    const st = ctx.getDimStyle();
    box.appendChild(subHeading('Стиль размеров'));
    const grid = document.createElement('div');
    grid.className = 'rcad-dimstyle';
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = 'auto 1fr';
    grid.style.gap = '4px 8px';
    grid.style.alignItems = 'center';
    const lab = text => {
      const l = document.createElement('span');
      l.textContent = text;
      return l;
    };
    // правка поля стиля: патч + перерисовка БЕЗ refreshPanel (иначе фокус теряется)
    const numField = (label, key, title) => {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'rcad-cell-in';
      inp.value = String(st[key]);
      inp.title = title;
      const commit = () => {
        const v = Number(String(inp.value).replace(',', '.'));
        if (isFinite(v) && v !== st[key]) ctx.setDimStyle({ [key]: v });
      };
      inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') commit(); });
      inp.addEventListener('change', commit);
      grid.appendChild(lab(label));
      grid.appendChild(inp);
    };
    numField('Высота текста', 'textHeight', 'высота цифр размера, мм');
    numField('Отступ выносных', 'extOffset', 'зазор от измеряемой точки до выносной линии, мм');
    numField('Удлинение выносных', 'extExtend', 'вынос выносной линии за размерную, мм');
    // тип стрелки: косая засечка / стрелка / точка
    grid.appendChild(lab('Стрелки'));
    const sel = document.createElement('select');
    sel.className = 'rcad-cell-in';
    for (const [v, t] of [['slash', 'Косая'], ['arrow', 'Стрелка'], ['dot', 'Точка']]) {
      const o = document.createElement('option');
      o.value = v; o.textContent = t;
      sel.appendChild(o);
    }
    sel.value = st.arrow || 'slash';
    sel.title = 'вид засечки на концах размерной линии';
    sel.addEventListener('change', () => ctx.setDimStyle({ arrow: sel.value }));
    grid.appendChild(sel);
    // точность вывода
    numField('Знаков после точки', 'resolution', '0–4: число десятичных знаков в значении');
    grid.appendChild(lab('Без нулей'));
    const zs = document.createElement('input');
    zs.type = 'checkbox';
    zs.checked = !!st.zeroSuppress;
    zs.title = 'отбрасывать завершающие нули (12.50 → 12.5)';
    zs.addEventListener('change', () => ctx.setDimStyle({ zeroSuppress: zs.checked }));
    grid.appendChild(zs);
    // префикс/суффикс — текстовые поля
    const txtField = (label, key, title) => {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'rcad-cell-in';
      inp.value = st[key] || '';
      inp.title = title;
      const commit = () => ctx.setDimStyle({ [key]: inp.value });
      inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') commit(); });
      inp.addEventListener('change', commit);
      grid.appendChild(lab(label));
      grid.appendChild(inp);
    };
    txtField('Префикс', 'prefix', 'текст перед значением размера');
    txtField('Суффикс', 'suffix', 'текст после значения размера');
    box.appendChild(grid);
  }

  // --- список параметричных размеров с редактируемым значением ---
  const pdims = ctx.paramDims ? ctx.paramDims() : [];
  box.appendChild(subHeading('Размеры (' + pdims.length + ')'));
  if (!pdims.length) {
    box.appendChild(empty('параметричных размеров нет — выберите режим выше и укажите точки'));
  } else {
    const table = document.createElement('table');
    table.className = 'rcad-table rcad-paramdims';
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const t of ['Тип', 'Значение', 'Текст']) {
      const th = document.createElement('th');
      th.textContent = t;
      hr.appendChild(th);
    }
    thead.appendChild(hr);
    table.appendChild(thead);
    const tb = document.createElement('tbody');
    for (const d of pdims) {
      const tr = document.createElement('tr');
      const c1 = document.createElement('td');
      c1.textContent = d.type === 'radius' ? 'R' : d.type === 'diameter' ? 'Ø'
        : d.type === 'angle' ? '∠' : (d.axis === 'x' ? 'X' : d.axis === 'y' ? 'Y' : '‖');
      tr.appendChild(c1);
      const c2 = document.createElement('td');
      c2.className = 'rcad-td-num';
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'rcad-cell-in';
      inp.value = String(+((d.value || 0).toFixed(2)));
      inp.title = 'изменить значение — геометрия пересчитается';
      inp.addEventListener('keydown', ev => {
        ev.stopPropagation();
        if (ev.key === 'Enter') {
          const v = Number(String(inp.value).replace(',', '.'));
          if (isFinite(v) && ctx.setParamDimValue) ctx.setParamDimValue(d.id, v);
        }
      });
      inp.addEventListener('change', () => {
        const v = Number(String(inp.value).replace(',', '.'));
        if (isFinite(v) && ctx.setParamDimValue) ctx.setParamDimValue(d.id, v);
      });
      c2.appendChild(inp);
      tr.appendChild(c2);
      const c3 = document.createElement('td');
      // размер с выражением показываем формулой (БАЗИС: «размер по параметру»)
      c3.textContent = d.expr ? String(d.expr) : (d.text != null ? String(d.text) : '');
      tr.appendChild(c3);
      tb.appendChild(tr);
    }
    table.appendChild(tb);
    box.appendChild(table);
  }

  box.appendChild(subHeading('Размеры по правилам БАЗИС (авто)'));
  const note2 = document.createElement('div');
  note2.className = 'rcad-panel-empty';
  note2.textContent = 'Цепочки к отверстиям — ближе к детали, габаритные — внешним уровнем. '
    + 'Звёздочка — справочный размер (замыкающее звено цепочки).';
  box.appendChild(note2);

  const check = (label, key, title) => {
    const t = document.createElement('label');
    t.className = 'rcad-check';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = opts[key] !== false;
    cb.title = title || '';
    cb.onchange = () => { opts[key] = cb.checked; };
    t.appendChild(cb);
    t.appendChild(document.createTextNode(label));
    box.appendChild(t);
  };
  check('цепочки к отверстиям', 'chains', 'размерные цепочки от края детали к отверстиям');
  check('габаритные размеры', 'overall', 'ширина и высота детали');
  check('звёздочка у справочных', 'refMarks', 'помечать замыкающие звенья цепочки');

  const actions = document.createElement('div');
  actions.className = 'rcad-panel-actions';
  const place = button('Проставить размеры', 'построить цепочки и габаритные размеры', () => {
    const n = ctx.placeAutoDims();
    if (ctx.toast) ctx.toast(n ? 'Размеров поставлено: ' + n : 'Размеры не поставлены');
  });
  const clear = button('Убрать', 'убрать авторазмеры', () => {
    const n = ctx.clearAutoDims();
    if (ctx.toast) ctx.toast(n ? 'Убрано авторазмеров: ' + n : 'Авторазмеров не было');
  });
  actions.appendChild(place);
  actions.appendChild(clear);
  box.appendChild(actions);

  const dims = (ctx.sk.dims || []).filter(d => d && d.auto);
  box.appendChild(subHeading('Авторазмеры (' + dims.length + ')'));
  if (!dims.length) {
    box.appendChild(empty('размеры не поставлены — нажмите «Проставить размеры»'));
    return;
  }
  const table = document.createElement('table');
  table.className = 'rcad-table rcad-autodims';
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  for (const t of ['Группа', 'Ось', 'Звено', 'Значение']) {
    const th = document.createElement('th');
    th.textContent = t;
    hr.appendChild(th);
  }
  thead.appendChild(hr);
  table.appendChild(thead);
  const tb = document.createElement('tbody');
  for (const d of dims) {
    const tr = document.createElement('tr');
    const c1 = document.createElement('td');
    c1.textContent = d.group || '—';
    c1.title = d.group || '';
    tr.appendChild(c1);
    const c2 = document.createElement('td');
    c2.textContent = d.axis === 'x' ? 'X' : 'Y';
    tr.appendChild(c2);
    const c3 = document.createElement('td');
    c3.className = 'rcad-td-num';
    c3.textContent = 'ур. ' + (d.level || 1);
    tr.appendChild(c3);
    const c4 = document.createElement('td');
    c4.className = 'rcad-td-num';
    c4.textContent = d.text != null ? String(d.text) : fmt(d.value);
    if (d.ref) c4.title = 'справочный размер — вычисляется из габарита';
    tr.appendChild(c4);
    tb.appendChild(tr);
  }
  table.appendChild(tb);
  box.appendChild(table);
}

/**
 * Панель «Контур и вырезы»: наружный контур детали и внутренние вырезы.
 * Действия: смещение контура, удаление выреза, «сделать наружным».
 */
export function buildContour(box, ctx) {
  box.appendChild(heading('Контур и вырезы'));

  const note = document.createElement('div');
  note.className = 'rcad-panel-empty';
  note.textContent = 'Наружный контур — граница детали, вырезы — внутренние контуры (отверстия в теле). '
    + 'Прямоугольник, пересекающий край, — частичный вырез в торце: он вычитается из контура.';
  box.appendChild(note);

  const tools = document.createElement('div');
  tools.className = 'rcad-panel-empty';
  tools.textContent = 'Инструменты: смещение O · скругление N · вырез Shift+C · '
    + 'объединить M · вычесть Shift+U · пересечение Shift+I. '
    + 'Смещение строит параллельный контур: угол скругляется дугой радиуса смещения.';
  box.appendChild(tools);

  const loops = ctx.contourLoops ? ctx.contourLoops() : [];
  box.appendChild(subHeading('Контуры (' + loops.length + ')'));
  if (!loops.length) { box.appendChild(empty('контуры не найдены')); return; }

  for (let i = 0; i < loops.length; i++) {
    const L = loops[i];
    const wrap = document.createElement('div');
    wrap.className = 'rcad-contour-row';

    const head = document.createElement('div');
    head.className = 'rcad-contour-head';
    const name = document.createElement('span');
    name.className = 'rcad-contour-name';
    name.textContent = L.loop === 0 ? 'Наружный контур' : ('Вырез ' + L.loop);
    name.title = 'выделить контур на чертеже';
    name.onclick = () => ctx.selectLoop && ctx.selectLoop(i);
    const info = document.createElement('span');
    info.className = 'rcad-contour-info';
    info.textContent = loopInfo(L);
    head.appendChild(name);
    head.appendChild(info);
    wrap.appendChild(head);

    const actions = document.createElement('div');
    actions.className = 'rcad-panel-actions';

    const dist = numberInput(10, () => {}, { step: '1', title: 'смещение, мм (+ — внутрь детали)' });
    dist.className = 'rcad-contour-dist';
    actions.appendChild(dist);
    actions.appendChild(button('Сместить', 'сместить контур на указанное расстояние', () => {
      const r = ctx.contourOffset && ctx.contourOffset(i, Number(dist.value));
      if (r && !r.ok && ctx.toast) ctx.toast('Смещение: ' + r.error);
    }));

    if (L.loop !== 0) {
      actions.appendChild(button('Удалить', 'удалить вырез', () => {
        const r = ctx.contourDelete && ctx.contourDelete(i);
        if (r && !r.ok && ctx.toast) ctx.toast(r.error);
      }));
      actions.appendChild(button('Сделать наружным', 'поменять ролями: этот контур станет границей детали', () => {
        const r = ctx.contourMakeOuter && ctx.contourMakeOuter(i);
        if (r && !r.ok && ctx.toast) ctx.toast(r.error);
      }));
    }
    wrap.appendChild(actions);
    box.appendChild(wrap);
  }

  // вспомогательные построения — общая кнопка очистки (БАЗИС §9.2.4)
  if (ctx.contourDeleteAux) {
    const acts = document.createElement('div');
    acts.className = 'rcad-panel-actions';
    acts.appendChild(button('Удалить вспомогательные', 'удалить всю вспомогательную геометрию (прямые, биссектрисы)', () => {
      ctx.contourDeleteAux();
    }));
    box.appendChild(acts);
  }
}

/** Краткая сводка по контуру: габарит, площадь, число сегментов. */
function loopInfo(L) {
  const pts = L.pts || [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) {
    if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
  }
  const w = isFinite(x0) ? (x1 - x0) : 0;
  const h = isFinite(y0) ? (y1 - y0) : 0;
  const area = Math.round(Math.abs(L.area));
  return w.toFixed(0) + '×' + h.toFixed(0) + ' мм · ' + area.toLocaleString('ru-RU') + ' мм² · '
    + L.entities.length + ' сегм.';
}

/** Название ограничения по-русски — для панели деталей. */
export function constraintTitle(type) {
  const map = {
    coincident: 'Совпадение', horizontal: 'Горизонталь', vertical: 'Вертикаль',
    parallel: 'Параллель', perpendicular: 'Перпендикуляр', tangentLineCircle: 'Касание',
    tangentCircleCircle: 'Касание', equalLength: 'Равная длина', equalRadius: 'Равный радиус',
    distancePP: 'Расстояние', distancePL: 'Расстояние', length: 'Длина', radius: 'Радиус',
    diameter: 'Диаметр', angle: 'Угол', fixPoint: 'Фиксация', symmetric: 'Симметрия',
    midpoint: 'Середина', collinear: 'Коллинеарность', concentric: 'Концентричность',
    pointOnLine: 'Точка на линии', pointOnCircle: 'Точка на окружности'
  };
  return map[type] || type;
}

/**
 * Названия конфликтующих ограничений — «Касание (c3)», а не «c3».
 * Ограничение без id не подсвечивалось глифом и не называлось в статусе.
 */
export function conflictTitles(sk, ids) {
  if (!ids || !ids.length) return 'решение не сходится';
  const byId = new Map((sk && sk.constraints ? sk.constraints : []).map(c => [String(c.id), c]));
  return ids.map(id => {
    const c = byId.get(String(id));
    if (!c) return String(id);
    const title = constraintTitle(c.type) || c.type;
    return title + ' (' + id + ')';
  }).join(', ');
}

/** Ссылка на точку в виде «p<N>». */
export const pointRef = id => M.P(id);
