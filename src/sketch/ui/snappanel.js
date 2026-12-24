// snappanel.js — dock-панель привязок 2D-редактора.
// Те же SNAP_MODES и состояние, что в быстром меню тулбара: один источник
// истинны, но постоянный список с галочками, как в Rhino, а не всплывающее меню.
import { SNAP_MODES } from '../snap.js';

export function buildSnapPanel(box, deps) {
  const { state, setSnapMode, draw, clearTempPoints } = deps;

  const hint = document.createElement('div');
  hint.className = 'rcad-panel-note';
  hint.textContent = 'Во время построения или перетаскивания Ctrl (нажать и отпустить, без клика) ставит временную опору; повторный Ctrl снимает её. После завершения редактуры все опоры удаляются';
  box.appendChild(hint);

  for (const mode of SNAP_MODES) {
    const row = document.createElement('label');
    row.className = 'rcad-snaprow';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = !!state.snaps[mode.id];
    cb.dataset.snap = mode.id;
    cb.onchange = () => {
      if (mode.id === 'ortho' || mode.id === 'polar') setSnapMode(mode.id, cb.checked);
      else { state.snaps[mode.id] = cb.checked; draw(); }
    };
    const text = document.createElement('span');
    text.textContent = mode.name;
    text.title = mode.hint;
    row.append(cb, text);
    box.appendChild(row);
  }

  const autoRow = document.createElement('label');
  autoRow.className = 'rcad-snaprow';
  const auto = document.createElement('input');
  auto.type = 'checkbox';
  auto.checked = !!state.autoAxis;
  auto.onchange = () => { state.autoAxis = auto.checked; draw(); };
  const autoText = document.createElement('span');
  autoText.textContent = 'Осевые ограничения';
  autoText.title = 'Автоматически назначать Horizontal/Vertical строго осевому отрезку';
  autoRow.append(auto, autoText);
  box.appendChild(autoRow);

  const tempTitle = document.createElement('div');
  tempTitle.className = 'rcad-panel-subhead';
  tempTitle.textContent = 'Временные опорные точки';
  box.appendChild(tempTitle);
  const list = document.createElement('div');
  list.className = 'rcad-temp-points';
  box.appendChild(list);
  const clear = document.createElement('button');
  clear.type = 'button';
  clear.className = 'rcad-tree-btn';
  clear.textContent = 'Снять все опорные точки';
  clear.onclick = () => clearTempPoints && clearTempPoints();
  box.appendChild(clear);

  function renderTemp() {
    list.innerHTML = '';
    const points = state.tempPoints || [];
    if (!points.length) {
      const empty = document.createElement('div');
      empty.className = 'rcad-panel-note';
      empty.textContent = 'Пока нет — во время редактуры наведите курсор и нажмите Ctrl';
      list.appendChild(empty);
      return;
    }
    for (const p of points) {
      const row = document.createElement('div');
      row.className = 'rcad-snaprow';
      row.textContent = `R${p.id}  X ${p.x.toFixed(2)}  Y ${p.y.toFixed(2)}`;
      list.appendChild(row);
    }
  }
  renderTemp();
  return { renderTemp };
}
