// tools/refcmp.mjs — общие правила сверки импорта .b3d с эталоном model.xml.
//
// Эталон Базиса пишется в windows-1251, а символы вне кодировки заменяются
// на «?». Поэтому «Профиль ―» (U+2015) в .b3d против «Профиль ?» в XML —
// это НЕ расхождение импорта, а потеря эталонного файла. Сверка сравнивает
// cp1251-lossy-образ нашего имени с именем в эталоне.
//
// Также эталон экранирует XML-сущности (&amp; &lt; &gt; &quot;), а атрибут,
// равный пустой строке, вообще не пишется (A() в экспортёре).

/** Обратная карта windows-1251: код символа → байт (для lossy-кодирования). */
const CP1251_BACK = (() => {
  const dec = new TextDecoder('windows-1251');
  const map = new Map();
  for (let b = 0; b < 256; b++) {
    const ch = dec.decode(Uint8Array.of(b));
    if (ch === '\uFFFD' || map.has(ch)) continue;   // 0x98..0x9F не определены
    map.set(ch, b);
  }
  return map;
})();

/**
 * Имя → строка в том виде, в каком его записал бы Базис (cp1251 lossy):
 * символы кодировки сохраняются как есть, не представимые — заменяются на «?».
 *
 * Замена идёт ПО КОДОВЫМ ЕДИНИЦАМ UTF-16, как у Базиса: символ вне cp1251
 * даёт столько «?», сколько занимает code unit'ов. Проверено на MEBCOM1234:
 * U+1F86A (астральный, 2 code unit'а) в эталоне записан как «??», а не «?».
 */
export function cp1251Lossy(s) {
  const str = String(s == null ? '' : s);
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    out += CP1251_BACK.has(ch) ? ch : '?';
  }
  return out;
}

/** Декодирование XML-сущностей в значении атрибута. */
export function decodeEntities(s) {
  if (!s || s.indexOf('&') < 0) return s;
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, ent) => {
    if (ent[0] === '#') {
      const code = ent[1] === 'x' || ent[1] === 'X'
        ? parseInt(ent.slice(2), 16)
        : parseInt(ent.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    switch (ent) {
      case 'amp': return '&';
      case 'lt': return '<';
      case 'gt': return '>';
      case 'quot': return '"';
      case 'apos': return "'";
      default: return m;
    }
  });
}

/** Разбор атрибутов <node …> с декодированием сущностей. */
export function parseAttrs(s) {
  const o = {};
  for (const m of String(s).matchAll(/([\w-]+)="([^"]*)"/g)) o[m[1]] = decodeEntities(m[2]);
  return o;
}

/**
 * Эталонное дерево из model.xml: [{type,name,uid,artPos,desig,pos,quat,children}].
 * Корневой узел — первый <node>; вложенность — по парности тегов.
 */
export function refTree(xml) {
  const toks = xml.match(/<node\b[^>]*\/>|<node\b[^>]*>|<\/node>/g) || [];
  const root = { children: [] };
  const stack = [root];
  for (const t of toks) {
    if (t === '</node>') { stack.pop(); continue; }
    const a = parseAttrs(t.replace(/^<node\s*/, '').replace(/\/?>$/, ''));
    const node = {
      type: a.type, name: a.name, uid: a.uid, artPos: a.artPos, desig: a.desig,
      visible: a.visible,
      pos: a.pos ? a.pos.split(';').map(Number) : null,
      quat: a.quat ? a.quat.split(';').map(Number) : null,
      children: [],
    };
    stack[stack.length - 1].children.push(node);
    if (!t.endsWith('/>')) stack.push(node);
  }
  return root.children[0];
}

/** Числа позиции/кватерниона в обоих форматах. */
export const v3 = (p) => (Array.isArray(p) ? p : (p ? [p.x, p.y, p.z] : [0, 0, 0]));
export const v4 = (q) => (Array.isArray(q) ? q : (q ? [q.x, q.y, q.z, q.w] : [0, 0, 0, 1]));
export const near = (a, b) => Math.abs(a - b) <= 0.01;

/**
 * Поэлементная сверка нашего дерева с эталонным.
 * Имена сравниваются в cp1251-lossy-виде (эталон lossy по определению).
 * onProblem(kind, path, detail) — колбэк для каждого расхождения.
 */
export function compareTrees(ours, ref, onProblem, path = 'model') {
  if (!ours || !ref) { onProblem('узел отсутствует', path, ours ? 'нет в XML' : 'нет в импорте'); return 0; }
  let nodes = 1;
  if (ours.type !== ref.type) onProblem('тип', path, `${ours.type} ≠ ${ref.type}`);
  const on = cp1251Lossy(ours.name == null ? '' : ours.name);
  const rn = ref.name == null ? '' : ref.name;
  if (on !== rn) onProblem('имя', path, `«${ours.name}» ≠ «${ref.name}»`);
  if (String(ours.uid ?? '') !== String(ref.uid ?? '')) onProblem('uid', path, `${ours.uid} ≠ ${ref.uid}`);
  if (ours.artPos !== undefined && ref.artPos !== undefined && String(ours.artPos) !== String(ref.artPos)) {
    onProblem('artPos', path, `${ours.artPos} ≠ ${ref.artPos}`);
  }
  if (ours.desig !== undefined && ref.desig !== undefined && String(ours.desig) !== String(ref.desig)) {
    onProblem('desig', path, `${ours.desig} ≠ ${ref.desig}`);
  }
  // видимость: атрибут visible есть у КАЖДОГО узла model.xml (экспортёр Базиса)
  if (ref.visible !== undefined && String(ours.visible) !== String(ref.visible)) {
    onProblem('visible', path, `${ours.visible} ≠ ${ref.visible}`);
  }
  const op = v3(ours.pos); const rp = v3(ref.pos);
  for (let i = 0; i < 3; i++) {
    if (!near(op[i] || 0, rp[i] || 0)) { onProblem('pos', path, `[${i}] ${op[i]} ≠ ${rp[i]}`); break; }
  }
  const oq = v4(ours.quat); const rq = v4(ref.quat);
  for (let i = 0; i < 4; i++) {
    if (!near(oq[i] || 0, rq[i] || 0)) { onProblem('quat', path, `[${i}] ${oq[i]} ≠ ${rq[i]}`); break; }
  }
  const na = (ours.children || []).length;
  const nb = (ref.children || []).length;
  if (na !== nb) onProblem('детей', path, `${na} ≠ ${nb}`);
  const n = Math.min(na, nb);
  for (let i = 0; i < n; i++) {
    nodes += compareTrees(ours.children[i], ref.children[i], onProblem, `${path}/${i}:${ref.children[i].type}`);
  }
  return nodes;
}
