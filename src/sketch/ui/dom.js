/** Мини-помощник DOM — общий для панелей редактора скетча. */
export function el(tag, cls, html) {
  const d = document.createElement(tag);
  if (cls) {
    if (typeof cls === 'string') d.className = cls;
    else d.style.cssText = cls;
  }
  if (html != null) d.innerHTML = html;
  return d;
}
