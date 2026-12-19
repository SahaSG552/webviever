// numexpr.js — числовое поле с математикой: «58» + ввод «+20» → 78.
//
// Формы ввода:
//   «20»        → абсолютное 20
//   «+20»       → относительное: cur + 20
//   «*1.5», «/2»→ относительное: cur * 1.5, cur / 2
//   «-20»       → относительное cur − 20, ЕСЛИ opts.minusRelative (поля,
//                 где отрицательные значения не нужны: габариты, толщина…);
//                 иначе абсолютное −20 (поля положения — как было)
//   «58+20», «20*2», «(58+20)/2», «=58+20» → абсолютное арифметическое выражение
// Невалидный ввод / деление на ноль → null.

function tokenize(s) {
  const toks = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === ' ' || c === '\t') { i++; continue; }
    if ((c >= '0' && c <= '9') || c === '.') {
      let j = i;
      while (j < s.length && /[\d.]/.test(s[j])) j++;
      const v = Number(s.slice(i, j));
      if (!Number.isFinite(v)) return null;
      toks.push({ t: 'n', v });
      i = j;
    } else if ('+-*/()'.includes(c)) {
      toks.push({ t: c });
      i++;
    } else return null;
  }
  return toks;
}

/** Оценка арифметики (shunting-yard). null при ошибке. */
export function evalArith(str) {
  const toks = tokenize(String(str || '').trim().replace(',', '.').replace(/^=/, ''));
  if (!toks || !toks.length) return null;
  const prec = { '+': 1, '-': 1, '*': 2, '/': 2, 'u-': 3 };
  const out = [], ops = [];
  let expectOperand = true;
  for (const tk of toks) {
    if (tk.t === 'n') {
      if (!expectOperand) return null;
      out.push(tk.v); expectOperand = false;
    } else if (tk.t === '(') {
      if (!expectOperand) return null;
      ops.push(tk); expectOperand = true;
    } else if (tk.t === ')') {
      if (expectOperand) return null;
      let found = false;
      while (ops.length) {
        const o = ops.pop();
        if (o.t === '(') { found = true; break; }
        out.push(o.t);
      }
      if (!found) return null;
      expectOperand = false;
    } else {
      let op = tk.t;
      if (expectOperand) {
        if (op === '-') op = 'u-';
        else if (op === '+') continue;                    // унарный плюс — пропуск
        else return null;
      }
      while (ops.length) {
        const top = ops[ops.length - 1].t;
        if (top === '(' || prec[top] < prec[op]) break;
        out.push(ops.pop().t);
      }
      ops.push({ t: op });
      expectOperand = true;
    }
  }
  if (expectOperand) return null;
  while (ops.length) {
    const o = ops.pop();
    if (o.t === '(') return null;
    out.push(o.t);
  }
  const st = [];
  for (const o of out) {
    if (typeof o === 'number') st.push(o);
    else if (o === 'u-') { const a = st.pop(); if (a === undefined) return null; st.push(-a); }
    else {
      const b = st.pop(), a = st.pop();
      if (a === undefined || b === undefined) return null;
      if (o === '+') st.push(a + b);
      else if (o === '-') st.push(a - b);
      else if (o === '*') st.push(a * b);
      else if (o === '/') { if (b === 0) return null; st.push(a / b); }
    }
  }
  return st.length === 1 && Number.isFinite(st[0]) ? st[0] : null;
}

/**
 * Значение числового поля с математикой.
 * @param {string} str ввод пользователя
 * @param {number} cur текущее значение поля (для относительных форм)
 * @param {object} [opts] {minusRelative:boolean} — «-20» как cur−20
 * @returns {number|null}
 */
export function evalNumericField(str, cur, opts = {}) {
  const s = String(str == null ? '' : str).trim().replace(',', '.');
  if (!s) return null;
  const curN = Number(cur);
  const hasCur = Number.isFinite(curN);
  if (s[0] === '+' && hasCur) {
    const v = evalArith(s.slice(1));
    return v == null ? null : curN + v;
  }
  if ((s[0] === '*' || s[0] === '/') && hasCur) {
    const v = evalArith(s.slice(1));
    if (v == null) return null;
    return s[0] === '*' ? curN * v : (v === 0 ? null : curN / v);
  }
  if (s[0] === '-' && opts.minusRelative && hasCur) {
    const v = evalArith(s.slice(1));
    return v == null ? null : curN - v;
  }
  return evalArith(s);
}
