const FIELDS = ['points', 'entities', 'constraints', 'dims', 'consts', 'patterns'];

function ascii(s) {
  return s.replace(/[\u007f-\uffff]/g, ch => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
}

export function sketchToJson(sk) {
  const o = { v: 1 };
  for (const f of FIELDS) o[f] = sk[f] || [];
  // Размер с объектной ссылкой на ограничение: пишем 1-based ИНДЕКС, а не
  // копию объекта. Копия после загрузки — другой объект: dimConstraint не
  // находил ограничение, а removeEntity затем удалял такие размеры молча.
  if (Array.isArray(sk.dims) && sk.dims.length) {
    const cons = Array.isArray(sk.constraints) ? sk.constraints : [];
    o.dims = sk.dims.map((d) => {
      if (!d || d.constraint == null || typeof d.constraint === 'number') return d;
      let i = cons.indexOf(d.constraint);
      if (i < 0 && d.constraint && d.constraint.id != null) {
        i = cons.findIndex((c) => c && String(c.id) === String(d.constraint.id));
      }
      return { ...d, constraint: i >= 0 ? i + 1 : null };
    });
  }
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
  // Легаси: размер хранит КОПИЮ объекта ограничения (другой объект после
  // JSON). Перепривязываем на настоящее ограничение по id, затем по
  // type+refs; не нашли — constraint=null (размер остаётся, но не ведёт
  // геометрию), вместо тихого удаления при следующей правке.
  if (Array.isArray(sk.dims)) {
    const cons = Array.isArray(sk.constraints) ? sk.constraints : [];
    for (const d of sk.dims) {
      if (!d || d.constraint == null || typeof d.constraint === 'number') continue;
      const copy = d.constraint;
      let hit = copy.id != null ? cons.find((c) => c && String(c.id) === String(copy.id)) : null;
      if (!hit && copy.type != null) {
        const refsKey = JSON.stringify(copy.refs || []);
        hit = cons.find((c) => c && c.type === copy.type && JSON.stringify(c.refs || []) === refsKey);
      }
      d.constraint = hit || null;
    }
  }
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
