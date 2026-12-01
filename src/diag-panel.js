// src/diag-panel.js — панель «Диагностика»: журнал ошибок/предупреждений
// вьюера по категориям (brep/import/save/script/other).
//
// Источник — src/diag.js (центральный журнал, общий с MCP-мостом:
// get_diagnostics). Кнопка «Копировать» кладёт человекочитаемый текст в
// буфер обмена — им можно делиться (с агентом, в багрепорте).
//
// Оформление — только токены design-системы (§ui-design), иконка — из
// ICON_DRAWINGS (сетка 24, один вес).

import { diagList, diagCounts, diagText, diagSubscribe, DIAG_CATS } from './diag.js';

const CAT_LABELS = {
  brep: 'BREP',
  import: 'Импорт',
  save: 'Сохранение',
  script: 'Скрипты',
  other: 'Прочее',
};

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export function createDiagPanel() {
  const root = el('div', 'diag-panel');
  const head = el('div', 'diag-head');
  const summary = el('div', 'diag-summary');
  const copyBtn = el('button', 'diag-copy', 'Копировать');
  copyBtn.type = 'button';
  copyBtn.title = 'Скопировать журнал как текст';
  head.append(summary, copyBtn);

  const list = el('div', 'diag-list');
  root.append(head, list);

  let filterCat = '';

  function render() {
    const counts = diagCounts();
    const ri = (typeof window !== 'undefined' && window.__renderInfo) || null;
    summary.textContent = (ri
      ? `${ri.fps} fps · кадры ${ri.calls} · трис ${ri.tris} · прогр. ${ri.programs} · геом. ${ri.geometries} · `
      : '')
      + (counts.total
        ? `ошибок ${counts.errors} · предупр. ${counts.warnings}`
        : 'ошибок нет');
    copyBtn.style.display = counts.total ? '' : 'none';

    // фильтр-чипсы по категориям (только те, где есть записи)
    const chips = el('div', 'diag-cats');
    const mkChip = (cat, label, n) => {
      const b = el('button', 'diag-cat' + (filterCat === cat ? ' is-on' : ''), `${label} ${n}`);
      b.type = 'button';
      b.addEventListener('click', () => { filterCat = filterCat === cat ? '' : cat; render(); });
      return b;
    };
    chips.append(mkChip('', 'Все', counts.total));
    for (const cat of DIAG_CATS) {
      const c = counts.byCat[cat];
      if (c) chips.append(mkChip(cat, CAT_LABELS[cat] || cat, c.errors + c.warnings));
    }

    const items = diagList({ cat: filterCat || undefined, limit: 300 });
    list.replaceChildren(chips);
    if (!items.length) {
      list.append(el('div', 'diag-empty', filterCat ? 'в категории записей нет' : 'Ошибок и предупреждений нет'));
      return;
    }
    for (const e of items.slice().reverse()) {
      const row = el('div', 'diag-row sev-' + e.sev);
      const time = new Date(e.ts);
      const hh = String(time.getHours()).padStart(2, '0') + ':' + String(time.getMinutes()).padStart(2, '0')
        + ':' + String(time.getSeconds()).padStart(2, '0');
      row.append(
        el('span', 'diag-time', hh),
        el('span', 'diag-catname', CAT_LABELS[e.cat] || e.cat),
        el('span', 'diag-scope', e.scope + (e.extra ? ' — ' + e.extra : '')),
        el('span', 'diag-msg', e.msg),
        e.count > 1 ? el('span', 'diag-count', '×' + e.count) : null,
      );
      row.title = e.msg + (e.extra ? '\n' + e.extra : '');
      list.append(row);
    }
  }

  copyBtn.addEventListener('click', async () => {
    const text = diagText({ cat: filterCat || undefined });
    try { await navigator.clipboard.writeText(text); copyBtn.textContent = 'Скопировано'; }
    catch (e) { copyBtn.textContent = 'Нет доступа'; }
    setTimeout(() => { copyBtn.textContent = 'Копировать'; }, 1200);
  });

  diagSubscribe(render);
  render();
  // счётчики рендера меняются постоянно — обновляем шапку независимо от журнала
  setInterval(() => {
    const ri = (typeof window !== 'undefined' && window.__renderInfo) || null;
    if (!ri) return;
    const counts = diagCounts();
    summary.textContent = `${ri.fps} fps · кадры ${ri.calls} · трис ${ri.tris} · прогр. ${ri.programs} · геом. ${ri.geometries} · `
      + (counts.total
        ? `ошибок ${counts.errors} · предупр. ${counts.warnings}`
        : 'ошибок нет');
  }, 2000);
  return { el: root, refresh: render };
}

export { CAT_LABELS };
