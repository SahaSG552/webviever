// tooltip.js — одна подсказка на всё приложение.
//
// Зачем: у иконочных кнопок `title` — единственный канал обучения, но
// системная подсказка появляется через секунду, не стилизуется и не связана
// с `aria-describedby`. Здесь мы забираем `title` у наведённого элемента,
// показываем свой слой через 520 мс и возвращаем атрибут при уходе.
//
// Не трогает canvas и меню, не перехватывает клики (`pointer-events:none`).
// Стили — общий `app.css` (`.bv-tip`) для основной страницы и редактора компоновки.

const DELAY = 520;

/**
 * @param {Document} [doc]
 * @returns {{hide: () => void, destroy: () => void}}
 */
export function initTooltips(doc = document) {
  if (doc.__bvTips) return doc.__bvTips;
  if (!doc.body) return { hide() {}, destroy() {} };

  const tip = doc.createElement('div');
  tip.className = 'bv-tip';
  tip.id = 'bv-tip';
  tip.setAttribute('role', 'tooltip');
  doc.body.appendChild(tip);

  let current = null;
  let timer = 0;
  let savedDesc = '';

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function position(target) {
    const r = target.getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let left = clamp(r.left + r.width / 2 - tw / 2, 8, (doc.defaultView?.innerWidth || 1280) - tw - 8);
    let top = r.top - th - 8;
    if (top < 8) top = r.bottom + 8;
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }

  function show(target, text) {
    if (!target.isConnected) return;
    let mainText = text;
    let hotkey = target.dataset.hotkey || target.getAttribute('aria-keyshortcuts') || '';
    if (!hotkey) {
      const m = String(text).match(/\s+\(([A-Za-z0-9+/]+(?:\s*\+\s*[A-Za-z0-9]+)?)\)\s*$/);
      if (m) {
        hotkey = m[1];
        mainText = text.slice(0, m.index).trimEnd();
      }
    }
    tip.textContent = '';
    const span = doc.createElement('span');
    span.textContent = mainText;
    tip.appendChild(span);
    if (hotkey) {
      const kbd = doc.createElement('kbd');
      kbd.className = 'bv-tip-kbd';
      kbd.textContent = hotkey;
      tip.appendChild(kbd);
    }
    tip.classList.add('is-on');
    position(target);
    savedDesc = target.getAttribute('aria-describedby') || '';
    const ids = new Set(savedDesc.split(/\s+/).filter(Boolean));
    ids.add('bv-tip');
    target.setAttribute('aria-describedby', [...ids].join(' '));
  }

  function hide() {
    clearTimeout(timer);
    timer = 0;
    tip.classList.remove('is-on');
    if (current) {
      if (current.dataset.bvTip && !current.getAttribute('title')) {
        current.setAttribute('title', current.dataset.bvTip);
      }
      const ids = (current.getAttribute('aria-describedby') || '')
        .split(/\s+/).filter((id) => id && id !== 'bv-tip');
      if (ids.length) current.setAttribute('aria-describedby', ids.join(' '));
      else current.removeAttribute('aria-describedby');
    }
    current = null;
    savedDesc = '';
  }

  function targetOf(e) {
    const t = e.target;
    if (!t || !t.closest) return null;
    return t.closest('[title], [data-bv-tip]');
  }

  function onOver(e) {
    const target = targetOf(e);
    if (!target || target === current) return;
    hide();
    const title = target.getAttribute('title');
    if (title) {
      target.dataset.bvTip = title;
      target.removeAttribute('title');
    }
    const text = target.dataset.bvTip;
    if (!text) return;
    current = target;
    timer = setTimeout(() => { if (current === target) show(target, text); }, DELAY);
  }

  function onOut(e) {
    const target = targetOf(e);
    if (!target || target !== current) return;
    const to = e.relatedTarget;
    if (to && target.contains(to)) return;
    hide();
  }

  function onFocusIn(e) {
    const target = targetOf(e);
    if (!target || target === current) return;
    if (!target.matches(':focus-visible')) return;
    hide();
    const title = target.getAttribute('title');
    if (title) {
      target.dataset.bvTip = title;
      target.removeAttribute('title');
    }
    const text = target.dataset.bvTip;
    if (!text) return;
    current = target;
    timer = setTimeout(() => { if (current === target) show(target, text); }, 120);
  }

  const onScroll = () => { if (current) hide(); };

  doc.addEventListener('pointerover', onOver, true);
  doc.addEventListener('pointerout', onOut, true);
  doc.addEventListener('focusin', onFocusIn, true);
  doc.addEventListener('focusout', (e) => { if (current && current === targetOf(e)) hide(); }, true);
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && current) hide(); }, true);
  doc.defaultView?.addEventListener('scroll', onScroll, true);
  doc.defaultView?.addEventListener('resize', onScroll);

  const api = {
    hide,
    destroy() {
      hide();
      tip.remove();
      doc.removeEventListener('pointerover', onOver, true);
      doc.removeEventListener('pointerout', onOut, true);
      doc.removeEventListener('focusin', onFocusIn, true);
      doc.defaultView?.removeEventListener('scroll', onScroll, true);
      doc.defaultView?.removeEventListener('resize', onScroll);
      delete doc.__bvTips;
    },
  };
  doc.__bvTips = api;
  return api;
}
