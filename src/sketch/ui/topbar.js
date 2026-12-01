import { icon } from '../../ui/design/icons.js';

/**
 * Верхняя панель 2D-режима (вынесено из ui.js, Ф1 декомпозиции —
 * docs/agents/2d-refactor-plan.md).
 *
 * ПРИМЕЧАНИЕ (Ф3): это всё ещё оверлей мимо конвенции тулбаров главного
 * модуля. К следующему шагу панель переезжает в бэнды src/toolbar.js
 * (регистрация, докинг, стейт в localStorage) — состав кнопок сохранится.
 *
 * @param {HTMLElement} topbar контейнер полосы
 * @param {object} ctx зависимости замыкания ui.js
 * @returns {{ topBtn: Function, sideBtn: object|null }}
 */
export function createTopbar(topbar, ctx) {
  const {
    editable, face, SIDE_NAME, setFace, fitAll, view3d, rw, rh, draw, state,
    toast, setSnapMode, snapUi, syncSnapUi, toggleSnapMenu,
    undo, redo, refreshSelectionInfo, apply, saveModel, syncThemeButton,
    cancel, el
  } = ctx;

  const topBtn = (label, fn, cls, iconName) => {
    const b = document.createElement('button');
    b.type = 'button';
    if (cls) b.className = cls;
    if (iconName) {
      b.innerHTML = icon(iconName, { size: 14 });
      b.title = label;
      b.setAttribute('aria-label', label);
    } else {
      b.textContent = label;
    }
    b.onclick = fn;
    topbar.appendChild(b);
    return b;
  };

  let sideBtn = null;
  if (editable) {
    sideBtn = topBtn('Сторона: ' + (SIDE_NAME[face] || face), () => setFace(face === 'top' ? 'bottom' : 'top'));
    const sep = el('span', '');
    sep.className = 'rcad-sep';
    topbar.appendChild(sep);
  }
  // --- навигация вида ---
  topBtn('Показать всё', fitAll, 'rcad-nav', 'fit');
  topBtn('Приблизить', () => { view3d.zoomAt(rw / 2, rh / 2, 1 / 1.25, rw, rh); draw(); }, 'rcad-nav', 'zoomIn');
  topBtn('Отдалить', () => { view3d.zoomAt(rw / 2, rh / 2, 1.25, rw, rh); draw(); }, 'rcad-nav', 'zoomOut');
  if (editable) {
    const sep2 = el('span', '');
    sep2.className = 'rcad-sep';
    topbar.appendChild(sep2);
    const autoBtn = topBtn('Авторазмер', () => {
      state.autoDim = !state.autoDim;
      autoBtn.classList.toggle('rcad-on', state.autoDim);
      toast(state.autoDim ? 'Авторазмер: включён' : 'Авторазмер: выключен');
    }, 'rcad-nav');
    autoBtn.title = 'После построения отрезка/прямоугольника ставить размер автоматически';
    const sep3 = el('span', '');
    sep3.className = 'rcad-sep';
    topbar.appendChild(sep3);
    // --- привязки и сетка (БАЗИС) ---
    const orthoBtn = topBtn('Орто', () => {
      setSnapMode('ortho', !state.snaps.ortho);
      toast('Орто: ' + (state.snaps.ortho ? 'включён' : 'выключен'));
    }, 'rcad-nav');
    orthoBtn.title = 'Привязка к горизонтали/вертикали от базовой точки';
    snapUi.orthoBtn = orthoBtn;

    // Полярное отслеживание (AutoCAD F10) — луч-подсказка с угловой подписью.
    // Как орто, взаимоисключающе с ним (AutoCAD: F8/F10).
    const polarBtn = topBtn('Полярная', () => {
      setSnapMode('polar', !state.snaps.polar);
      toast('Полярная: ' + (state.snaps.polar ? 'включена' : 'выключена'));
    }, 'rcad-nav');
    polarBtn.title = 'Полярное отслеживание: угол кратен 15°, луч-подсказка с углом';
    snapUi.polarBtn = polarBtn;
    syncSnapUi();

    const gridBtn = topBtn('Сетка', () => {
      state.showGrid = !state.showGrid;
      state.snaps.grid = state.showGrid;
      gridBtn.classList.toggle('rcad-on', state.showGrid);
      draw();
    }, 'rcad-nav');
    gridBtn.title = 'Показать сетку и привязку к её узлам (шаг 10 мм)';

    const snapBtn = topBtn('Привязки', ev => toggleSnapMenu(snapBtn), 'rcad-nav');
    snapBtn.title = 'Состав активных привязок';

    const sep4 = el('span', '');
    sep4.className = 'rcad-sep';
    topbar.appendChild(sep4);
    // --- история ---
    topBtn('Отменить (Ctrl+Z)', undo, 'rcad-nav', 'undo');
    topBtn('Повторить (Ctrl+Y)', redo, 'rcad-nav', 'redo');
    const selBtn = topBtn('Снять выделение', () => {
      state.sel.clear(); state.selGranular = false; refreshSelectionInfo(); draw();
    }, 'rcad-nav');
    selBtn.title = 'Снять выделение (Esc)';
  }
  topBtn('Применить', apply, 'rcad-primary');
  if (editable) {
    const saveBtn = topBtn('Сохранить', saveModel, 'rcad-primary');
    saveBtn.title = 'Применить правки к детали и вернуться в 3D (файл — Ctrl+S в 3D)';
  }
  const themeBtn = topBtn('Тема', null, 'rcad-nav');
  themeBtn.setAttribute('data-bv-theme-toggle', '');
  syncThemeButton();
  topBtn('Отмена', cancel);

  return { topBtn, sideBtn };
}
