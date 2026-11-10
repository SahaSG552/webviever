// Выражения скетча — по терминам БАЗИС («константа», «именованный размер», «выражение»).
//
// Грамматика:
//   выражение := член (('+'|'-') член)*
//   член      := множитель (('*'|'/'|'%') множитель)*
//   множитель := ('+'|'-') степень
//   степень   := первичное ('^' множитель)?
//   первичное := число | имя '(' аргументы ')' | имя | '(' выражение ')'
//
// Имена: буквы/цифры/подчёркивание (в т.ч. кириллица) — ими называют константы
// и именованные размеры. Функции: abs, min, max, round, ceil, floor, sqrt.
//
// Разделитель дробной части — точка или запятая (как в БАЗИС).

const NUM = /^(?:\d+(?:[.,]\d+)?|[.,]\d+)/;
const ID = /^[\p{L}_][\p{L}\p{N}_]*/u;

export class ExprError extends Error {}

function tokenize(src) {
  const out = [];
  let s = String(src == null ? '' : src).trim();
  while (s.length) {
    if (/^[\s ]+/.test(s)) { s = s.slice(1); continue; }
    const n = s.match(NUM);
    if (n) { out.push({ t: 'num', v: parseFloat(n[0].replace(',', '.')) }); s = s.slice(n[0].length); continue; }
    const id = s.match(ID);
    if (id) { out.push({ t: 'id', v: id[0] }); s = s.slice(id[0].length); continue; }
    const two = s.slice(0, 2);
    if (two === '**') { out.push({ t: 'op', v: '^' }); s = s.slice(2); continue; }
    const c = s[0];
    if ('+-*/%^(),'.includes(c)) { out.push({ t: 'op', v: c }); s = s.slice(1); continue; }
    throw new ExprError('недопустимый символ: ' + c);
  }
  return out;
}

const FUNCTIONS = {
  abs: { arity: 1, fn: a => Math.abs(a[0]) },
  min: { arity: null, fn: a => Math.min(...a) },
  max: { arity: null, fn: a => Math.max(...a) },
  round: { arity: [1, 2], fn: a => (a.length > 1 ? roundTo(a[0], a[1]) : Math.round(a[0])) },
  ceil: { arity: 1, fn: a => Math.ceil(a[0]) },
  floor: { arity: 1, fn: a => Math.floor(a[0]) },
  sqrt: { arity: 1, fn: a => Math.sqrt(a[0]) },
  sign: { arity: 1, fn: a => Math.sign(a[0]) }
};

function roundTo(v, step) {
  const st = Math.abs(step) || 1;
  return Math.round(v / st) * st;
}

/** Разбор выражения в дерево. Бросает ExprError. */
export function parseExpr(src) {
  const toks = tokenize(src);
  let i = 0;
  const peek = () => toks[i];
  const eat = v => {
    const t = toks[i];
    if (!t || t.t !== 'op' || t.v !== v) throw new ExprError('ожидалось «' + v + '»');
    i++;
    return t;
  };

  function parseExpr() {
    let node = parseTerm();
    while (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) {
      const op = toks[i++].v;
      const rhs = parseTerm();
      node = { t: 'bin', op, a: node, b: rhs };
    }
    return node;
  }
  function parseTerm() {
    let node = parseFactor();
    while (peek() && peek().t === 'op' && (peek().v === '*' || peek().v === '/' || peek().v === '%')) {
      const op = toks[i++].v;
      const rhs = parseFactor();
      node = { t: 'bin', op, a: node, b: rhs };
    }
    return node;
  }
  function parseFactor() {
    const t = peek();
    if (t && t.t === 'op' && (t.v === '+' || t.v === '-')) {
      i++;
      return { t: 'un', op: t.v, a: parseFactor() };
    }
    return parsePower();
  }
  function parsePower() {
    const base = parsePrimary();
    if (peek() && peek().t === 'op' && peek().v === '^') {
      i++;
      return { t: 'bin', op: '^', a: base, b: parseFactor() };
    }
    return base;
  }
  function parsePrimary() {
    const t = peek();
    if (!t) throw new ExprError('незавершённое выражение');
    if (t.t === 'num') { i++; return { t: 'num', v: t.v }; }
    if (t.t === 'op' && t.v === '(') {
      i++;
      const e = parseExpr();
      eat(')');
      return e;
    }
    if (t.t === 'id') {
      i++;
      const name = t.v;
      if (peek() && peek().t === 'op' && peek().v === '(') {
        i++;
        const args = [];
        if (!(peek() && peek().t === 'op' && peek().v === ')')) {
          args.push(parseExpr());
          while (peek() && peek().t === 'op' && peek().v === ',') { i++; args.push(parseExpr()); }
        }
        eat(')');
        return { t: 'call', name, args };
      }
      return { t: 'name', name };
    }
    throw new ExprError('неожиданный элемент: ' + (t.v != null ? t.v : t.t));
  }

  const ast = parseExpr();
  if (i < toks.length) throw new ExprError('лишние символы: ' + toks.slice(i).map(x => x.v).join(' '));
  return ast;
}

/** Вычисление дерева. scope: {имя → число} или функция get(name). */
export function evalAst(node, scope) {
  const get = typeof scope === 'function' ? scope : (n => {
    if (!scope) throw new ExprError('неизвестное имя: ' + n);
    const v = scope[n];
    if (v == null) throw new ExprError('неизвестное имя: ' + n);
    return Number(v);
  });
  switch (node.t) {
    case 'num': return node.v;
    case 'name': {
      const v = get(node.name);
      if (v == null || !isFinite(v)) throw new ExprError('неизвестное имя: ' + node.name);
      return Number(v);
    }
    case 'un': {
      const a = evalAst(node.a, get);
      return node.op === '-' ? -a : a;
    }
    case 'bin': {
      const a = evalAst(node.a, get);
      const b = evalAst(node.b, get);
      switch (node.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': if (Math.abs(b) < 1e-12) throw new ExprError('деление на ноль'); return a / b;
        case '%': if (Math.abs(b) < 1e-12) throw new ExprError('деление на ноль'); return a % b;
        case '^': return Math.pow(a, b);
      }
      break;
    }
    case 'call': {
      const f = FUNCTIONS[node.name];
      if (!f) throw new ExprError('нет функции: ' + node.name);
      const args = node.args.map(a => evalAst(a, get));
      if (f.arity === 1 && args.length !== 1) throw new ExprError(node.name + '(): нужен 1 аргумент');
      if (Array.isArray(f.arity) && (args.length < f.arity[0] || args.length > f.arity[1])) {
        throw new ExprError(node.name + '(): нужно ' + f.arity[0] + '..' + f.arity[1] + ' аргументов');
      }
      if (f.arity === null && !args.length) throw new ExprError(node.name + '(): нужен аргумент');
      return f.fn(args);
    }
  }
  throw new ExprError('неизвестный узел');
}

/** Разбор и вычисление выражения. Бросает ExprError. */
export function evaluate(src, scope) {
  if (src == null || String(src).trim() === '') throw new ExprError('пустое выражение');
  return evalAst(parseExpr(src), scope);
}

/** Имена, используемые в выражении. */
export function exprNames(src) {
  const set = new Set();
  const walk = n => {
    if (!n) return;
    if (n.t === 'name') set.add(n.name);
    if (n.t === 'un') walk(n.a);
    if (n.t === 'bin') { walk(n.a); walk(n.b); }
    if (n.t === 'call') n.args.forEach(walk);
  };
  walk(parseExpr(src));
  return [...set];
}

/** Похоже ли на выражение (есть буквы/операторы)? */
export function looksLikeExpr(src) {
  const s = String(src == null ? '' : src).trim();
  if (!s) return false;
  if (/^[-+]?\d+(?:[.,]\d+)?$/.test(s)) return false;
  return /[\p{L}_]/u.test(s);
}
