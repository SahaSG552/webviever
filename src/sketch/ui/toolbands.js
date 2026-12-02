import { makeToolbar, ensureBand, unmountToolbar, setForeignToolbarsHidden, mergeBand } from '../../toolbar.js';
import { COMMANDS } from '../commands.js';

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
    cancel, setTool
  } = ctx;

  // ссылка для кнопок командных бэндов (setTool синхронизирует палитру сам)
  let setToolRef = () => {};
  if (setTool) setToolRef = setTool;
  const toolBtn = c => ({
    icon: c.icon,
    title: c.title + (c.key ? ` (${c.key})` : ''),
    onClick: () => setToolRef(c.tool)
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
      buttons: groupCmds('edit').filter(c => c.id !== 'assign' && c.id !== 'edge').map(toolBtn)
    }));
    ensureBand('bv.sk2d.curvetb', 'top');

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
        ...DIM_VARIANTS.map(dv => ({
          icon: 'dim',
          title: dv.t,
          onClick: () => setToolRef('dim', dv.id)
        })),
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
        { icon: 'snap', title: 'Состав активных привязок', onClick: ev => toggleSnapMenu(ev.currentTarget) }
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

  syncSnapUi();

  // два ряда сверху (Ф5д): командные бэнды отдельным рядом, служебные — своим;
  // растащенные пользователем полосы не трогаем
  const ROW_UTIL = ['bv.sk2d.viewtb', 'bv.sk2d.doctb', 'bv.sk2d.snaptb', 'bv.sk2d.edittb'];
  const ROW_CMD = ['bv.sk2d.drawtb', 'bv.sk2d.curvetb', 'bv.sk2d.transtb', 'bv.sk2d.dimtb'];
  mergeBand(ROW_UTIL);
  mergeBand(ROW_CMD);
  const KEYS = [...ROW_UTIL, ...ROW_CMD];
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
