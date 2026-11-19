// density.js — компактный режим интерфейса.
//
// Плотность — это высота строк/шапок, а не размер шрифта: компактный режим
// нужен, чтобы в дереве и свойствах помещалось больше строк на том же экране.
// Значение живёт на <html data-density="compact">, поэтому CSS сам решает,
// какие метрики сжать; состояние переживает перезагрузку.

const KEY = 'bv.compact';

export function currentDensity() {
  return document.documentElement.dataset.density === 'compact' ? 'compact' : 'normal';
}

export function isCompact() {
  return currentDensity() === 'compact';
}

export function applyDensity(density, { persist = true } = {}) {
  const value = density === 'compact' ? 'compact' : 'normal';
  document.documentElement.dataset.density = value;
  if (persist) { try { localStorage.setItem(KEY, value === 'compact' ? '1' : '0'); } catch { /* приватный режим */ } }
  window.dispatchEvent(new CustomEvent('bv-density', { detail: { density: value } }));
  return value;
}

export function setDensity(compact) {
  return applyDensity(compact ? 'compact' : 'normal');
}

export function toggleDensity() {
  return setDensity(!isCompact());
}

export function initDensity() {
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* нет доступа */ }
  if (saved === null) {
    // bootstrap в index.html мог уже выставить атрибут — не перетираем
    if (document.documentElement.dataset.density) return currentDensity();
    return applyDensity('normal', { persist: false });
  }
  return applyDensity(saved === '1' ? 'compact' : 'normal', { persist: false });
}
