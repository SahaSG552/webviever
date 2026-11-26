// tools/csp.test.mjs — CSP-сплит: главный документ строгий (без unsafe-eval),
// eval живёт только в realm-документе (public/realm.html). Хрупкие места:
// inline-скрипты в index.html (CSP их не пропустит), прямой Function-конструктор
// в главном документе (page_eval), потеря realm.html из public/.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('csp: index.html несёт CSP meta и без inline-скриптов', () => {
  const html = read('index.html');
  const m = /<meta http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html);
  assert.ok(m, 'meta CSP присутствует');
  const csp = m[1];
  assert.match(csp, /script-src[^;]*'self'/, 'script-src self');
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-eval'/, 'в главном документе НЕТ unsafe-eval');
  assert.match(csp, /'wasm-unsafe-eval'/, 'wasm живёт');
  assert.match(csp, /connect-src[^;]*ws:\/\//, 'мост (ws) разрешён');
  assert.match(csp, /default-src 'self'/);
  // inline <script> без src — CSP их заблокирует, значит их не должно быть
  assert.doesNotMatch(html, /<script>[^<]/, 'inline-скриптов нет (только src=)');
});

test('csp: realm.html — отдельный документ с unsafe-eval', () => {
  const html = read('public/realm.html');
  assert.match(html, /__realmReady/, 'флаг готовности');
  assert.match(html, /'unsafe-eval'/, 'eval разрешён только здесь');
  assert.match(html, /connect-src 'none'/, 'realm не ходит в сеть');
});

test('csp: realm.js указывает ифрейм на realm.html и лениво берёт window', () => {
  const js = read('src/scripts/realm.js');
  assert.match(js, /realm\.html/, 'src ифрейма — realm.html');
  assert.match(js, /__realmReady/, 'гейт готовности');
  assert.doesNotMatch(js, /const win = frame\.contentWindow;/, 'window нельзя захватывать один раз');
  // vm-фабрика тестов не изменилась
  assert.match(js, /opts\.factory/, 'фабрика realm осталась (тесты на node:vm)');
});

test('csp: theme-скрипт вынесен из inline в public/boot-theme.js', () => {
  const html = read('index.html');
  assert.match(html, /<script src="\/boot-theme\.js"><\/script>/);
  const theme = read('public/boot-theme.js');
  assert.match(theme, /bv\.theme/, 'тема применяется до первой отрисовки');
});

test('csp: page_eval не строит Function-конструктор в главном документе', () => {
  const api = read('src/app/mcp-api.js');
  assert.doesNotMatch(api, /Object\.getPrototypeOf\(async function \(\) \{\}\)\.constructor/, 'старый AsyncFn из главного окна');
  assert.match(api, /createRealm/, 'page_eval строит AsyncFn в eval-realm');
});
