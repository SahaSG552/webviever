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

/** Область в iframe: своя глобальная, свой window, изолирована от вьювера.
 *
 * Документ ифрейма — /realm.html (public/): у главного документа строгая CSP
 * без 'unsafe-eval', а локальные схемы (about:blank/srcdoc/blob) наследуют CSP
 * родителя — eval был бы заблокирован. realm.html же загружается с этого же
 * origin и несёт СВОЮ CSP с 'unsafe-eval'. Ифрейм создаётся при старте
 * (main.js создаёт runtime сразу), к первому прогону пользователя документ
 * уже загружен; если eval пришёл раньше — честная ошибка, не тишина.
 */
function createIframeRealm(doc = document) {
  const frame = doc.createElement('iframe');
  frame.style.cssText = 'display:none;width:0;height:0;border:0';
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('title', 'bazis-script-realm');
  frame.src = new URL('realm.html', doc.baseURI);
  doc.body.appendChild(frame);
  // WindowProxy: window заменяется при навигации — берём contentWindow лениво,
  // при каждом обращении, а не один раз после appendChild.
  const win = () => frame.contentWindow;
  const readyCheck = () => {
    const w = win();
    if (!w || !w.__realmReady) throw new Error('realm: документ-область ещё загружается (realm.html) — повторите запуск');
  };
  // Готовность realm.html (флаг из его inline-скрипта). page_eval создаёт
  // realm лениво и ждёт ready; основной поток скриптов стартует позже загрузки.
  const ready = new Promise((resolve, reject) => {
    frame.addEventListener('load', () => {
      const w = win();
      if (w && w.__realmReady) resolve();
      else reject(new Error('realm: realm.html загрузился без флага готовности'));
    });
    frame.addEventListener('error', () => reject(new Error('realm: не удалось загрузить realm.html')));
  });
  // Стейджинг глобалов: реалм собирается при старте страницы (83× realm.set —
  // установка BZ-API), а realm.html приезжает асинхронно. До загрузки значения
  // копятся здесь, при загрузке переносятся в настоящий window.
  const staged = new Map();
  let live = false;
  ready.then(() => {
    live = true;
    const w = win();
    if (w) for (const [k, v] of staged) { try { w[k] = v; } catch (e) { /* read-only */ } }
    staged.clear();
  }).catch(() => { /* ошибка загрузки покажется в eval » */ });
  return {
    kind: 'iframe',
    ready,
    eval(code, filename) {
      readyCheck();
      // непрямой eval → глобальная область realm; sourceURL — чтобы стек и
      // отладчик показывали имя файла скрипта, а не «eval»
      return win().eval(String(code) + (filename ? `\n//# sourceURL=${filename}` : ''));
    },
    get: (name) => {
      if (staged.has(name)) return staged.get(name);
      readyCheck();
      return win()[name];
    },
    set: (name, value) => {
      if (!live) { staged.set(name, value); return; }
      readyCheck();
      win()[name] = value;
    },
    has: (name) => staged.has(name) || !!(win() && name in win()),
    delete: (name) => {
      staged.delete(name);
      if (!live) return;
      try { delete win()[name]; } catch (e) { /* var — не удаляется */ }
    },
    global: () => { readyCheck(); return win(); },
    dispose() { frame.remove(); },
  };
}

/** Готовый realm / фабрика realms; по умолчанию — iframe (браузер). */
export function createRealm(opts = {}) {
  if (opts.realm) return opts.realm;
  if (opts.factory) return opts.factory();
  return createIframeRealm(opts.document);
}
