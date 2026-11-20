// property-xml.js — минимальный XML для панели свойств Базиса.
//
// Формат (реальные файлы `Save.xml`, `Настройки.xml`, `SaveAventosHF.xml`):
//
//   <Options>
//     <Items>
//       <Item Name="Корпус">
//         <ReadOnly>Y</ReadOnly>
//         <Items>
//           <Item Name="Ширина"><Value>1900</Value></Item>
//           <Item Name="Материал">
//             <Value><Name>ЛДСП</Name><Thickness>16</Thickness></Value>
//           </Item>
//         </Items>
//       </Item>
//     </Items>
//   </Options>
//
// Задача — не «валидировать XML», а прочитать/записать смысл и НЕ потерять
// поля, которых мы не знаем (`Param Class="1"`, `File`, `Color`, …). Поэтому
// разбор общий: модель свойств хранит незнакомые узлы как есть.

const XML_DECL = '<?xml version="1.0" encoding="UTF-8"?>';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Декодировать `&amp;`, `&quot;`, `&#…;` (для текста и атрибутов). */
export function decodeXml(text) {
  return String(text == null ? '' : text).replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, e) => {
    const k = e.toLowerCase();
    if (k[0] === '#') {
      const code = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, k) ? ENTITIES[k] : m;
  });
}

/** Экранировать текст элемента. */
export function escapeXml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Экранировать значение атрибута. */
export function escapeXmlAttr(text) {
  return escapeXml(text).replace(/"/g, '&quot;');
}

function parseAttrs(text) {
  const attrs = {};
  const re = /([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(text || '')) !== null) attrs[m[1]] = decodeXml(m[2] !== undefined ? m[2] : m[3]);
  return attrs;
}

/**
 * Разобрать XML в простое дерево узлов:
 * `{ name, attrs, text, children }`. Текст внутри элемента хранится как есть
 * (без trim); смысл значений решает вызывающий.
 * @returns {object|null} корневой узел (или null для пустого текста)
 */
export function parseXml(source) {
  const src = String(source == null ? '' : source).replace(/^\uFEFF/, '');
  const doc = { name: '#document', attrs: {}, text: '', children: [] };
  const stack = [doc];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\s*\/\s*([A-Za-z_][\w.:-]*)\s*>|<\s*([A-Za-z_][\w.:-]*)([\s\S]*?)(\/?)>/g;
  let last = 0;
  let m;
  const addText = (s) => {
    if (!s) return;
    const cur = stack[stack.length - 1];
    cur.text += decodeXml(s);
  };
  while ((m = re.exec(src)) !== null) {
    addText(src.slice(last, m.index));
    last = re.lastIndex;
    if (m[0].startsWith('<!--') || m[0].startsWith('<?')) continue;
    if (m[1] !== undefined) { stack[stack.length - 1].text += m[1]; continue; }
    if (m[2]) {
      const name = m[2];
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].name === name) { stack.length = i; break; }
      }
      continue;
    }
    const name = m[3];
    const selfClosing = m[5] === '/';
    const node = { name, attrs: parseAttrs(m[4]), text: '', children: [] };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) stack.push(node);
  }
  addText(src.slice(last));
  return doc.children[0] || null;
}

/** Первый дочерний узел с указанным именем. */
export function childNode(node, name) {
  if (!node || !node.children) return null;
  return node.children.find((c) => c.name === name) || null;
}

/** Все дочерние узлы с указанным именем. */
export function childNodes(node, name) {
  return node && node.children ? node.children.filter((c) => c.name === name) : [];
}

function attrText(attrs) {
  const parts = [];
  for (const k of Object.keys(attrs || {})) {
    if (attrs[k] === undefined || attrs[k] === null) continue;
    parts.push(` ${k}="${escapeXmlAttr(attrs[k])}"`);
  }
  return parts.join('');
}

function renderNode(node, level) {
  if (!node || !node.name) return '';
  const pad = '  '.repeat(level);
  const head = `${pad}<${node.name}${attrText(node.attrs)}`;
  const text = node.text == null ? '' : String(node.text);
  if (!node.children || !node.children.length) {
    if (text === '') return `${head}/>`;
    return `${head}>${escapeXml(text)}</${node.name}>`;
  }
  const inner = node.children.map((c) => renderNode(c, level + 1)).filter(Boolean).join('\n');
  return `${head}>\n${inner}\n${pad}</${node.name}>`;
}

/**
 * Записать дерево в XML. По умолчанию — с декларацией и BOM (как файлы Базиса).
 * @param {object} root
 * @param {{declaration?:boolean, bom?:boolean}} [opts]
 */
export function serializeXml(root, opts = {}) {
  if (!root) return '';
  const body = root.name === '#document'
    ? root.children.map((c) => renderNode(c, 0)).join('\n')
    : renderNode(root, 0);
  const withDecl = opts.declaration === false ? body : `${XML_DECL}\n${body}`;
  return (opts.bom === false ? '' : '\uFEFF') + withDecl + '\n';
}

const STRING_KEYS = new Set(['Name', 'Path', 'File', 'Sign', 'Color', 'Class', 'Type', 'Kind']);
const NUMERIC_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

function scalarFromText(name, text) {
  const s = String(text == null ? '' : text).trim();
  if (!STRING_KEYS.has(name) && NUMERIC_RE.test(s)) return Number(s);
  return s;
}

function attachNodeInfo(obj, node) {
  if (!obj || typeof obj !== 'object') return obj;
  const attrs = { ...(node.attrs || {}) };
  Object.defineProperty(obj, '__attrs', { value: attrs, enumerable: false, configurable: true });
  Object.defineProperty(obj, '__name', { value: node.name, enumerable: false, configurable: true });
  // Атрибуты доступны и как поля (`Param.Class`), но не попадают в обход
  // Object.keys — иначе при сохранении они стали бы дочерними тегами.
  for (const k of Object.keys(attrs)) {
    if (Object.prototype.hasOwnProperty.call(obj, k)) continue;
    Object.defineProperty(obj, k, { value: attrs[k], enumerable: false, configurable: true, writable: true });
  }
  return obj;
}

/**
 * Значение `<Value>` → примитив или объект.
 * Листовые числа возвращаются числами (кроме Name/Path/File/Sign/Color/…),
 * вложенные элементы — объектами; атрибуты сохраняются в `__attrs`.
 */
export function nodeToValue(node) {
  if (!node) return '';
  if (!node.children || !node.children.length) return scalarFromText(node.name, node.text);
  const obj = {};
  for (const c of node.children) {
    const v = nodeToValue(c);
    if (Object.prototype.hasOwnProperty.call(obj, c.name)) {
      if (!Array.isArray(obj[c.name])) obj[c.name] = [obj[c.name]];
      obj[c.name].push(v);
    } else {
      obj[c.name] = v;
    }
  }
  return attachNodeInfo(obj, node);
}

function valueFieldNode(name, value) {
  if (Array.isArray(value)) return value.map((v) => valueFieldNode(name, v));
  if (value && typeof value === 'object') {
    const attrs = value.__attrs || {};
    const children = [];
    for (const k of Object.keys(value)) {
      if (k.startsWith('__')) continue;
      const nodes = valueFieldNode(k, value[k]);
      if (Array.isArray(nodes)) children.push(...nodes);
      else if (nodes) children.push(nodes);
    }
    return { name, attrs, text: '', children };
  }
  return { name, attrs: {}, text: value == null ? '' : String(value), children: [] };
}

/** Значение → узел `<Value>…</Value>` (или другой корневой тег). */
export function valueToNode(name, value) {
  if (Array.isArray(value)) {
    return value.map((v) => valueToNode(name, v));
  }
  if (value && typeof value === 'object') {
    const attrs = { ...(value.__attrs || {}) };
    const children = [];
    for (const k of Object.keys(value)) {
      if (k.startsWith('__')) continue;
      const nodes = valueFieldNode(k, value[k]);
      if (Array.isArray(nodes)) children.push(...nodes);
      else if (nodes) children.push(nodes);
    }
    return { name, attrs, text: '', children };
  }
  return { name, attrs: {}, text: value == null ? '' : String(value), children: [] };
}

/** Клонировать узел (для сохранения незнакомых полей без общих ссылок). */
export function cloneXmlNode(node) {
  if (!node) return node;
  return {
    name: node.name,
    attrs: { ...(node.attrs || {}) },
    text: node.text == null ? '' : String(node.text),
    children: (node.children || []).map(cloneXmlNode),
  };
}
