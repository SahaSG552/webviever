import { makeToolbar, ensureBand, unmountToolbar, setForeignToolbarsHidden, groupBand } from '../../toolbar.js';
import { COMMANDS, CONSTRAINTS, ACTIONS, PANELS } from '../commands.js';

/** Команды бэнда из реестра (группы §3.1, как тулбары Rhino). */
const groupCmds = group => COMMANDS.filter(c => c.group === group);

/**
 * Тулбары 2D-режима в бэндах toolbar.js (Ф3а плана 2д-рефакторинга —
 * docs/agents/2d-refactor-plan.md): те же докинг/перемещение/сворот и стейт
 * в localStorage, что у полос главного модуля. Состав кнопок — прежний
 * (верхняя панель Ф1); перегруппировка по §3.1 — Ф5.
 *
 * Кнопки помечаются классом .sk2d-tb: в режиме body.sk2d прячутся только
 * тулбары 3D, полосы с .sk2d-tb остаются видимы.
 *
 * @param {object} ctx зависимости замыкания ui.js (getFace — живая сторона)
 * @returns {{ sideBtn: object|null, cleanup: Function }} sideBtn.setText —
 *   подпись «Сторона: …»; cleanup — размонтирование при выходе из 2D-режима.
 */
export function mountSketchToolbars(ctx) {
  const {
    editable, getFace, SIDE_NAME, setFace, fitAll, view3d, rw, rh, draw, state,
    toast, setSnapMode, snapUi, syncSnapUi, toggleSnapMenu,
    undo, redo, refreshSelectionInfo, apply, saveModel, syncThemeButton,
    cancel, setTool, applyConstraint, applyTangency, removeConstraintsOnSelection,
    placeAutoDims, togglePanel, openSketchPanel
  } = ctx;

  // ссылка для кнопок командных бэндов (setTool синхронизирует их состояние сам)
  let setToolRef = () => {};
  if (setTool) setToolRef = setTool;
  /**
   * Кнопка инструмента. Если у команды есть варианты построения — split-кнопка
   * с выпадающим списком (Rhino: шеврон на кнопке инструмента).
   * Основной клик — последний использованный вариант (или первый),
   * стрелка — меню всех вариантов с иконками и тултипами.
   */
  const toolBtn = c => {
    const variants = c.variants || [];
    if (!variants.length) {
      return {
        entryId: c.id,
        entryKind: 'tool',
        icon: c.icon,
        title: c.title + (c.key ? ` (${c.key})` : ''),
        onClick: () => setToolRef(c.tool)
      };
    }
    // Split-кнопка: items — варианты, cur — последняя иконка варианта
    const items = variants.map(v => ({
      icon: c.icon,  // TODO: своя иконка для каждого варианта
      title: v.title + (v.aliases && v.aliases.length ? ` (${v.aliases[0]})` : ''),
      onClick: () => setToolRef(c.tool, v.id)
    }));
    return {
      entryId: c.id,
      entryKind: 'tool',
      icon: c.icon,
      title: c.title + (c.key ? ` (${c.key})` : ''),
      items,
      cur: () => {
        // TODO: вернуть иконку текущего варианта
        return c.icon;
      },
      onClick: () => setToolRef(c.tool)
    };
  };
  const panelBtn = p => ({
    entryId: p.id,
    entryKind: 'panel',
    icon: p.icon,
    title: p.title + (p.key ? ` (${p.key})` : ''),
    onClick: () => openSketchPanel(p.id)
  });
  const constraintBtn = c => ({
    entryId: c.id,
    entryKind: 'constraint',
    icon: c.icon,
    title: c.title + (c.key ? ` (${c.key})` : ''),
    onClick: () => applyConstraint(c.id, c.arity)
  });
  const actionBtn = (a, onClick) => ({
    entryId: a.id,
    entryKind: 'action',
    icon: a.icon,
    title: a.title + (a.key ? ` (${a.key})` : ''),
    onClick
  });

  const mark = tb => {
    tb.el.classList.add('sk2d-tb');
    tb.el.querySelectorAll('.tbody button').forEach(b => b.classList.add('sk2d-tb'));
    return tb;
  };
  // кнопка по data-bid «<ls>:<title…>» (префикс) — доступ вне makeToolbar
  const btnOf = (tb, ls, title) => tb.el.querySelector('.tbody button[data-bid^="' + ls + ':' + title + '"]');
  const zoom = (f, ic, t) => ({ icon: ic, title: t, onClick: () => { view3d.zoomAt(rw / 2, rh / 2, f, rw, rh); draw(); } });

  /* --- Вид: вписать, зум, тема --- */
  const viewtb = mark(makeToolbar({
    ls: 'bv.sk2d.viewtb', side: 'top', title: '2D: Вид', icon: 'fit',
    buttons: [
      { icon: 'fit', title: 'Показать всё', onClick: fitAll },
      zoom(1 / 1.25, 'zoomIn', 'Приблизить'),
      zoom(1.25, 'zoomOut', 'Отдалить'),
      { sep: 1 },
      toolBtn(COMMANDS.find(c => c.id === 'select')),
      { sep: 1 },
      { icon: 'moon', title: 'Тема', onClick: () => {} }
    ]
  }));
  ensureBand('bv.sk2d.viewtb', 'top');
  const themeBtn = btnOf(viewtb, 'bv.sk2d.viewtb', 'Тема');
  if (themeBtn) {
    themeBtn.setAttribute('data-bv-theme-toggle', '');
    themeBtn.addEventListener('click', () => syncThemeButton());
    syncThemeButton();
  }

  let sideApi = null;
  if (editable) {
    /* --- Документ: сторона, применить, сохранить, отмена --- */
    const doctb = mark(makeToolbar({
      ls: 'bv.sk2d.doctb', side: 'top', title: '2D: Документ', icon: 'check',
      buttons: [
        {
          label: () => 'Сторона: ' + (SIDE_NAME[getFace()] || getFace()),
          title: 'Переключить сторону (лицевая ↔ обратная)',
          onClick: () => setFace(getFace() === 'top' ? 'bottom' : 'top')
        },
        { sep: 1 },
        { icon: 'check', title: 'Применить (правки в модель, редактор остаётся открытым)', onClick: apply },
        { icon: 'save', title: 'Применить правки к детали и вернуться в 3D (файл — Ctrl+S в 3D)', onClick: saveModel },
        { icon: 'close', title: 'Отмена — выйти без применения', onClick: cancel }
      ]
    }));
    ensureBand('bv.sk2d.doctb', 'top');
    sideApi = {
      setText: t => {
        const b = btnOf(doctb, 'bv.sk2d.doctb', 'Сторона');
        if (b) b.textContent = t;
      }
    };
  }

  if (editable) {
    /* --- Рисование (Rhino Curve Drawing): геометрия из реестра --- */
    const drawtb = mark(makeToolbar({
      ls: 'bv.sk2d.drawtb', side: 'top', title: '2D: Рисование', icon: 'line',
      buttons: groupCmds('geometry').map(toolBtn)
    }));
    ensureBand('bv.sk2d.drawtb', 'top');

    /* --- Правка кривых (Rhino Curve Tools): trim/extend/offset/fillet/… --- */
    const curvetb = mark(makeToolbar({
      ls: 'bv.sk2d.curvetb', side: 'top', title: '2D: Правка кривых', icon: 'trim',
      buttons: groupCmds('edit').map(toolBtn)
    }));
    ensureBand('bv.sk2d.curvetb', 'top');

    /* --- Построения: вспомогательная геометрия --- */
    const constructtb = mark(makeToolbar({
      ls: 'bv.sk2d.constructtb', side: 'top', title: '2D: Построения', icon: 'xline',
      buttons: groupCmds('construct').map(toolBtn)
    }));
    ensureBand('bv.sk2d.constructtb', 'top');

    /* --- Ограничения и действия над выделением --- */
    const constrainttb = mark(makeToolbar({
      ls: 'bv.sk2d.constrainttb', side: 'top', title: '2D: Ограничения', icon: 'constraints',
      buttons: [
        ...CONSTRAINTS.map(constraintBtn),
        ...ACTIONS.filter(a => a.group === 'constraints').map(a => actionBtn(a, () => {
          if (a.id === 'tangent') applyTangency();
          else if (a.id === 'unconstrain') removeConstraintsOnSelection();
        }))
      ]
    }));
    ensureBand('bv.sk2d.constrainttb', 'top');

    /* --- Трансформ (Rhino Transform): move/rotate/mirror/scale/array/… --- */
    const transtb = mark(makeToolbar({
      ls: 'bv.sk2d.transtb', side: 'top', title: '2D: Трансформ', icon: 'move',
      buttons: groupCmds('transform').map(toolBtn)
    }));
    ensureBand('bv.sk2d.transtb', 'top');

    /* --- Размеры (Rhino Dimension): типы размера + авторазмер --- */
    const DIM_LS = 'bv.sk2d.dimtb';
    const DIM_VARIANTS = [
      { id: 'dimlinear', v: 'linear', t: 'Линейный размер (по оси X/Y)' },
      { id: 'dimaligned', v: 'aligned', t: 'Параллельный размер (по двум точкам)' },
      { id: 'dimradius', v: 'radius', t: 'Радиус окружности/дуги' },
      { id: 'dimdiameter', v: 'diameter', t: 'Диаметр окружности' },
      { id: 'dimangle', v: 'angle', t: 'Угловой размер между элементами' }
    ];
    const dimtb = mark(makeToolbar({
      ls: DIM_LS, side: 'top', title: '2D: Размеры', icon: 'dimension',
      buttons: [
        toolBtn(COMMANDS.find(c => c.id === 'dim')),
        {
          entryId: 'dimVariants', entryKind: 'variant', icon: 'dim',
          title: 'Тип размера — варианты',
          items: DIM_VARIANTS.map(dv => ({
            icon: 'dim', title: dv.t,
            onClick: () => setToolRef('dim', dv.id)
          }))
        },
        { sep: 1 },
        actionBtn(ACTIONS.find(a => a.id === 'dims'), () => {
          const n = placeAutoDims();
          toast(n ? 'Размеров поставлено: ' + n : 'Размеры не поставлены', n ? 'ok' : 'info');
          togglePanel('dims');
        }),
        { sep: 1 },
        {
          icon: 'dimension',
          title: 'Авторазмер — после построения отрезка/прямоугольника ставить размер автоматически',
          onClick: () => {
            state.autoDim = !state.autoDim;
            const b = btnOf(dimtb, DIM_LS, 'Авторазмер');
            if (b) b.classList.toggle('on', state.autoDim);
            toast(state.autoDim ? 'Авторазмер: включён' : 'Авторазмер: выключен');
          }
        }
      ]
    }));
    ensureBand(DIM_LS, 'top');

    /* --- Привязки: орто, полярная, сетка, состав привязок --- */
    const SNAP_LS = 'bv.sk2d.snaptb';
    const snaptb = mark(makeToolbar({
      ls: SNAP_LS, side: 'top', title: '2D: Привязки', icon: 'snap',
      buttons: [
        {
          icon: 'angle', title: 'Орто — привязка к горизонтали/вертикали от базовой точки',
          onClick: () => { setSnapMode('ortho', !state.snaps.ortho); toast('Орто: ' + (state.snaps.ortho ? 'включён' : 'выключен')); }
        },
        {
          icon: 'angle', title: 'Полярное отслеживание: угол кратен 15°, луч-подсказка с углом',
          onClick: () => { setSnapMode('polar', !state.snaps.polar); toast('Полярная: ' + (state.snaps.polar ? 'включена' : 'выключена')); }
        },
        {
          icon: 'grid', title: 'Сетка: показать сетку и привязку к её узлам (шаг 10 мм)',
          onClick: () => {
            state.showGrid = !state.showGrid;
            state.snaps.grid = state.showGrid;
            const b = btnOf(snaptb, SNAP_LS, 'Сетка');
            if (b) b.classList.toggle('on', state.showGrid);
            draw();
          }
        },
        { icon: 'snap', title: 'Состав активных привязок', onClick: ev => toggleSnapMenu(ev.currentTarget) },
        { icon: 'snap', title: 'Панель привязок и временных опорных точек', onClick: () => openSketchPanel('snaps') }
      ]
    }));
    ensureBand(SNAP_LS, 'top');
    snapUi.orthoBtn = btnOf(snaptb, SNAP_LS, 'Орто');
    snapUi.polarBtn = btnOf(snaptb, SNAP_LS, 'Полярное');
    const gridBtn = btnOf(snaptb, SNAP_LS, 'Сетка');
    if (gridBtn) gridBtn.classList.toggle('on', !!state.showGrid);

    /* --- Правка: история, выделение --- */
    const edittb = mark(makeToolbar({
      ls: 'bv.sk2d.edittb', side: 'top', title: '2D: Правка', icon: 'pencil',
      buttons: [
        { icon: 'undo', title: 'Отменить (Ctrl+Z)', onClick: undo },
        { icon: 'redo', title: 'Повторить (Ctrl+Y)', onClick: redo },
        { sep: 1 },
        { icon: 'select', title: 'Снять выделение (Esc)', onClick: () => { state.sel.clear(); state.selGranular = false; refreshSelectionInfo(); draw(); } }
      ]
    }));
    ensureBand('bv.sk2d.edittb', 'top');
  }

  /* --- Панели: постоянный вход даже после закрытия всех dock-панелей --- */
  const paneltb = mark(makeToolbar({
    ls: 'bv.sk2d.paneltb', side: 'top', title: '2D: Панели', icon: 'panel',
    buttons: PANELS.map(panelBtn)
  }));
  ensureBand('bv.sk2d.paneltb', 'top');

  syncSnapUi();

  // Четыре ряда вместо переполненного одного командного: все кнопки
  // остаются видимыми и кликабельными даже на ширине 1366 px. Группировка
  // делается один раз; дальнейшую раскладку пользователя не перезаписываем.
  const BAND_GROUPS_KEY = 'bv.sk2d.bandgroups.v1';
  let bandsMigrated = false;
  try { bandsMigrated = localStorage.getItem(BAND_GROUPS_KEY) === '1'; } catch (e) {}
  if (!bandsMigrated) {
    const rows = [
      ['bv.sk2d.viewtb', 'bv.sk2d.doctb', 'bv.sk2d.snaptb', 'bv.sk2d.edittb'],
      ['bv.sk2d.paneltb', 'bv.sk2d.drawtb'],
      ['bv.sk2d.curvetb', 'bv.sk2d.constructtb'],
      ['bv.sk2d.transtb', 'bv.sk2d.dimtb', 'bv.sk2d.constrainttb']
    ];
    rows.forEach(groupBand);
    try { localStorage.setItem(BAND_GROUPS_KEY, '1'); } catch (e) {}
  }
  const KEYS = [
    'bv.sk2d.viewtb', 'bv.sk2d.doctb', 'bv.sk2d.snaptb', 'bv.sk2d.edittb',
    'bv.sk2d.paneltb', 'bv.sk2d.drawtb', 'bv.sk2d.curvetb', 'bv.sk2d.constructtb',
    'bv.sk2d.transtb', 'bv.sk2d.dimtb', 'bv.sk2d.constrainttb'
  ];
  // тулбары 3D в режиме скетча скрыты из реестра — их полосы не занимают строки
  setForeignToolbarsHidden(true);
  return {
    sideBtn: sideApi,
    cleanup: () => {
      KEYS.forEach(unmountToolbar);
      setForeignToolbarsHidden(false);
    }
  };
}
