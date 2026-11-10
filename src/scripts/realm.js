// realm.js — отдельная область выполнения скрипта.
//
// Почему не просто `new Function`: скрипты Базиса общаются друг с другом через
// **глобальные** переменные. Эталон (`Excel_to_Bazis.js:58-78`):
//
//     var BZ_INCLUDING = true;
//     system.include(dir + '\\bz_lib.js');            // bz_lib.js читает typeof BZ_INCLUDING
//     if (typeof BZ !== 'undefined' && BZ.version) LIB = BZ;   // и объявляет var BZ
//
// ⇒ `system.include` обязан исполнить файл в ТОЙ ЖЕ глобальной области, где
// объявлен `BZ_INCLUDING`, а верхнеуровневый `var` обязан стать свойством этой
// области. У `new Function` своя область видимости, у `eval` на главном потоке —
// глобальная область вьювера (засорять её нельзя). Отсюда отдельный realm:
// в браузере — скрытый iframe (у его window своя глобальная область, а
// `win.eval(str)` — непрямой eval, т.е. код идёт в глобальную область realm).
//
// src/** — чистый ESM без `node:`-API, поэтому realm можно **подставить**:
// `{ realm }` — готовый, `{ factory }` — фабрика (тесты на node подставляют
// свою область на `node:vm` с тем же интерфейсом).
//
// Интерфейс realm:
//   eval(code, filename) → результат (исключения — из области realm!)
//   get(name) / set(name, value) / has(name) / delete(name)
//   global() → объект глобальной области
//   dispose()

/** Область в iframe: своя глобальная, свой window, изолирована от вьювера. */
function createIframeRealm(doc = document) {
  const frame = doc.createElement('iframe');
  frame.style.cssText = 'display:none;width:0;height:0;border:0';
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('title', 'bazis-script-realm');
  doc.body.appendChild(frame);
  const win = frame.contentWindow;
  if (!win) throw new Error('realm: не удалось создать iframe-область');
  return {
    kind: 'iframe',
    eval(code, filename) {
      // непрямой eval → глобальная область realm; sourceURL — чтобы стек и
      // отладчик показывали имя файла скрипта, а не «eval»
      return win.eval(String(code) + (filename ? `\n//# sourceURL=${filename}` : ''));
    },
    get: (name) => win[name],
    set: (name, value) => { win[name] = value; },
    has: (name) => name in win,
    delete: (name) => { try { delete win[name]; } catch (e) { /* var — не удаляется */ } },
    global: () => win,
    dispose() { frame.remove(); },
  };
}

/** Готовый realm / фабрика realms; по умолчанию — iframe (браузер). */
export function createRealm(opts = {}) {
  if (opts.realm) return opts.realm;
  if (opts.factory) return opts.factory();
  return createIframeRealm(opts.document);
}
