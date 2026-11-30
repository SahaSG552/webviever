// tools/mat-tex.test.mjs — тесты моста «материал → текстура/цвет».
//
// Запуск: node --test tools/mat-tex.test.mjs
//
// Проверяются:
//   * resolveMaterial на синтетической карте (текстура есть / нет текстуры / нет цвета /
//     нормализация имени);
//   * конвертация цвета из обоих форматов (Delphi TColor 0x00BBGGRR и упакованный ARGB);
//   * устойчивость loadMaterialMap к отсутствующему файлу (404) и к битому JSON.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { resolveMaterial, loadMaterialMap, normalizeName, lookupKeys, decorCodes, DEFAULT_COLOR } from '../src/mattex.js';
import { colorToHex, detectColorFormat, normalizeTexPath } from './mat-tex.mjs';

// ── синтетическая карта (как её пишет tools/mat-tex.mjs)
const MAP = {
  generated: '2026-10-25T00:00:00.000Z',
  root: 'tex',
  entries: {
    'лдсп 16мм au604 st9 зелёный эвкалипт': {
      tex: 'tex/ЛАЙТ/Декоры Egger/U604.jpg', color: '#f6b67f', hasTexture: true, source: 'db',
    },
    'лдсп без текстуры': {
      tex: null, color: '#cdcdcd', hasTexture: false, source: 'db',
    },
    'только текстура': {
      tex: 'tex/ЛАЙТ/AGT/3042.jpg', color: null, hasTexture: true, source: 'fdb',
    },
    'ничего нет': {
      tex: null, color: null, hasTexture: false, source: 'db',
    },
  },
};
const byName = new Map(Object.entries(MAP.entries));

test('normalizeName: trim, схлопывание пробелов, lower, NBSP', () => {
  assert.equal(normalizeName('  ЛДСП 16мм   AU604  '), 'лдсп 16мм au604');
  assert.equal(normalizeName('ЛДСП\u00a016мм'), 'лдсп 16мм');
  assert.equal(normalizeName(null), '');
  assert.equal(normalizeName(undefined), '');
});

test('resolveMaterial: текстура найдена — url + цвет', () => {
  const r = resolveMaterial({ byName, root: MAP.root }, 'ЛДСП 16мм AU604 ST9 Зелёный эвкалипт');
  assert.equal(r.url, '/tex/ЛАЙТ/Декоры Egger/U604.jpg');
  assert.equal(r.color, '#f6b67f');
  assert.equal(r.name, 'ЛДСП 16мм AU604 ST9 Зелёный эвкалипт');
});

test('resolveMaterial: нормализация имени (регистр, пробелы, NBSP)', () => {
  const a = resolveMaterial({ byName, root: MAP.root }, '  лдсп   16ММ au604 ST9 зелёный эвкалипт  ');
  const b = resolveMaterial({ byName, root: MAP.root }, 'ЛДСП\u00a016мм AU604 ST9 Зелёный эвкалипт');
  assert.equal(a.url, '/tex/ЛАЙТ/Декоры Egger/U604.jpg');
  assert.equal(b.url, '/tex/ЛАЙТ/Декоры Egger/U604.jpg');
});

test('lookupKeys: описание без артикула, «ё/е» и варианты пробелов', () => {
  assert.deepEqual(lookupKeys('ЛДСП 25мм U899 ST9 Нежный чёрный\rU899'), [
    'лдсп 25мм u899 st9 нежный чёрный',
    'лдсп 25мм u899 st9 нежный черный',
    'лдсп25ммu899st9нежныйчерный',
  ]);
  assert.deepEqual(lookupKeys('ЛДСП 16 мм\rART-1'), [
    'лдсп 16 мм',
    'лдсп16мм',
  ]);
});

test('resolveMaterial: находит запись без артикула и с другими пробелами', () => {
  const byNameVariants = new Map([
    ['лдсп 25мм u899 st9 нежный черный', { tex: 'tex/U899.jpg', color: '#111111', hasTexture: true }],
    ['лдсп16мм', { tex: 'tex/16.jpg', color: '#222222', hasTexture: true }],
  ]);
  const withArticle = resolveMaterial({ byName: byNameVariants, root: '' }, 'ЛДСП 25мм U899 ST9 Нежный чёрный\rU899');
  assert.equal(withArticle.url, '/tex/U899.jpg');
  const withSpaces = resolveMaterial({ byName: byNameVariants, root: '' }, 'ЛДСП 16мм');
  assert.equal(withSpaces.url, '/tex/16.jpg');
});

test('decorCodes: извлекает декоративный код, но не толщину', () => {
  assert.deepEqual(decorCodes('ЛДСП 16мм ultradecor 8685BS Белый снег'), ['8685']);
  assert.deepEqual(decorCodes('ЛДСП 25мм U899 ST9'), []);
});

test('resolveMaterial: уникальный декоративный код связывает разные названия', () => {
  const entries = {
    'лдсп 16 мм белый снег ks 8685 sn': { tex: 'tex/8685.jpg', color: '#eeeeee', hasTexture: true },
  };
  const byName = new Map();
  const r = resolveMaterial({ byName, entries, root: '' }, 'ЛДСП 16мм ultradecor 8685BS Белый снег');
  assert.equal(r.url, '/tex/8685.jpg');
});

test('resolveMaterial: неоднозначный декоративный код не угадывается', () => {
  const entries = {
    'лдсп 16 мм 8685': { tex: 'tex/a.jpg', hasTexture: true },
    'лдсп 25 мм 8685': { tex: 'tex/b.jpg', hasTexture: true },
  };
  const r = resolveMaterial({ byName: new Map(), entries, root: '' }, 'ЛДСП 16мм ultradecor 8685BS');
  assert.equal(r.url, null);
});

test('resolveMaterial: нет текстуры — отдаём цвет', () => {
  const r = resolveMaterial({ byName, root: MAP.root }, 'ЛДСП без текстуры');
  assert.equal(r.url, null);
  assert.equal(r.color, '#cdcdcd');
});

test('resolveMaterial: нет цвета — отдаём url', () => {
  const r = resolveMaterial({ byName, root: MAP.root }, 'Только текстура');
  assert.equal(r.url, '/tex/ЛАЙТ/AGT/3042.jpg');
  assert.equal(r.color, null);
});

test('resolveMaterial: ни текстуры, ни цвета — пусто', () => {
  const r = resolveMaterial({ byName, root: MAP.root }, 'Ничего нет');
  assert.equal(r.url, null);
  assert.equal(r.color, null);
});

test('resolveMaterial: материала нет в карте — пусто', () => {
  const r = resolveMaterial({ byName, root: MAP.root }, 'Такого материала нет');
  assert.deepEqual(r, { url: null, color: null, name: 'Такого материала нет', texW: null, texH: null });
  const empty = resolveMaterial({ byName: new Map(), root: '' }, 'Любой');
  assert.equal(empty.url, null);
  assert.equal(empty.color, null);
});

test('resolveMaterial: абсолютный путь → /tex/… (раздача dev-сервером)', () => {
  const byNameAbs = new Map([['материал', {
    tex: 'E:/Работа/YandexDisk/Bazis8/Текстура/U604.jpg', color: '#ffffff', hasTexture: true, source: 'db',
  }]]);
  const r = resolveMaterial({ byName: byNameAbs, root: '' }, 'Материал');
  // абсолютный путь Windows нельзя запросить из браузера напрямую ⇒
  // dev-сервер раздаёт его по /tex/<закодированный путь> (vite.config.js → texServer)
  assert.equal(r.url, '/tex/' + encodeURIComponent('E:/Работа/YandexDisk/Bazis8/Текстура/U604.jpg'));
  assert.equal(r.color, '#ffffff');
});

test('DEFAULT_COLOR задан', () => {
  assert.equal(DEFAULT_COLOR, '#b8a89a');
});

test('цвет: Delphi TColor 0x00BBGGRR → #rrggbb', () => {
  // младший байт — красный, старший — синий: 0x007FB6F6 ⇒ #F6B67F
  assert.equal(colorToHex(0x007fb6f6, 'tcolor'), '#f6b67f');
  assert.equal(colorToHex(8369910, 'tcolor'), '#f6b67f');
  assert.equal(colorToHex(0x00ffffff, 'tcolor'), '#ffffff');
  assert.equal(colorToHex(0x00000000, 'tcolor'), '#000000');
});

test('цвет: упакованный ARGB 0xAARRGGBB → #rrggbb (альфа отбрасывается)', () => {
  assert.equal(colorToHex(0xffc0c0c0, 'argb'), '#c0c0c0');
  assert.equal(colorToHex(0x00f8a5f5, 'argb'), '#f8a5f5');
  assert.equal(colorToHex(0x00ffffff, 'argb'), '#ffffff');
  assert.equal(colorToHex(0xffffffff, 'argb'), '#ffffff');
});

test('цвет: формат определяется по величине значения', () => {
  assert.equal(detectColorFormat(0xffffff), 'tcolor');
  assert.equal(detectColorFormat(0x1000000), 'argb');
  assert.equal(detectColorFormat(null), null);
});

test('цвет: некорректное значение → null', () => {
  assert.equal(colorToHex(null, 'tcolor'), null);
  assert.equal(colorToHex(undefined, 'tcolor'), null);
  assert.equal(colorToHex('не число', 'tcolor'), null);
  assert.equal(colorToHex(-1, 'tcolor'), null);
});

test('путь текстуры из базы нормализуется', () => {
  assert.equal(normalizeTexPath('Текстура\\венге.jpg'), 'венге.jpg');
  assert.equal(normalizeTexPath('ЛАЙТ\\Декоры Egger\\U604.jpg'), 'ЛАЙТ/Декоры Egger/U604.jpg');
  assert.equal(normalizeTexPath('C:\\T\\x.jpg'), 'T/x.jpg');
  assert.equal(normalizeTexPath(''), '');
  assert.equal(normalizeTexPath(null), '');
});

// ── loadMaterialMap: устойчивость к отсутствующему файлу
async function withServer(handler, fn) {
  const server = http.createServer(handler);
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const port = server.address().port;
  try {
    return await fn('http://127.0.0.1:' + port);
  } finally {
    await new Promise((res) => server.close(res));
  }
}

test('loadMaterialMap: читает карту и строит индекс byName', async () => {
  await withServer((req, res) => {
    if (req.url === '/materials-tex.json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(MAP));
    } else {
      res.writeHead(404); res.end('нет');
    }
  }, async (base) => {
    const map = await loadMaterialMap(base + '/materials-tex.json');
    assert.equal(map.root, 'tex');
    assert.equal(Object.keys(map.entries).length, 4);
    assert.ok(map.byName instanceof Map);
    assert.equal(map.byName.get('лдсп 16мм au604 st9 зелёный эвкалипт').hasTexture, true);
    const r = resolveMaterial(map, 'ЛДСП без текстуры');
    assert.equal(r.color, '#cdcdcd');
    assert.equal(r.url, null);
  });
});

test('loadMaterialMap: отсутствующий файл — пустая карта, без исключения', async () => {
  await withServer((req, res) => { res.writeHead(404); res.end('нет'); }, async (base) => {
    const map = await loadMaterialMap(base + '/нет-такого.json');
    assert.deepEqual(map.entries, {});
    assert.equal(map.byName.size, 0);
    assert.equal(map.root, '');
    const r = resolveMaterial(map, 'ЛДСП 16мм AU604 ST9 Зелёный эвкалипт');
    assert.equal(r.url, null);
    assert.equal(r.color, null);
  });
});

test('loadMaterialMap: битый JSON — пустая карта, без исключения', async () => {
  await withServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{ это не json');
  }, async (base) => {
    const map = await loadMaterialMap(base + '/broken.json');
    assert.deepEqual(map.entries, {});
    assert.equal(map.byName.size, 0);
  });
});

test('loadMaterialMap: недоступный хост — пустая карта, без исключения', async () => {
  const map = await loadMaterialMap('http://127.0.0.1:1/нет-такого.json');
  assert.deepEqual(map.entries, {});
  assert.equal(map.byName.size, 0);
});
