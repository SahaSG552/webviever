/* Обновляет src/ui/rcad-icons.js из пакета @buerli.io/react-cad.
 *
 * Пакет — ISC, © AWV Informatik AG. Набор рисунков (иконок) переносится в наш репозиторий
 * как данные, чтобы не тянуть в рантайм React и весь пакет целиком.
 *
 * Запуск: node tools/rcad-icons-sync.mjs [версия]
 *
 * Шаги: npm pack → распаковка build/icons.js → заглушки импортов react и @babel/runtime
 *        (модуль тянет их только ради React-компонента Icon) → импорт → дамп drawings.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const VERSION = process.argv[2] || '2.0.0';
const PKG = '@buerli.io/react-cad';
const OUT = join(ROOT, 'src', 'ui', 'rcad-icons.js');

const tmp = mkdtempSync(join(tmpdir(), 'rcad-sync-'));

try {
  console.log(`пак: ${PKG}@${VERSION}`);
  execFileSync('npm', ['pack', `${PKG}@${VERSION}`, '--pack-destination', tmp, '--silent'], {
    stdio: ['ignore', 'pipe', 'pipe']
  });
  const tgz = readdirSync(tmp).find(f => f.endsWith('.tgz'));
  if (!tgz) throw new Error('архив не найден');
  execFileSync('tar', ['-xzf', join(tmp, tgz), '-C', tmp], { stdio: 'ignore' });

  const src = join(tmp, 'package', 'build', 'icons.js');
  let code = readFileSync(src, 'utf8');
  code = code
    .replace("import _defineProperty from '@babel/runtime/helpers/esm/defineProperty';",
      'const _defineProperty = (o, k, v) => (o[k] = v, o);')
    .replace("import React from 'react';",
      'const React = { memo: f => f, createElement: (t, p, ...ch) => ({ t, p, ch }) };');

  const mod = join(tmp, 'icons.mjs');
  writeFileSync(mod, code, 'utf8');

  const { drawings } = await import(pathToFileURL(mod).href);
  const names = Object.keys(drawings).sort();

  const body = JSON.stringify(drawings, null, 0).replace(/","/g, '",\n  "');
  const header = `/* Набор рисунков (иконок) ClassCAD — перенесён из пакета @buerli.io/react-cad.
 *
 * Пакет лицензирован ISC:
 *
 *   Copyright (c) 2021 AWV Informatik AG
 *
 *   Permission to use, copy, modify, and/or distribute this software for any purpose with or
 *   without fee is hereby granted, provided that the above copyright notice and this permission
 *   notice appear in all copies.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS
 *   SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE
 *   AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 *   WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT,
 *   NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
 *   PERFORMANCE OF THIS SOFTWARE.
 *
 * Формат рисунка: лист 20 × 20, слои снизу вверх. Слой — [перо, путь]; знак из одного пути
 * в чернилах — просто строка. Перо: '' чернила, sub серый, dash штрих чернилами, sub-dash серый
 * штриховой, axis серый цепочечный, fill заливка чернилами, sub-fill заливка серым, tone тон
 * чернил. Часть пути в квадратных скобках заливается в тон самой линии — наконечник стрелки.
 *
 * Обновление: node tools/rcad-icons-sync.mjs ${VERSION}
 */
export const DRAWINGS = ${body};
`;

  writeFileSync(OUT, header, 'utf8');
  console.log(`готово: ${names.length} рисунков → ${OUT}`);
  console.log(`размер: ${(header.length / 1024).toFixed(1)} КБ`);
} catch (e) {
  console.error('ошибка:', e && e.message ? e.message : e);
  process.exitCode = 1;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
