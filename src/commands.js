// commands.js — командная строка в стиле AutoCAD: печатаешь без выделения —
// у курсора строка с фильтром команд, Enter — выполнить.
//
// Реестр команд построен на CommandSpec из solidcraft (src/solidcraft/commands.js):
// у каждой команды есть название, вкладка и группа панели, документация
// параметров и (опционально) горячая клавиша. Палитра показывает название и
// группу команды.
import { createCommandRegistry } from './solidcraft/commands.js';

export function buildCommands(ctx) {
  const registry = createCommandRegistry([
    { id: 'hide-sel', label: 'Скрыть выделенное', tab: 'МОДЕЛЬ', panel: 'Видимость',
      names: ['скрыть', 'hide', 'спрятать', 'h'], params: 'Скрывает выделенные узлы',
      run: () => ctx.hideSel(true) },
    { id: 'show-sel', label: 'Показать выделенное', tab: 'МОДЕЛЬ', panel: 'Видимость',
      names: ['показать', 'show', 's'], params: 'Показывает выделенные узлы',
      run: () => ctx.hideSel(false) },
    { id: 'hide-rest', label: 'Изолировать выделенное', tab: 'МОДЕЛЬ', panel: 'Видимость',
      names: ['скрыть невыделенное', 'изолировать', 'isolate'],
      params: 'Скрывает всё, кроме выделенного', run: () => ctx.hideRest() },
    { id: 'show-all', label: 'Показать все', tab: 'МОДЕЛЬ', panel: 'Видимость',
      names: ['показать все', 'все показать', 'show all'], params: 'Показывает всё',
      run: () => ctx.showAll() },
    { id: 'fit', label: 'Вписать в экран', tab: 'ВИД', panel: 'Камера',
      names: ['вписать', 'fit', 'zoom', 'все'], params: 'Выделенное, иначе вся модель',
      run: () => ctx.zoomFit() },
    { id: 'front', label: 'Вид спереди', tab: 'ВИД', panel: 'Стандартные виды',
      names: ['спереди', 'front'], params: 'Ортогональный вид спереди', run: () => ctx.view('front') },
    { id: 'back', label: 'Вид сзади', tab: 'ВИД', panel: 'Стандартные виды',
      names: ['сзади', 'back'], params: 'Ортогональный вид сзади', run: () => ctx.view('back') },
    { id: 'left', label: 'Вид слева', tab: 'ВИД', panel: 'Стандартные виды',
      names: ['слева', 'left'], params: 'Ортогональный вид слева', run: () => ctx.view('left') },
    { id: 'right', label: 'Вид справа', tab: 'ВИД', panel: 'Стандартные виды',
      names: ['справа', 'right'], params: 'Ортогональный вид справа', run: () => ctx.view('right') },
    { id: 'top', label: 'Вид сверху', tab: 'ВИД', panel: 'Стандартные виды',
      names: ['сверху', 'top', 'план'], params: 'Ортогональный вид сверху', run: () => ctx.view('top') },
    { id: 'bottom', label: 'Вид снизу', tab: 'ВИД', panel: 'Стандартные виды',
      names: ['снизу', 'bottom'], params: 'Ортогональный вид снизу', run: () => ctx.view('bottom') },
    { id: 'iso', label: 'Изометрия', tab: 'ВИД', panel: 'Стандартные виды',
      names: ['изо', 'iso', '3d', 'изометрия'], params: 'Аксонометрический вид', run: () => ctx.view('iso') },
    { id: 'shade', label: 'Режим: заливка', tab: 'ВИД', panel: 'Отображение',
      names: ['заливка', 'shade', 'шейд'], params: 'Сплошная заливка', run: () => ctx.mode('shade') },
    { id: 'edges', label: 'Режим: с гранями', tab: 'ВИД', panel: 'Отображение',
      names: ['грани', 'edges'], params: 'Заливка с рёбрами', run: () => ctx.mode('edges') },
    { id: 'wire', label: 'Режим: каркас', tab: 'ВИД', panel: 'Отображение',
      names: ['каркас', 'wire', 'ваер'], params: 'Только рёбра', run: () => ctx.mode('wire') },
    { id: 'xray', label: 'Режим: рентген', tab: 'ВИД', panel: 'Отображение',
      names: ['рентген', 'xray', 'прозрачный'], params: 'Полупрозрачные панели', run: () => ctx.mode('xray') },
    { id: 'save-file', label: 'Сохранить в model.xml', tab: 'ФАЙЛ', panel: 'Экспорт',
      names: ['сохранить в файл', 'save', 'xml'], params: 'Выгрузка model.xml в файл', run: () => ctx.saveXml() },
    { id: 'save-b3d', label: 'Сохранить в .b3d', tab: 'ФАЙЛ', panel: 'Экспорт',
      names: ['сохранить b3d', 'save b3d', 'b3d'], params: 'Выгрузка модели в бинарный .b3d с проверкой round-trip', run: () => ctx.saveB3d() },
    { id: 'save-b3d-patch', label: 'Сохранить в .b3d (патч исходного файла)', tab: 'ФАЙЛ', panel: 'Экспорт',
      names: ['сохранить b3d патч', 'save b3d patch', 'патч b3d'], params: 'Патч исходного .b3d: сохраняет всё, что нативный writer не моделирует (нужен открытый .b3d)', run: () => ctx.saveB3dPatch() },
    { id: 'save-snap', label: 'Сохранить изменения', tab: 'ФАЙЛ', panel: 'Экспорт',
      names: ['сохранить изменения', 'снимок'], params: 'Снимок состояния модели', run: () => ctx.saveChanges() },
    { id: 'export-step', label: 'Экспорт STEP', tab: 'ФАЙЛ', panel: 'Экспорт',
      names: ['экспорт step', 'step'], params: 'Геометрия в формате STEP', run: () => ctx.exportDoc('step') },
    { id: 'export-stl', label: 'Экспорт STL', tab: 'ФАЙЛ', panel: 'Экспорт',
      names: ['экспорт stl', 'stl'], params: 'Геометрия в формате STL', run: () => ctx.exportDoc('stl') },
    { id: 'export-glb', label: 'Экспорт GLB', tab: 'ФАЙЛ', panel: 'Экспорт',
      names: ['экспорт glb', 'glb'], params: 'Геометрия в формате GLB', run: () => ctx.exportDoc('glb') },
    { id: 'undo', label: 'Отменить', tab: 'ПРАВКА', panel: 'История',
      names: ['отменить', 'undo', 'назад'], params: 'Откат последнего действия', run: () => ctx.undo() },
    { id: 'redo', label: 'Вернуть', tab: 'ПРАВКА', panel: 'История',
      names: ['вернуть', 'redo', 'вперёд'], params: 'Повтор отменённого действия', run: () => ctx.redo() },
    { id: 'brep-all', label: 'Собрать точную геометрию', tab: 'ПРАВКА', panel: 'Геометрия',
      names: ['brep всё', 'собрать всё', 'построить'], params: 'BREP по всей модели', run: () => ctx.brepAll() },
    { id: 'brep-sel', label: 'Собрать выделенное', tab: 'ПРАВКА', panel: 'Геометрия',
      names: ['brep выделенное'], params: 'BREP по выделенным узлам', run: () => ctx.brepSel() },
    { id: 'material', label: 'Заменить материал', tab: 'ПРАВКА', panel: 'Материалы',
      names: ['материал', 'замена материала', 'заменить материал'],
      params: 'Замена материала во всех деталях', run: () => ctx.matReplace() },
    { id: 'catalog-materials', label: 'Редактор базы материалов', tab: 'ПРАВКА', panel: 'Каталоги',
      names: ['база материалов', 'материалы редактор', 'каталог материалов'],
      params: 'Добавление и правка материалов (локальный слой)', run: () => ctx.catalogMaterials() },
    { id: 'catalog-furniture', label: 'Редактор параметрической фурнитуры', tab: 'ПРАВКА', panel: 'Каталоги',
      names: ['фурнитура редактор', 'каталог фурнитуры', 'параметрическая фурнитура'],
      params: 'Правка параметров, таблиц и форм сверления', run: () => ctx.catalogFurniture() },
    { id: 'align3d', label: 'Выравнять выделение 3D', tab: 'ПРАВКА', panel: 'Трансформации',
      names: ['выровнять', 'align', 'выравнивание'], params: 'По оси (X/Y/Z) к min/центр/max габарита выделения',
      run: () => ctx.align3d() },
    { id: 'distribute3d', label: 'Распределить выделение 3D', tab: 'ПРАВКА', panel: 'Трансформации',
      names: ['распределить', 'distribute'], params: 'Равные промежутки по оси, ≥3 объектов',
      run: () => ctx.distribute3d() },
    { id: 'array3d', label: 'Массив выделения 3D', tab: 'ПРАВКА', panel: 'Трансформации',
      names: ['массив', 'array', 'копии'], params: 'Копии вдоль оси с шагом',
      run: () => ctx.array3d() },
    { id: 'mirror3d', label: 'Зеркало выделения 3D', tab: 'ПРАВКА', panel: 'Трансформации',
      names: ['зеркало', 'mirror'], params: 'Копии, отражённые от центра габарита выделения',
      run: () => ctx.mirror3d() },
    { id: 'measure3d', label: 'Измерение 3D', tab: 'ВИД', panel: 'Измерение',
      names: ['измерить', 'measure', 'размер'], params: 'Две точки (снап + pick) → линия с подписью; Esc — выход',
      run: () => ctx.measure3d() },
    { id: 'help-cmd', label: 'Список команд', tab: 'Справка', panel: 'Команды',
      names: ['команды', 'help', 'помощь', '?'], params: 'Показать палитру команд', run: () => ctx.help() },
  ]);
  return {
    registry,
    list: registry.list,
    match: (q) => registry.match(q),
    find: (t) => registry.find(t),
  };
}

let pal = null, palIdx = 0, palItems = [];
// mx,my — у курсора; first — первый символ (уже напечатан)
export function openPalette(cmds, mx, my, first) {
  closePalette();
  pal = document.createElement('div');
  pal.id = 'cmdpal';
  pal.style.left = Math.min(mx + 12, innerWidth - 300) + 'px';
  pal.style.top = Math.min(my + 12, innerHeight - 320) + 'px';
  pal.innerHTML = '<input id="cmdpal-in" placeholder="Команда…"/><div id="cmdpal-list"></div>';
  document.body.appendChild(pal);
  const inp = pal.querySelector('input');
  const render = () => {
    palItems = cmds.match(inp.value);
    palIdx = Math.min(palIdx, Math.max(palItems.length - 1, 0));
    const list = pal.querySelector('#cmdpal-list');
    list.innerHTML = '';
    palItems.slice(0, 9).forEach((c, i) => {
      const d = document.createElement('div');
      d.className = 'cmdpal-item' + (i === palIdx ? ' cur' : '');
      d.innerHTML = '<b></b><span></span>';
      d.querySelector('b').textContent = c.label || c.names[0] || c.id;
      // группа команды (вкладка / панель) + документация параметров
      const grp = c.tab ? c.tab + (c.panel ? ' · ' + c.panel : '') : (c.panel || '');
      d.querySelector('span').textContent = grp ? grp + ' — ' + (c.params || '') : (c.params || '');
      d.addEventListener('click', () => { closePalette(); c.run(); });
      list.appendChild(d);
    });
  };
  inp.addEventListener('input', () => { palIdx = 0; render(); });
  inp.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'ArrowDown') { e.preventDefault(); palIdx = Math.min(palIdx + 1, Math.min(palItems.length, 9) - 1); render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); palIdx = Math.max(palIdx - 1, 0); render(); }
    else if (e.key === 'Enter') { e.preventDefault(); const c = palItems[palIdx]; closePalette(); if (c) c.run(); }
    else if (e.key === 'Escape') closePalette();
  });
  inp.value = first || '';
  render();
  setTimeout(() => inp.focus(), 0);
}
export function closePalette() { if (pal) { pal.remove(); pal = null; } }
export function paletteOpen() { return !!pal; }
