// src/b3d/seed.js — ЭТАЛОННАЯ СХЕМА .b3d для сохранения модели БЕЗ шаблона.
//
// Базис связывает свойства по именам, а не по позициям: синтезировать имена
// полей (Name/Mat/Height/...) нельзя — файл откроется пустым или с ошибкой.
// Поэтому «с нуля» пишем поверх вычищенной схемы реального файла Базиса:
//   • каталог сверления — две generic-формы 3x1 и 35x13 (ключи как в Базис);
//   • ветка модели — одна панель 100×100 и один крепёж (шаблоны для клона);
//   • у панели-шаблона — контейнер операций с одним пазом: шаблон записи для
//     patchCuts при добавлении пазов (контейнер пазов — всегда ПОСЛЕДНИЙ
//     ребёнок панели, замер 588/588; структура полей — схема 2026);
//   • журнал операций пуст, материалы/шапка обезличены, превью 1×1;
//   • НИ геометрии, НИ имён заказчика: только структура формата.
//
// Файл-источник схемы — боевой .b3d Базис 2026.9.11; сборка/очистка —
// tools/b3d-seed-build.mjs, доводка до текущей структуры —
// tools/b3d-seed-patch.mjs (крепёж со слотом Elastic и uid int32; формы —
// реальный layout с bbox и режимом в деталях). Запускать только при смене
// версии формата.
// Модуль чистый ESM: браузер + node-тесты.

const SEED_B64 =
  'Qlo4NQEAAP8AEQAAAAAAAAACAAAASUQEAAAAQ29kZQQAAABOYW1lBgAAAEhlYWRlcgYAAABQYXJhbXMH' +
  'AAAAQXJ0aWNsZQcAAABWZXJzaW9uCAAAAEZpbGVUeXBlCQAAAEV4dHJhSW5mbwkAAABGdXJuaXR1cmUJ' +
  'AAAATERpc3RhbmNlCQAAAE9yZGVyTmFtZQkAAABUaHVtYm5haWwMAAAAUm90YXRpb25MaXN0DQAAAExE' +
  'aXN0YW5jZS5NYXgNAAAATERpc3RhbmNlLk1pbgQAAAADAAAAAAcAAAAAAAAAAxENAAAAAAAAAAdIAAAA' +
  'iVBORw0KGgoNAAAASUhEUgAAAAEAAAABCAIAAADeU3eQDwAAAElEQVR4AQEEAPv/AAAAAAAAAAG8a0Bi' +
  'AAAAAElFTkSCYEKuBgAAAAwAAAAAAwAAAAAAAAAGBgAAABwEPgQ0BDUEOwRMBAEAAAAAAAAAAwUFAAAA' +
  'AAAAAAACAAAAAAAAAAYGAAAAHAQ+BDQENQQ7BEwEDAAAAAAAAAAGBgAAABwEPgQ0BDUEOwRMBAsAAAAA' +
  'AAAABQAAAAAAAAAAEAAAAAAAAAAFAAAAAAAAAAAPAAAAAAAAAAUAAAAAAAAAAAoAAAAAAAAAAQgAAAAA' +
  'AAAAAwEJAAAAAAAAAAAOAAAAAAAAAAABAAD/AXicq2GAAEYgDgERESAiEkREgYhCEFEBIipBRBUTkPB0' +
  'AZFB5WCyAkxWgskqZiDpnVoJonwTS0CUf1IWC5BySSxJBNOZRRFQOhJKR4Foj/ycVBDtm5gCpSvA6oA0' +
  'WB2QBqvzzcyDiGfmQcQz88Difom5YH1A64pBdEhlAZgfmpeSzwqknfNz8otADJfUgpIMEMMtsyI1BcQA' +
  'WV0MYnjmpaRWgBi++SmpORBGWWoEjBEJYvgXpBaBFfuX56WCDQxOTsxJBTFCMjKTs8GMosQ8sJrwzJSS' +
  'DDYgwzEvPSc1As6KBLOKSgLyi8Gs0pKM/CIQyxnoi6JEEMstsbjE0wXE8kjNTM8oAbH8EsugOoCsoHyw' +
  'WEBiUWIuWCwoMSWzFMwKSa0ABis72Nd5JfmlYGZQanJpUXEqByQuUkMycyHs/OTS3NS8EhDbtbgkMxco' +
  'B2KDQwdoG5hdWpTnk1kMVuNelJkSnFmVygkxpzQXFFYgjpuxpYWZsZGBEZhjbm5gZGlmYA7mWBoZmplZ' +
  'mJuCOUVAJ7klJoP1+LgATU3Mg3CCE3Py80DRxgUKkoKCMGBAZ+bngXhuhmYmluZGZpYmYJ6xhYWRoYmF' +
  'mTmYZ2JsZmxhaWRqCOFZmpsYmRgaGoN5pkYm5pZmZqamEJ6poaWpqZmZJZhnZmRkYGpqam4A4ZkaWBob' +
  'mZuZQXjm5kbGJhamEBvMzcwtjQ0NjCE2WBiAJIyMIKZYADlmJgYmEH2WBsbGJqbGpkYQnpG5gSWQgNhu' +
  'CTTfwsDMBOwHUDJKLAF6r5gb5NvkksyyVHDyA3HdDA0NjQwMjYAOhHLNzMwMDCwNjSBcIyNDU2NLQ3NL' +
  'KNfU3AQY3MYmUK4Z0NMm5mYWEK4x0EkGFkZmUFljQzMDUyOgiRCuiTlIAOhECNcU6BNDY0tLqGIzYCCb' +
  'WZobm0O5FgYGFoZA1RAuMGBNgLaaQvVaWpoDw9fcEuIqIwMDMzOgf40MoVxDY2NjoL9gsqBYMgb6Ccq1' +
  'NLU0NABqh3CB3gfJmYC9D86MkGQO4gIzeGpyiV9+SSqYC5bwT0srTi0Bc4GJpsCxuACohAeU6PNLXFPS' +
  'ISEL5YNyO5wPTWO+iVn5Rcj8zLz8Ij5IPgNnWP+0sMzUckGkvOMDzJ/BiWWpKaBCxjUnNReSTg0tzEyB' +
  'SdMYEiQGxmYmphbGJpCkYmhoamhuDgwiOyAPJMLwHwhANLMknCVoD6KAgD0fSNjAsqSdjX9RSmoRlAIV' +
  'dvp2Ns5FqYkl+TAeWMY5vzSvxM7QRh+JB+XY2QBL5NSizMScYqAQMhtuiSPQSlA5zpAMxPwghizUNWyg' +
  'otyYoYLBkMEEKsQSvORcuDOUw8wI9wEbjAUqAYHAwAEuBfcwVOrHfkICHzBU2BMSYGBQAWJQXcUgCsSg' +
  'ogXiKWQlIO+gCICiEUVACF1AGF1ABFXgw35LVIEf9kpoKuBOZWaCsVhADBROCpCBGvYg7cYMpuDQN0aE' +
  'v9atC9EUhX+D4QECAgxaGCrgpuEQAILBEf5Al6GFvxYiJPCEvxrMvQJADKo5GeRhbtwJzNZYcgTYiyD5' +
  'VCChC9NFhp9BpQaKAKhMQhHgRRcAlyNIgQBPYqj51BPuBpCvwPbAfbUImNrgvgK1H+RZDFhsWUxZrFl8' +
  'WAxhEqAIRXiVOWWg/QnOIiCHgWRkgC52ArrYgcUCyLJmUQA6VQdVh7GDFcx9TO5wl1pDWewdUHeCggcL' +
  'iHSAsaAKEAKo/EgHNAWYCtGsQFcAyf3g/AOqAsAhLg2VAUePO0MRUCafoYwhFTXekCXkYF5kgmUTcOIu' +
  'gnKggaLgAMsz6AHgAXUVjPaC86EKEAKofC90BZgK0axAV+DhUAhzFCzlKENpxgKYTAOUMZAgD4jBqR+l' +
  'pPYFxkAKMAZyGCyAPHA8wvOkMRCDE78+VAc8fRugC6jDBAKO521ufGtqrwETMIhbnsLl5rpfG65CvHvq' +
  'v33h9rBQYnIAEuBcCEoVKKaCcyyyAKhNjyKAVpqLOJhRzzA/B3MgCY5UMgyDMeBFgAJMxgtKs4HC1ggY' +
  'lkYMZgx6DJZAbAiEekARmEs4+6IfdF1c+MwBAAdhMrW0qMj+YGGTzmePvVrBoMXbz4dEOTIX9/NKLSsq' +
  'nyR3p4U79eS26Ggp7MPoWPwKwGAyCYlEhI/GTqoBVxS/sMmz';

function decodeBase64(s) {
  if (typeof atob === 'function') {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  if (typeof Buffer !== 'undefined') return Uint8Array.from(Buffer.from(s, 'base64'));
  throw new Error('нет base64-декодера');
}

/** Свежая копия байтов эталонной схемы (её можно мутировать). */
export function seedB3dBytes() {
  return decodeBase64(SEED_B64);
}

export const SEED_B3D = seedB3dBytes();
