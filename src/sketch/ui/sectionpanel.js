// sectionpanel.js — панель «Сечение паза»: состояние редактора и сборка DOM.
// Вынесено из src/sketch/ui.js (Ф1 декомпозиция, шаг «панель сечения → модуль»).
//
// Контроллер инкапсулирует состояние редактора сечения (singleton editor,
// черновик draft, смещение offset, грань face, библиотека профилей) и сборку
// DOM панели. Хост (ui.js) передаёт явный интерфейс deps — состояние и
// действия 2D-редактора. Поведение не меняется: та же семантика draft/offset/
// face/library/apply/clear, то же правило стороны (итерация A).

import {
  cutSide, sideState, kindLabel, kindOfCut, applyParamTo, applySectionEdit,
  profileOptions, profileByIdAny, geomOf, anchorProfile, addProfile, allProfiles,
} from './opsarea.js';
import {
  createSectionEditor, sectionBoundsOf, sectionFromEditor, offsetContourX,
} from '../section-editor.js';

/**
 * Создать контроллер панели «Сечение паза».
 *
 * @param {object} deps явный интерфейс хоста (src/sketch/ui.js):
 * @param {number} deps.thick толщина панели (const в ui.js)
 * @param {object} deps.panel панель модели — panel.cuts (const-ссылка в ui.js)
 * @param {object} deps.state общее состояние — state.target, state.sectionPending
 * @param {object} deps.cutEdits карта правок операций (const-ссылка в ui.js)
 * @param {() => string} deps.getFace активная грань ('top' | 'bottom') — let в ui.js
 * @param {(msg:string, kind:string) => void} deps.toast тост
 * @param {(msg:string) => void} deps.fail ошибка
 * @param {() => void} deps.draw перерисовать холст детали
 * @param {() => void} deps.refreshPanel пересобрать открытые панели
 * @param {(t:string) => void} deps.setTarget сменить цель ('detail' | 'section')
 * @param {(id:string) => void} deps.openSketchPanel открыть док-панель
 * @param {(msg:string) => void} deps.setStatus подсказка в командной строке
 * @param {() => HTMLElement|null} deps.getSectionBox бокс док-панели 'section'
 * @param {(id:string) => boolean} deps.isPanelVisible видимость док-панели
 * @param {(idx:number|null, name?:string) => boolean} deps.saveSectionToLibrary
 *        сохранить сечение операции в библиотеку (инлайн-редактор — в ui.js)
 * @returns {object} контроллер с методами buildPanel/openEditor/apply/state/…
 */
export function createSectionPanelController(deps) {
  const {
    thick, panel, state, cutEdits, getFace,
    toast, fail, draw, refreshPanel, setTarget, openSketchPanel, setStatus,
    getSectionBox, isPanelVisible, saveSectionToLibrary, commitPendingSection,
  } = deps;

  /* ---------- состояние (было в closure ui.js) ---------- */

  // Редактор — ОДИН экземпляр на весь редактор: панель пересобирается при
  // каждой правке (refreshPanel), поэтому его DOM переносится в новую коробку.
  // Нарисованное сечение живёт в sectionDraft (в СК модели — как в записи
  // операции) и восстанавливается при пересборке панели; смещение по X
  // (sectionOffset) хранится рядом — иначе пересборка сбросила бы его.
  let sectionEditor = null;
  let sectionCtx = null;        // { idx, front, own, title }
  let sectionDraft = null;      // нарисованное сечение (СК модели, без смещения)
  let sectionDirty = false;     // есть несохранённые изменения сечения
  let sectionOffset = 0;        // смещение сечения по X (мм)
  let sectionLoadedKey = '';    // что загружено в редактор (чтобы не перезагружать)
  let sectionRestoring = false; // идёт восстановление — флаг «dirty» не трогаем

  /** Грань сечения как число (1 — верхняя, 0 — нижняя): отражение СК. */
  const sectionFrontNum = front => (front === 'top' || front === 1 ? 1 : 0);

  /** Контекст сечения из операции (канон редактора: грань при Y=0). */
  function sectionContext() {
    const t = Math.abs(Number(thick) || 16);
    const front = (sectionCtx && sectionCtx.front) || 'bottom';
    if (!sectionCtx || sectionCtx.idx == null) {
      return { prof: null, front, thk: t, idx: null, own: true };
    }
    const cut = (panel.cuts || [])[sectionCtx.idx];
    if (!cut) return { prof: null, front, thk: t, idx: null, own: true };
    return {
      prof: cut.prof || null,
      front: cut.front ? 'top' : 'bottom',
      thk: t,
      idx: sectionCtx.idx,
      own: sectionCtx.own !== false,
    };
  }

  /** Ключ загруженного состояния: операция + грань + толщина + геометрия. */
  function sectionStateKey(info) {
    const prof = sectionDraft || info.prof;
    return [info.idx, info.front, info.thk, prof ? JSON.stringify(prof) : ''].join('|');
  }

  /** Нарисованное сечение изменилось: запомнить черновик, обновить поля. */
  function onSectionChanged() {
    const prof = sectionEditor ? sectionEditor.contour() : null;
    if (!prof) {
      sectionDraft = null;
      if (!sectionRestoring) sectionDirty = false;
      refreshSectionFields();
      return;
    }
    /* черновик хранится БЕЗ смещения: смещение — сдвиг профиля относительно
       траектории, в координатах сечения он уже учтён */
    const raw = offsetContourX(prof, -sectionOffset);
    sectionDraft = sectionFromEditor(
      raw,
      sectionFrontNum((sectionCtx && sectionCtx.front) || 'bottom'),
      Math.abs(Number(thick) || 16)
    );
    if (!sectionRestoring) sectionDirty = true;
    refreshSectionFields();
  }

  /**
   * Редактор сечения активен, когда цель — «Сечение» И операция на своей
   * стороне (правило стороны, итерация A). Иначе холст сечения гаснут.
   */
  function syncSectionEnabled() {
    if (!sectionEditor) return;
    const info = sectionContext();
    sectionEditor.setEnabled(state.target === 'section' && info.own !== false);
  }

  /** Перерисовать поля панели сечения (габарит нарисованного). */
  function refreshSectionFields() {
    const box = getSectionBox();
    if (!box || !isPanelVisible('sk-section')) return;
    const prof = sectionEditor ? sectionEditor.contour() : null;
    const bb = prof ? sectionBoundsOf(prof) : null;
    const wEl = box.querySelector('.rcad-sk-w');
    const dEl = box.querySelector('.rcad-sk-d');
    if (wEl) wEl.textContent = bb ? bb.w.toFixed(2) : '—';
    if (dEl) dEl.textContent = bb ? bb.h.toFixed(2) : '—';
  }

  /**
   * Панель «Сечение паза» (подпроект B): свой холст, поля и кнопки.
   * @param {HTMLElement} box контейнер панели
   */
  function buildPanel(box) {
    if (!sectionEditor) {
      sectionEditor = createSectionEditor({
        getThk: () => thick,
        getFront: () => (sectionCtx && sectionCtx.front) || 'bottom',
        onStatus: msg => { if (msg) setStatus(msg); },
        onFocus: () => setTarget('section'),
        onChange: () => onSectionChanged(),
        onApply: prof => applySectionToOp(prof),
        onClear: () => { sectionDraft = null; sectionDirty = false; refreshSectionFields(); },
        onSave: () => saveSectionToLibrary(sectionCtx && sectionCtx.idx),
        onPickLibrary: () => pickSectionFromLibrary(),
      });
    }
    const info = sectionContext();
    const key = sectionStateKey(info);
    if (key !== sectionLoadedKey) {
      sectionLoadedKey = key;
      sectionEditor.setContext({
        prof: sectionDraft || info.prof,
        front: info.front,
        thk: info.thk,
        idx: info.idx,
        own: info.own,
      });
      sectionRestoring = true;
      try { sectionEditor.setOffsetX(sectionOffset); } finally { sectionRestoring = false; }
    }
    syncSectionEnabled();

    /* шапка */
    const head = document.createElement('div');
    head.className = 'rcad-sk-row';
    const hLbl = document.createElement('span');
    hLbl.textContent = sectionCtx && sectionCtx.title ? sectionCtx.title : 'Сечение паза';
    head.appendChild(hLbl);
    box.appendChild(head);

    box.appendChild(sectionEditor.element);

    /* габарит сечения */
    const row1 = document.createElement('div');
    row1.className = 'rcad-sk-row';
    const wLbl = document.createElement('span'); wLbl.textContent = 'Ширина (W)';
    const wVal = document.createElement('span');
    wVal.className = 'rcad-sk-val rcad-sk-w'; wVal.textContent = '—';
    const dLbl = document.createElement('span'); dLbl.textContent = 'Глубина (D)';
    const dVal = document.createElement('span');
    dVal.className = 'rcad-sk-val rcad-sk-d'; dVal.textContent = '—';
    row1.appendChild(wLbl); row1.appendChild(wVal);
    row1.appendChild(dLbl); row1.appendChild(dVal);
    box.appendChild(row1);

    /* смещение по X и грань */
    const row2 = document.createElement('div');
    row2.className = 'rcad-sk-row';
    const xLbl = document.createElement('span'); xLbl.textContent = 'Смещение по X';
    const xIn = document.createElement('input');
    xIn.type = 'number';
    xIn.className = 'rcad-cell-in';
    xIn.step = '0.5';
    xIn.value = String(sectionOffset);
    xIn.title = 'смещение сечения от линии траектории, мм';
    xIn.oninput = () => {
      sectionOffset = Number(xIn.value) || 0;
      if (sectionEditor) sectionEditor.setOffsetX(sectionOffset);
    };
    const fLbl = document.createElement('span'); fLbl.textContent = 'Грань';
    const fSel = document.createElement('select');
    fSel.className = 'rcad-sk-face';
    for (const [v, t2] of [['top', 'Лицевая (Z+)'], ['bottom', 'Обратная (Z−)']]) {
      const op = document.createElement('option');
      op.value = v; op.textContent = t2;
      fSel.appendChild(op);
    }
    fSel.value = info.front;
    fSel.onchange = () => {
      if (sectionCtx) sectionCtx.front = fSel.value;
      sectionLoadedKey = '';            // смена грани — сечение грузится заново
      if (sectionCtx && sectionCtx.idx != null) {
        applySectionToOp(sectionEditor ? sectionEditor.contour() : null);
      } else {
        refreshPanel();
      }
    };
    row2.appendChild(xLbl); row2.appendChild(xIn);
    row2.appendChild(fLbl); row2.appendChild(fSel);
    box.appendChild(row2);

    /* Числовые параметры команд — тот же вход, что у основного канваса:
       R/D/N/Dl/L/Fi можно задать до или после построения. */
    const paramsRow = document.createElement('div');
    paramsRow.className = 'rcad-sk-row rcad-sk-params';
    const initialParams = sectionEditor.params ? sectionEditor.params() : {};
    for (const [key, label] of [['r', 'R'], ['d', 'D'], ['n', 'N'], ['dl', 'Dl'], ['L', 'L'], ['fi', 'Fi']]) {
      const lab = document.createElement('span'); lab.textContent = label;
      const input = document.createElement('input');
      input.type = 'number'; input.step = 'any'; input.className = 'rcad-cell-in';
      input.dataset.param = key;
      input.value = initialParams[key] == null ? '' : String(initialParams[key]);
      input.title = 'Параметр команды сечения';
      input.onchange = () => sectionEditor && sectionEditor.setParam(key, input.value);
      paramsRow.appendChild(lab); paramsRow.appendChild(input);
    }
    box.appendChild(paramsRow);

    /* профиль из библиотеки */
    const libRow = document.createElement('div');
    libRow.className = 'rcad-sk-row';
    const libLbl = document.createElement('span');
    libLbl.textContent = 'Из библиотеки';
    const libSel = document.createElement('select');
    libSel.className = 'rcad-sk-profile';
    const libOpts = profileOptions(allProfiles());
    const blank = document.createElement('option');
    blank.value = '';
    blank.textContent = libOpts.length ? '— выберите профиль —' : 'библиотека пуста';
    libSel.appendChild(blank);
    for (const o of libOpts) {
      const op = document.createElement('option');
      op.value = o.value;
      op.textContent = o.label;
      libSel.appendChild(op);
    }
    libSel.onchange = () => {
      if (!libSel.value) return;
      const rec = profileByIdAny(libSel.value);
      const t = Math.abs(Number(thick) || 16);
      const raw = rec ? geomOf(rec, t) : null;
      if (!raw) { toast('Профиль не найден', 'err'); return; }
      if (!sectionEditor) return;
      /* библиотечный профиль хранится ПРИВЯЗАННЫМ к началу (profilelib.js) —
         в редактор он попадает в том же виде, а в СК модели верхней грани
         зеркалится (иначе редактор показал бы перевёрнутое сечение) */
      const anchored = anchorProfile(raw);
      if (!anchored) { toast('Профиль пуст', 'err'); return; }
      const model = sectionFromEditor(anchored.prof, sectionFrontNum(info.front), t);
      sectionEditor.setContext({
        prof: model, front: info.front, thk: info.thk, idx: info.idx, own: info.own
      });
      sectionLoadedKey = '';
      sectionDirty = true;
      refreshSectionFields();
    };
    libRow.appendChild(libLbl);
    libRow.appendChild(libSel);
    box.appendChild(libRow);

    /* кнопки */
    const acts = document.createElement('div');
    acts.className = 'rcad-sk-actions';
    const mk = (label, title, fn, dis) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rcad-tree-btn';
      b.textContent = label;
      b.title = title;
      b.disabled = !!dis;
      b.onclick = fn;
      acts.appendChild(b);
      return b;
    };
    mk('Из библиотеки…', 'Взять профиль из библиотеки профилей', () => pickSectionFromLibrary());
    mk('Сохранить в библиотеку…', 'Сохранить нарисованное сечение в библиотеку профилей',
      () => saveSectionDraftToLibrary());
    mk('Применить к операции', 'Записать сечение в операцию (в модель — по «Применить»)',
      () => sectionEditor && sectionEditor.apply(),
      !(sectionCtx && sectionCtx.own !== false));
    mk('Очистить', 'Очистить холст сечения', () => sectionEditor && sectionEditor.clear());
    box.appendChild(acts);

    refreshSectionFields();
    requestAnimationFrame(() => sectionEditor.render());
  }

  /**
   * Открыть редактор сечения.
   * @param {number|null} idx индекс операции; null — новое сечение (pending)
   */
  function openEditor(idx) {
    const cut = idx == null ? null : (panel.cuts || [])[idx];
    if (idx != null && !cut) { toast('Операция не найдена', 'err'); return false; }
    let own = true;
    if (cut) {
      const side = cutSide(cut, thick);
      own = sideState(side, getFace()).own;
    }
    sectionCtx = {
      idx: idx == null ? null : idx,
      /* Для нового сечения грань берём из назначаемой операции (или текущей
         грани детали). Иначе «Паз с профилем» на верхней грани ошибочно
         открывался бы в каноне нижней грани и попал бы в модель на другую
         сторону толщины. */
      front: cut
        ? (cut.front ? 'top' : 'bottom')
        : ((state.assign && state.assign.params && state.assign.params.side === 'top')
          || (!state.assign && getFace() === 'top') ? 'top' : 'bottom'),
      /* Чужая сторона открывается только для просмотра: профиль виден, холст
         и «Применить» остаются заблокированными правилом sideState. */
      own,
      title: cut ? (kindLabel(kindOfCut(cut)) + ' #' + (idx + 1)) : 'Новый паз с профилем',
    };
    sectionDraft = null;
    sectionDirty = false;
    sectionOffset = 0;
    sectionLoadedKey = '';
    openSketchPanel('section');
    setTarget('section');
    /* Если панель уже была открыта, openSketchPanel не пересобирает её DOM.
       Без refreshPanel редактор продолжал бы показывать предыдущую операцию. */
    refreshPanel();
    return true;
  }

  /**
   * «Применить к операции»: сечение из редактора → карта правок операции.
   *
   * Запись идёт существующим путём: applySectionEdit кладёт в карту
   * {profEdited, profElems, profCc, w, d, params.side}; в модель её переносит
   * applyEdits (ui.js) вместе с гейтом стороны итерации A.
   *
   * @param {object} prof контур в СК редактора (канон: грань при Y=0)
   */
  function applySectionToOp(prof) {
    if (!prof) { fail('Сечение не нарисовано'); return false; }
    if (!prof.closed) { fail('Сечение должно быть одним замкнутым контуром'); return false; }
    const t = Math.abs(thick || 16);
    if (sectionCtx && sectionCtx.idx == null) {
      /* НОВОЕ сечение (pending): операция ещё не создана. Если назначение
         «Паз с профилем» уже активно, сразу завершаем его — не заставляем
         пользователя дважды возвращаться на канвас детали и повторно
         подтверждать одну и ту же операцию. */
      state.sectionPending = { prof: JSON.parse(JSON.stringify(prof)), front: sectionCtx.front };
      if (commitPendingSection && commitPendingSection()) {
        refreshSectionFields();
        return true;
      }
      toast('Сечение готово — подтвердите создание операции', 'ok');
      refreshSectionFields();
      return true;
    }
    const idx = sectionCtx ? sectionCtx.idx : null;
    const cut = idx == null ? null : (panel.cuts || [])[idx];
    if (!cut) { fail('Операция не найдена'); return false; }
    /* ПРАВИЛО СТОРОНЫ (итерация A): чужую сторону не правим */
    if (!sideState(cutSide(cut, t), getFace()).own) {
      fail('Операция на другой стороне — переключите сторону, чтобы править');
      return false;
    }
    /* грань — из панели сечения */
    const front = (sectionCtx.front === 'top') ? 'top' : 'bottom';
    if ((cut.front ? 'top' : 'bottom') !== front) {
      applyParamTo(cut, 'profileGroove', 'side', front, t);
    }
    /* сечение — каноном (грань при Y=0); посадку на грань делает
       placeSectionOnFace внутри applySectionEdit */
    if (!applySectionEdit(cut, 'profileGroove', prof, t, idx, cutEdits, { keep: true, final: true })) {
      fail('Сечение не применено');
      return false;
    }
    sectionDirty = false;
    sectionDraft = null;
    sectionLoadedKey = '';
    draw();
    refreshPanel();
    toast('Сечение применено к операции', 'ok');
    return true;
  }

  /** Профиль из библиотеки — в редактор сечения (копия геометрии). */
  function pickSectionFromLibrary() {
    const opts = profileOptions(allProfiles());
    if (!opts.length) { toast('Библиотека профилей пуста', 'info'); return false; }
    const box = getSectionBox();
    const sel = box ? box.querySelector('select.rcad-sk-profile') : null;
    if (sel) { sel.focus(); return true; }
    toast('Выберите профиль в списке панели сечения', 'info');
    return false;
  }

  /** Сохранить нарисованное сечение (черновик) в библиотеку профилей. */
  function saveSectionDraftToLibrary() {
    /* Библиотека всегда хранит канон редактора (грань Y=0, глубина +Y),
       а не model-координаты верхней грани. Иначе сохранённый профиль
       зеркалится при повторной загрузке. */
    const live = sectionEditor ? sectionEditor.contour() : null;
    const prof = live ? offsetContourX(live, -sectionOffset) : sectionDraft;
    if (!prof || !prof.elems || !prof.elems.length) {
      /* черновика нет — сохраняем сечение операции (как раньше) */
      if (sectionCtx && sectionCtx.idx != null) return saveSectionToLibrary(sectionCtx.idx);
      toast('Сечение не нарисовано', 'err');
      return false;
    }
    const rec = addProfile({
      name: 'Профиль ' + (sectionCtx && sectionCtx.title ? sectionCtx.title : ''),
      prof: { ccw: prof.ccw !== false, elems: prof.elems }
    });
    if (!rec) { toast('Профиль не сохранён', 'err'); return false; }
    refreshPanel();
    toast('Профиль сохранён: ' + rec.name, 'ok');
    return true;
  }

  /* ---------- публичный интерфейс контроллера ---------- */

  return {
    /** Собрать DOM панели «Сечение паза» в box. */
    buildPanel,
    /** Открыть редактор сечения для операции idx (null — новый pending). */
    openEditor,
    /** Применить сечение из редактора к операции. */
    apply: () => (sectionEditor ? sectionEditor.apply() : false),
    clear: () => (sectionEditor ? sectionEditor.clear() : false),
    /** Состояние редактора для публичного API (sketchMode.section.state()). */
    getState: () => {
      if (!sectionEditor) return null;
      /* «dirty» ведём здесь: перезагрузка контекста в редакторе сбрасывает
         его собственный флаг, а несохранённое сечение живёт в sectionDraft.
         «own» считаем СВЕЖЕ: после смены грани операция могла оказаться
         на другой стороне — правило стороны (итерация A) должно это видеть. */
      const own = sectionCtx && sectionCtx.idx != null
        ? sideState(cutSide((panel.cuts || [])[sectionCtx.idx] || {}, thick), getFace()).own
        : true;
      return { ...sectionEditor.state(), own, dirty: sectionDirty };
    },
    /** Контур сечения в СК редактора (null — холст пуст). */
    getContour: () => (sectionEditor ? sectionEditor.contour() : null),
    getModel: () => (sectionEditor && sectionEditor.model ? sectionEditor.model() : null),
    /** Выбрать инструмент рисования в редакторе сечения. */
    setTool: (t, variant) => sectionEditor && sectionEditor.setTool(t, variant),
    setSelection: ids => sectionEditor && sectionEditor.setSelection(ids),
    selectAll: () => sectionEditor && sectionEditor.selectAll(),
    applyConstraint: (type, n) => sectionEditor && sectionEditor.applyConstraint(type, n),
    removeConstraints: () => sectionEditor && sectionEditor.removeConstraints(),
    setDimValue: (id, value) => sectionEditor && sectionEditor.setDimValue(id, value),
    setParam: (key, value) => sectionEditor && sectionEditor.setParam(key, value),
    /** Локальная история сечения (Ctrl+Z/Y в цели «Сечение»). */
    undo: () => !!(sectionEditor && sectionEditor.undo()),
    redo: () => !!(sectionEditor && sectionEditor.redo()),
    canUndo: () => !!(sectionEditor && sectionEditor.canUndo()),
    canRedo: () => !!(sectionEditor && sectionEditor.canRedo()),
    finish: () => !!(sectionEditor && sectionEditor.finish()),
    cancel: () => !!(sectionEditor && sectionEditor.cancel()),
    key: ev => !!(sectionEditor && sectionEditor.key && sectionEditor.key(ev)),
    deleteSelection: () => !!(sectionEditor && sectionEditor.deleteSelection()),
    /** Проектирование точки из СК сечения на экран. */
    project: p => (sectionEditor ? sectionEditor.project(p) : null),
    view: () => (sectionEditor ? sectionEditor.view() : null),
    /** Открыт ли редактор сечения (sectionCtx задан). */
    isOpen: () => !!sectionCtx,
    /** Создан ли singleton-редактор (панель сечения собиралась хотя бы раз). */
    hasEditor: () => !!sectionEditor,
    /** Пересчитать enabled/editable редактора (после смены цели или стороны). */
    syncEnabled: syncSectionEnabled,
    /** Перерисовать поля габарита панели сечения. */
    refreshFields: refreshSectionFields,
  };
}
