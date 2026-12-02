const FIELDS = ['points', 'entities', 'constraints', 'dims', 'consts'];

function ascii(s) {
  return s.replace(/[\u007f-\uffff]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
}

export function sketchToJson(sk) {
  const o = { v: 1 };
  for (const f of FIELDS) o[f] = sk[f] || [];
  // стиль размеров (DimensionStyle) — объект, а не массив
  if (sk.dimStyle && typeof sk.dimStyle === 'object') o.dimStyle = sk.dimStyle;
  return ascii(JSON.stringify(o));
}

export function sketchFromJson(str) {
  if (!str || typeof str !== 'string') return null;
  let o;
  try { o = JSON.parse(str.trim()); } catch { return null; }
  if (!o || o.v !== 1 || !Array.isArray(o.points)) return null;
  const sk = {};
  for (const f of FIELDS) sk[f] = Array.isArray(o[f]) ? o[f] : [];
  // стиль размеров: читаем как объект, при отсутствии — умолчания применит рендер
  if (o.dimStyle && typeof o.dimStyle === 'object') sk.dimStyle = o.dimStyle;
  return sk;
}

export function sketchToXml(sk, ind) {
  return ind + '<sketch v="1">' + sketchToJson(sk) + '</sketch>\n';
}

export function sketchFromXml(el) {
  if (!el) return null;
  return sketchFromJson(el.textContent || '');
}
