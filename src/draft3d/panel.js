// src/draft3d/panel.js — панель параметров построения в 3D.
// Показывается, когда активен инструмент построения: отвод размерной линии,
// угол линии под углом и смещение вспомогательного построения от грани.
// Стили — инлайн (свои CSS-файлы править нельзя), тема — как у остальных панелей.

const CSS_FIELD =
  'width:62px;background:var(--bv-bg-sunken);color:var(--bv-ink);border:1px solid var(--bv-line-input);border-radius:var(--bv-r-sm);' +
  'padding:2px 4px;font:var(--bv-fs) var(--bv-font-ui);text-align:right';
const CSS_LABEL = 'display:flex;gap:5px;align-items:center;color:var(--bv-ink-2);white-space:nowrap';

/**
 * Панель параметров. tool — объект из src/draft3d/tool.js
 * (методы setParams/getParams/onChange).
 */
export function createParamsPanel(tool) {
  const el = document.createElement('div');
  el.id = 'draft3d-params';
  el.style.cssText = [
    'position:fixed', 'left:12px', 'bottom:12px', 'z-index:60', 'display:none',
    'background:var(--bv-bg-panel)', 'border:1px solid var(--bv-line)', 'border-radius:var(--bv-r-md)',
    'padding:8px 10px', 'color:var(--bv-ink)', 'font:var(--bv-fs) var(--bv-font-ui)',
    'box-shadow:var(--bv-shadow-2)', 'pointer-events:auto',
  ].join(';');

  el.innerHTML =
    '<div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">'
    + '<label style="' + CSS_LABEL + '" data-f="len">Отвод, мм'
    + '<input id="draft3d-len" type="number" step="1" value="20" style="' + CSS_FIELD + '"></label>'
    + '<label style="' + CSS_LABEL + '" data-f="angle">Угол, °'
    + '<input id="draft3d-angle" type="number" step="1" value="30" style="' + CSS_FIELD + '"></label>'
    + '<label style="' + CSS_LABEL + '" data-f="offset">Смещение от грани, мм'
    + '<input id="draft3d-offset" type="number" step="1" value="0" style="' + CSS_FIELD + '"></label>'
    + '</div>'
    + '<div id="draft3d-hint" style="margin-top:6px;color:var(--bv-ink-3);max-width:420px"></div>';

  document.body.appendChild(el);

  const inpLen = el.querySelector('#draft3d-len');
  const inpAngle = el.querySelector('#draft3d-angle');
  const inpOffset = el.querySelector('#draft3d-offset');
  const hint = el.querySelector('#draft3d-hint');
  const labels = {
    len: el.querySelector('[data-f="len"]'),
    angle: el.querySelector('[data-f="angle"]'),
    offset: el.querySelector('[data-f="offset"]'),
  };

  /** Отвод и угол — обычные параметры. */
  function pushBase() {
    tool.setParams({
      len: +inpLen.value || 0,
      angle: +inpAngle.value || 0,
    });
  }

  /**
   * Смещение от грани: ввод числом переключает инструмент в режим «число»
   * (offsetMode: 'number') — дальше курсор смещение не двигает.
   */
  function pushOffset() {
    tool.setParams({
      offset: +inpOffset.value || 0,
      offsetMode: 'number',
    });
  }

  for (const [inp, push] of [[inpLen, pushBase], [inpAngle, pushBase], [inpOffset, pushOffset]]) {
    inp.addEventListener('input', push);
    // Enter в поле — применить, но не мешать инструменту (Esc — снять фокус)
    inp.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') { ev.preventDefault(); push(); inp.blur(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); inp.blur(); }
      ev.stopPropagation();
    });
  }

  /** Какие параметры важны для текущего инструмента. */
  const RELEVANT = {
    size: ['len'],
    parallel: ['offset'],
    perp: ['offset'],
    angle: ['angle', 'offset'],
    bisector: ['offset'],
  };

  /**
   * Подсказка в панели: шаг инструмента + режим (по грани / по точкам / смещение).
   */
  function hintText(s) {
    const step = s.step || '';
    if (!s.mode || s.mode === 'size') return step;
    if (s.sub === 'offset') {
      if (s.offsetMode === 'number') return step + ' · смещение задано числом';
      if (s.offsetDriven === false) {
        return step + ' · грань видна анфас — смещение введите числом';
      }
      return step + ' · смещение ведётся курсором (введите число — отключит курсор)';
    }
    if (s.sub === 'pick2') return step + ' · режим: по двум точкам';
    if (s.sub === 'pick') return step + ' · режим: по грани или по двум точкам';
    return step;
  }

  function sync() {
    const s = tool.state ? tool.state() : { mode: null, step: '' };
    const on = !!s.mode;
    el.style.display = on ? 'block' : 'none';
    if (!on) return;
    const rel = RELEVANT[s.mode] || [];
    for (const k of Object.keys(labels)) {
      if (!labels[k]) continue;
      labels[k].style.opacity = rel.includes(k) ? '1' : '0.35';
    }
    hint.textContent = hintText(s);
    const p = tool.getParams ? tool.getParams() : null;
    if (p) {
      if (document.activeElement !== inpLen) inpLen.value = p.len;
      if (document.activeElement !== inpAngle) inpAngle.value = p.angle;
      if (document.activeElement !== inpOffset) inpOffset.value = p.offset;
    }
  }

  tool.onChange(sync);
  sync();

  return {
    el,
    sync,
    dispose() { el.remove(); },
  };
}
