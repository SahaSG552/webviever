// api/system.js — глобальный объект `system`, как его видят скрипты Базиса.
//
// Замер по боевым скриптам (папка `Bazis8\Скрипты`): `system.log`,
// `system.writeTextFile`, `system.readTextFile`, `system.askReadTextFile`,
// `system.askWriteTextFile`, `system.include`, `system.sleep`.
//
// Семантика `include`, которую обязана воспроизвести реализация
// (`Excel_to_Bazis.js:58-78`, `bz_lib.js:55`):
//   1. исполняемый файл видит **глобальные** переменные включившего его скрипта
//      (`var BZ_INCLUDING = true` → bz_lib.js читает `typeof BZ_INCLUDING`);
//   2. включаемый файл объявляет `var BZ = (function(){…})()` и вызывающий код
//      видит `BZ` после include ⇒ объявление идёт в ту же глобальную область;
//   3. `system.include('bz_lib.js')` — **голое имя** разрешается относительно
//      папки того скрипта, который делает include (не относительно CWD);
//   4. файл отсутствует ⇒ **исключение** (скрипты оборачивают include в try/catch
//      и по нему понимают, что библиотеки рядом нет);
//   5. bz_lib.js — UTF-8 **с BOM** + CRLF ⇒ BOM снимается до исполнения.
//
// Модуль не знает ни про realm, ни про вFS — хост передаёт им уже готовые операции.

import { normalizePath } from '../paths.js';
import { encodeCp1251 } from '../cp1251.js';

/**
 * @param {object} host
 *   log(text)                 — строка в журнал движка (панель «Скрипты»)
 *   writeFile(path, text)     — запись текста в виртуальную ФС
 *   includeScript(path)       — исполнить файл в общей области (бросает, если файла нет)
 *   warn(text)                — служебное сообщение движка (не строка скрипта)
 */
export function createSystemApi(host) {
  return {
    /** Базис пишет аргументы через пробел; объекты — как в консоли. */
    log(...args) {
      host.log(args.map(format).join(' '));
      return undefined;
    },

    /** В Базисе alert — модальное окно; здесь — строка журнала с пометкой. */
    alert(text) {
      host.log('warning: ' + format(text));
      return 0;
    },

    /**
     * Запись текста в файл (в Базисе — на диск). Путь — любой, с `\`.
     */
    writeTextFile(path, text) {
      host.writeFile(normalizePath(path), encodeCp1251(text == null ? '' : String(text)));
      return true;
    },

    /**
     * Чтение текста из файла.
     *
     * Замер по боевым скриптам: 5 скриптов — «Сохранение переменных.js»:6
     * (`JSON.parse(system.readTextFile('data.json'))`), «Изменить материал
     * v.9.js»:97 (`system.readTextFile('map.csv')`), «Панели из CSV.js»:40,
     * «Шкаф Даната.js»:64, «РедактПарКрепежа.js»:2.
     *
     * Путь относительный — от папки СКРИПТА (как `system.include`), иначе
     * скрипт ищет свой CSV рядом с собой. Файла нет ⇒ исключение (ENOENT):
     * в Базисе тоже ошибка, и скрипт это ловит.
     */
    readTextFile(path) {
      return host.readTextFile(normalizePath(path));
    },

    /**
     * Выбор файла для чтения (в Базисе — диалог). Движок синхронный и в
     * браузере: диалога нет ⇒ честная пустая строка + запись в журнал.
     * Замер: «leica disto.js»:4 (`system.askReadTextFile().split('\n')`),
     * «obl в b3d.js»:26, «Стол произвольный.js»:1.
     */
    askReadTextFile(extension) {
      host.log(`askReadTextFile${extension ? `(${extension})` : ''} — выбор файла недоступен (движок синхронный), возвращаю пустую строку`);
      return '';
    },

    /**
     * Выбор файла для записи (в Базисе — диалог с расширением). Файла нет
     * ⇒ писать некуда ⇒ честный `false` + запись в журнал.
     * Замер: «сохранить выделенную панель, как скрипт.js»:43
     * (`system.askWriteTextFile('js', t)`).
     */
    askWriteTextFile(extension, text) {
      host.log(`askWriteTextFile${extension ? `(${extension})` : ''} — выбор файла недоступен (движок синхронный), файл не записан`);
      return false;
    },

    /**
     * `system.fileExists(path)` — есть ли файл в виртуальной ФС.
     * Замер: «РедактПарКрепежа.js».
     */
    fileExists(path) {
      if (host.fileExists) return !!host.fileExists(normalizePath(path));
      return false;
    },

    /**
     * `system.require(id)` — загрузка модуля (node-`require` в Базисе).
     * Используем тот же шим, что и свободный глобаль `require`.
     */
    require(id) {
      if (host.requireModule) return host.requireModule(id);
      return null;
    },

    /**
     * `system.secureExec(cmd)` — выполнение команды в защищённом режиме.
     * Браузер выполнить команду не может ⇒ `false` + запись в журнал.
     */
    secureExec(cmd) {
      host.warn('secureExec: выполнение команд недоступно в браузере — ' + String(cmd == null ? '' : cmd));
      return false;
    },

    /** `system.secureExecBytes(cmd)` — как `secureExec`, но байты на выходе. */
    secureExecBytes(cmd) {
      host.warn('secureExecBytes: выполнение команд недоступно в браузере — ' + String(cmd == null ? '' : cmd));
      return new Uint8Array(0);
    },

    /** Включить скрипт в общую область выполнения. См. семантику выше. */
    include(path) {
      host.includeScript(normalizePath(path));
      return true;
    },

    /**
     * Запрос папки у пользователя: `system.requestFolder(path, mode)`.
     *
     * В Базисе такого API нет — там папку выбирает пользователь в UI, а скрипт
     * просто пишет по зашитому пути. Здесь скрипт может **попросить** папку
     * явно: движок останавливает прогон, панель показывает «выберите папку»,
     * пользователь подключает каталог (File System Access API) — и прогон
     * возобновляется, уже с подключённой папкой.
     *
     * @param {string} path путь-префикс, под которым ждём папку (`E:/ДАНАТА/DXF`)
     * @param {string} [mode] `read` (только чтение) или `readwrite` (по умолчанию)
     * @returns {boolean} true — папка подключена и доступна скрипту
     */
    requestFolder(path, mode) {
      return host.requestFolder(normalizePath(path), mode === 'read' ? 'read' : 'readwrite');
    },

    /**
     * В Базисе sleep нужен, чтобы интерфейс успел перерисоваться. Движок
     * синхронный и в главном потоке: спать нельзя (браузер зависнет), а смысл
     * вызова — «показать прогресс» — выполняет панель журнала.
     */
    sleep(ms) {
      host.warn(`sleep(${ms}) — пропущено (движок синхронный)`);
      return undefined;
    },
  };
}

function format(v) {
  if (typeof v === 'string') return v;
  if (v == null) return String(v);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (v && typeof v.message === 'string' && typeof v.stack === 'string') return v.message;  // ошибка из realm
  try { return JSON.stringify(v); } catch (e) { return String(v); }
}
