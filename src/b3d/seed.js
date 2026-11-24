// src/b3d/seed.js — ЭТАЛОННАЯ СХЕМА .b3d для сохранения модели БЕЗ шаблона.
//
// Базис связывает свойства по именам, а не по позициям: синтезировать имена
// полей (Name/Mat/Height/...) нельзя — файл откроется пустым или с ошибкой.
// Поэтому «с нуля» пишем поверх вычищенной схемы реального файла Базиса:
//   • каталог сверления — две generic-формы 3x1 и 35x13 (ключи как в Базис);
//   • ветка модели — одна панель 100×100 и один крепёж (шаблоны для клона);
//   • журнал операций пуст, материалы/шапка обезличены, превью 1×1;
//   • НИ геометрии, НИ имён заказчика: только структура формата.
//
// Файл-источник схемы — боевой .b3d Базис 2026.9.11; сборка/очистка —
// tools/b3d-seed-build.mjs (запускать только при смене версии формата).
// Модуль чистый ESM: браузер + node-тесты.

const SEED_B64 =
  'Qlo4NQEAAP8AEQAAAAAAAAACAAAASUQEAAAAQ29kZQQAAABOYW1lBgAAAEhlYWRlcgYAAABQYXJhbXMHAAAAQXJ0aWNsZQcAAABW' +
  'ZXJzaW9uCAAAAEZpbGVUeXBlCQAAAEV4dHJhSW5mbwkAAABGdXJuaXR1cmUJAAAATERpc3RhbmNlCQAAAE9yZGVyTmFtZQkAAABU' +
  'aHVtYm5haWwMAAAAUm90YXRpb25MaXN0DQAAAExEaXN0YW5jZS5NYXgNAAAATERpc3RhbmNlLk1pbgQAAAADAAAAAAcAAAAAAAAA' +
  'AxENAAAAAAAAAAdIAAAAiVBORw0KGgoNAAAASUhEUgAAAAEAAAABCAIAAADeU3eQDwAAAElEQVR4AQEEAPv/AAAAAAAAAAG8a0Bi' +
  'AAAAAElFTkSCYEKuBgAAAAwAAAAAAwAAAAAAAAAGBgAAABwEPgQ0BDUEOwRMBAEAAAAAAAAAAwUFAAAAAAAAAAACAAAAAAAAAAYG' +
  'AAAAHAQ+BDQENQQ7BEwEDAAAAAAAAAAGBgAAABwEPgQ0BDUEOwRMBAsAAAAAAAAABQAAAAAAAAAAEAAAAAAAAAAFAAAAAAAAAAAP' +
  'AAAAAAAAAAUAAAAAAAAAAAoAAAAAAAAAAQgAAAAAAAAAAwEJAAAAAAAAAAAOAAAAAAAAAAABAAD/AXicq2CAAEYgDgERESAiEkRE' +
  'gYhCEFEBIipBRBUTkPB0AZFB5WCyAkxWgskqZiDpnVoJonwTS0CUf1IWC5BySSxJBNOZRRFQOhJKR4Foj/ycVBDtm5gCpSvA6oA0' +
  'WB2QBqvzzcyDiGfmQcQz88Difom5YH1A64pBdEhlAZgfmpeSzwqknfNz8otADJfUgpIMEMMtsyI1BcQAWV0MYnjmpaRWgBi++Smp' +
  'ORBGWWoEjBEJYvgXpBaBFfuX56WCDQxOTsxJBTFCMjKTs8GMosQ8sJrwzJSSDDYgwzEvPSc1As6KBLOKSgLyi8Gs0pKM/CIQyxno' +
  'i6JEEMstsbjE0wXE8kjNTM8oAbH8EsugOoCsoHywWEBiUWIuWCwoMSWzFMwKSa0ABis72Nd5JfmlYGZQanJpUXEqByQuUkMycyHs' +
  '/OTS3NS8EhDbtbgkMxcoB2KDQwdoG5hdWpTnk1kMVuNelJkSnFmVygkxpzQXFFYgjpuxpYWZsZGBEZhjbm5gZGlmYA7mWBoZmplZ' +
  'mJuCOUVAJ7klJoP1+LgATU3Mg3CCE3Py80DRxgUKkoKCMGBAZ+bngXhuhmYmluZGZpYmYJ6xhYWRoYmFmTmYZ2JsZmxhaWRqCOFZ' +
  'mpsYmRgaGoN5pkYm5pZmZqamEJ6poaWpqZmZJZhnZmRkYGpqam4A4ZkaWBobmZuZQXjm5kbGJhamEBvMzcwtjQ0NjCE2WBiAJIyM' +
  'IKZYADlmJgYmEH2WBsbGJqbGpkYQnpG5gSWQgNhuCTTfwsDMBOwHUDJKLAF6r5gb5NvkksyyVHDyA3HdDA0NjQwMjYAOhHLNzMwM' +
  'DCwNjSBcIyNDU2NLQ3NLKNfU3AQY3MYmUK4Z0NMm5mYWEK4x0EkGFkZmUFljQzMDUyOgiRCuiTlIAOhECNcU6BNDY0tLqGIzYCCb' +
  'WZobm0O5FgYGFoZA1RAuMGBNgLaaQvVaWpoDw9fcEuIqIwMDMzOgf40MoVxDY2NjoL9gsqBYMgb6Ccq1NLU0NABqh3CB3gfJmYC9' +
  'D86MkGQO4gIzeGpyiV9+SSqYC5bwT0srTi0Bc4GJpsCxuACohAeU6PNLXFPSISEL5YNyO5wPTWO+iVn5Rcj8zLz8Ij5IPgNnWP+0' +
  'sMzUckGkvOMDzJ/BiWWpKXZAQVCMMvwHAhDNLAlnCdqDKCBgzwcSNrD8ZWfjX5SSWgSlQCWXvp2Nc1FqYkk+jAeWcc4vzSuxM7TR' +
  'R+JBOXY2wOI1tSgzMacYKITMhlviCLQSVCgzJAMxL4ghC3UNG6hcNmaoYDBkMIEKsQQvORfuDOUwM8F8ACrEwEAKSkMFfuyXRheQ' +
  'QRVgYBBHU2EvgS4giSrwwV4FSIIqGQZRIAaVNhAPIJsKcjqKAKiQRxEQQhcQRhcQQbfXEt1lSugqYAHCAmKgcFKADNTQBWkyZjAF' +
  'h68xIoS1bl2IJjqEGwwPoIYwUIBACDcYOqCGMFAALYS1HAZHCANdhhbCWg64Q1gN5koBIAbVbwzyMJftBOZ5LKkaVJ2AvZKqCyRB' +
  'tR853gSVJygCoBICRQAc78gC4IIA2d8o+csTbjXIJ2C1cJ8s4kfyCciT8iwGLLYspizWLD4shjAJUNQheS9loL0HdDTEYSAZGaCL' +
  'nYAudmCxALKsWRSATtVB1WHsYAVzH5M73KXWUBZ7B9SdoODBAiIdYCyoAoQAKj/SAU0BpkI0K9AVMDDkATE4VFHytS9DPkMKQypD' +
  'DoMFkAfOSbC0Ckx70EDVh+qAh5sBuoA6TCDgeN7mxrem9howAYO45Slcbq77teEqxLun/tsXbq8MFWACuRQcu+CsgGwqOCUgC4Az' +
  'OLIAWqkj4mBGPcP8HMyBJDiZkWEYjAFPWgowGS8ozQYKWyNgWBoxmDHoMVgCsSEQ6gFFYC7h7It+0HVx4TMHABSNxusggrThJDUf' +
  '/iaoJjMS4RDPp0o9IlhWLk3hRLCO4hzROwgSib9GehG0V3AILwCLM459gQtwXAZwz10ein3HjWpv';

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
