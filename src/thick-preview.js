// thick-preview.js — диалог «Пересчёт смежных деталей» (задача «Материалы», M2).
//
// Показывается при замене материала с изменением толщины: список смежных
// деталей, которые «наезжают» на утолщённую панель, с готовым действием
// (укоротить/удлинить на Δ) и чекбоксом. Применить → выбранные действия;
// Пропустить/Esc → только замена материала. Стили — токены (§ui-design).

let active = null;

/**
 * @param {Array<{title:string, label:string, owner:string}>} items
 * @param {string} headline напр. «Боковина: 16 → 18 мм»
 * @returns {Promise<Array|null>} выбранные items или null (пропуск)
 */
export function openThickConfirm(items, headline) {
  if (active) active.close();
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.id = 'thickprev';
    const rows = items.map((it, i) => `
      <label class="tp-row"><input type="checkbox" data-i="${i}" checked/>
      <span class="tp-name"></span><span class="tp-act"></span></label>`).join('');
    wrap.innerHTML = `
      <div class="matbox">
        <div class="mathead"><span>Пересчёт смежных деталей</span>
        <button class="matx" title="Закрыть" aria-label="Закрыть">×</button></div>
        <div class="tp-head"></div>
        <div class="tp-list">${rows || '<div class="matempty">Смежных деталей не найдено</div>'}</div>
        <div class="matfoot">
          <span class="matcur">Смежные детали укорачиваются/удлиняются на величину изменения толщины.</span>
          <button class="tp-skip">Пропустить</button>
          <button class="matapply tp-ok">Применить</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    wrap.querySelector('.tp-head').textContent = headline || '';
    const boxes = [...wrap.querySelectorAll('.tp-row')];
    boxes.forEach((row, i) => {
      row.querySelector('.tp-name').textContent = items[i].title;
      row.querySelector('.tp-act').textContent = items[i].label +
        (items[i].owner ? ' (у «' + items[i].owner + '»)' : '');
    });
    const done = (val) => {
      wrap.remove();
      active = null;
      document.removeEventListener('keydown', onKey, true);
      resolve(val);
    };
    const chosen = () => {
      const sel = [...wrap.querySelectorAll('input:checked')].map(b => items[+b.dataset.i]);
      return sel;
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    wrap.querySelector('.matx').addEventListener('click', () => done(null));
    wrap.querySelector('.tp-skip').addEventListener('click', () => done(null));
    wrap.querySelector('.tp-ok').addEventListener('click', () => done(chosen()));
    wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) done(null); });
    document.addEventListener('keydown', onKey, true);
    active = { close: () => done(null) };
  });
}

export function closeThickConfirm() { if (active) active.close(); }
