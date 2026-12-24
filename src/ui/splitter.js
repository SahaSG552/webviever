// src/ui/splitter.js — переиспользуемый drag-ресайз разделитель для панелей.
//
// Использование:
//   const cleanup = makeSplitter(splitterEl, targetEl, {
//     min: 120, max: 400, defaultWidth: 190, storageKey: 'my-panel-tree-width'
//   });
//   // при закрытии панели: cleanup();
//
// Ширина сохраняется в localStorage и восстанавливается при следующем открытии.

export function makeSplitter(splitterEl, targetEl, opts = {}) {
  const {
    min = 120,
    max = 500,
    storageKey = null,
    onResize = null,
  } = opts;

  // Восстанавливаем сохранённую ширину
  if (storageKey) {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        const w = parseInt(saved, 10);
        if (w >= min && w <= max) targetEl.style.width = w + 'px';
      }
    } catch { /* ignore */ }
  }

  let startX = 0, startWidth = 0, dragging = false;

  const onDown = (e) => {
    dragging = true;
    startX = e.clientX;
    startWidth = targetEl.offsetWidth;
    splitterEl.setPointerCapture(e.pointerId);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    e.preventDefault();
  };

  const onMove = (e) => {
    if (!dragging) return;
    const newWidth = Math.max(min, Math.min(max, startWidth + e.clientX - startX));
    targetEl.style.width = newWidth + 'px';
    if (onResize) onResize(newWidth);
  };

  const onUp = (e) => {
    if (!dragging) return;
    dragging = false;
    splitterEl.releasePointerCapture(e.pointerId);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    if (storageKey) {
      try { localStorage.setItem(storageKey, String(targetEl.offsetWidth)); } catch { /* ignore */ }
    }
  };

  splitterEl.addEventListener('pointerdown', onDown);
  splitterEl.addEventListener('pointermove', onMove);
  splitterEl.addEventListener('pointerup', onUp);

  return () => {
    splitterEl.removeEventListener('pointerdown', onDown);
    splitterEl.removeEventListener('pointermove', onMove);
    splitterEl.removeEventListener('pointerup', onUp);
  };
}

/**
 * Собрать все ID узлов дерева включая потомков.
 * @param {object} node — узел с полем children
 * @param {Set<string>} ids — набор для заполнения
 */
export function collectNodeIds(node, ids) {
  if (!node) return;
  ids.add(String(node.id));
  for (const child of (node.children || [])) collectNodeIds(child, ids);
}

/**
 * Найти узел по ID в дереве.
 * @param {Array} list — список узлов
 * @param {string|number} id — искомый ID
 * @returns {object|null}
 */
export function findNodeById(list, id) {
  for (const n of list) {
    if (String(n.id) === String(id)) return n;
    const found = findNodeById(n.children || [], id);
    if (found) return found;
  }
  return null;
}
