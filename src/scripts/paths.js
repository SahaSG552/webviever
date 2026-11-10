// paths.js — пути в стиле Windows (скрипты Базиса пишут их именно так).
//
// Почему это отдельный слой: `SCRIPT_DIR = 'E:\Работа\...\Sudden\'` из DXF_to_CNC.js
// склеивается со слэшем (`SCRIPT_DIR + CONFIG_NAME`), поэтому у одного и того же файла
// в скриптах несколько записи: `E:\a\b`, `E:/a/b`, `E:\a\b\`. Файловая система
// Windows при этом регистронезависима. Ключ хранилища — нормализованный и
// приведённый к нижнему регистру; наружу отдаётся нормализованный путь с исходным
// регистром (его логируют скрипты и показывает панель).

const DRIVE = /^([A-Za-z]:)(.*)$/;
const DRIVE_ROOT = /^[A-Za-z]:$/;   // `E:` — сам корень диска, а не `E:/a`

function split(p) {
  const raw = String(p == null ? '' : p).replace(/\\/g, '/');
  const m = DRIVE.exec(raw);
  const drive = m ? m[1] : '';
  const rest = m ? m[2] : raw;
  return { drive, rest, abs: !!drive || rest.charAt(0) === '/' };
}

// Нормализация: `\` → `/`, схлопнуть повторяющиеся `/`, убрать `.` и `..`,
// без завершающего `/` (кроме корня `E:/`).
export function normalizePath(p) {
  const { drive, rest, abs } = split(p);
  const out = [];
  for (const seg of rest.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (out.length && out[out.length - 1] !== '..') out.pop();
      else if (!abs) out.push('..');
      continue;
    }
    out.push(seg);
  }
  const body = out.join('/');
  if (drive) return drive + '/' + body;
  return abs ? '/' + body : (body || '.');
}

export function isAbsolute(p) {
  const { abs } = split(p);
  return abs;
}

// Ключ хранилища: нормализованный + без регистра (Windows-семантика).
export function pathKey(p) {
  return normalizePath(p).toLowerCase();
}

export function baseName(p) {
  const n = normalizePath(p);
  const i = n.lastIndexOf('/');
  return i < 0 ? n : n.slice(i + 1);
}

export function parentDir(p) {
  const n = normalizePath(p);
  const i = n.lastIndexOf('/');
  if (i < 0) return '.';
  if (i === 0) return '/';
  const head = n.slice(0, i);
  // `E:` → `E:/` (корень диска с слэшем); `E:/a` → `E:/a` (без завершающего)
  return DRIVE_ROOT.test(head) ? head + '/' : head;
}

// Относительный путь отсчитывается от base (папка запускаемого скрипта).
export function joinPath(base, rel) {
  const r = String(rel == null ? '' : rel);
  if (isAbsolute(r)) return normalizePath(r);
  if (!r) return normalizePath(base);
  return normalizePath(normalizePath(base) + '/' + r);
}
