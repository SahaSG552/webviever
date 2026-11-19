import { icon, iconEl } from '../../ui/design/icons.js';

/**
 * Вертикальная палитра инструментов в стиле rcad: группы, иконка 20×20,
 * активный инструмент залит акцентом. Подпись — в `title`, чтобы не съедать ширину.
 *
 * @param {HTMLElement} root контейнер палитры
 * @param {{groups: Array, onSelect: (item: object) => void}} opts
 */
export function createPalette(root, { groups, onSelect, variantsOf }) {
  const buttons = new Map();
  let menu = null;

  /* Всплывающий список вариантов семейства (solidcraft: шеврон у кнопки
     семейства → поп-ап со всеми вариантами, toolbar.rs:1732-1759). */
  function closeMenu() {
    if (menu) { menu.remove(); menu = null; }
    document.removeEventListener('pointerdown', onDocDown, true);
  }
  function onDocDown(ev) {
    if (menu && !menu.contains(ev.target)) closeMenu();
  }
  function openVariants(anchor, item, variants) {
    closeMenu();
    menu = document.createElement('div');
    menu.className = 'rcad-variant-menu';
    for (const v of variants) {
      const row = document.createElement('button');
      row.type = 'button';
      row.textContent = v.title;
      row.dataset.variant = v.id;
      row.addEventListener('click', () => { closeMenu(); onSelect(item, v.id); });
      menu.appendChild(row);
    }
    document.body.appendChild(menu);
    const r = anchor.getBoundingClientRect();
    menu.style.left = Math.round(r.right + 4) + 'px';
    menu.style.top = Math.round(r.top) + 'px';
    document.addEventListener('pointerdown', onDocDown, true);
  }

  for (const group of groups) {
    const g = document.createElement('div');
    g.className = 'rcad-palette-group';

    if (group.label) {
      const l = document.createElement('div');
      l.className = 'rcad-palette-label';
      l.textContent = group.label;
      g.appendChild(l);
    }

    for (const item of group.items) {
      const b = document.createElement('button');
      b.className = 'rcad-tool';
      b.type = 'button';
      b.dataset.id = item.id;
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', item.title);
      b.title = item.key ? `${item.title} (${item.key})` : item.title;
      if (item.disabled) b.disabled = true;

      const ic = iconEl(item.icon, { size: 20 });
      if (ic) b.appendChild(ic);
      else b.textContent = '?';

      const variants = variantsOf ? (variantsOf(item.id) || []) : [];
      b.addEventListener('click', () => {
        if (b.disabled) return;
        // кнопка семейства запускает последний использованный вариант
        onSelect(item, variants.length ? undefined : undefined);
      });

      if (variants.length > 1) {
        // семейство: основная кнопка + шеврон со списком вариантов (solidcraft)
        const wrap = document.createElement('div');
        wrap.className = 'rcad-tool-wrap';
        const caret = document.createElement('button');
        caret.className = 'rcad-tool-caret-btn';
        caret.type = 'button';
        caret.title = item.title + ' — варианты построения';
        caret.setAttribute('aria-label', item.title + ' — варианты построения');
        caret.innerHTML = icon('chevronDown', { size: 9 });
        caret.addEventListener('click', ev => {
          ev.stopPropagation();
          if (b.disabled) return;
          openVariants(caret, item, variants);
        });
        wrap.appendChild(b);
        wrap.appendChild(caret);
        g.appendChild(wrap);
      } else {
        g.appendChild(b);
      }
      buttons.set(item.id, b);
    }

    root.appendChild(g);
  }

  function setActive(id) {
    for (const [key, b] of buttons) {
      b.setAttribute('aria-pressed', key === id ? 'true' : 'false');
    }
  }

  function setEnabled(id, on) {
    const b = buttons.get(id);
    if (b) b.disabled = !on;
  }

  function setTitle(id, title) {
    const b = buttons.get(id);
    if (b) b.title = title;
  }

  return { element: root, setActive, setEnabled, setTitle, buttons, closeMenu };
}

/**
 * Состав палитры редактора скетча.
 * Порядок групп — по БАЗИС-Мебельщику (Строить / Править / Размеры / Операции).
 */
export function sketchPaletteGroups({ canEdit = true } = {}) {
  const groups = [
    {
      id: 'select',
      label: '',
      items: [
        { id: 'select', icon: 'select', title: 'Выбор', key: 'Esc' }
      ]
    },
    {
      id: 'geometry',
      label: 'Геометрия',
      items: [
        { id: 'line', icon: 'line', title: 'Отрезок', key: 'L' },
        { id: 'polyline', icon: 'polyline', title: 'Ломаная', key: 'P' },
        { id: 'rect', icon: 'rect', title: 'Прямоугольник', key: 'R' },
        { id: 'circle', icon: 'circle', title: 'Окружность', key: 'C' },
        { id: 'arc', icon: 'arc', title: 'Дуга', key: 'A' },
        { id: 'slot', icon: 'slot', title: 'Слот', key: 'Shift+Y' },
        { id: 'polygon', icon: 'polygon', title: 'Многоугольник', key: 'Shift+J' },
        { id: 'ellipse', icon: 'ellipse', title: 'Эллипс', key: 'E' },
        { id: 'spline', icon: 'spline', title: 'Сплайн', key: 'S' }
      ]
    },
    {
      id: 'edit',
      label: 'Правка',
      items: [
        { id: 'trim', icon: 'trim', title: 'Обрезать/продлить до границы', key: 'T' },
        { id: 'extend', icon: 'extend', title: 'Продлить', key: 'X' },
        { id: 'split2', icon: 'split', title: 'Разбить элемент 2 точками', key: 'Shift+S' },
        { id: 'loop', icon: 'contour', title: 'Контур целиком (выбрать/перенести)' },
        { id: 'join', icon: 'join', title: 'Соединить элементы в контур', key: 'Shift+O' },
        { id: 'explode', icon: 'explode', title: 'Разорвать контур на элементы', key: 'Shift+R' },
        { id: 'move', icon: 'move', title: 'Перемещение', key: 'Shift+V' },
        { id: 'rotate', icon: 'rotate', title: 'Поворот вокруг точки', key: 'Shift+T' },
        /* modify-операции solidcraft (sketch_modify_ui.rs, enum Mod) */
        { id: 'mirror', icon: 'mirror', title: 'Зеркало', key: 'Shift+Z' },
        { id: 'copy', icon: 'copy', title: 'Копия', key: 'Shift+D' },
        { id: 'scale', icon: 'scale', title: 'Масштаб', key: 'Shift+Q' },
        { id: 'pattern', icon: 'pattern', title: 'Массив (прямоугольный/круговой)', key: 'Shift+W' },
        { id: 'offset', icon: 'offset', title: 'Смещение контура', key: 'O' },
        { id: 'fillet', icon: 'fillet', title: 'Скругление (сопряжение)', key: 'N' },
        { id: 'edge', icon: 'edges', title: 'Кромка (назначить на ребро)', key: 'Shift+K' },
        { id: 'cutout', icon: 'cutout', title: 'Вырез (новый контур)', key: 'Shift+C' },
        { id: 'assign', icon: 'assign', title: 'Назначить сущность (операция)', key: 'Shift+A' },
        { id: 'union', icon: 'union', title: 'Объединить контуры', key: 'M' },
        { id: 'subtract', icon: 'subtract', title: 'Вычесть контур', key: 'Shift+U' },
        { id: 'intersect', icon: 'intersect', title: 'Пересечение контуров', key: 'Shift+I' }
      ]
    },
    {
      id: 'construct',
      label: 'Построения',
      items: [
        { id: 'xline', icon: 'xline', title: 'Прямая (бесконечная)', key: 'Shift+L' },
        { id: 'auxParallel', icon: 'parallelLine', title: 'Параллельная прямая', key: 'Shift+P' },
        { id: 'auxNormal', icon: 'normalLine', title: 'Нормаль к элементу', key: 'Shift+N' },
        { id: 'bisector', icon: 'bisector', title: 'Биссектриса угла', key: 'Shift+B' },
        { id: 'rubber', icon: 'rubber', title: 'Резиновая нить (деформация)', key: 'Shift+G' }
      ]
    },
    {
      id: 'constraints',
      label: 'Ограничения',
      items: [
        { id: 'coincident', icon: 'coincident', title: 'Совпадение', key: 'J' },
        { id: 'horizontal', icon: 'horizontal', title: 'Горизонталь', key: 'H' },
        { id: 'vertical', icon: 'vertical', title: 'Вертикаль', key: 'U' },
        { id: 'parallel', icon: 'parallel', title: 'Параллель', key: 'Q' },
        { id: 'perpendicular', icon: 'perpendicular', title: 'Перпендикуляр', key: 'W' },
        { id: 'tangent', icon: 'tangent', title: 'Касание', key: 'Shift+A' },
        { id: 'equalLength', icon: 'equal', title: 'Равная длина', key: 'Z' },
        { id: 'equalRadius', icon: 'equalRadius', title: 'Равный радиус', key: 'Y' },
        { id: 'fixPoint', icon: 'fixPoint', title: 'Фиксация', key: 'F' },
        { id: 'unconstrain', icon: 'close', title: 'Снять ограничение (с выделенного)', key: 'Shift+X' }
      ]
    },
    {
      id: 'dimensions',
      label: 'Размеры',
      items: [
        { id: 'dim', icon: 'dim', title: 'Размер', key: 'D' },
        { id: 'dims', icon: 'dimHorizontal', title: 'Размеры по БАЗИС', key: 'G' }
      ]
    },
    {
      id: 'panels',
      label: 'Панели',
      items: [
        { id: 'edit', icon: 'edit', title: 'Редактирование детали', key: 'Shift+E' },
        { id: 'mat', icon: 'material', title: 'Материал', key: 'Shift+M' },
        { id: 'furn', icon: 'furniture', title: 'Фурнитура', key: 'Shift+F' },
        { id: 'details', icon: 'sketch', title: 'Скетч', key: 'B' },
        { id: 'entities', icon: 'entities', title: 'Сущности' },
        { id: 'ops', icon: 'drilling', title: 'Операции', key: 'I' },
        { id: 'gaps', icon: 'grooves', title: 'Пазы', key: 'Shift+G' },
        { id: 'edges', icon: 'edges', title: 'Кромки', key: 'E' },
        { id: 'contour', icon: 'contour', title: 'Контур и вырезы', key: 'Shift+R' },
        { id: 'expressions', icon: 'expressions', title: 'Константы', key: 'K' },
        { id: 'cons', icon: 'constraints', title: 'Ограничения' }
      ]
    }
  ];

  if (!canEdit) {
    for (const g of groups) {
      if (g.id === 'select' || g.id === 'panels') continue;
      for (const it of g.items) it.disabled = true;
    }
  }
  return groups;
}

