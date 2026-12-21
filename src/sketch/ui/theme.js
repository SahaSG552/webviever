import { ENTITY_COLORS } from '../colors.js';

/**
 * Цвета холста 2D-режима из токенов дизайн-системы (вынесено из ui.js, Ф1).
 *
 * Фолбэки ниже — только до первой загрузки CSS: readTheme() перечитывает
 * токены (--rcad-*, --bv-*) из computed style и перекрывает их при старте
 * и по событию `bv-theme`. Литералам здесь не место для новых цветов —
 * новые цвета холста заводятся токенами в src/ui/design/tokens.css и
 * читаются в readTheme().
 *
 * @returns {{ theme: object, readTheme: Function }}
 */
export function createTheme() {
  const theme = {
    /* фолбэки = значения токенов тёмной темы (tokens.css / theme.css);
       readTheme() перечитывает токены при старте и по `bv-theme` */
    ink: '#dfe3e8', sub: '#858e9d', select: '#4a90d9',
    preview: '#4a90d9', fixed: '#ff6b6b', free: '#66c97f',
    canvas: '#10141a', panel: '#1b1e24',
    edge: '#5d9b84',  // облицованная кромка (--rcad-op-edge)
    aux: '#8b83b8',   // вспомогательные построения (--rcad-op-aux)
    dim: '#9aa3b0',   // размеры — вторичные чернила, не отдельный цвет
    node: '#9aa3b0',  // узловые точки
    grid: 'rgba(140, 160, 190, 0.14)',
    /* цвета по видам сущностей (общая таблица — src/sketch/colors.js) */
    ...ENTITY_COLORS
  };

  function readTheme() {
    let cs;
    try { cs = getComputedStyle(document.documentElement); } catch (e) { return; }
    const g = n => (cs.getPropertyValue(n) || '').trim();
    const ink = g('--rcad-ink'), sub = g('--rcad-ink-3'), ink2 = g('--rcad-ink-2');
    if (ink) theme.ink = ink;
    if (sub) theme.sub = sub;
    if (ink2) theme.inkDim = ink2;
    const cv = g('--rcad-canvas'), pn = g('--rcad-panel');
    if (cv) theme.canvas = cv;
    if (pn) theme.panel = pn;
    const accent = g('--bv-accent'), danger = g('--bv-danger'), ok = g('--bv-ok');
    if (accent) { theme.select = accent; theme.preview = accent; }
    if (danger) theme.fixed = danger;
    if (ok) { theme.free = ok; theme.edge = ok; }
    const by = (name, key) => { const v = g(name); if (v) theme[key] = v; };
    by('--rcad-dim', 'dim');
    by('--rcad-node', 'node');
    by('--rcad-grid', 'grid');
    by('--rcad-op-groove', 'groove');
    by('--rcad-op-pocket', 'pocket');
    by('--rcad-op-mill', 'mill');
    by('--rcad-op-drill', 'drill');
    by('--rcad-op-drill-dim', 'drillDim');
    by('--rcad-op-end', 'end');
    by('--rcad-op-edge', 'edge');
    by('--rcad-op-aux', 'aux');
  }

  readTheme();
  return { theme, readTheme };
}
