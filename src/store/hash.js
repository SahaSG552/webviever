// src/store/hash.js — общий fnv1a-32 (ключи локального кэша: пути/VFS-имена
// превращаются в стабильные короткие id, кириллица и «/» безопасны).

/** fnv1a-32: стабильный короткий ключ строки. */
export function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
